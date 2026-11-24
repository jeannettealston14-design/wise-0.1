"""Organizations & RBAC-controlled organization memberships (CDC §3.1, §12.2)."""

from __future__ import annotations

import json
import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field

from app.core.db import db_transaction
from app.identity.deps import AuthPrincipal, get_current_user, require_verified_user

router = APIRouter(prefix="/organizations", tags=["Organisations"])


class CreateOrgRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    type: str = Field(default="school", pattern="^(school|university|training_center|company|family|other)$")
    country_code: Optional[str] = Field(default="CM", min_length=2, max_length=2)


class AddMemberRequest(BaseModel):
    email: EmailStr
    member_role: str = Field(default="learner", pattern="^(owner|admin|teacher|learner|guardian|support)$")


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "org"
    return base[:150]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_organization(payload: CreateOrgRequest, principal: AuthPrincipal = Depends(require_verified_user)):
    slug = f"{_slugify(payload.name)}-{principal.user_id[:6]}"
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO organizations (name, slug, type, country_code, created_by)
                VALUES (%s, %s, %s, %s, %s::uuid)
                RETURNING id, name, slug, type, country_code, created_at
                """,
                (payload.name, slug, payload.type, (payload.country_code or "CM").upper(), principal.user_id),
            )
            org = cur.fetchone()
            cur.execute(
                """
                INSERT INTO organization_memberships (organization_id, user_id, member_role, membership_status, joined_at)
                VALUES (%s::uuid, %s::uuid, 'owner', 'active', now())
                """,
                (org["id"], principal.user_id),
            )
            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'organization.create', 'organization', %s::uuid, %s::jsonb)
                """,
                (principal.user_id, org["id"], json.dumps({"name": payload.name})),
            )
    return {**dict(org), "id": str(org["id"])}


@router.get("")
def list_my_organizations(principal: AuthPrincipal = Depends(get_current_user)):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT om.organization_id, om.member_role, om.membership_status, om.joined_at
                FROM organization_memberships om
                WHERE om.user_id = %s::uuid
                """,
                (principal.user_id,),
            )
            mems = cur.fetchall()
    # Fetch org details via verified membership IDs
    org_ids = [str(m["organization_id"]) for m in mems]
    if not org_ids:
        return {"organizations": []}
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, name, slug, type, country_code, created_at FROM organizations WHERE id = ANY(%s::uuid[])",
                (org_ids,),
            )
            orgs = {str(r["id"]): dict(r) for r in cur.fetchall()}

    result = []
    for m in mems:
        oid = str(m["organization_id"])
        if oid in orgs:
            result.append({**orgs[oid], "id": oid, "member_role": m["member_role"], "membership_status": m["membership_status"]})
    return {"organizations": result}


@router.post("/{org_id}/members", status_code=status.HTTP_201_CREATED)
def add_organization_member(
    org_id: str,
    payload: AddMemberRequest,
    principal: AuthPrincipal = Depends(require_verified_user),
):
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            # Verify actor is owner or admin of the target organization
            cur.execute(
                """
                SELECT member_role FROM organization_memberships
                WHERE organization_id = %s::uuid AND user_id = %s::uuid AND membership_status = 'active'
                """,
                (org_id, principal.user_id),
            )
            actor_mem = cur.fetchone()
            if not actor_mem or actor_mem["member_role"] not in ("owner", "admin"):
                if principal.platform_role != "admin":
                    raise HTTPException(status_code=403, detail="Seul un administrateur de l'organisation peut ajouter des membres.")

            cur.execute("SELECT id FROM users WHERE email = %s", (payload.email,))
            target = cur.fetchone()
            if not target:
                raise HTTPException(status_code=404, detail="Utilisateur introuvable.")

            cur.execute(
                """
                INSERT INTO organization_memberships (organization_id, user_id, member_role, membership_status, joined_at)
                VALUES (%s::uuid, %s::uuid, %s, 'active', now())
                ON CONFLICT (organization_id, user_id)
                DO UPDATE SET member_role = EXCLUDED.member_role, membership_status = 'active'
                RETURNING id, organization_id, user_id, member_role, membership_status
                """,
                (org_id, target["id"], payload.member_role),
            )
            mem = cur.fetchone()
    return {k: (str(v) if "id" in k else v) for k, v in dict(mem).items()}


@router.get("/{org_id}/members")
def list_organization_members(org_id: str, principal: AuthPrincipal = Depends(get_current_user)):
    if principal.active_org_id != org_id and principal.platform_role != "admin":
        raise HTTPException(status_code=403, detail="Accès refusé hors de l'organisation active.")
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, organization_id, user_id, member_role, membership_status, joined_at
                FROM organization_memberships
                WHERE organization_id = %s::uuid
                ORDER BY created_at ASC
                """,
                (org_id,),
            )
            rows = cur.fetchall()
    return {"members": [{k: (str(v) if "id" in k else v) for k, v in dict(r).items()} for r in rows]}
