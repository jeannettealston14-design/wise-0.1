"""FastAPI routes for the Official Exam Bank (BEPC, Probatoire, Bac, Concours)."""

from __future__ import annotations

import json
import uuid
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, model_validator

from app.core.db import db_transaction
from app.exam_bank.seed import ensure_starter_exam_bank_seeded
from app.identity.deps import AuthPrincipal, require_active_user, require_roles

router = APIRouter(tags=["Banque d'Épreuves Officielles"])


class ExamQuestionCreatePayload(BaseModel):
    question_order: Optional[int] = Field(default=None, ge=1, le=500)
    question_code: Optional[str] = Field(default=None, min_length=1, max_length=32)
    prompt_md: str = Field(..., min_length=1, max_length=10000)
    question_type: Literal["single_choice", "open_apc", "numeric_cas"] = "single_choice"
    choices_json: List[Any] = Field(default_factory=list, max_length=20)
    correct_answer: str = Field(..., min_length=1, max_length=4000)
    explanation_md: Optional[str] = Field(default=None, max_length=10000)
    max_points: float = Field(default=1.0, gt=0.0, le=100.0)


class CreateExamPaperRequest(BaseModel):
    course_id: Optional[uuid.UUID] = None
    title: str = Field(..., min_length=2, max_length=240)
    exam_type: Literal["bepc", "probatoire", "bac", "concours", "devoir"]
    series: Optional[str] = Field(default=None, max_length=64)
    subject: str = Field(..., min_length=1, max_length=120)
    education_level: Optional[str] = Field(default=None, max_length=64)
    exam_year: Optional[int] = Field(default=None, ge=1950, le=2100)
    duration_minutes: int = Field(default=120, ge=5, le=360)
    exam_mode: Literal["standard", "concours", "apc"] = "concours"
    scoring_policy_json: Dict[str, Any] = Field(
        default_factory=lambda: {"correct": 1.0, "wrong": -0.25, "blank": 0.0}
    )
    instructions_md: Optional[str] = Field(default=None, max_length=10000)
    visibility: Literal["public", "organization", "private"] = "private"
    questions: List[ExamQuestionCreatePayload] = Field(default_factory=list, max_length=200)

    @model_validator(mode="after")
    def _validate_unique_question_codes(self) -> "CreateExamPaperRequest":
        seen_codes: set[str] = set()
        for idx, q in enumerate(self.questions, start=1):
            code = (q.question_code or f"q{idx}").strip()
            if code in seen_codes:
                raise ValueError(f"Code de question dupliqué : '{code}'.")
            seen_codes.add(code)
        return self


def _clean_opt(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned if cleaned else None


def _serialize_paper_summary(row: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(row["id"]),
        "course_id": str(row["course_id"]) if row.get("course_id") else None,
        "title": row["title"],
        "exam_type": row["exam_type"],
        "series": row.get("series"),
        "subject": row["subject"],
        "education_level": row.get("education_level"),
        "exam_year": int(row["exam_year"]) if row.get("exam_year") is not None else None,
        "duration_minutes": int(row["duration_minutes"]),
        "exam_mode": row["exam_mode"],
        "scoring_policy_json": row.get("scoring_policy_json") or {},
        "instructions_md": row.get("instructions_md"),
        "visibility": row["visibility"],
        "question_count": int(row.get("question_count") or 0),
    }


def _serialize_public_question(row: Dict[str, Any]) -> Dict[str, Any]:
    """Serialize question metadata ONLY; never touches correct_answer or explanation_md."""
    return {
        "id": str(row["id"]),
        "paper_id": str(row["paper_id"]),
        "question_order": int(row["question_order"]),
        "question_code": row["question_code"],
        "prompt_md": row["prompt_md"],
        "question_type": row["question_type"],
        "choices_json": row.get("choices_json") or [],
        "max_points": float(row["max_points"]),
    }


@router.get("/exam-bank/papers")
def list_exam_bank_papers(
    exam_type: Optional[str] = Query(default=None, max_length=32),
    subject: Optional[str] = Query(default=None, max_length=120),
    series: Optional[str] = Query(default=None, max_length=64),
    education_level: Optional[str] = Query(default=None, max_length=64),
    exam_year: Optional[int] = Query(default=None, ge=1950, le=2100),
    q: Optional[str] = Query(default=None, max_length=120),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, List[Dict[str, Any]]]:
    """List accessible official exam papers scoped by RLS with starter auto-seeding."""
    ensure_starter_exam_bank_seeded()

    exam_type_val = _clean_opt(exam_type)
    if exam_type_val is not None:
        exam_type_val = exam_type_val.lower()
    subject_val = _clean_opt(subject)
    series_val = _clean_opt(series)
    level_val = _clean_opt(education_level)
    q_val = _clean_opt(q)

    subject_like = f"%{subject_val}%" if subject_val else None
    series_like = f"%{series_val}%" if series_val else None
    level_like = f"%{level_val}%" if level_val else None
    q_like = f"%{q_val}%" if q_val else None

    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT p.id, p.course_id, p.title, p.exam_type, p.series, p.subject,
                       p.education_level, p.exam_year, p.duration_minutes,
                       p.exam_mode, p.scoring_policy_json, p.instructions_md,
                       p.visibility,
                       (
                           SELECT COUNT(q.id)
                           FROM exam_bank_questions q
                           WHERE q.paper_id = p.id
                       ) AS question_count
                FROM exam_bank_papers p
                WHERE (%s::varchar IS NULL OR p.exam_type = %s::varchar)
                  AND (%s::varchar IS NULL OR p.subject ILIKE %s)
                  AND (%s::varchar IS NULL OR COALESCE(p.series, '') ILIKE %s)
                  AND (%s::varchar IS NULL OR COALESCE(p.education_level, '') ILIKE %s)
                  AND (%s::integer IS NULL OR p.exam_year = %s::integer)
                  AND (
                      %s::varchar IS NULL
                      OR p.title ILIKE %s
                      OR p.subject ILIKE %s
                      OR COALESCE(p.series, '') ILIKE %s
                  )
                ORDER BY p.exam_year DESC NULLS LAST, p.created_at DESC
                LIMIT 100
                """,
                (
                    exam_type_val,
                    exam_type_val,
                    subject_like,
                    subject_like,
                    series_like,
                    series_like,
                    level_like,
                    level_like,
                    exam_year,
                    exam_year,
                    q_like,
                    q_like,
                    q_like,
                    q_like,
                ),
            )
            rows = cur.fetchall()

    return {"items": [_serialize_paper_summary(r) for r in rows]}


@router.get("/exam-bank/papers/{paper_id}")
def get_exam_bank_paper_detail(
    paper_id: uuid.UUID,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Fetch a single exam paper and its non-secret questions under app_runtime RLS."""
    ensure_starter_exam_bank_seeded()

    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, organization_id, course_id, title, exam_type, series, subject,
                       education_level, exam_year, duration_minutes, exam_mode,
                       scoring_policy_json, instructions_md, visibility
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

            # Anti-cheat: strictly non-secret columns only under app_runtime.
            cur.execute(
                """
                SELECT id, paper_id, question_order, question_code, prompt_md,
                       question_type, choices_json, max_points
                FROM exam_bank_questions
                WHERE paper_id = %s::uuid
                ORDER BY question_order ASC, created_at ASC
                """,
                (str(paper_id),),
            )
            questions = cur.fetchall()

    serialized_questions = [_serialize_public_question(q) for q in questions]
    payload = _serialize_paper_summary({**paper, "question_count": len(serialized_questions)})
    payload["course_id"] = str(paper["course_id"]) if paper.get("course_id") else None
    payload["organization_id"] = str(paper["organization_id"]) if paper.get("organization_id") else None
    payload["questions"] = serialized_questions
    return payload


@router.post("/exam-bank/papers", status_code=status.HTTP_201_CREATED)
def create_exam_bank_paper(
    body: CreateExamPaperRequest,
    principal: AuthPrincipal = Depends(require_roles("teacher", "admin")),
) -> Dict[str, Any]:
    """Create an official exam paper (app_runtime) and store its answer keys (app_worker)."""
    if body.visibility == "organization" and not principal.active_org_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Une organisation active est requise pour une visibilité 'organization'.",
        )

    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        with conn.cursor() as cur:
            if body.course_id is not None:
                cur.execute(
                    "SELECT id FROM courses WHERE id = %s::uuid",
                    (str(body.course_id),),
                )
                if not cur.fetchone():
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Cours associé introuvable ou inaccessible.",
                    )

            cur.execute(
                """
                INSERT INTO exam_bank_papers (
                    organization_id, course_id, created_by,
                    title, exam_type, series, subject, education_level,
                    exam_year, duration_minutes, exam_mode,
                    scoring_policy_json, instructions_md, visibility
                )
                VALUES (
                    %s::uuid, %s::uuid, %s::uuid,
                    %s, %s, %s, %s, %s,
                    %s, %s, %s,
                    %s::jsonb, %s, %s
                )
                RETURNING id, organization_id, course_id, title, exam_type, series,
                          subject, education_level, exam_year, duration_minutes,
                          exam_mode, scoring_policy_json, instructions_md, visibility
                """,
                (
                    principal.active_org_id,
                    str(body.course_id) if body.course_id else None,
                    principal.user_id,
                    body.title.strip(),
                    body.exam_type,
                    _clean_opt(body.series),
                    body.subject.strip(),
                    _clean_opt(body.education_level),
                    body.exam_year,
                    body.duration_minutes,
                    body.exam_mode,
                    json.dumps(body.scoring_policy_json),
                    body.instructions_md,
                    body.visibility,
                ),
            )
            paper = cur.fetchone()

    paper_id = str(paper["id"])
    created_questions: List[Dict[str, Any]] = []

    if body.questions:
        with db_transaction(role="app_worker") as conn_w:
            with conn_w.cursor() as cur_w:
                for idx, q in enumerate(body.questions, start=1):
                    q_order = q.question_order if q.question_order is not None else idx
                    q_code = (q.question_code or f"q{idx}").strip()
                    cur_w.execute(
                        """
                        INSERT INTO exam_bank_questions (
                            paper_id, question_order, question_code, prompt_md,
                            question_type, choices_json, correct_answer,
                            explanation_md, max_points
                        )
                        VALUES (
                            %s::uuid, %s, %s, %s,
                            %s, %s::jsonb, %s,
                            %s, %s
                        )
                        RETURNING id, paper_id, question_order, question_code,
                                  prompt_md, question_type, choices_json, max_points
                        """,
                        (
                            paper_id,
                            q_order,
                            q_code,
                            q.prompt_md.strip(),
                            q.question_type,
                            json.dumps(q.choices_json),
                            q.correct_answer.strip(),
                            q.explanation_md,
                            q.max_points,
                        ),
                    )
                    created_questions.append(_serialize_public_question(cur_w.fetchone()))

    payload = _serialize_paper_summary({**paper, "question_count": len(created_questions)})
    payload["course_id"] = str(paper["course_id"]) if paper.get("course_id") else None
    payload["organization_id"] = str(paper["organization_id"]) if paper.get("organization_id") else None
    payload["questions"] = created_questions
    return payload
