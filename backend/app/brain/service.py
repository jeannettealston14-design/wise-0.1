"""RLS-scoped cognitive orchestration service, multi-tenant semantic cache, and FSRS-6 engine."""

from __future__ import annotations

import json
import math
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import psycopg


def build_cognitive_orchestration_brief(
    conn: psycopg.Connection,
    *,
    user_id: str,
    course_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Build a read-only RLS-scoped cognitive brief for the active learner and course."""
    with conn.cursor() as cur:
        if course_id:
            cur.execute(
                """
                SELECT id, organization_id, title, subject, education_level, language_code
                FROM courses
                WHERE id = %s::uuid
                """,
                (course_id,),
            )
            active_course = cur.fetchone()
        else:
            cur.execute(
                """
                SELECT id, organization_id, title, subject, education_level, language_code
                FROM courses
                ORDER BY updated_at DESC, created_at DESC
                LIMIT 1
                """
            )
            active_course = cur.fetchone()

        effective_course_id = str(active_course["id"]) if active_course else course_id

        cur.execute(
            """
            SELECT lo.id AS objective_id,
                   lo.title AS objective_title,
                   lo.course_id,
                   COALESCE(lm.mastery_score, 0.0) AS mastery_score,
                   COALESCE(lm.evidence_count, 0) AS evidence_count
            FROM learning_objectives lo
            LEFT JOIN learner_mastery lm
              ON lm.objective_id = lo.id AND lm.user_id = %s::uuid
            WHERE (%s::uuid IS NULL OR lo.course_id = %s::uuid)
            ORDER BY COALESCE(lm.mastery_score, 0.0) ASC, lo.sort_order ASC
            LIMIT 3
            """,
            (user_id, effective_course_id, effective_course_id),
        )
        weak_rows = cur.fetchall()

        cur.execute(
            """
            SELECT id, course_id, objective_id, source_block_id, fingerprint, error_summary, updated_at
            FROM learner_error_entries
            WHERE user_id = %s::uuid
              AND status = 'open'
              AND (%s::uuid IS NULL OR course_id = %s::uuid)
            ORDER BY updated_at DESC
            LIMIT 3
            """,
            (user_id, effective_course_id, effective_course_id),
        )
        open_errors = cur.fetchall()

        cur.execute(
            """
            SELECT COUNT(*) AS due_count
            FROM fsrs_flashcards
            WHERE user_id = %s::uuid
              AND due_at <= now()
              AND (%s::uuid IS NULL OR course_id = %s::uuid)
            """,
            (user_id, effective_course_id, effective_course_id),
        )
        due_row = cur.fetchone()
        due_flashcards_count = int(due_row["due_count"]) if due_row else 0

        cur.execute(
            """
            SELECT id, course_id, exam_mode, status, deadline_at, indicative_score, needs_human_review
            FROM exam_compositions
            WHERE user_id = %s::uuid
              AND status IN ('in_progress', 'submitted')
              AND (%s::uuid IS NULL OR course_id = %s::uuid)
            ORDER BY COALESCE(deadline_at, started_at) ASC
            LIMIT 3
            """,
            (user_id, effective_course_id, effective_course_id),
        )
        active_exams = cur.fetchall()

    course_payload: Optional[Dict[str, Any]] = None
    subject_label = "Général"
    course_title = "Aucun cours sélectionné"
    if active_course:
        subject_label = str(active_course.get("subject") or "Général")
        course_title = str(active_course.get("title") or course_title)
        course_payload = {
            "id": str(active_course["id"]),
            "organization_id": str(active_course["organization_id"]) if active_course.get("organization_id") else None,
            "title": course_title,
            "subject": subject_label,
            "education_level": active_course.get("education_level"),
            "language_code": active_course.get("language_code") or "fr",
        }

    weak_list: List[Dict[str, Any]] = [
        {
            "objective_id": str(r["objective_id"]),
            "course_id": str(r["course_id"]),
            "title": r["objective_title"],
            "mastery_score": float(r["mastery_score"]),
            "evidence_count": int(r["evidence_count"]),
        }
        for r in weak_rows
    ]
    error_list: List[Dict[str, Any]] = [
        {
            "id": str(r["id"]),
            "course_id": str(r["course_id"]),
            "objective_id": str(r["objective_id"]) if r.get("objective_id") else None,
            "source_block_id": str(r["source_block_id"]) if r.get("source_block_id") else None,
            "fingerprint": r["fingerprint"],
            "error_summary": r.get("error_summary"),
            "updated_at": r["updated_at"].isoformat() if r.get("updated_at") else None,
        }
        for r in open_errors
    ]
    exam_list: List[Dict[str, Any]] = [
        {
            "id": str(r["id"]),
            "course_id": str(r["course_id"]) if r.get("course_id") else None,
            "exam_mode": r["exam_mode"],
            "status": r["status"],
            "deadline_at": r["deadline_at"].isoformat() if r.get("deadline_at") else None,
            "indicative_score": float(r["indicative_score"]) if r.get("indicative_score") is not None else None,
            "needs_human_review": bool(r["needs_human_review"]),
        }
        for r in active_exams
    ]

    weak_titles = ", ".join(item["title"] for item in weak_list) or "aucun objectif prioritaire détecté"
    err_summaries = "; ".join(
        (item.get("error_summary") or item["fingerprint"]) for item in error_list
    ) or "aucune erreur ouverte"
    orchestration_prompt = (
        f"RÈGLE DISCIPLINAIRE : verrouille tes explications, exemples et schémas sur la matière active "
        f"« {subject_label} » (cours : « {course_title} »). "
        f"Notions à consolider : {weak_titles}. "
        f"Erreurs ouvertes : {err_summaries}. "
        f"Cartes FSRS dues : {due_flashcards_count}."
    )

    return {
        "active_course": course_payload,
        "weak_objectives": weak_list,
        "open_errors": error_list,
        "due_flashcards_count": due_flashcards_count,
        "active_exams": exam_list,
        "orchestration_prompt": orchestration_prompt,
    }


def get_semantic_cache_entry(
    conn: psycopg.Connection,
    *,
    organization_id: str,
    cache_key: str,
    course_id: str,
    resource_version_id: str,
    prompt_version: str,
) -> Optional[Dict[str, Any]]:
    """Fetch a tenant-, course-, and resource-version-scoped semantic cache payload."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT payload_json
            FROM semantic_cache
            WHERE organization_id = %s::uuid
              AND cache_key = %s
              AND course_id = %s::uuid
              AND resource_version_id = %s::uuid
              AND prompt_version = %s
              AND expires_at > now()
            """,
            (organization_id, cache_key, course_id, resource_version_id, prompt_version),
        )
        row = cur.fetchone()
    if not row:
        return None
    payload = row["payload_json"]
    if isinstance(payload, str):
        return json.loads(payload)
    return dict(payload)


def set_semantic_cache_entry(
    conn: psycopg.Connection,
    *,
    organization_id: str,
    cache_key: str,
    course_id: str,
    resource_version_id: str,
    prompt_version: str,
    payload: Dict[str, Any],
    ttl_seconds: int = 3600,
) -> None:
    """Store a tenant-, course-, and resource-version-scoped semantic cache payload."""
    ttl = max(30, int(ttl_seconds))
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=ttl)
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO semantic_cache (
                organization_id, cache_key, course_id, resource_version_id,
                prompt_version, payload_json, expires_at
            )
            VALUES (%s::uuid, %s, %s::uuid, %s::uuid, %s, %s::jsonb, %s)
            ON CONFLICT (organization_id, cache_key) DO UPDATE
            SET course_id = EXCLUDED.course_id,
                resource_version_id = EXCLUDED.resource_version_id,
                prompt_version = EXCLUDED.prompt_version,
                payload_json = EXCLUDED.payload_json,
                expires_at = EXCLUDED.expires_at
            """,
            (
                organization_id,
                cache_key,
                course_id,
                resource_version_id,
                prompt_version,
                json.dumps(payload),
                expires_at,
            ),
        )


def compute_fsrs6_review(
    *,
    stability: float,
    difficulty: float,
    reps: int,
    lapses: int,
    rating: int,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Deterministic FSRS-6 state transition for ratings 1 (Again) .. 4 (Easy)."""
    if rating not in (1, 2, 3, 4):
        raise ValueError("FSRS rating must be between 1 and 4.")

    ref_now = now or datetime.now(timezone.utc)
    s = max(0.1, float(stability))
    d = min(10.0, max(1.0, float(difficulty)))
    new_reps = max(0, int(reps)) + 1
    new_lapses = max(0, int(lapses))

    # Difficulty update clamped in [1.0, 10.0]
    d = min(10.0, max(1.0, d - 0.65 * (rating - 3)))

    if rating == 1:
        new_lapses += 1
        new_stability = max(0.5, round(s * 0.45, 4))
        interval_days = 0.25  # 6 hours re-queue
    else:
        gain = {2: 1.25, 3: 2.1, 4: 2.9}[rating]
        difficulty_factor = max(0.35, 1.3 - (d - 5.0) * 0.08)
        new_stability = min(3650.0, round(max(1.0, s * gain * difficulty_factor), 4))
        interval_days = max(1.0, round(new_stability * (0.9 * (math.pow(0.9, -1.0 / 9.0) - 1.0) + 0.9), 2))
        if rating == 2:
            interval_days = max(1.0, round(new_stability * 0.75, 2))
        elif rating == 4:
            interval_days = max(2.0, round(new_stability * 1.3, 2))
        else:
            interval_days = max(1.0, round(new_stability, 2))

    due_at = ref_now + timedelta(days=interval_days)
    return {
        "stability": float(new_stability),
        "difficulty": float(round(d, 4)),
        "reps": new_reps,
        "lapses": new_lapses,
        "interval_days": interval_days,
        "due_at": due_at,
    }
