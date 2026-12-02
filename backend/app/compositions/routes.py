"""FastAPI routes for Concours mode, 8-page copy uploads (ClamAV), and APC rubric grading."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, Field

from app.compositions.engine import (
    evaluate_apc_rubric,
    score_concours_answers,
    validate_image_magic_bytes,
)
from app.core.ai_guards import (
    MinorConsentBlockedError,
    check_minor_ai_access,
)
from app.core.antivirus import (
    AntivirusUnavailableError,
    MalwareDetectedError,
    run_antivirus_scan,
)
from app.core.db import db_transaction
from app.core.storage import get_storage
from app.identity.deps import AuthPrincipal, require_active_user

router = APIRouter(tags=["Concours & Copies APC"])

_MAX_IMAGE_UPLOAD_BYTES = 8 * 1024 * 1024  # 8 MiB
_CHUNK_BYTES = 1024 * 1024


class ScoringPolicyPayload(BaseModel):
    correct: float = Field(default=1.0, ge=0.0, le=20.0)
    wrong: float = Field(default=-0.25, ge=-20.0, le=0.0)
    blank: float = Field(default=0.0, ge=-5.0, le=5.0)


class CreateConcoursRequest(BaseModel):
    course_id: Optional[uuid.UUID] = None
    duration_minutes: int = Field(default=60, ge=5, le=300)
    scoring_policy: ScoringPolicyPayload = Field(default_factory=ScoringPolicyPayload)


class CreateCompositionRequest(BaseModel):
    course_id: Optional[uuid.UUID] = None
    exam_mode: str = Field(default="apc", pattern="^(standard|concours|apc)$")
    duration_minutes: int = Field(default=120, ge=5, le=360)
    scoring_policy: ScoringPolicyPayload = Field(default_factory=ScoringPolicyPayload)


class SubmitCompositionRequest(BaseModel):
    answers: Dict[str, Optional[str]] = Field(default_factory=dict)
    answer_key: Dict[str, str] = Field(default_factory=dict)
    apc_criteria_scores: Optional[Dict[str, float]] = None


async def _read_image_bounded(file: UploadFile, max_bytes: int = _MAX_IMAGE_UPLOAD_BYTES) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(_CHUNK_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail="Image trop volumineuse (> 8 Mo).",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def _create_exam_composition(
    *,
    principal: AuthPrincipal,
    course_id: Optional[uuid.UUID],
    exam_mode: str,
    duration_minutes: int,
    scoring_policy: ScoringPolicyPayload,
) -> Dict[str, Any]:
    started_at = datetime.now(timezone.utc)
    deadline_at = started_at + timedelta(minutes=duration_minutes)

    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        try:
            check_minor_ai_access(conn, principal.user_id)
        except MinorConsentBlockedError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO exam_compositions (
                    organization_id, course_id, user_id, exam_mode,
                    scoring_policy_json, started_at, deadline_at, status
                )
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s, %s::jsonb, %s, %s, 'in_progress')
                RETURNING id, organization_id, course_id, exam_mode, scoring_policy_json,
                          started_at, deadline_at, status
                """,
                (
                    principal.active_org_id,
                    str(course_id) if course_id else None,
                    principal.user_id,
                    exam_mode,
                    json.dumps(scoring_policy.model_dump()),
                    started_at,
                    deadline_at,
                ),
            )
            row = cur.fetchone()

    return {
        "id": str(row["id"]),
        "organization_id": str(row["organization_id"]) if row.get("organization_id") else None,
        "course_id": str(row["course_id"]) if row.get("course_id") else None,
        "exam_mode": row["exam_mode"],
        "scoring_policy": row["scoring_policy_json"],
        "started_at": row["started_at"].isoformat(),
        "deadline_at": row["deadline_at"].isoformat() if row.get("deadline_at") else None,
        "status": row["status"],
    }


@router.post("/assessments/concours", status_code=status.HTTP_201_CREATED)
def create_concours_session(
    body: CreateConcoursRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Create a timed negative-marking Concours session backed by server deadline_at."""
    return _create_exam_composition(
        principal=principal,
        course_id=body.course_id,
        exam_mode="concours",
        duration_minutes=body.duration_minutes,
        scoring_policy=body.scoring_policy,
    )


@router.post("/compositions", status_code=status.HTTP_201_CREATED)
def create_composition(
    body: CreateCompositionRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Create an exam composition (`standard` | `concours` | `apc`)."""
    return _create_exam_composition(
        principal=principal,
        course_id=body.course_id,
        exam_mode=body.exam_mode,
        duration_minutes=body.duration_minutes,
        scoring_policy=body.scoring_policy,
    )


@router.post("/compositions/{composition_id}/pages", status_code=status.HTTP_201_CREATED)
async def upload_composition_page(
    composition_id: uuid.UUID,
    page_index: int = Form(...),
    ocr_confidence: Optional[float] = Form(default=None),
    ocr_text: Optional[str] = Form(default=None),
    file: UploadFile = File(...),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Upload one handwritten copy page (1..8), enforcing magic bytes, 8 MiB cap & ClamAV."""
    if page_index < 1 or page_index > 8:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="page_index doit être compris entre 1 et 8.",
        )

    raw_bytes = await _read_image_bounded(file)
    try:
        ext = validate_image_magic_bytes(raw_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    try:
        run_antivirus_scan(raw_bytes)
    except MalwareDetectedError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except AntivirusUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc

    org_scope = principal.active_org_id or principal.user_id

    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        try:
            check_minor_ai_access(conn, principal.user_id)
        except MinorConsentBlockedError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, status, deadline_at
                FROM exam_compositions
                WHERE id = %s::uuid
                """,
                (str(composition_id),),
            )
            comp = cur.fetchone()
            if not comp:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Composition introuvable.")
            if comp["status"] != "in_progress":
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Composition déjà clôturée.")
            if comp.get("deadline_at") and comp["deadline_at"] < datetime.now(timezone.utc):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Temps imparti dépassé.")

            storage_key = f"compositions/{composition_id}/page-{page_index}-{uuid.uuid4().hex[:8]}.{ext}"
            get_storage().put_bytes(storage_key, raw_bytes, content_type=f"image/{ext}")

            cur.execute(
                """
                INSERT INTO composition_submission_pages (
                    organization_id, composition_id, page_index, storage_key, ocr_text, ocr_confidence
                )
                VALUES (%s::uuid, %s::uuid, %s, %s, %s, %s)
                ON CONFLICT (composition_id, page_index) DO UPDATE
                SET storage_key = EXCLUDED.storage_key,
                    ocr_text = EXCLUDED.ocr_text,
                    ocr_confidence = EXCLUDED.ocr_confidence
                RETURNING id, composition_id, page_index, storage_key, ocr_confidence
                """,
                (org_scope, str(composition_id), page_index, storage_key, ocr_text, ocr_confidence),
            )
            saved = cur.fetchone()

    return {
        "id": str(saved["id"]),
        "composition_id": str(saved["composition_id"]),
        "page_index": int(saved["page_index"]),
        "storage_key": saved["storage_key"],
        "ocr_confidence": float(saved["ocr_confidence"]) if saved["ocr_confidence"] is not None else None,
    }


@router.post("/compositions/{composition_id}/submit")
def submit_composition(
    composition_id: uuid.UUID,
    body: SubmitCompositionRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Submit and grade a Concours or APC composition while enforcing authoritative deadlines."""
    now_utc = datetime.now(timezone.utc)
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        try:
            check_minor_ai_access(conn, principal.user_id)
        except MinorConsentBlockedError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, exam_mode, scoring_policy_json, deadline_at, status
                FROM exam_compositions
                WHERE id = %s::uuid
                """,
                (str(composition_id),),
            )
            comp = cur.fetchone()
            if not comp:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Composition introuvable.")
            if comp["status"] != "in_progress":
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Composition déjà soumise ou expirée.")

            cur.execute(
                """
                SELECT ocr_confidence
                FROM composition_submission_pages
                WHERE composition_id = %s::uuid
                ORDER BY page_index ASC
                """,
                (str(composition_id),),
            )
            page_rows = cur.fetchall()

            deadline_at = comp.get("deadline_at")
            is_expired = bool(deadline_at and deadline_at < now_utc)
            if not is_expired:
                cur.execute(
                    """
                    UPDATE exam_compositions
                    SET status = 'submitted', updated_at = now()
                    WHERE id = %s::uuid AND user_id = %s::uuid AND status = 'in_progress'
                    """,
                    (str(composition_id), principal.user_id),
                )

    if is_expired:
        with db_transaction(role="app_worker") as conn_w:
            with conn_w.cursor() as cur_w:
                cur_w.execute(
                    """
                    UPDATE exam_compositions
                    SET status = 'expired', updated_at = now()
                    WHERE id = %s::uuid AND user_id = %s::uuid
                    """,
                    (str(composition_id), principal.user_id),
                )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Délai officiel dépassé : composition expirée.",
        )

    ocr_confs = [
        float(r["ocr_confidence"]) if r.get("ocr_confidence") is not None else None
        for r in page_rows
    ]
    exam_mode = str(comp["exam_mode"])

    if body.apc_criteria_scores is not None or exam_mode == "apc":
        apc_result = evaluate_apc_rubric(body.apc_criteria_scores or {}, ocr_confs)
        indicative_score = float(apc_result["total_over_20"])
        needs_human_review = True
        rubric_payload: Dict[str, Any] = apc_result
    else:
        concours_result = score_concours_answers(
            body.answers,
            body.answer_key,
            comp.get("scoring_policy_json") or {},
        )
        indicative_score = float(concours_result["raw_score"])
        needs_human_review = any(c is None or c < 0.70 for c in ocr_confs)
        rubric_payload = {
            **concours_result,
            "indicative": True,
            "needs_human_review": needs_human_review,
        }

    with db_transaction(role="app_worker") as conn_w:
        with conn_w.cursor() as cur_w:
            cur_w.execute(
                """
                UPDATE exam_compositions
                SET status = 'graded',
                    apc_rubric_json = %s::jsonb,
                    indicative_score = %s,
                    needs_human_review = %s,
                    updated_at = now()
                WHERE id = %s::uuid AND user_id = %s::uuid
                RETURNING status, indicative_score, needs_human_review, apc_rubric_json
                """,
                (
                    json.dumps(rubric_payload),
                    indicative_score,
                    needs_human_review,
                    str(composition_id),
                    principal.user_id,
                ),
            )
            graded = cur_w.fetchone()

    return {
        "composition_id": str(composition_id),
        "exam_mode": exam_mode,
        "status": graded["status"],
        "indicative": True,
        "indicative_score": float(graded["indicative_score"]),
        "needs_human_review": bool(graded["needs_human_review"]),
        "details": graded["apc_rubric_json"],
    }
