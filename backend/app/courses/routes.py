"""Courses, modules, learning objectives, prerequisites DAG, expiring invite codes & class analytics (F-003)."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.db import db_transaction
from app.core.security import generate_invite_code
from app.identity.deps import AuthPrincipal, get_current_user, require_roles, require_verified_user
from app.mastery.engine import validate_no_prerequisite_cycle

router = APIRouter(prefix="/courses", tags=["Cours & Objectifs"])


class CreateCourseRequest(BaseModel):
    title: str = Field(min_length=2, max_length=240)
    description: Optional[str] = None
    subject: str = Field(min_length=2, max_length=120)
    education_level: str = Field(min_length=2, max_length=80)
    language_code: str = Field(default="fr", max_length=12)
    visibility: str = Field(default="private", pattern="^(private|organization|public)$")
    organization_id: Optional[str] = None


class CreateModuleRequest(BaseModel):
    title: str = Field(min_length=2, max_length=240)
    description: Optional[str] = None
    parent_id: Optional[str] = None
    sort_order: int = 0


class CreateObjectiveRequest(BaseModel):
    title: str = Field(min_length=2, max_length=240)
    description: Optional[str] = None
    target_level: Optional[str] = None
    sort_order: int = 0


class AddPrerequisiteRequest(BaseModel):
    prerequisite_objective_id: str


class CreateInvitationRequest(BaseModel):
    expires_in_hours: int = Field(default=168, ge=1, le=24 * 90)
    max_uses: Optional[int] = Field(default=50, ge=1, le=5000)
    target_role: str = Field(default="learner", pattern="^(learner|assistant)$")


class JoinCourseRequest(BaseModel):
    invite_code: str = Field(min_length=4, max_length=32)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_course(
    payload: CreateCourseRequest,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    if principal.platform_role not in ("teacher", "admin", "learner"):
        raise HTTPException(status_code=403, detail="Rôle non autorisé à créer un cours.")

    # Org scoping: only attach verified active org
    org_id = None
    if payload.organization_id:
        if payload.organization_id != principal.active_org_id:
            raise HTTPException(status_code=403, detail="Organisation non autorisée.")
        org_id = principal.active_org_id
    elif payload.visibility == "organization":
        if not principal.active_org_id:
            raise HTTPException(status_code=400, detail="Une organisation active est requise pour visibility='organization'.")
        org_id = principal.active_org_id

    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO courses (
                    organization_id, owner_user_id, title, description,
                    subject, education_level, language_code, visibility
                )
                VALUES (%s::uuid, %s::uuid, %s, %s, %s, %s, %s, %s)
                RETURNING id, organization_id, owner_user_id, title, description,
                          subject, education_level, language_code, visibility, created_at
                """,
                (
                    org_id,
                    principal.user_id,
                    payload.title,
                    payload.description,
                    payload.subject,
                    payload.education_level,
                    payload.language_code,
                    payload.visibility,
                ),
            )
            course = cur.fetchone()

    # Enroll owner as teacher in course_memberships via controlled app_admin
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO course_memberships (course_id, user_id, course_role)
                VALUES (%s::uuid, %s::uuid, 'teacher')
                ON CONFLICT (course_id, user_id) DO NOTHING
                """,
                (course["id"], principal.user_id),
            )
            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'course.create', 'course', %s::uuid, %s::jsonb)
                """,
                (principal.user_id, course["id"], json.dumps({"title": payload.title, "visibility": payload.visibility})),
            )

    return {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(course).items()}


@router.get("")
def list_courses(principal: AuthPrincipal = Depends(get_current_user)):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, organization_id, owner_user_id, title, description,
                       subject, education_level, language_code, visibility, created_at, updated_at
                FROM courses
                ORDER BY created_at DESC
                """
            )
            rows = cur.fetchall()
    return {
        "courses": [
            {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(r).items()}
            for r in rows
        ]
    }


@router.get("/{course_id}")
def get_course(course_id: str, principal: AuthPrincipal = Depends(get_current_user)):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, organization_id, owner_user_id, title, description,
                       subject, education_level, language_code, visibility, created_at
                FROM courses WHERE id = %s::uuid
                """,
                (course_id,),
            )
            course = cur.fetchone()
            if not course:
                raise HTTPException(status_code=404, detail="Cours introuvable ou accès refusé.")

            cur.execute(
                "SELECT id, parent_id, title, description, sort_order FROM course_modules WHERE course_id = %s::uuid ORDER BY sort_order, created_at",
                (course_id,),
            )
            modules = cur.fetchall()

            cur.execute(
                "SELECT id, title, description, target_level, sort_order FROM learning_objectives WHERE course_id = %s::uuid ORDER BY sort_order, created_at",
                (course_id,),
            )
            objectives = cur.fetchall()

    return {
        "course": {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(course).items()},
        "modules": [{k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(m).items()} for m in modules],
        "objectives": [{k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(o).items()} for o in objectives],
    }


@router.post("/{course_id}/modules", status_code=status.HTTP_201_CREATED)
def add_course_module(
    course_id: str,
    payload: CreateModuleRequest,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO course_modules (course_id, parent_id, title, description, sort_order)
                VALUES (%s::uuid, %s::uuid, %s, %s, %s)
                RETURNING id, course_id, parent_id, title, description, sort_order
                """,
                (course_id, payload.parent_id, payload.title, payload.description, payload.sort_order),
            )
            mod = cur.fetchone()
    return {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(mod).items()}


@router.post("/{course_id}/objectives", status_code=status.HTTP_201_CREATED)
def add_learning_objective(
    course_id: str,
    payload: CreateObjectiveRequest,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO learning_objectives (course_id, title, description, target_level, sort_order)
                VALUES (%s::uuid, %s, %s, %s, %s)
                RETURNING id, course_id, title, description, target_level, sort_order
                """,
                (course_id, payload.title, payload.description, payload.target_level, payload.sort_order),
            )
            obj = cur.fetchone()
    return {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(obj).items()}


@router.post("/{course_id}/objectives/{objective_id}/prerequisites", status_code=status.HTTP_201_CREATED)
def add_objective_prerequisite(
    course_id: str,
    objective_id: str,
    payload: AddPrerequisiteRequest,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    """Add DAG prerequisite edge with cycle detection (Annexe A.2)."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT lop.objective_id, lop.prerequisite_objective_id
                FROM learning_objective_prerequisites lop
                JOIN learning_objectives lo ON lo.id = lop.objective_id
                WHERE lo.course_id = %s::uuid
                """,
                (course_id,),
            )
            edges = [(str(r["objective_id"]), str(r["prerequisite_objective_id"])) for r in cur.fetchall()]
            if not validate_no_prerequisite_cycle(objective_id, payload.prerequisite_objective_id, edges):
                raise HTTPException(
                    status_code=400,
                    detail="Dépendance circulaire détectée : les prérequis d'objectifs doivent former un graphe sans cycle (DAG).",
                )
            cur.execute(
                """
                INSERT INTO learning_objective_prerequisites (objective_id, prerequisite_objective_id)
                VALUES (%s::uuid, %s::uuid)
                ON CONFLICT DO NOTHING
                """,
                (objective_id, payload.prerequisite_objective_id),
            )
    return {"objective_id": objective_id, "prerequisite_objective_id": payload.prerequisite_objective_id}


@router.post("/{course_id}/invitations", status_code=status.HTTP_201_CREATED)
def create_invitation(
    course_id: str,
    payload: CreateInvitationRequest,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    """Create an expiring course invite code (F-003 & §3.3)."""
    code = generate_invite_code(8)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=payload.expires_in_hours)
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT owner_user_id FROM courses WHERE id = %s::uuid", (course_id,))
            c = cur.fetchone()
            if not c or str(c["owner_user_id"]) != principal.user_id:
                raise HTTPException(status_code=403, detail="Seul le propriétaire du cours peut créer une invitation.")
            cur.execute(
                """
                INSERT INTO course_invitations (course_id, created_by, invite_code, target_role, max_uses, expires_at)
                VALUES (%s::uuid, %s::uuid, %s, %s, %s, %s)
                RETURNING id, course_id, invite_code, target_role, max_uses, use_count, expires_at, revoked_at
                """,
                (course_id, principal.user_id, code, payload.target_role, payload.max_uses, expires_at),
            )
            inv = cur.fetchone()
    return {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(inv).items()}


@router.post("/{course_id}/invitations/{invitation_id}/revoke")
def revoke_invitation(
    course_id: str,
    invitation_id: str,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE course_invitations
                SET revoked_at = now()
                WHERE id = %s::uuid AND course_id = %s::uuid
                RETURNING id, revoked_at
                """,
                (invitation_id, course_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Invitation introuvable ou non autorisée.")
    return {"id": str(row["id"]), "revoked_at": row["revoked_at"]}


@router.post("/join")
def join_course_by_code(
    payload: JoinCourseRequest,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    """Join a course using a valid, non-expired, non-revoked invite code (F-001 & F-003)."""
    code = payload.invite_code.strip().upper()
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, course_id, target_role, max_uses, use_count, expires_at, revoked_at
                FROM course_invitations
                WHERE invite_code = %s
                FOR UPDATE
                """,
                (code,),
            )
            inv = cur.fetchone()
            if not inv:
                raise HTTPException(status_code=404, detail="Code d'invitation invalide.")
            if inv["revoked_at"] is not None:
                raise HTTPException(status_code=410, detail="Ce code d'invitation a été révoqué.")
            if inv["expires_at"] < datetime.now(timezone.utc):
                raise HTTPException(status_code=410, detail="Ce code d'invitation a expiré.")
            if inv["max_uses"] is not None and int(inv["use_count"]) >= int(inv["max_uses"]):
                raise HTTPException(status_code=410, detail="Nombre maximal d'utilisations atteint pour ce code.")

            cur.execute(
                """
                INSERT INTO course_memberships (course_id, user_id, course_role)
                VALUES (%s::uuid, %s::uuid, %s)
                ON CONFLICT (course_id, user_id) DO NOTHING
                RETURNING id
                """,
                (inv["course_id"], principal.user_id, inv["target_role"]),
            )
            inserted = cur.fetchone()
            if inserted:
                cur.execute(
                    "UPDATE course_invitations SET use_count = use_count + 1 WHERE id = %s::uuid",
                    (inv["id"],),
                )
            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'course.join', 'course', %s::uuid, %s::jsonb)
                """,
                (principal.user_id, inv["course_id"], json.dumps({"invite_code": code})),
            )
    return {"joined": True, "course_id": str(inv["course_id"]), "course_role": inv["target_role"]}


@router.get("/{course_id}/roster")
def get_course_roster(course_id: str, principal: AuthPrincipal = Depends(get_current_user)):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, course_id, user_id, course_role, joined_at FROM course_memberships WHERE course_id = %s::uuid ORDER BY joined_at ASC",
                (course_id,),
            )
            rows = cur.fetchall()
    return {
        "members": [{k: (str(v) if k.endswith("id") else v) for k, v in dict(r).items()} for r in rows]
    }


@router.get("/{course_id}/analytics")
def get_course_teacher_analytics(
    course_id: str,
    principal: AuthPrincipal = Depends(require_roles("teacher", "admin")),
):
    """MVP Teacher view (CDC §3.3): active learners, hardest objectives, extraction & citation alerts."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, title, owner_user_id FROM courses WHERE id = %s::uuid", (course_id,))
            course = cur.fetchone()
            if not course:
                raise HTTPException(status_code=404, detail="Cours introuvable ou non autorisé.")

            cur.execute(
                "SELECT COUNT(*) AS learner_count FROM course_memberships WHERE course_id = %s::uuid AND course_role = 'learner'",
                (course_id,),
            )
            learner_count = int(cur.fetchone()["learner_count"])

            cur.execute(
                """
                SELECT lo.id, lo.title,
                       COUNT(lm.id) AS assessed_learners,
                       ROUND(AVG(lm.mastery_score), 2) AS avg_mastery,
                       COUNT(*) FILTER (WHERE lm.mastery_state IN ('to_review', 'revalidate')) AS struggling_count
                FROM learning_objectives lo
                LEFT JOIN learner_mastery lm ON lm.objective_id = lo.id
                WHERE lo.course_id = %s::uuid
                GROUP BY lo.id, lo.title
                ORDER BY struggling_count DESC, avg_mastery ASC NULLS LAST
                """,
                (course_id,),
            )
            objectives_stats = cur.fetchall()

            cur.execute(
                """
                SELECT lr.id AS resource_id, lr.title, rv.id AS version_id, rv.version_no,
                       rv.extraction_confidence_avg, rv.extraction_warnings,
                       COUNT(sb.id) FILTER (WHERE sb.review_required = true) AS blocks_needing_review
                FROM learning_resources lr
                JOIN resource_versions rv ON rv.id = lr.current_version_id
                LEFT JOIN source_blocks sb ON sb.resource_version_id = rv.id
                WHERE lr.course_id = %s::uuid
                GROUP BY lr.id, lr.title, rv.id, rv.version_no, rv.extraction_confidence_avg, rv.extraction_warnings
                ORDER BY blocks_needing_review DESC
                """,
                (course_id,),
            )
            extraction_alerts = cur.fetchall()

    return {
        "course_id": str(course["id"]),
        "course_title": course["title"],
        "active_learners": learner_count,
        "objectives_difficulty": [
            {
                "objective_id": str(r["id"]),
                "title": r["title"],
                "assessed_learners": int(r["assessed_learners"] or 0),
                "avg_mastery": float(r["avg_mastery"]) if r["avg_mastery"] is not None else None,
                "struggling_count": int(r["struggling_count"] or 0),
            }
            for r in objectives_stats
        ],
        "extraction_alerts": [
            {
                "resource_id": str(r["resource_id"]),
                "title": r["title"],
                "version_id": str(r["version_id"]),
                "version_no": int(r["version_no"]),
                "extraction_confidence_avg": float(r["extraction_confidence_avg"]) if r["extraction_confidence_avg"] is not None else None,
                "extraction_warnings": r["extraction_warnings"] or [],
                "blocks_needing_review": int(r["blocks_needing_review"] or 0),
            }
            for r in extraction_alerts
        ],
    }
