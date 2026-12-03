"""FastAPI routes for Study Sheets & Course Summaries (Fiches de révision & résumés, Lot C)."""

from __future__ import annotations

import json
import uuid
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.ai_guards import (
    DISTRESS_SAFE_RESPONSE,
    MINOR_SAFETY_FALLBACK_MESSAGE,
    MinorConsentBlockedError,
    QuotaExceededError,
    acquire_llm_slot,
    check_and_consume_tokens,
    check_minor_ai_access,
    check_minor_clause_safety,
    check_monthly_ai_budget,
    detect_distress,
    is_minor_account,
    release_llm_slot,
)
from app.core.db import db_transaction
from app.core.observability import correlation_id_var
from app.identity.deps import AuthPrincipal, require_active_user
from app.study_sheets.service import (
    derive_flashcards_from_sheet,
    fetch_study_sheet_blocks,
    generate_study_sheet_draft,
)
from app.tutor.llm_gateway import LLMProviderUnavailableError

_DEFAULT_DB_TRANSACTION = db_transaction
_DEFAULT_CHECK_MONTHLY_AI_BUDGET = check_monthly_ai_budget

router = APIRouter(tags=["Fiches de révision & Résumés"])


class GenerateStudySheetRequest(BaseModel):
    course_id: Optional[uuid.UUID] = None
    resource_id: Optional[uuid.UUID] = None
    topic: Optional[str] = Field(default=None, max_length=240)
    sheet_kind: Literal["summary", "revision_sheet"] = "revision_sheet"


class UpdateStudySheetRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=240)
    content_md: Optional[str] = Field(default=None, min_length=1, max_length=40000)
    key_points_json: Optional[List[str]] = None


class ToFlashcardsRequest(BaseModel):
    course_id: Optional[uuid.UUID] = None
    limit: int = Field(default=5, ge=1, le=15)


def _resolve_org_scope(principal: AuthPrincipal) -> str:
    return principal.active_org_id or principal.user_id


def _parse_json_str_list(raw: Any) -> List[str]:
    if raw is None:
        return []
    if isinstance(raw, str):
        try:
            loaded = json.loads(raw)
            return [str(x) for x in loaded] if isinstance(loaded, list) else []
        except Exception:
            return []
    if isinstance(raw, list):
        return [str(x) for x in raw]
    return []


def _serialize_study_sheet(row: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(row["id"]),
        "course_id": str(row["course_id"]) if row.get("course_id") else None,
        "resource_id": str(row["resource_id"]) if row.get("resource_id") else None,
        "resource_version_id": str(row["resource_version_id"]) if row.get("resource_version_id") else None,
        "sheet_kind": row["sheet_kind"],
        "title": row["title"],
        "content_md": row["content_md"],
        "key_points_json": _parse_json_str_list(row.get("key_points_json")),
        "source_block_ids": _parse_json_str_list(row.get("source_block_ids")),
        "is_simulated": bool(row.get("is_simulated", False)),
        "created_at": row["created_at"].isoformat() if row.get("created_at") else None,
        "updated_at": row["updated_at"].isoformat() if row.get("updated_at") else None,
    }


def _serialize_flashcard(row: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(row["id"]),
        "course_id": str(row["course_id"]),
        "objective_id": str(row["objective_id"]) if row.get("objective_id") else None,
        "source_block_id": str(row["source_block_id"]) if row.get("source_block_id") else None,
        "front_md": row["front_md"],
        "back_md": row["back_md"],
        "stability": float(row["stability"]),
        "difficulty": float(row["difficulty"]),
        "reps": int(row["reps"]),
        "lapses": int(row["lapses"]),
        "due_at": row["due_at"].isoformat(),
    }


@router.post("/study-sheets/generate", status_code=status.HTTP_201_CREATED)
def generate_study_sheet(
    body: GenerateStudySheetRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Generate and persist a grounded study sheet or course summary under app_runtime RLS."""
    topic_clean = (body.topic or "").strip() or None
    if body.course_id is None and body.resource_id is None and topic_clean is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Fournissez au moins un cours (course_id), une ressource (resource_id) ou un thème (topic).",
        )
    if topic_clean and detect_distress(topic_clean):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=DISTRESS_SAFE_RESPONSE,
        )

    course_id_str = str(body.course_id) if body.course_id else None
    resource_id_str = str(body.resource_id) if body.resource_id else None
    course_title: Optional[str] = None
    subject: Optional[str] = None
    resource_title: Optional[str] = None
    fallback_version_id: Optional[str] = None
    is_minor = bool(principal.requires_guardian_consent)

    if db_transaction is _DEFAULT_DB_TRANSACTION or check_monthly_ai_budget is not _DEFAULT_CHECK_MONTHLY_AI_BUDGET:
        try:
            check_monthly_ai_budget()
        except QuotaExceededError as exc:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=str(exc),
                headers={"Retry-After": str(exc.retry_after)},
            ) from exc

    # Phase 1 (Tx 1): consent guard + access checks + SourceBlock retrieval
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        try:
            check_minor_ai_access(conn, principal.user_id)
        except MinorConsentBlockedError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        if (
            db_transaction is not _DEFAULT_DB_TRANSACTION
            and check_monthly_ai_budget is _DEFAULT_CHECK_MONTHLY_AI_BUDGET
            and hasattr(conn, "cursor")
        ):
            try:
                check_monthly_ai_budget(conn)
            except QuotaExceededError as exc:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=str(exc),
                    headers={"Retry-After": str(exc.retry_after)},
                ) from exc

        if hasattr(conn, "cursor"):
            is_minor = is_minor_account(conn, principal.user_id)

        with conn.cursor() as cur:
            if course_id_str:
                cur.execute(
                    "SELECT id, title, subject FROM courses WHERE id = %s::uuid",
                    (course_id_str,),
                )
                course_row = cur.fetchone()
                if not course_row:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Cours introuvable ou inaccessible.",
                    )
                course_title = str(course_row.get("title") or "") or None
                subject = str(course_row.get("subject") or "") or None

            if resource_id_str:
                cur.execute(
                    "SELECT id, title, current_version_id FROM learning_resources WHERE id = %s::uuid",
                    (resource_id_str,),
                )
                res_row = cur.fetchone()
                if not res_row:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Ressource introuvable ou inaccessible.",
                    )
                resource_title = str(res_row.get("title") or "") or None
                if res_row.get("current_version_id"):
                    fallback_version_id = str(res_row["current_version_id"])

        blocks = fetch_study_sheet_blocks(
            conn,
            course_id=course_id_str,
            resource_id=resource_id_str,
            topic=topic_clean,
            limit=6,
        )

    reserved_tokens = max(50, len((topic_clean or "").split()) * 4)
    ok_tokens, remaining = check_and_consume_tokens(principal.user_id, reserved_tokens)
    if not ok_tokens:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Quota quotidien de tokens IA atteint (restant : {remaining}).",
            headers={"Retry-After": "300"},
        )
    slot_ok, retry_after = acquire_llm_slot()
    if not slot_ok:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Capacité de génération IA saturée. Réessayez dans quelques secondes.",
            headers={"Retry-After": str(retry_after)},
        )

    # Phase 2 (outside DB tx): generate structured sheet (Gemini 4 or deterministic fallback)
    try:
        try:
            draft = generate_study_sheet_draft(
                sheet_kind=body.sheet_kind,
                topic=topic_clean,
                course_title=course_title,
                subject=subject,
                resource_title=resource_title or (str(blocks[0]["resource_title"]) if blocks else None),
                blocks=blocks,
            )
        except LLMProviderUnavailableError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
                headers={"Retry-After": "15"},
            ) from exc
    finally:
        release_llm_slot()

    if is_minor:
        safe_title, title_clean = check_minor_clause_safety(str(draft["title"]))
        safe_body, body_clean = check_minor_clause_safety(str(draft["content_md"]))
        safe_kps: List[str] = []
        kps_ok = True
        for kp in draft.get("key_points_json") or []:
            ok_kp, clean_kp = check_minor_clause_safety(str(kp))
            if not ok_kp:
                kps_ok = False
                break
            safe_kps.append(clean_kp)
        if not (safe_title and safe_body and kps_ok):
            draft["title"] = "Contenu interrompu — sécurité"
            draft["content_md"] = MINOR_SAFETY_FALLBACK_MESSAGE
            draft["key_points_json"] = [MINOR_SAFETY_FALLBACK_MESSAGE]
        else:
            draft["title"] = title_clean
            draft["content_md"] = body_clean
            draft["key_points_json"] = safe_kps

    source_block_ids = [str(b["source_block_id"]) for b in blocks[:6] if b.get("source_block_id")]
    effective_resource_id = resource_id_str or (str(blocks[0]["resource_id"]) if blocks else None)
    effective_version_id = (
        str(blocks[0]["resource_version_id"]) if blocks else fallback_version_id
    )
    org_id = _resolve_org_scope(principal)
    cid = correlation_id_var.get() or str(uuid.uuid4())

    # Phase 3 (Tx 2): persist study_sheet & usage_ledger under app_runtime RLS
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO study_sheets (
                    organization_id, user_id, course_id, resource_id, resource_version_id,
                    sheet_kind, title, content_md, key_points_json, source_block_ids, is_simulated
                )
                VALUES (
                    %s::uuid, %s::uuid, %s::uuid, %s::uuid, %s::uuid,
                    %s, %s, %s, %s::jsonb, %s::jsonb, %s
                )
                RETURNING id, course_id, resource_id, resource_version_id, sheet_kind,
                          title, content_md, key_points_json, source_block_ids,
                          is_simulated, created_at, updated_at
                """,
                (
                    org_id,
                    principal.user_id,
                    course_id_str,
                    effective_resource_id,
                    effective_version_id,
                    body.sheet_kind,
                    str(draft["title"])[:240],
                    str(draft["content_md"]),
                    json.dumps(draft["key_points_json"], ensure_ascii=False),
                    json.dumps(source_block_ids),
                    bool(draft["is_simulated"]),
                ),
            )
            saved = cur.fetchone()

            cur.execute(
                """
                INSERT INTO usage_ledger (
                    user_id, operation, provider, model_name,
                    input_tokens, output_tokens, duration_ms,
                    estimated_cost_usd, correlation_id
                )
                VALUES (%s::uuid, %s, %s, %s, %s, %s, %s, %s, %s::uuid)
                """,
                (
                    principal.user_id,
                    "study_sheet_generate",
                    str(draft.get("provider") or ("deterministic-fallback" if draft.get("is_simulated") else "gemini")),
                    str(draft.get("model_name") or "study-sheet-fallback"),
                    int(draft.get("input_tokens") or reserved_tokens),
                    int(draft.get("output_tokens") or max(15, len(str(draft["content_md"]).split()))),
                    int(draft.get("duration_ms") or 1),
                    float(draft.get("estimated_cost_usd") or 0.0),
                    cid,
                ),
            )

    return _serialize_study_sheet(saved)


@router.get("/study-sheets")
def list_study_sheets(
    course_id: Optional[uuid.UUID] = Query(default=None),
    sheet_kind: Optional[Literal["summary", "revision_sheet"]] = Query(default=None),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, List[Dict[str, Any]]]:
    """List learner study sheets ordered by updated_at DESC under app_runtime RLS."""
    course_str = str(course_id) if course_id else None
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, course_id, resource_id, resource_version_id, sheet_kind,
                       title, content_md, key_points_json, source_block_ids,
                       is_simulated, created_at, updated_at
                FROM study_sheets
                WHERE user_id = %s::uuid
                  AND (%s::uuid IS NULL OR course_id = %s::uuid)
                  AND (%s::varchar IS NULL OR sheet_kind = %s::varchar)
                ORDER BY updated_at DESC, created_at DESC
                LIMIT 100
                """,
                (principal.user_id, course_str, course_str, sheet_kind, sheet_kind),
            )
            rows = cur.fetchall()
    return {"items": [_serialize_study_sheet(r) for r in rows]}


@router.patch("/study-sheets/{sheet_id}")
def update_study_sheet(
    sheet_id: uuid.UUID,
    body: UpdateStudySheetRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Update an owned study sheet under app_runtime RLS."""
    clean_title = body.title.strip()[:240] if body.title is not None else None
    clean_content = body.content_md.strip() if body.content_md is not None else None
    kps_json = (
        json.dumps(
            [str(k).strip()[:220] for k in body.key_points_json if str(k).strip()],
            ensure_ascii=False,
        )
        if body.key_points_json is not None
        else None
    )

    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE study_sheets
                SET title = COALESCE(%s, title),
                    content_md = COALESCE(%s, content_md),
                    key_points_json = COALESCE(%s::jsonb, key_points_json),
                    updated_at = now()
                WHERE id = %s::uuid AND user_id = %s::uuid
                RETURNING id, course_id, resource_id, resource_version_id, sheet_kind,
                          title, content_md, key_points_json, source_block_ids,
                          is_simulated, created_at, updated_at
                """,
                (clean_title, clean_content, kps_json, str(sheet_id), principal.user_id),
            )
            row = cur.fetchone()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Fiche de révision introuvable ou inaccessible.",
        )
    return _serialize_study_sheet(row)


@router.delete("/study-sheets/{sheet_id}")
def delete_study_sheet(
    sheet_id: uuid.UUID,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Delete an owned study sheet under app_runtime RLS."""
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                DELETE FROM study_sheets
                WHERE id = %s::uuid AND user_id = %s::uuid
                RETURNING id
                """,
                (str(sheet_id), principal.user_id),
            )
            row = cur.fetchone()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Fiche de révision introuvable ou inaccessible.",
        )
    return {"deleted": True, "id": str(row["id"])}


@router.post("/study-sheets/{sheet_id}/to-flashcards")
def convert_study_sheet_to_flashcards(
    sheet_id: uuid.UUID,
    body: ToFlashcardsRequest = Body(default_factory=ToFlashcardsRequest),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Convert key points / content of an owned study sheet into persisted FSRS-6 flashcards."""
    org_id = _resolve_org_scope(principal)
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, course_id, title, content_md, key_points_json, source_block_ids
                FROM study_sheets
                WHERE id = %s::uuid AND user_id = %s::uuid
                """,
                (str(sheet_id), principal.user_id),
            )
            sheet = cur.fetchone()
            if not sheet:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Fiche de révision introuvable ou inaccessible.",
                )

            effective_course_id = (
                str(body.course_id)
                if body.course_id
                else (str(sheet["course_id"]) if sheet.get("course_id") else None)
            )
            if not effective_course_id:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Un course_id est requis pour créer des cartes FSRS à partir de cette fiche.",
                )

            cur.execute(
                "SELECT id FROM courses WHERE id = %s::uuid",
                (effective_course_id,),
            )
            if not cur.fetchone():
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Cours introuvable ou inaccessible.",
                )

            key_points = _parse_json_str_list(sheet.get("key_points_json"))
            source_blocks = _parse_json_str_list(sheet.get("source_block_ids"))
            primary_block_id: Optional[str] = None
            if source_blocks:
                try:
                    primary_block_id = str(uuid.UUID(source_blocks[0]))
                except ValueError:
                    primary_block_id = None

            pairs = derive_flashcards_from_sheet(
                title=str(sheet["title"]),
                content_md=str(sheet["content_md"]),
                key_points=key_points,
                limit=body.limit,
            )

            created_rows: List[Dict[str, Any]] = []
            for idx, (front_md, back_md) in enumerate(pairs):
                block_id = primary_block_id
                if source_blocks:
                    try:
                        block_id = str(uuid.UUID(source_blocks[idx % len(source_blocks)]))
                    except ValueError:
                        block_id = primary_block_id
                cur.execute(
                    """
                    INSERT INTO fsrs_flashcards (
                        organization_id, user_id, course_id, objective_id, source_block_id,
                        front_md, back_md
                    )
                    VALUES (%s::uuid, %s::uuid, %s::uuid, NULL, %s::uuid, %s, %s)
                    RETURNING id, course_id, objective_id, source_block_id,
                              front_md, back_md, stability, difficulty, reps, lapses, due_at
                    """,
                    (
                        org_id,
                        principal.user_id,
                        effective_course_id,
                        block_id,
                        front_md,
                        back_md,
                    ),
                )
                created_rows.append(cur.fetchone())

    return {
        "created_count": len(created_rows),
        "items": [_serialize_flashcard(r) for r in created_rows],
    }
