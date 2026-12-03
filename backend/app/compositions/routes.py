"""FastAPI routes for Concours mode, 8-page copy uploads (ClamAV), and APC rubric grading."""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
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
    paper_id: Optional[uuid.UUID] = None
    duration_minutes: int = Field(default=60, ge=5, le=300)
    scoring_policy: ScoringPolicyPayload = Field(default_factory=ScoringPolicyPayload)


class CreateCompositionRequest(BaseModel):
    course_id: Optional[uuid.UUID] = None
    paper_id: Optional[uuid.UUID] = None
    exam_mode: str = Field(default="apc", pattern="^(standard|concours|apc)$")
    duration_minutes: int = Field(default=120, ge=5, le=360)
    scoring_policy: ScoringPolicyPayload = Field(default_factory=ScoringPolicyPayload)


class DraftAnswersRequest(BaseModel):
    draft_answers: Dict[str, Optional[str]] = Field(default_factory=dict, max_length=200)


class SubmitCompositionRequest(BaseModel):
    answers: Dict[str, Optional[str]] = Field(default_factory=dict, max_length=200)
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


def _expire_composition(composition_id: uuid.UUID, user_id: str) -> None:
    """Mark an in-progress composition as expired using app_worker (RLS WITH CHECK safe)."""
    with db_transaction(role="app_worker") as conn_w:
        with conn_w.cursor() as cur_w:
            cur_w.execute(
                """
                UPDATE exam_compositions
                SET status = 'expired', updated_at = now()
                WHERE id = %s::uuid AND user_id = %s::uuid AND status = 'in_progress'
                """,
                (str(composition_id), user_id),
            )


def _create_exam_composition(
    *,
    principal: AuthPrincipal,
    course_id: Optional[uuid.UUID],
    paper_id: Optional[uuid.UUID],
    exam_mode: str,
    duration_minutes: int,
    scoring_policy: ScoringPolicyPayload,
    duration_explicit: bool = True,
    mode_explicit: bool = True,
    policy_explicit: bool = True,
) -> Dict[str, Any]:
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        try:
            check_minor_ai_access(conn, principal.user_id)
        except MinorConsentBlockedError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        effective_course_id = str(course_id) if course_id else None
        effective_mode = exam_mode
        effective_duration = duration_minutes
        effective_policy: Dict[str, Any] = scoring_policy.model_dump()

        with conn.cursor() as cur:
            if course_id is not None:
                cur.execute(
                    "SELECT id FROM courses WHERE id = %s::uuid",
                    (str(course_id),),
                )
                if not cur.fetchone():
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Cours introuvable ou inaccessible.",
                    )

            if paper_id is not None:
                cur.execute(
                    """
                    SELECT id, duration_minutes, exam_mode, scoring_policy_json, course_id
                    FROM exam_bank_papers
                    WHERE id = %s::uuid
                    """,
                    (str(paper_id),),
                )
                paper = cur.fetchone()
                if not paper:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Épreuve officielle introuvable ou inaccessible.",
                    )
                effective_duration = int(paper["duration_minutes"])
                effective_mode = str(paper["exam_mode"])
                paper_policy = paper.get("scoring_policy_json")
                if isinstance(paper_policy, dict) and "correct" in paper_policy:
                    effective_policy = dict(paper_policy)
                if effective_course_id is None and paper.get("course_id"):
                    cur.execute(
                        "SELECT id FROM courses WHERE id = %s::uuid",
                        (str(paper["course_id"]),),
                    )
                    if cur.fetchone():
                        effective_course_id = str(paper["course_id"])

            started_at = datetime.now(timezone.utc)
            deadline_at = started_at + timedelta(minutes=effective_duration)

            cur.execute(
                """
                INSERT INTO exam_compositions (
                    organization_id, course_id, paper_id, user_id, exam_mode,
                    scoring_policy_json, started_at, deadline_at, status
                )
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s::uuid, %s, %s::jsonb, %s, %s, 'in_progress')
                RETURNING id, organization_id, course_id, paper_id, exam_mode,
                          scoring_policy_json, draft_answers_json,
                          started_at, deadline_at, status
                """,
                (
                    principal.active_org_id,
                    effective_course_id,
                    str(paper_id) if paper_id else None,
                    principal.user_id,
                    effective_mode,
                    json.dumps(effective_policy),
                    started_at,
                    deadline_at,
                ),
            )
            row = cur.fetchone()

    return {
        "id": str(row["id"]),
        "organization_id": str(row["organization_id"]) if row.get("organization_id") else None,
        "course_id": str(row["course_id"]) if row.get("course_id") else None,
        "paper_id": str(row["paper_id"]) if row.get("paper_id") else None,
        "exam_mode": row["exam_mode"],
        "scoring_policy": row["scoring_policy_json"],
        "draft_answers": row.get("draft_answers_json") or {},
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
        paper_id=body.paper_id,
        exam_mode="concours",
        duration_minutes=body.duration_minutes,
        scoring_policy=body.scoring_policy,
        duration_explicit="duration_minutes" in body.model_fields_set,
        mode_explicit=True,
        policy_explicit="scoring_policy" in body.model_fields_set,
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
        paper_id=body.paper_id,
        exam_mode=body.exam_mode,
        duration_minutes=body.duration_minutes,
        scoring_policy=body.scoring_policy,
        duration_explicit="duration_minutes" in body.model_fields_set,
        mode_explicit="exam_mode" in body.model_fields_set,
        policy_explicit="scoring_policy" in body.model_fields_set,
    )


@router.patch("/compositions/{composition_id}/draft")
def save_composition_draft(
    composition_id: uuid.UUID,
    body: DraftAnswersRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Auto-save learner draft answers while composition is in progress and not expired."""
    now_utc = datetime.now(timezone.utc)
    is_expired = False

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
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Composition déjà soumise ou expirée.",
                )

            deadline_at = comp.get("deadline_at")
            is_expired = bool(deadline_at and deadline_at < now_utc)
            if not is_expired:
                cur.execute(
                    """
                    UPDATE exam_compositions
                    SET draft_answers_json = %s::jsonb, updated_at = now()
                    WHERE id = %s::uuid AND user_id = %s::uuid AND status = 'in_progress'
                    RETURNING draft_answers_json
                    """,
                    (json.dumps(body.draft_answers), str(composition_id), principal.user_id),
                )
                updated = cur.fetchone()
                if not updated:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="Composition déjà soumise ou expirée.",
                    )

    if is_expired:
        _expire_composition(composition_id, principal.user_id)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Délai officiel dépassé : composition expirée.",
        )

    return {
        "composition_id": str(composition_id),
        "draft_answers": updated.get("draft_answers_json") or {},
    }


@router.post("/compositions/{composition_id}/pages", status_code=status.HTTP_201_CREATED)
async def upload_composition_page(
    composition_id: uuid.UUID,
    page_index: int = Form(...),
    ocr_confidence: Optional[float] = Form(default=None, ge=0.0, le=1.0),
    ocr_text: Optional[str] = Form(default=None, max_length=20000),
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


def _record_exam_bank_errors(
    cur_w: Any,
    *,
    org_scope: str,
    user_id: str,
    course_id: str,
    paper_id: str,
    answers: Dict[str, Optional[str]],
    authoritative_key: Dict[str, str],
    question_meta: Dict[str, Dict[str, Any]],
) -> None:
    """Upsert wrong non-blank official exam answers into learner_error_entries."""
    for q_code, expected in authoritative_key.items():
        given_raw = answers.get(q_code)
        given_clean = str(given_raw).strip() if given_raw is not None else ""
        if given_clean == "" or given_clean.upper() == str(expected).strip().upper():
            continue

        raw_fp = f"exam_bank:{paper_id}:{q_code}"
        fingerprint = (
            raw_fp
            if len(raw_fp) <= 128
            else hashlib.sha256(raw_fp.encode("utf-8")).hexdigest()[:48]
        )
        meta = question_meta.get(q_code, {})
        lines = str(meta.get("prompt_md") or "").strip().splitlines()
        prompt_line = lines[0][:180] if lines else q_code
        summary = f"Épreuve officielle [{q_code}] : {prompt_line} — Réponse saisie : {given_clean}."
        expl = str(meta.get("explanation_md") or "").strip()
        if expl:
            summary = f"{summary} Rappel : {expl[:240]}"

        cur_w.execute(
            """
            INSERT INTO learner_error_entries (
                organization_id, user_id, course_id, fingerprint, status, error_summary
            )
            VALUES (%s::uuid, %s::uuid, %s::uuid, %s, 'open', %s)
            ON CONFLICT (user_id, course_id, fingerprint) DO UPDATE
            SET status = 'open',
                error_summary = EXCLUDED.error_summary,
                updated_at = now()
            """,
            (org_scope, user_id, course_id, fingerprint, summary),
        )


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
                SELECT id, organization_id, course_id, paper_id, exam_mode,
                       scoring_policy_json, draft_answers_json, deadline_at, status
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
                if cur.rowcount == 0:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="Composition déjà soumise ou expirée.",
                    )

    if is_expired:
        _expire_composition(composition_id, principal.user_id)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Délai officiel dépassé : composition expirée.",
        )

    ocr_confs = [
        float(r["ocr_confidence"]) if r.get("ocr_confidence") is not None else None
        for r in page_rows
    ]
    exam_mode = str(comp["exam_mode"])
    paper_id = str(comp["paper_id"]) if comp.get("paper_id") else None
    course_id = str(comp["course_id"]) if comp.get("course_id") else None
    effective_answers = (
        body.answers
        if "answers" in body.model_fields_set
        else (comp.get("draft_answers_json") or {})
    )

    with db_transaction(role="app_worker") as conn_w:
        with conn_w.cursor() as cur_w:
            if exam_mode == "apc" or (paper_id is None and body.apc_criteria_scores is not None):
                apc_result = evaluate_apc_rubric(body.apc_criteria_scores or {}, ocr_confs)
                indicative_score = float(apc_result["total_over_20"])
                needs_human_review = True
                rubric_payload: Dict[str, Any] = {
                    **apc_result,
                    "indicative": True,
                    "needs_human_review": True,
                }
            else:
                if paper_id is not None:
                    cur_w.execute(
                        """
                        SELECT id, question_code, prompt_md, correct_answer, explanation_md
                        FROM exam_bank_questions
                        WHERE paper_id = %s::uuid
                        ORDER BY question_order ASC, created_at ASC
                        """,
                        (paper_id,),
                    )
                    q_rows = cur_w.fetchall()
                    authoritative_key = {
                        str(r["question_code"]): str(r["correct_answer"])
                        for r in q_rows
                    }
                    question_meta = {str(r["question_code"]): r for r in q_rows}
                    # Accept answers keyed by question_code ("q1") OR question UUID (UI ConcoursStudio).
                    normalized_answers: Dict[str, Optional[str]] = {}
                    for r in q_rows:
                        q_code = str(r["question_code"])
                        q_uuid = str(r["id"])
                        if q_code in effective_answers:
                            normalized_answers[q_code] = effective_answers.get(q_code)
                        elif q_uuid in effective_answers:
                            normalized_answers[q_code] = effective_answers.get(q_uuid)
                    answers_for_scoring: Dict[str, Optional[str]] = normalized_answers
                else:
                    authoritative_key = body.answer_key
                    question_meta = {}
                    answers_for_scoring = effective_answers

                # Anti-cheat: when paper_id is set, body.answer_key and body.apc_criteria_scores are ignored completely.
                concours_result = score_concours_answers(
                    answers_for_scoring,
                    authoritative_key,
                    comp.get("scoring_policy_json") or {},
                )
                indicative_score = float(concours_result["raw_score"])
                needs_human_review = any(c is None or c < 0.70 for c in ocr_confs)
                rubric_payload = {
                    **concours_result,
                    "indicative": True,
                    "needs_human_review": needs_human_review,
                }

                if paper_id is not None and course_id is not None:
                    org_scope = (
                        str(comp["organization_id"])
                        if comp.get("organization_id")
                        else (principal.active_org_id or principal.user_id)
                    )
                    _record_exam_bank_errors(
                        cur_w,
                        org_scope=org_scope,
                        user_id=principal.user_id,
                        course_id=course_id,
                        paper_id=paper_id,
                        answers=answers_for_scoring,
                        authoritative_key=authoritative_key,
                        question_meta=question_meta,
                    )

            target_status = (
                "submitted"
                if (paper_id is not None and exam_mode == "apc" and principal.platform_role == "learner")
                else "graded"
            )
            cur_w.execute(
                """
                UPDATE exam_compositions
                SET status = %s,
                    apc_rubric_json = %s::jsonb,
                    indicative_score = %s,
                    needs_human_review = %s,
                    updated_at = now()
                WHERE id = %s::uuid AND user_id = %s::uuid
                RETURNING status, indicative_score, needs_human_review, apc_rubric_json
                """,
                (
                    target_status,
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
        "paper_id": paper_id,
        "exam_mode": exam_mode,
        "status": graded["status"],
        "indicative": True,
        "indicative_score": float(graded["indicative_score"]),
        "needs_human_review": bool(graded["needs_human_review"]),
        "details": graded["apc_rubric_json"],
    }


@router.get("/compositions")
def list_compositions(
    exam_mode: Optional[str] = Query(default=None, pattern="^(standard|concours|apc)$"),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, List[Dict[str, Any]]]:
    """List learner compositions and concours sessions scoped by RLS."""
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT ec.id, ec.organization_id, ec.course_id, ec.paper_id,
                       ec.exam_mode, ec.status, ec.draft_answers_json,
                       ec.started_at, ec.deadline_at, ec.indicative_score,
                       ec.needs_human_review, ec.apc_rubric_json,
                       (
                           SELECT COUNT(*) FROM composition_submission_pages csp
                           WHERE csp.composition_id = ec.id
                       ) AS page_count
                FROM exam_compositions ec
                WHERE ec.user_id = %s::uuid
                  AND (%s::varchar IS NULL OR ec.exam_mode = %s::varchar)
                ORDER BY ec.created_at DESC
                LIMIT 20
                """,
                (principal.user_id, exam_mode, exam_mode),
            )
            rows = cur.fetchall()

    return {
        "items": [
            {
                "id": str(r["id"]),
                "organization_id": str(r["organization_id"]) if r.get("organization_id") else None,
                "course_id": str(r["course_id"]) if r.get("course_id") else None,
                "paper_id": str(r["paper_id"]) if r.get("paper_id") else None,
                "exam_mode": r["exam_mode"],
                "status": r["status"],
                "draft_answers": r.get("draft_answers_json") or {},
                "started_at": r["started_at"].isoformat() if r.get("started_at") else None,
                "deadline_at": r["deadline_at"].isoformat() if r.get("deadline_at") else None,
                "indicative_score": float(r["indicative_score"]) if r.get("indicative_score") is not None else None,
                "needs_human_review": bool(r["needs_human_review"]),
                "apc_rubric_json": r.get("apc_rubric_json") or {},
                "page_count": int(r.get("page_count") or 0),
            }
            for r in rows
        ]
    }


@router.get("/compositions/{composition_id}")
def get_composition_detail(
    composition_id: uuid.UUID,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Fetch a composition with its uploaded copy pages scoped by RLS."""
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, organization_id, course_id, paper_id, exam_mode, status,
                       scoring_policy_json, draft_answers_json, started_at, deadline_at,
                       indicative_score, needs_human_review, apc_rubric_json
                FROM exam_compositions
                WHERE id = %s::uuid AND user_id = %s::uuid
                """,
                (str(composition_id), principal.user_id),
            )
            comp = cur.fetchone()
            if not comp:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Composition introuvable ou inaccessible.",
                )
            cur.execute(
                """
                SELECT id, page_index, storage_key, ocr_confidence, created_at
                FROM composition_submission_pages
                WHERE composition_id = %s::uuid
                ORDER BY page_index ASC
                """,
                (str(composition_id),),
            )
            pages = cur.fetchall()

    return {
        "id": str(comp["id"]),
        "organization_id": str(comp["organization_id"]) if comp.get("organization_id") else None,
        "course_id": str(comp["course_id"]) if comp.get("course_id") else None,
        "paper_id": str(comp["paper_id"]) if comp.get("paper_id") else None,
        "exam_mode": comp["exam_mode"],
        "status": comp["status"],
        "scoring_policy": comp.get("scoring_policy_json") or {},
        "draft_answers": comp.get("draft_answers_json") or {},
        "started_at": comp["started_at"].isoformat() if comp.get("started_at") else None,
        "deadline_at": comp["deadline_at"].isoformat() if comp.get("deadline_at") else None,
        "indicative_score": float(comp["indicative_score"]) if comp.get("indicative_score") is not None else None,
        "needs_human_review": bool(comp["needs_human_review"]),
        "apc_rubric_json": comp.get("apc_rubric_json") or {},
        "pages": [
            {
                "id": str(p["id"]),
                "page_index": int(p["page_index"]),
                "storage_key": p["storage_key"],
                "ocr_confidence": float(p["ocr_confidence"]) if p.get("ocr_confidence") is not None else None,
                "created_at": p["created_at"].isoformat() if p.get("created_at") else None,
            }
            for p in pages
        ],
    }
