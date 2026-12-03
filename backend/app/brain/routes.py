"""FastAPI routes for Cognitive Brain brief, Active Recall, Error Notebook, FSRS-6 & Exam Schedule."""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import date
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.brain.active_recall import evaluate_active_recall
from app.brain.service import (
    build_cognitive_orchestration_brief,
    build_exam_reverse_plan,
    compute_fsrs6_review,
)
from app.core.ai_guards import (
    DISTRESS_SAFE_RESPONSE,
    MinorConsentBlockedError,
    check_minor_ai_access,
    detect_distress,
    sanitize_untrusted_source_text,
)
from app.core.db import db_transaction
from app.identity.deps import AuthPrincipal, require_active_user
from app.retrieval.retriever import retrieve_evidence

router = APIRouter(tags=["Cerveau Cognitif, Erreurs & FSRS"])


class CreateErrorEntryRequest(BaseModel):
    course_id: uuid.UUID
    objective_id: Optional[uuid.UUID] = None
    source_block_id: Optional[uuid.UUID] = None
    fingerprint: Optional[str] = Field(default=None, min_length=1, max_length=128)
    error_summary: str = Field(..., min_length=1, max_length=2000)
    status: Literal["open", "resolved"] = "open"


class UpdateErrorStatusRequest(BaseModel):
    status: Literal["open", "resolved"]


class CreateFlashcardRequest(BaseModel):
    course_id: uuid.UUID
    front_md: str = Field(..., min_length=1, max_length=2000)
    back_md: str = Field(..., min_length=1, max_length=4000)
    objective_id: Optional[uuid.UUID] = None
    source_block_id: Optional[uuid.UUID] = None


class FlashcardReviewRequest(BaseModel):
    rating: int = Field(..., ge=1, le=4)


class CreateScheduleSlotRequest(BaseModel):
    day_of_week: int = Field(..., ge=0, le=6)
    start_time: str = Field(..., pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    end_time: str = Field(..., pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    subject: str = Field(..., min_length=1, max_length=120)
    activity: str = Field(..., min_length=1, max_length=240)


class EvaluateActiveRecallRequest(BaseModel):
    mode: Literal["blurting", "feynman"]
    topic: str = Field(..., min_length=1, max_length=240)
    learner_response: str = Field(..., min_length=1, max_length=20000)
    course_id: Optional[uuid.UUID] = None
    resource_id: Optional[uuid.UUID] = None
    auto_create_flashcards: bool = False
    auto_log_errors: bool = False


class CreateExamPlanRequest(BaseModel):
    exam_date: date
    subjects: List[str] = Field(..., min_length=1, max_length=8)
    daily_minutes: int = Field(default=60, ge=25, le=300)
    replace_existing: bool = False


def _format_hhmm(value: Any) -> str:
    if hasattr(value, "strftime"):
        return value.strftime("%H:%M")
    return str(value)[:5]


def _resolve_org_scope(principal: AuthPrincipal) -> str:
    return principal.active_org_id or principal.user_id


def _safe_uuid_str(value: Any) -> Optional[str]:
    if not value:
        return None
    try:
        return str(uuid.UUID(str(value)))
    except ValueError:
        return None


def _parse_json_str_list(raw: Any) -> List[str]:
    if raw is None:
        return []
    if isinstance(raw, str):
        try:
            loaded = json.loads(raw)
            return [str(x) for x in loaded] if isinstance(loaded, list) else []
        except ValueError:
            return []
    if isinstance(raw, list):
        return [str(x) for x in raw]
    return []


def _build_source_excerpt(raw_text: Any) -> Optional[str]:
    if not raw_text:
        return None
    cleaned, _ = sanitize_untrusted_source_text(str(raw_text))
    collapsed = " ".join(cleaned.split())
    return collapsed[:280] if collapsed else None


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


def _serialize_schedule_slot(row: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(row["id"]),
        "day_of_week": int(row["day_of_week"]),
        "start_time": _format_hhmm(row["start_time"]),
        "end_time": _format_hhmm(row["end_time"]),
        "subject": row["subject"],
        "activity": row["activity"],
    }


def _serialize_active_recall_session(row: Dict[str, Any]) -> Dict[str, Any]:
    source_block_ids = _parse_json_str_list(row.get("source_block_ids"))
    return {
        "id": str(row["id"]),
        "course_id": str(row["course_id"]) if row.get("course_id") else None,
        "resource_id": str(row["resource_id"]) if row.get("resource_id") else None,
        "mode": row["mode"],
        "topic": row["topic"],
        "score_pct": int(row["score_pct"]),
        "clarity_score": int(row["clarity_score"]) if row.get("clarity_score") is not None else None,
        "grounded": bool(source_block_ids),
        "covered_points": _parse_json_str_list(row.get("covered_points_json")),
        "missed_points": _parse_json_str_list(row.get("missed_points_json")),
        "jargon_flags": _parse_json_str_list(row.get("jargon_flags_json")),
        "source_block_ids": source_block_ids,
        "feedback_md": row.get("feedback_md") or "",
        "created_flashcards_count": int(row.get("created_flashcards_count") or 0),
        "created_errors_count": int(row.get("created_errors_count") or 0),
        "created_at": row["created_at"].isoformat() if row.get("created_at") else None,
    }


def _upsert_error_row(
    cur: Any,
    *,
    org_id: str,
    user_id: str,
    course_id: str,
    objective_id: Optional[str],
    source_block_id: Optional[str],
    fingerprint: str,
    entry_status: str,
    error_summary: str,
) -> Dict[str, Any]:
    cur.execute(
        """
        INSERT INTO learner_error_entries (
            organization_id, user_id, course_id, objective_id,
            source_block_id, fingerprint, status, error_summary
        )
        VALUES (%s::uuid, %s::uuid, %s::uuid, %s::uuid, %s::uuid, %s, %s, %s)
        ON CONFLICT (user_id, course_id, fingerprint) DO UPDATE
        SET objective_id = COALESCE(EXCLUDED.objective_id, learner_error_entries.objective_id),
            source_block_id = COALESCE(EXCLUDED.source_block_id, learner_error_entries.source_block_id),
            status = EXCLUDED.status,
            error_summary = EXCLUDED.error_summary,
            updated_at = now()
        RETURNING id, course_id, objective_id, source_block_id, fingerprint, status, error_summary, updated_at
        """,
        (
            org_id,
            user_id,
            course_id,
            objective_id,
            source_block_id,
            fingerprint,
            entry_status,
            error_summary,
        ),
    )
    return cur.fetchone()


@router.get("/brain/brief")
def get_brain_brief(
    course_id: Optional[uuid.UUID] = Query(default=None),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Return RLS-scoped cognitive brief (read-only; never runs global maintenance)."""
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        return build_cognitive_orchestration_brief(
            conn,
            user_id=principal.user_id,
            course_id=str(course_id) if course_id else None,
        )


@router.get("/errors")
def list_learner_errors(
    course_id: Optional[uuid.UUID] = Query(default=None),
    status_filter: str = Query(default="open", alias="status", pattern="^(open|resolved|all)$"),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, List[Dict[str, Any]]]:
    """List learner error notebook entries enriched with source block context under RLS."""
    course_str = str(course_id) if course_id else None
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT learner_error_entries.id,
                       learner_error_entries.course_id,
                       learner_error_entries.objective_id,
                       learner_error_entries.source_block_id,
                       learner_error_entries.fingerprint,
                       learner_error_entries.status,
                       learner_error_entries.error_summary,
                       learner_error_entries.created_at,
                       learner_error_entries.updated_at,
                       sb.text_content AS source_text_content,
                       rp.page_number AS page_number,
                       lr.id AS resource_id,
                       lr.title AS resource_title
                FROM learner_error_entries
                LEFT JOIN source_blocks sb ON sb.id = learner_error_entries.source_block_id
                LEFT JOIN resource_pages rp ON rp.id = sb.resource_page_id
                LEFT JOIN resource_versions rv ON rv.id = sb.resource_version_id
                LEFT JOIN learning_resources lr ON lr.id = rv.resource_id
                WHERE learner_error_entries.user_id = %s::uuid
                  AND (%s::uuid IS NULL OR learner_error_entries.course_id = %s::uuid)
                  AND (%s = 'all' OR learner_error_entries.status = %s)
                ORDER BY learner_error_entries.updated_at DESC
                LIMIT 100
                """,
                (principal.user_id, course_str, course_str, status_filter, status_filter),
            )
            rows = cur.fetchall()

    return {
        "items": [
            {
                "id": str(r["id"]),
                "course_id": str(r["course_id"]),
                "objective_id": str(r["objective_id"]) if r.get("objective_id") else None,
                "source_block_id": str(r["source_block_id"]) if r.get("source_block_id") else None,
                "fingerprint": r["fingerprint"],
                "status": r["status"],
                "error_summary": r.get("error_summary"),
                "source_excerpt": _build_source_excerpt(r.get("source_text_content")),
                "page_number": int(r["page_number"]) if r.get("page_number") is not None else None,
                "resource_id": str(r["resource_id"]) if r.get("resource_id") else None,
                "resource_title": r.get("resource_title"),
                "created_at": r["created_at"].isoformat() if r.get("created_at") else None,
                "updated_at": r["updated_at"].isoformat() if r.get("updated_at") else None,
            }
            for r in rows
        ]
    }


@router.post("/errors", status_code=status.HTTP_201_CREATED)
def upsert_learner_error(
    body: CreateErrorEntryRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Record or deduplicate a learner error entry under RLS."""
    fingerprint = body.fingerprint or hashlib.sha256(
        f"{body.course_id}:{body.error_summary.strip().lower()}".encode("utf-8")
    ).hexdigest()[:48]
    org_id = _resolve_org_scope(principal)

    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id FROM courses WHERE id = %s::uuid",
                (str(body.course_id),),
            )
            if not cur.fetchone():
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Cours introuvable ou inaccessible.",
                )

            row = _upsert_error_row(
                cur,
                org_id=org_id,
                user_id=principal.user_id,
                course_id=str(body.course_id),
                objective_id=str(body.objective_id) if body.objective_id else None,
                source_block_id=str(body.source_block_id) if body.source_block_id else None,
                fingerprint=fingerprint,
                entry_status=body.status,
                error_summary=body.error_summary.strip(),
            )

    return {
        "id": str(row["id"]),
        "course_id": str(row["course_id"]),
        "objective_id": str(row["objective_id"]) if row.get("objective_id") else None,
        "source_block_id": str(row["source_block_id"]) if row.get("source_block_id") else None,
        "fingerprint": row["fingerprint"],
        "status": row["status"],
        "error_summary": row.get("error_summary"),
        "updated_at": row["updated_at"].isoformat() if row.get("updated_at") else None,
    }


@router.post("/flashcards/{flashcard_id}/review")
def review_fsrs_flashcard(
    flashcard_id: uuid.UUID,
    body: FlashcardReviewRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Apply a deterministic FSRS-6 review step to a learner flashcard under RLS."""
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, stability, difficulty, reps, lapses
                FROM fsrs_flashcards
                WHERE id = %s::uuid AND user_id = %s::uuid
                """,
                (str(flashcard_id), principal.user_id),
            )
            card = cur.fetchone()
            if not card:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Carte mémoire introuvable ou inaccessible.",
                )

            updated = compute_fsrs6_review(
                stability=float(card["stability"]),
                difficulty=float(card["difficulty"]),
                reps=int(card["reps"]),
                lapses=int(card["lapses"]),
                rating=body.rating,
            )

            cur.execute(
                """
                UPDATE fsrs_flashcards
                SET stability = %s,
                    difficulty = %s,
                    reps = %s,
                    lapses = %s,
                    due_at = %s,
                    updated_at = now()
                WHERE id = %s::uuid AND user_id = %s::uuid
                RETURNING id, stability, difficulty, reps, lapses, due_at
                """,
                (
                    updated["stability"],
                    updated["difficulty"],
                    updated["reps"],
                    updated["lapses"],
                    updated["due_at"],
                    str(flashcard_id),
                    principal.user_id,
                ),
            )
            saved = cur.fetchone()

    return {
        "id": str(saved["id"]),
        "stability": float(saved["stability"]),
        "difficulty": float(saved["difficulty"]),
        "reps": int(saved["reps"]),
        "lapses": int(saved["lapses"]),
        "interval_days": updated["interval_days"],
        "due_at": saved["due_at"].isoformat(),
    }


@router.patch("/errors/{error_id}")
def update_learner_error_status(
    error_id: uuid.UUID,
    body: UpdateErrorStatusRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Update open/resolved status on a learner error notebook entry under RLS."""
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE learner_error_entries
                SET status = %s, updated_at = now()
                WHERE id = %s::uuid AND user_id = %s::uuid
                RETURNING id, course_id, objective_id, source_block_id, fingerprint, status, error_summary, updated_at
                """,
                (body.status, str(error_id), principal.user_id),
            )
            row = cur.fetchone()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Entrée d'erreur introuvable ou inaccessible.",
        )
    return {
        "id": str(row["id"]),
        "course_id": str(row["course_id"]),
        "objective_id": str(row["objective_id"]) if row.get("objective_id") else None,
        "source_block_id": str(row["source_block_id"]) if row.get("source_block_id") else None,
        "fingerprint": row["fingerprint"],
        "status": row["status"],
        "error_summary": row.get("error_summary"),
        "updated_at": row["updated_at"].isoformat() if row.get("updated_at") else None,
    }


@router.get("/flashcards")
def list_fsrs_flashcards(
    course_id: Optional[uuid.UUID] = Query(default=None),
    due_only: bool = Query(default=False),
    goldlist_distill: bool = Query(default=False),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, List[Dict[str, Any]]]:
    """List learner FSRS-6 flashcards scoped by RLS (with optional Goldlist distillation filter)."""
    course_str = str(course_id) if course_id else None
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, course_id, objective_id, source_block_id,
                       front_md, back_md, stability, difficulty, reps, lapses, due_at
                FROM fsrs_flashcards
                WHERE user_id = %s::uuid
                  AND (%s::uuid IS NULL OR course_id = %s::uuid)
                  AND (%s = false OR due_at <= now())
                  AND (%s = false OR lapses >= 2 OR difficulty >= 7.0)
                ORDER BY due_at ASC, created_at ASC
                LIMIT 100
                """,
                (principal.user_id, course_str, course_str, due_only, goldlist_distill),
            )
            rows = cur.fetchall()

    return {"items": [_serialize_flashcard(r) for r in rows]}


@router.post("/flashcards", status_code=status.HTTP_201_CREATED)
def create_fsrs_flashcard(
    body: CreateFlashcardRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Create a persisted FSRS-6 flashcard linked to an accessible course under RLS."""
    org_id = _resolve_org_scope(principal)
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM courses WHERE id = %s::uuid", (str(body.course_id),))
            if not cur.fetchone():
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Cours introuvable ou inaccessible.",
                )
            cur.execute(
                """
                INSERT INTO fsrs_flashcards (
                    organization_id, user_id, course_id, objective_id, source_block_id,
                    front_md, back_md
                )
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s::uuid, %s::uuid, %s, %s)
                RETURNING id, course_id, objective_id, source_block_id,
                          front_md, back_md, stability, difficulty, reps, lapses, due_at
                """,
                (
                    org_id,
                    principal.user_id,
                    str(body.course_id),
                    str(body.objective_id) if body.objective_id else None,
                    str(body.source_block_id) if body.source_block_id else None,
                    body.front_md.strip(),
                    body.back_md.strip(),
                ),
            )
            r = cur.fetchone()

    return _serialize_flashcard(r)


@router.delete("/flashcards/{flashcard_id}")
def delete_fsrs_flashcard(
    flashcard_id: uuid.UUID,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Delete an owned FSRS-6 flashcard under RLS."""
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM fsrs_flashcards WHERE id = %s::uuid AND user_id = %s::uuid RETURNING id",
                (str(flashcard_id), principal.user_id),
            )
            row = cur.fetchone()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Carte mémoire introuvable ou inaccessible.",
        )
    return {"deleted": True, "id": str(row["id"])}


@router.get("/schedule/slots")
def list_schedule_slots(
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, List[Dict[str, Any]]]:
    """List learner weekly study schedule slots scoped by RLS."""
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, day_of_week, start_time, end_time, subject, activity
                FROM study_schedule_slots
                WHERE user_id = %s::uuid
                ORDER BY day_of_week ASC, start_time ASC
                LIMIT 200
                """,
                (principal.user_id,),
            )
            rows = cur.fetchall()

    return {"items": [_serialize_schedule_slot(r) for r in rows]}


@router.post("/schedule/slots", status_code=status.HTTP_201_CREATED)
def create_schedule_slot(
    body: CreateScheduleSlotRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Create a weekly study schedule slot under RLS."""
    if body.end_time <= body.start_time:
        raise HTTPException(
            status_code=422,
            detail="L'heure de fin doit être strictement postérieure à l'heure de début.",
        )
    org_id = _resolve_org_scope(principal)
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO study_schedule_slots (
                    organization_id, user_id, day_of_week, start_time, end_time, subject, activity
                )
                VALUES (%s::uuid, %s::uuid, %s, %s::time, %s::time, %s, %s)
                RETURNING id, day_of_week, start_time, end_time, subject, activity
                """,
                (
                    org_id,
                    principal.user_id,
                    body.day_of_week,
                    body.start_time,
                    body.end_time,
                    body.subject.strip(),
                    body.activity.strip(),
                ),
            )
            r = cur.fetchone()

    return _serialize_schedule_slot(r)


@router.delete("/schedule/slots/{slot_id}")
def delete_schedule_slot(
    slot_id: uuid.UUID,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Delete an owned weekly study schedule slot under RLS."""
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM study_schedule_slots WHERE id = %s::uuid AND user_id = %s::uuid RETURNING id",
                (str(slot_id), principal.user_id),
            )
            row = cur.fetchone()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Créneau d'étude introuvable ou inaccessible.",
        )
    return {"deleted": True, "id": str(row["id"])}


@router.post("/schedule/exam-plan", status_code=status.HTTP_201_CREATED)
def create_exam_reverse_plan(
    body: CreateExamPlanRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Generate and persist an interleaved weekly reverse study plan under RLS."""
    try:
        plan = build_exam_reverse_plan(
            exam_date=body.exam_date,
            subjects=body.subjects,
            daily_minutes=body.daily_minutes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    org_id = _resolve_org_scope(principal)
    created_items: List[Dict[str, Any]] = []
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            if body.replace_existing:
                cur.execute(
                    "DELETE FROM study_schedule_slots WHERE user_id = %s::uuid",
                    (principal.user_id,),
                )
            for slot in plan["slots"]:
                cur.execute(
                    """
                    INSERT INTO study_schedule_slots (
                        organization_id, user_id, day_of_week, start_time, end_time, subject, activity
                    )
                    VALUES (%s::uuid, %s::uuid, %s, %s::time, %s::time, %s, %s)
                    RETURNING id, day_of_week, start_time, end_time, subject, activity
                    """,
                    (
                        org_id,
                        principal.user_id,
                        slot["day_of_week"],
                        slot["start_time"],
                        slot["end_time"],
                        slot["subject"],
                        slot["activity"],
                    ),
                )
                created_items.append(_serialize_schedule_slot(cur.fetchone()))

    return {
        "days_remaining": plan["days_remaining"],
        "created_count": len(created_items),
        "items": created_items,
    }


@router.post("/active-recall/evaluate", status_code=status.HTTP_201_CREATED)
def evaluate_active_recall_session(
    body: EvaluateActiveRecallRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Evaluate a Blurting or Feynman active recall attempt and persist session under RLS."""
    topic_clean = " ".join(body.topic.split())[:240]
    response_clean = body.learner_response.strip()
    if not topic_clean or not response_clean:
        raise HTTPException(
            status_code=422,
            detail="Le thème (topic) et la réponse (learner_response) ne peuvent pas être vides.",
        )

    course_str = str(body.course_id) if body.course_id else None
    resource_str = str(body.resource_id) if body.resource_id else None
    org_id = _resolve_org_scope(principal)

    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        try:
            check_minor_ai_access(conn, principal.user_id)
        except MinorConsentBlockedError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        if detect_distress(response_clean) or detect_distress(topic_clean):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=DISTRESS_SAFE_RESPONSE,
            )

        with conn.cursor() as cur:
            if course_str:
                cur.execute("SELECT id FROM courses WHERE id = %s::uuid", (course_str,))
                if not cur.fetchone():
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Cours introuvable ou inaccessible.",
                    )
            if resource_str:
                cur.execute("SELECT id FROM learning_resources WHERE id = %s::uuid", (resource_str,))
                if not cur.fetchone():
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Ressource introuvable ou inaccessible.",
                    )

        candidates = retrieve_evidence(
            conn,
            query=topic_clean,
            course_id=course_str,
            resource_ids=[resource_str] if resource_str else None,
            top_k=6,
        )
        eval_res = evaluate_active_recall(
            mode=body.mode,
            topic=topic_clean,
            learner_response=response_clean,
            candidates=candidates,
        )

        created_flashcards: List[Dict[str, Any]] = []
        created_errors: List[Dict[str, Any]] = []

        with conn.cursor() as cur:
            if course_str and body.auto_create_flashcards:
                for card in eval_res["suggested_flashcards"]:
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
                            course_str,
                            _safe_uuid_str(card.get("source_block_id")),
                            card["front_md"],
                            card["back_md"],
                        ),
                    )
                    created_flashcards.append(_serialize_flashcard(cur.fetchone()))

            if course_str and body.auto_log_errors:
                for err in eval_res["suggested_errors"]:
                    summary = str(err["error_summary"]).strip()
                    fp = hashlib.sha256(
                        f"{course_str}:{summary.lower()}".encode("utf-8")
                    ).hexdigest()[:48]
                    saved_err = _upsert_error_row(
                        cur,
                        org_id=org_id,
                        user_id=principal.user_id,
                        course_id=course_str,
                        objective_id=None,
                        source_block_id=_safe_uuid_str(err.get("source_block_id")),
                        fingerprint=fp,
                        entry_status="open",
                        error_summary=summary,
                    )
                    created_errors.append(
                        {
                            "id": str(saved_err["id"]),
                            "course_id": str(saved_err["course_id"]),
                            "source_block_id": str(saved_err["source_block_id"]) if saved_err.get("source_block_id") else None,
                            "fingerprint": saved_err["fingerprint"],
                            "status": saved_err["status"],
                            "error_summary": saved_err.get("error_summary"),
                            "updated_at": saved_err["updated_at"].isoformat() if saved_err.get("updated_at") else None,
                        }
                    )

            cur.execute(
                """
                INSERT INTO active_recall_sessions (
                    organization_id, user_id, course_id, resource_id,
                    mode, topic, learner_response_md, score_pct, clarity_score,
                    covered_points_json, missed_points_json, jargon_flags_json,
                    source_block_ids, feedback_md,
                    created_flashcards_count, created_errors_count
                )
                VALUES (
                    %s::uuid, %s::uuid, %s::uuid, %s::uuid,
                    %s, %s, %s, %s, %s,
                    %s::jsonb, %s::jsonb, %s::jsonb,
                    %s::jsonb, %s,
                    %s, %s
                )
                RETURNING id, mode, topic, score_pct, clarity_score,
                          covered_points_json, missed_points_json, jargon_flags_json,
                          source_block_ids, feedback_md, created_at
                """,
                (
                    org_id,
                    principal.user_id,
                    course_str,
                    resource_str,
                    eval_res["mode"],
                    eval_res["topic"],
                    response_clean,
                    eval_res["score_pct"],
                    eval_res["clarity_score"],
                    json.dumps(eval_res["covered_points"], ensure_ascii=False),
                    json.dumps(eval_res["missed_points"], ensure_ascii=False),
                    json.dumps(eval_res["jargon_flags"], ensure_ascii=False),
                    json.dumps(eval_res["source_block_ids"]),
                    eval_res["feedback_md"],
                    len(created_flashcards),
                    len(created_errors),
                ),
            )
            saved = cur.fetchone()

    return {
        "id": str(saved["id"]),
        "mode": saved["mode"],
        "topic": saved["topic"],
        "evaluation_method": eval_res.get("evaluation_method", "lexical_heuristic_indicative"),
        "score_pct": int(saved["score_pct"]),
        "clarity_score": int(saved["clarity_score"]) if saved.get("clarity_score") is not None else None,
        "grounded": bool(eval_res["grounded"]),
        "covered_points": eval_res["covered_points"],
        "missed_points": eval_res["missed_points"],
        "jargon_flags": eval_res["jargon_flags"],
        "feedback_md": saved["feedback_md"],
        "created_flashcards": created_flashcards,
        "created_errors": created_errors,
        "created_at": saved["created_at"].isoformat(),
    }


@router.get("/active-recall/sessions")
def list_active_recall_sessions(
    course_id: Optional[uuid.UUID] = Query(default=None),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, List[Dict[str, Any]]]:
    """List the 20 latest active recall sessions for the current learner under RLS."""
    course_str = str(course_id) if course_id else None
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, course_id, resource_id, mode, topic, score_pct, clarity_score,
                       covered_points_json, missed_points_json, jargon_flags_json,
                       source_block_ids, feedback_md,
                       created_flashcards_count, created_errors_count, created_at
                FROM active_recall_sessions
                WHERE user_id = %s::uuid
                  AND (%s::uuid IS NULL OR course_id = %s::uuid)
                ORDER BY created_at DESC
                LIMIT 20
                """,
                (principal.user_id, course_str, course_str),
            )
            rows = cur.fetchall()

    return {"items": [_serialize_active_recall_session(r) for r in rows]}
