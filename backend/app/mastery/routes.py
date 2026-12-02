"""Mastery dashboard, J+1/J+3/J+7 spaced review queue, and targeted 3-step remediation (F-015, F-016)."""

from __future__ import annotations

import re
import unicodedata
from typing import Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.assessment.engine import generate_grounded_items_from_blocks
from app.core.db import db_transaction
from app.identity.deps import AuthPrincipal, get_current_user, require_active_user
from app.mastery.engine import select_remediation_target

router = APIRouter(tags=["Mastery & Remédiation"])


class RemediationPlanRequest(BaseModel):
    course_id: str


@router.get("/mastery")
def get_learner_mastery(
    course_id: Optional[str] = Query(default=None),
    principal: AuthPrincipal = Depends(get_current_user),
):
    """Return learner mastery per objective (distinguishing `not_assessed` from 0%, CDC §8.4)."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT lo.id AS objective_id, lo.course_id, lo.title AS objective_title,
                       c.title AS course_title,
                       COALESCE(lm.mastery_state, 'not_assessed') AS mastery_state,
                       lm.mastery_score, lm.confidence_score,
                       COALESCE(lm.evidence_count, 0) AS evidence_count,
                       COALESCE(lm.effective_evidence_weight, 0) AS effective_evidence_weight,
                       COALESCE(lm.algorithm_version, 'mastery-v2.0') AS algorithm_version,
                       lm.last_assessed_at, lm.next_review_at, lm.review_interval_days
                FROM learning_objectives lo
                JOIN courses c ON c.id = lo.course_id
                LEFT JOIN learner_mastery lm
                  ON lm.objective_id = lo.id AND lm.user_id = %s::uuid
                WHERE (%s::uuid IS NULL OR lo.course_id = %s::uuid)
                ORDER BY c.created_at DESC, lo.sort_order ASC
                """,
                (principal.user_id, course_id, course_id),
            )
            rows = cur.fetchall()

    items = []
    for r in rows:
        state = str(r["mastery_state"])
        items.append(
            {
                "objective_id": str(r["objective_id"]),
                "course_id": str(r["course_id"]),
                "course_title": r["course_title"],
                "objective_title": r["objective_title"],
                "mastery_state": state,
                "display_score": None if state == "not_assessed" else float(r["mastery_score"] or 0),
                "display_label": "Pas encore évalué" if state == "not_assessed" else f"{float(r['mastery_score'] or 0):.1f} %",
                "confidence_score": float(r["confidence_score"]) if r["confidence_score"] is not None else 0.0,
                "evidence_count": int(r["evidence_count"]),
                "effective_evidence_weight": float(r["effective_evidence_weight"]),
                "algorithm_version": r["algorithm_version"],
                "last_assessed_at": r["last_assessed_at"],
                "next_review_at": r["next_review_at"],
                "review_interval_days": int(r["review_interval_days"] or 1),
            }
        )
    return {"objectives": items}


@router.get("/mastery/reviews")
def get_spaced_review_schedule(principal: AuthPrincipal = Depends(get_current_user)):
    """Return J+1 / J+3 / J+7 spaced repetition queue (§8.5)."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT lm.objective_id, lo.title AS objective_title, lo.course_id,
                       lm.mastery_state, lm.mastery_score, lm.next_review_at,
                       lm.review_interval_days, lm.review_stage,
                       (lm.next_review_at <= now()) AS is_due_now
                FROM learner_mastery lm
                JOIN learning_objectives lo ON lo.id = lm.objective_id
                WHERE lm.user_id = %s::uuid AND lm.next_review_at IS NOT NULL
                ORDER BY lm.next_review_at ASC
                """,
                (principal.user_id,),
            )
            rows = cur.fetchall()
    return {
        "reviews": [
            {
                "objective_id": str(r["objective_id"]),
                "objective_title": r["objective_title"],
                "course_id": str(r["course_id"]),
                "mastery_state": r["mastery_state"],
                "mastery_score": float(r["mastery_score"]),
                "next_review_at": r["next_review_at"],
                "review_interval_days": int(r["review_interval_days"]),
                "schedule_label": f"J+{int(r['review_interval_days'])}",
                "is_due_now": bool(r["is_due_now"]),
            }
            for r in rows
        ]
    }


def _norm_tokens(text: str) -> set[str]:
    nfkd = unicodedata.normalize("NFKD", text or "")
    clean = "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower()
    return {t for t in re.findall(r"[a-z0-9]{3,}", clean)}


@router.post("/remediation/plan")
def generate_remediation_plan(
    payload: RemediationPlanRequest,
    principal: AuthPrincipal = Depends(require_active_user),
):
    """Build 3-step remediation plan (recall -> worked example -> new question) anchored in reliable SourceBlocks (F-016)."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT lo.id, lo.title, lo.description,
                       COALESCE(lm.mastery_state, 'not_assessed') AS state,
                       COALESCE(lm.mastery_score, 0) AS score,
                       COALESCE(lm.confidence_score, 0) AS conf
                FROM learning_objectives lo
                LEFT JOIN learner_mastery lm ON lm.objective_id = lo.id AND lm.user_id = %s::uuid
                WHERE lo.course_id = %s::uuid
                """,
                (principal.user_id, payload.course_id),
            )
            obj_rows = cur.fetchall()
            if not obj_rows:
                raise HTTPException(status_code=404, detail="Aucun objectif pédagogique trouvé pour ce cours.")

            obj_by_id = {str(r["id"]): r for r in obj_rows}
            states: Dict[str, Tuple[str, float, float]] = {
                str(r["id"]): (str(r["state"]), float(r["score"]), float(r["conf"])) for r in obj_rows
            }

            cur.execute(
                """
                SELECT lop.objective_id, lop.prerequisite_objective_id
                FROM learning_objective_prerequisites lop
                JOIN learning_objectives lo ON lo.id = lop.objective_id
                WHERE lo.course_id = %s::uuid
                """,
                (payload.course_id,),
            )
            prereq_map: Dict[str, List[str]] = {}
            for e in cur.fetchall():
                prereq_map.setdefault(str(e["objective_id"]), []).append(str(e["prerequisite_objective_id"]))

            selection = select_remediation_target(states, prereq_map)
            if selection is None:
                return {
                    "needs_remediation": False,
                    "message": "Tous les objectifs évalués sont maîtrisés ou pas encore diagnostiqués.",
                }

            target_id, escalated_from = selection
            target_obj = obj_by_id[target_id]
            target_query = f"{target_obj['title']} {target_obj.get('description') or ''}".strip()

            # Retrieve candidate reliable SourceBlocks and score relevance to target objective
            cur.execute(
                """
                SELECT sb.id, sb.resource_version_id, lr.title AS resource_title,
                       rv.version_no, rp.page_number, sb.text_content, sb.extraction_confidence,
                       ts_rank_cd(
                           to_tsvector('french', COALESCE(sb.text_content, '')),
                           plainto_tsquery('french', %s)
                       ) AS fts_rank
                FROM learning_resources lr
                JOIN resource_versions rv ON rv.id = lr.current_version_id
                JOIN source_blocks sb ON sb.resource_version_id = rv.id
                LEFT JOIN resource_pages rp ON rp.id = sb.resource_page_id
                WHERE lr.course_id = %s::uuid
                  AND rv.published_at IS NOT NULL
                  AND sb.extraction_confidence >= 0.70
                ORDER BY fts_rank DESC, sb.extraction_confidence DESC, sb.ordinal ASC
                LIMIT 30
                """,
                (target_query, payload.course_id),
            )
            candidate_blocks = cur.fetchall()

    target_tokens = _norm_tokens(target_query)
    scored_blocks = []
    for blk in candidate_blocks:
        blk_tokens = _norm_tokens(blk.get("text_content") or "")
        overlap = (len(target_tokens & blk_tokens) / len(target_tokens)) if target_tokens else 0.0
        fts_score = min(1.0, float(blk.get("fts_rank") or 0.0))
        conf_score = float(blk.get("extraction_confidence") or 0.0)
        rel_score = 0.65 * overlap + 0.20 * fts_score + 0.15 * conf_score
        scored_blocks.append((rel_score, conf_score, blk))

    scored_blocks.sort(key=lambda x: (x[0], x[1]), reverse=True)
    proof_blocks = [item[2] for item in scored_blocks[:2]]

    primary_excerpt = (proof_blocks[0]["text_content"] if proof_blocks else target_obj["description"] or target_obj["title"])[:260]
    step3: dict = {
        "step": 3,
        "name": "Exercice inédit (évaluation indépendante)",
        "content": f"Explique avec tes propres mots et sans consulter l'indice l'application concrète de « {target_obj['title']} ».",
    }
    if proof_blocks:
        try:
            gen_items = generate_grounded_items_from_blocks(
                proof_blocks,
                objective_id=target_id,
                difficulty="standard",
                count=1,
                assessment_kind="quiz",
            )
            if gen_items:
                item = gen_items[0]
                step3 = {
                    "step": 3,
                    "name": "Exercice inédit (évaluation indépendante)",
                    "content": item.prompt,
                    "question_type": item.question_type,
                    "source_block_id": item.source_block_id,
                    "choices": [ch.choice_text for ch in item.choices],
                }
        except ValueError:
            pass

    return {
        "needs_remediation": True,
        "target_objective": {
            "id": target_id,
            "title": target_obj["title"],
            "mastery_state": str(target_obj["state"]),
            "mastery_score": float(target_obj["score"]),
        },
        "escalated_from_prerequisite_for": (
            {"id": escalated_from, "title": obj_by_id[escalated_from]["title"]} if escalated_from else None
        ),
        "proof_blocks": [
            {
                "source_block_id": str(b["id"]),
                "resource_version_id": str(b["resource_version_id"]),
                "resource_title": b["resource_title"],
                "version_no": int(b["version_no"]),
                "page_number": b["page_number"],
                "excerpt": (b["text_content"] or "")[:240],
                "extraction_confidence": float(b["extraction_confidence"]),
            }
            for b in proof_blocks
        ],
        "steps": [
            {
                "step": 1,
                "name": "Rappel ciblé",
                "content": f"Revois la notion « {target_obj['title']} » à partir du passage source : {primary_excerpt}",
            },
            {
                "step": 2,
                "name": "Exemple résolu",
                "content": f"Analyse comment le support applique « {target_obj['title']} » étape par étape avant de répondre sans aide.",
            },
            step3,
        ],
        "spaced_reminders_days": [1, 3, 7],
    }
