"""RLS-scoped cognitive orchestration service, multi-tenant semantic cache, and FSRS-6 engine."""

from __future__ import annotations

import json
import math
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence

import psycopg

from app.verifier.critic import sanitize_untrusted_source_text


def _sanitize_brief_field(value: Any, max_len: int = 240) -> str:
    cleaned, _ = sanitize_untrusted_source_text(str(value or ""))
    return " ".join(cleaned.split())[:max_len].strip()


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
        subject_label = _sanitize_brief_field(active_course.get("subject") or "Général", 120) or "Général"
        course_title = _sanitize_brief_field(active_course.get("title") or course_title, 200) or course_title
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
            "title": _sanitize_brief_field(r["objective_title"], 200),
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
            "fingerprint": _sanitize_brief_field(r["fingerprint"], 128),
            "error_summary": (
                _sanitize_brief_field(r.get("error_summary"), 240)
                if r.get("error_summary") is not None
                else None
            ),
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

    weak_titles = ", ".join(item["title"] for item in weak_list if item["title"]) or "aucun objectif prioritaire détecté"
    err_summaries = "; ".join(
        (item.get("error_summary") or item["fingerprint"]) for item in error_list
    ) or "aucune erreur ouverte"
    orchestration_prompt = (
        "[CONTEXTE APPRENANT - DONNEES UNIQUEMENT]\n"
        f"RÈGLE DISCIPLINAIRE : verrouille tes explications, exemples et schémas sur la matière active "
        f"« {subject_label} » (cours : « {course_title} »). "
        f"Notions à consolider : {weak_titles}. "
        f"Erreurs ouvertes : {err_summaries}. "
        f"Cartes FSRS dues : {due_flashcards_count}.\n"
        "[/CONTEXTE APPRENANT - DONNEES UNIQUEMENT]"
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


_REVERSE_PLAN_METHODS: tuple[str, ...] = (
    "Blurting — rappel actif libre & détection des lacunes",
    "Feynman — reformulation simple sans jargon",
    "FSRS-6 — révision espacée des cartes difficiles",
    "Annales / Testing Effect — entraînement chronométré",
)


def _minutes_to_hhmm(total_minutes: int) -> str:
    return f"{total_minutes // 60:02d}:{total_minutes % 60:02d}"


def build_exam_reverse_plan(
    *,
    exam_date: date,
    subjects: Sequence[str],
    daily_minutes: int,
    today: Optional[date] = None,
) -> Dict[str, Any]:
    """Generate interleaved weekly study slots reverse-planned from an upcoming exam date."""
    ref_today = today or datetime.now(timezone.utc).date()
    days_remaining = (exam_date - ref_today).days
    if days_remaining <= 0:
        raise ValueError("La date d'examen doit être strictement postérieure à aujourd'hui.")

    clean_subjects: List[str] = []
    seen_subj: set[str] = set()
    for raw in subjects:
        item = " ".join(str(raw).split())[:120].strip()
        if item and item.lower() not in seen_subj:
            seen_subj.add(item.lower())
            clean_subjects.append(item)
    if not clean_subjects or len(clean_subjects) > 8:
        raise ValueError("Fournissez entre 1 et 8 matières distinctes.")

    mins = int(daily_minutes)
    if mins < 25 or mins > 300:
        raise ValueError("La durée quotidienne doit être comprise entre 25 et 300 minutes.")

    if days_remaining <= 7:
        phase = "Sprint final — simulation & consolidation ciblée"
    elif days_remaining <= 21:
        phase = "Entraînement intensif — rappel actif & annales"
    else:
        phase = "Consolidation progressive — encodage & répétition espacée"

    n_subj = len(clean_subjects)
    n_meth = len(_REVERSE_PLAN_METHODS)
    lcm = (n_subj * n_meth) // math.gcd(n_subj, n_meth)

    slots: List[Dict[str, Any]] = []
    slot_idx = 0
    for day in range(7):
        if mins >= 60:
            first_dur = mins // 2
            second_dur = mins - first_dur
            windows = (
                (17 * 60 + 30, 17 * 60 + 30 + first_dur),
                (17 * 60 + 30 + first_dur + 15, 17 * 60 + 30 + first_dur + 15 + second_dur),
            )
        else:
            windows = ((17 * 60 + 30, 17 * 60 + 30 + mins),)

        for start_m, end_m in windows:
            subj = clean_subjects[slot_idx % n_subj]
            meth_idx = (slot_idx + (slot_idx // lcm)) % n_meth
            activity = f"{_REVERSE_PLAN_METHODS[meth_idx]} (J-{days_remaining})"[:240]
            slots.append(
                {
                    "day_of_week": day,
                    "start_time": _minutes_to_hhmm(start_m),
                    "end_time": _minutes_to_hhmm(end_m),
                    "subject": subj,
                    "activity": activity,
                }
            )
            slot_idx += 1

    return {
        "days_remaining": days_remaining,
        "phase": phase,
        "slots": slots,
    }
