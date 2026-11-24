"""Assessments, diagnostics, anti-cheat attempts, deterministic grading, and Mastery triggers (F-013..F-015)."""

from __future__ import annotations

import json
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.assessment.engine import generate_grounded_items_from_blocks, grade_answer
from app.core.db import db_transaction
from app.identity.deps import AuthPrincipal, get_current_user, require_verified_user
from app.mastery.engine import (
    ASSISTANCE_FACTORS,
    DIFFICULTY_WEIGHTS,
    SOURCE_WEIGHTS,
    EvidencePoint,
    compute_mastery,
)

router = APIRouter(tags=["Évaluations & Quiz"])


class GenerateAssessmentRequest(BaseModel):
    course_id: str
    source_resource_id: str
    objective_id: Optional[str] = None
    title: str = Field(min_length=2, max_length=240)
    description: Optional[str] = None
    assessment_kind: str = Field(default="quiz", pattern="^(quiz|homework|exam|flashcards|diagnostic)$")
    difficulty: str = Field(default="standard", pattern="^(easy|standard|advanced)$")
    question_count: int = Field(default=4, ge=1, le=20)
    auto_publish: bool = False


class SaveAnswerRequest(BaseModel):
    item_id: str
    answer_payload: Dict[str, Any]


def _recalculate_mastery_for_objective(conn, user_id: str, objective_id: str) -> dict:
    """Recompute learner_mastery strictly from append-only mastery_evidence inside an app_worker tx."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT mastery_state FROM learner_mastery WHERE user_id = %s::uuid AND objective_id = %s::uuid",
            (user_id, objective_id),
        )
        prev = cur.fetchone()
        prev_state = prev["mastery_state"] if prev else None

        cur.execute(
            """
            SELECT me.question_fingerprint, me.score_ratio, me.difficulty_weight,
                   me.assistance_factor, me.source_weight, me.occurred_at,
                   me.tutor_session_id, aa.attempt_id
            FROM mastery_evidence me
            LEFT JOIN assessment_answers aa ON aa.id = me.assessment_answer_id
            WHERE me.user_id = %s::uuid AND me.objective_id = %s::uuid
            ORDER BY me.occurred_at ASC
            """,
            (user_id, objective_id),
        )
        rows = cur.fetchall()
        points = [
            EvidencePoint(
                question_fingerprint=str(r["question_fingerprint"]),
                score_ratio=float(r["score_ratio"]),
                difficulty_weight=float(r["difficulty_weight"]),
                assistance_factor=float(r["assistance_factor"]),
                source_weight=float(r["source_weight"]),
                occurred_at=r["occurred_at"],
                session_key=(
                    str(r["attempt_id"])
                    if r["attempt_id"]
                    else (str(r["tutor_session_id"]) if r["tutor_session_id"] else r["occurred_at"].date().isoformat())
                ),
            )
            for r in rows
        ]
        comp = compute_mastery(points, previous_state=prev_state)
        cur.execute(
            """
            INSERT INTO learner_mastery (
                user_id, objective_id, mastery_score, confidence_score,
                evidence_count, effective_evidence_weight, mastery_state,
                algorithm_version, last_assessed_at, last_calculated_at,
                next_review_at, review_interval_days, review_stage, updated_at
            )
            VALUES (
                %s::uuid, %s::uuid, %s, %s,
                %s, %s, %s,
                %s, now(), now(),
                %s, %s, %s, now()
            )
            ON CONFLICT (user_id, objective_id) DO UPDATE SET
                mastery_score = EXCLUDED.mastery_score,
                confidence_score = EXCLUDED.confidence_score,
                evidence_count = EXCLUDED.evidence_count,
                effective_evidence_weight = EXCLUDED.effective_evidence_weight,
                mastery_state = EXCLUDED.mastery_state,
                algorithm_version = EXCLUDED.algorithm_version,
                last_assessed_at = EXCLUDED.last_assessed_at,
                last_calculated_at = EXCLUDED.last_calculated_at,
                next_review_at = EXCLUDED.next_review_at,
                review_interval_days = EXCLUDED.review_interval_days,
                review_stage = EXCLUDED.review_stage,
                updated_at = now()
            """,
            (
                user_id,
                objective_id,
                comp.mastery_score,
                comp.confidence_score,
                comp.evidence_count,
                comp.effective_evidence_weight,
                comp.mastery_state,
                comp.algorithm_version,
                comp.next_review_at,
                comp.review_interval_days,
                comp.review_stage,
            ),
        )
    return {
        "objective_id": objective_id,
        "mastery_score": comp.mastery_score,
        "confidence_score": comp.confidence_score,
        "mastery_state": comp.mastery_state,
        "algorithm_version": comp.algorithm_version,
        "next_review_at": comp.next_review_at,
    }


@router.post("/assessments/generate", status_code=status.HTTP_201_CREATED)
def generate_assessment(
    payload: GenerateAssessmentRequest,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    """Generate a grounded quiz/diagnostic tied strictly to SourceBlocks (F-013 & D-22)."""
    # 1. Verify caller has read access to course & resource under app_runtime RLS
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, owner_user_id FROM courses WHERE id = %s::uuid", (payload.course_id,))
            course = cur.fetchone()
            if not course:
                raise HTTPException(status_code=404, detail="Cours introuvable ou non autorisé.")

            cur.execute(
                "SELECT id, current_version_id FROM learning_resources WHERE id = %s::uuid",
                (payload.source_resource_id,),
            )
            res = cur.fetchone()
            if not res or not res["current_version_id"]:
                raise HTTPException(status_code=404, detail="Ressource introuvable ou non indexée.")
            ver_id = str(res["current_version_id"])

            objective_id = payload.objective_id
            if not objective_id:
                cur.execute(
                    "SELECT id FROM learning_objectives WHERE course_id = %s::uuid ORDER BY sort_order ASC LIMIT 1",
                    (payload.course_id,),
                )
                obj_row = cur.fetchone()
                if obj_row:
                    objective_id = str(obj_row["id"])

            cur.execute(
                """
                SELECT sb.id, sb.resource_version_id, sb.text_content, sb.extraction_confidence, rp.page_number
                FROM source_blocks sb
                LEFT JOIN resource_pages rp ON rp.id = sb.resource_page_id
                WHERE sb.resource_version_id = %s::uuid
                  AND sb.extraction_confidence >= 0.70
                ORDER BY sb.ordinal ASC
                LIMIT 30
                """,
                (ver_id,),
            )
            blocks = cur.fetchall()

    try:
        gen_items = generate_grounded_items_from_blocks(
            blocks,
            objective_id=objective_id,
            difficulty=payload.difficulty,
            count=payload.question_count,
            assessment_kind=payload.assessment_kind,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    diff_map = {"easy": "beginner", "standard": "intermediate", "advanced": "advanced"}

    # 2. Persist answer keys & rubrics strictly under `app_worker` (D-22: app_runtime never reads/writes keys)
    with db_transaction(role="app_worker") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO assessments (
                    course_id, created_by, source_resource_id, source_resource_version_id,
                    title, description, assessment_kind, difficulty, published_at
                )
                VALUES (
                    %s::uuid, %s::uuid, %s::uuid, %s::uuid,
                    %s, %s, %s, %s, CASE WHEN %s THEN now() ELSE NULL END
                )
                RETURNING id, title, assessment_kind, difficulty, published_at, created_at
                """,
                (
                    payload.course_id,
                    principal.user_id,
                    payload.source_resource_id,
                    ver_id,
                    payload.title,
                    payload.description,
                    payload.assessment_kind,
                    diff_map[payload.difficulty],
                    payload.auto_publish,
                ),
            )
            ass = cur.fetchone()
            ass_id = str(ass["id"])

            for order_idx, item in enumerate(gen_items):
                cur.execute(
                    """
                    INSERT INTO assessment_items (
                        assessment_id, objective_id, resource_version_id, source_block_id,
                        question_type, prompt, explanation, points, sort_order,
                        difficulty, question_fingerprint, rubric
                    )
                    VALUES (
                        %s::uuid, %s::uuid, %s::uuid, %s::uuid,
                        %s, %s, %s, %s, %s,
                        %s, %s, %s::jsonb
                    )
                    RETURNING id
                    """,
                    (
                        ass_id,
                        item.objective_id,
                        item.resource_version_id,
                        item.source_block_id,
                        item.question_type,
                        item.prompt,
                        item.explanation,
                        item.points,
                        order_idx,
                        item.difficulty,
                        item.question_fingerprint,
                        json.dumps(item.rubric, ensure_ascii=False),
                    ),
                )
                item_id = str(cur.fetchone()["id"])
                for ch in item.choices:
                    cur.execute(
                        """
                        INSERT INTO assessment_choices (item_id, choice_text, is_correct, sort_order)
                        VALUES (%s::uuid, %s, %s, %s)
                        """,
                        (item_id, ch.choice_text, ch.is_correct, ch.sort_order),
                    )

    return {
        "assessment_id": ass_id,
        "title": ass["title"],
        "assessment_kind": ass["assessment_kind"],
        "difficulty": ass["difficulty"],
        "published_at": ass["published_at"],
        "item_count": len(gen_items),
        "is_diagnostic_non_certifying": payload.assessment_kind == "diagnostic",
    }


@router.post("/assessments/{assessment_id}/publish")
def publish_assessment(
    assessment_id: str,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    """Publish assessment only if every item has a verified source_block_id (F-013)."""
    with db_transaction(role="app_worker") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, created_by FROM assessments WHERE id = %s::uuid", (assessment_id,))
            ass = cur.fetchone()
            if not ass:
                raise HTTPException(status_code=404, detail="Évaluation introuvable.")
            if str(ass["created_by"]) != principal.user_id and principal.platform_role != "admin":
                raise HTTPException(status_code=403, detail="Seul le créateur peut publier cette évaluation.")

            cur.execute(
                "SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE source_block_id IS NULL) AS unsourced FROM assessment_items WHERE assessment_id = %s::uuid",
                (assessment_id,),
            )
            stats = cur.fetchone()
            if int(stats["total"]) == 0:
                raise HTTPException(status_code=422, detail="Impossible de publier une évaluation vide.")
            if int(stats["unsourced"]) > 0:
                raise HTTPException(
                    status_code=422,
                    detail="Publication refusée (F-013) : aucun item ne peut être publié sans SourceBlock vérifié.",
                )

            cur.execute(
                "UPDATE assessments SET published_at = COALESCE(published_at, now()) WHERE id = %s::uuid RETURNING published_at",
                (assessment_id,),
            )
            pub_at = cur.fetchone()["published_at"]
    return {"assessment_id": assessment_id, "published_at": pub_at}


@router.get("/assessments")
def list_assessments(
    course_id: Optional[str] = None,
    principal: AuthPrincipal = Depends(get_current_user),
):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            if course_id:
                cur.execute(
                    """
                    SELECT id, course_id, created_by, source_resource_id, source_resource_version_id,
                           title, description, assessment_kind, difficulty, published_at, created_at
                    FROM assessments
                    WHERE course_id = %s::uuid
                    ORDER BY created_at DESC
                    """,
                    (course_id,),
                )
            else:
                cur.execute(
                    """
                    SELECT id, course_id, created_by, source_resource_id, source_resource_version_id,
                           title, description, assessment_kind, difficulty, published_at, created_at
                    FROM assessments
                    ORDER BY created_at DESC
                    """
                )
            rows = cur.fetchall()
    return {
        "assessments": [
            {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(r).items()}
            for r in rows
        ]
    }


@router.get("/assessments/{assessment_id}")
def get_assessment_public(assessment_id: str, principal: AuthPrincipal = Depends(get_current_user)):
    """Read assessment strictly through app_runtime — PostgreSQL column grants forbid reading answer keys."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, course_id, created_by, source_resource_id, source_resource_version_id,
                       title, description, assessment_kind, difficulty, published_at, created_at
                FROM assessments WHERE id = %s::uuid
                """,
                (assessment_id,),
            )
            ass = cur.fetchone()
            if not ass:
                raise HTTPException(status_code=404, detail="Évaluation introuvable ou non publiée.")

            # NOTE: Only permitted columns selected (never explanation/rubric/is_correct).
            cur.execute(
                """
                SELECT id, assessment_id, objective_id, resource_version_id, source_block_id,
                       question_type, prompt, points, sort_order, difficulty
                FROM assessment_items
                WHERE assessment_id = %s::uuid
                ORDER BY sort_order ASC
                """,
                (assessment_id,),
            )
            items = cur.fetchall()
            item_ids = [str(i["id"]) for i in items]
            choices_by_item: dict[str, list[dict]] = {}
            if item_ids:
                cur.execute(
                    """
                    SELECT id, item_id, choice_text, sort_order
                    FROM assessment_choices
                    WHERE item_id = ANY(%s::uuid[])
                    ORDER BY sort_order ASC
                    """,
                    (item_ids,),
                )
                for ch in cur.fetchall():
                    choices_by_item.setdefault(str(ch["item_id"]), []).append(
                        {"id": str(ch["id"]), "choice_text": ch["choice_text"], "sort_order": int(ch["sort_order"])}
                    )

    return {
        "assessment": {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(ass).items()},
        "items": [
            {
                **{k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(i).items()},
                "points": float(i["points"]),
                "choices": choices_by_item.get(str(i["id"]), []),
            }
            for i in items
        ],
    }


@router.post("/assessments/{assessment_id}/attempts", status_code=status.HTTP_201_CREATED)
def start_attempt(assessment_id: str, principal: AuthPrincipal = Depends(get_current_user)):
    """Open an attempt strictly via app_runtime RLS (enforces published_at IS NOT NULL)."""
    try:
        with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO assessment_attempts (assessment_id, user_id, status)
                    VALUES (%s::uuid, %s::uuid, 'in_progress')
                    RETURNING id, assessment_id, user_id, status, started_at
                    """,
                    (assessment_id, principal.user_id),
                )
                att = cur.fetchone()
    except Exception as exc:
        raise HTTPException(
            status_code=403,
            detail="Impossible d'ouvrir une tentative (évaluation non publiée ou accès refusé).",
        ) from exc
    return {k: (str(v) if k.endswith("id") else v) for k, v in dict(att).items()}


@router.put("/attempts/{attempt_id}/answers")
def save_attempt_answer(
    attempt_id: str,
    payload: SaveAnswerRequest,
    principal: AuthPrincipal = Depends(get_current_user),
):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO assessment_answers (attempt_id, item_id, answer_payload)
                VALUES (%s::uuid, %s::uuid, %s::jsonb)
                ON CONFLICT (attempt_id, item_id)
                DO UPDATE SET answer_payload = EXCLUDED.answer_payload, answered_at = now()
                RETURNING id, attempt_id, item_id, answered_at
                """,
                (attempt_id, payload.item_id, json.dumps(payload.answer_payload, ensure_ascii=False)),
            )
            ans = cur.fetchone()
    return {k: (str(v) if k.endswith("id") else v) for k, v in dict(ans).items()}


@router.post("/attempts/{attempt_id}/submit")
def submit_and_grade_attempt(
    attempt_id: str,
    principal: AuthPrincipal = Depends(get_current_user),
):
    """Submit via app_runtime, then grade deterministically + update mastery via app_worker (F-014, F-015)."""
    # 1. Mark attempt submitted as learner under app_runtime RLS
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE assessment_attempts
                SET status = 'submitted', submitted_at = now()
                WHERE id = %s::uuid AND status = 'in_progress'
                RETURNING id, assessment_id, user_id
                """,
                (attempt_id,),
            )
            att = cur.fetchone()
            if not att:
                raise HTTPException(status_code=400, detail="Tentative introuvable ou déjà soumise.")

    assessment_id = str(att["assessment_id"])

    # 2. Grade strictly under app_worker (reads hidden answer keys, emits mastery_evidence, recomputes mastery)
    graded_items = []
    touched_objectives: set[str] = set()
    total_score = 0.0
    total_max = 0.0

    with db_transaction(role="app_worker") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT assessment_kind FROM assessments WHERE id = %s::uuid", (assessment_id,))
            kind = str(cur.fetchone()["assessment_kind"])
            ev_source = "diagnostic" if kind == "diagnostic" else ("quiz" if kind in ("quiz", "flashcards") else "independent_practice")

            cur.execute(
                """
                SELECT id, objective_id, question_type, prompt, explanation,
                       points, difficulty, question_fingerprint, rubric, source_block_id
                FROM assessment_items
                WHERE assessment_id = %s::uuid
                ORDER BY sort_order ASC
                """,
                (assessment_id,),
            )
            items = cur.fetchall()

            cur.execute(
                "SELECT id, item_id, answer_payload FROM assessment_answers WHERE attempt_id = %s::uuid",
                (attempt_id,),
            )
            answers_by_item = {str(r["item_id"]): r for r in cur.fetchall()}

            for item in items:
                iid = str(item["id"])
                max_pts = float(item["points"])
                total_max += max_pts

                cur.execute(
                    "SELECT id, choice_text, is_correct FROM assessment_choices WHERE item_id = %s::uuid ORDER BY sort_order ASC",
                    (iid,),
                )
                choices = cur.fetchall()
                ans_row = answers_by_item.get(iid)
                ans_payload = ans_row["answer_payload"] if ans_row else {}

                graded = grade_answer(
                    question_type=str(item["question_type"]),
                    max_points=max_pts,
                    answer_payload=ans_payload,
                    choices=choices,
                    rubric=item["rubric"] or {},
                    explanation=item["explanation"],
                )
                total_score += graded.awarded_points

                if ans_row:
                    ans_id = str(ans_row["id"])
                    cur.execute(
                        """
                        UPDATE assessment_answers
                        SET is_correct = %s, awarded_points = %s, feedback = %s
                        WHERE id = %s::uuid
                        """,
                        (graded.is_correct, graded.awarded_points, graded.feedback, ans_id),
                    )
                else:
                    cur.execute(
                        """
                        INSERT INTO assessment_answers (attempt_id, item_id, answer_payload, is_correct, awarded_points, feedback)
                        VALUES (%s::uuid, %s::uuid, '{}'::jsonb, %s, %s, %s)
                        RETURNING id
                        """,
                        (attempt_id, iid, graded.is_correct, graded.awarded_points, graded.feedback),
                    )
                    ans_id = str(cur.fetchone()["id"])

                # Emit mastery_evidence if objective linked and grading isn't purely pending review
                if item["objective_id"] and not graded.needs_human_review:
                    obj_id = str(item["objective_id"])
                    touched_objectives.add(obj_id)
                    ratio = round(graded.awarded_points / max_pts, 5) if max_pts > 0 else 0.0
                    d_w = DIFFICULTY_WEIGHTS.get(str(item["difficulty"] or "standard"), 1.0)
                    a_f = ASSISTANCE_FACTORS["none"]
                    s_w = SOURCE_WEIGHTS.get(ev_source, 0.80)
                    fp = str(item["question_fingerprint"] or iid.replace("-", "") * 2)[:64]
                    idem = f"attempt:{attempt_id}:item:{iid}"
                    cur.execute(
                        """
                        INSERT INTO mastery_evidence (
                            user_id, objective_id, assessment_answer_id,
                            question_fingerprint, evidence_source, score_ratio,
                            difficulty_weight, assistance_factor, source_weight,
                            algorithm_version, idempotency_key
                        )
                        VALUES (
                            %s::uuid, %s::uuid, %s::uuid,
                            %s, %s, %s,
                            %s, %s, %s,
                            'mastery-v2.0', %s
                        )
                        ON CONFLICT (idempotency_key) DO NOTHING
                        """,
                        (
                            principal.user_id,
                            obj_id,
                            ans_id,
                            fp,
                            ev_source,
                            ratio,
                            d_w,
                            a_f,
                            s_w,
                            idem,
                        ),
                    )

                graded_items.append(
                    {
                        "item_id": iid,
                        "objective_id": str(item["objective_id"]) if item["objective_id"] else None,
                        "source_block_id": str(item["source_block_id"]) if item["source_block_id"] else None,
                        "is_correct": graded.is_correct,
                        "awarded_points": graded.awarded_points,
                        "max_points": max_pts,
                        "feedback": graded.feedback,
                        "needs_human_review": graded.needs_human_review,
                    }
                )

            cur.execute(
                """
                UPDATE assessment_attempts
                SET status = 'graded', score = %s, max_score = %s, graded_at = now()
                WHERE id = %s::uuid
                """,
                (round(total_score, 2), round(total_max, 2), attempt_id),
            )

        mastery_updates = [
            _recalculate_mastery_for_objective(conn, principal.user_id, obj_id)
            for obj_id in sorted(touched_objectives)
        ]

    pct = round(100.0 * total_score / total_max, 2) if total_max > 0 else 0.0
    return {
        "attempt_id": attempt_id,
        "status": "graded",
        "score": round(total_score, 2),
        "max_score": round(total_max, 2),
        "percentage": pct,
        "items": graded_items,
        "mastery_updates": mastery_updates,
    }


@router.get("/attempts/{attempt_id}/results")
def get_attempt_results(attempt_id: str, principal: AuthPrincipal = Depends(get_current_user)):
    """Return formative feedback ONLY after grading (never exposes keys while attempt is in_progress)."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, assessment_id, status, score, max_score, submitted_at, graded_at FROM assessment_attempts WHERE id = %s::uuid",
                (attempt_id,),
            )
            att = cur.fetchone()
            if not att:
                raise HTTPException(status_code=404, detail="Tentative introuvable.")
            if att["status"] != "graded":
                raise HTTPException(
                    status_code=403,
                    detail="Les résultats et corrections ne sont disponibles qu'après soumission et notation.",
                )

    with db_transaction(role="app_worker") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT aa.item_id, ai.prompt, ai.objective_id, ai.source_block_id,
                       aa.answer_payload, aa.is_correct, aa.awarded_points, ai.points AS max_points, aa.feedback
                FROM assessment_answers aa
                JOIN assessment_items ai ON ai.id = aa.item_id
                WHERE aa.attempt_id = %s::uuid
                ORDER BY ai.sort_order ASC
                """,
                (attempt_id,),
            )
            rows = cur.fetchall()

    return {
        "attempt_id": str(att["id"]),
        "assessment_id": str(att["assessment_id"]),
        "status": att["status"],
        "score": float(att["score"]) if att["score"] is not None else 0.0,
        "max_score": float(att["max_score"]) if att["max_score"] is not None else 0.0,
        "graded_at": att["graded_at"],
        "answers": [
            {
                "item_id": str(r["item_id"]),
                "prompt": r["prompt"],
                "objective_id": str(r["objective_id"]) if r["objective_id"] else None,
                "source_block_id": str(r["source_block_id"]) if r["source_block_id"] else None,
                "answer_payload": r["answer_payload"],
                "is_correct": r["is_correct"],
                "awarded_points": float(r["awarded_points"]) if r["awarded_points"] is not None else 0.0,
                "max_points": float(r["max_points"]),
                "feedback": r["feedback"],
            }
            for r in rows
        ],
    }
