"""FastAPI routes for Cognitive Brain brief, Error Notebook, and FSRS-6 reviews (Lot B1)."""

from __future__ import annotations

import hashlib
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.brain.service import build_cognitive_orchestration_brief, compute_fsrs6_review
from app.core.db import db_transaction
from app.identity.deps import AuthPrincipal, require_active_user

router = APIRouter(tags=["Cerveau Cognitif, Erreurs & FSRS"])


class CreateErrorEntryRequest(BaseModel):
    course_id: uuid.UUID
    objective_id: Optional[uuid.UUID] = None
    source_block_id: Optional[uuid.UUID] = None
    fingerprint: Optional[str] = Field(default=None, min_length=1, max_length=128)
    error_summary: str = Field(..., min_length=1, max_length=2000)
    status: str = Field(default="open", pattern="^(open|resolved)$")


class FlashcardReviewRequest(BaseModel):
    rating: int = Field(..., ge=1, le=4)


def _resolve_org_scope(principal: AuthPrincipal) -> str:
    return principal.active_org_id or principal.user_id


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
    """List learner error notebook entries scoped by RLS."""
    course_str = str(course_id) if course_id else None
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, course_id, objective_id, source_block_id, fingerprint,
                       status, error_summary, created_at, updated_at
                FROM learner_error_entries
                WHERE user_id = %s::uuid
                  AND (%s::uuid IS NULL OR course_id = %s::uuid)
                  AND (%s = 'all' OR status = %s)
                ORDER BY updated_at DESC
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
                    principal.user_id,
                    str(body.course_id),
                    str(body.objective_id) if body.objective_id else None,
                    str(body.source_block_id) if body.source_block_id else None,
                    fingerprint,
                    body.status,
                    body.error_summary.strip(),
                ),
            )
            row = cur.fetchone()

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
