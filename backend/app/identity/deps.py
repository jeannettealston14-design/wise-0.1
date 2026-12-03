"""Authentication dependencies, JWT verification, and verified org membership resolution."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional
import uuid

import jwt
from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.db import db_transaction
from app.core.security import decode_access_token

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthPrincipal:
    user_id: str
    email: str
    platform_role: str
    email_verified: bool
    active_org_id: Optional[str]
    requires_guardian_consent: bool
    account_status: str = "active"


def get_current_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    x_org_id: Optional[str] = Header(default=None, alias="X-Org-Id"),
) -> AuthPrincipal:
    """Verify JWT (Bearer header or HttpOnly cookie), user status, and backend-validated org membership (CDC §12.1).

    The browser NEVER directly injects app.org_id: any requested X-Org-Id is verified
    against active organization_memberships on the server before being placed in SET LOCAL.
    """
    raw_token = credentials.credentials if credentials and credentials.credentials else request.cookies.get("apm_access_token")
    if not raw_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentification requise.")

    try:
        payload = decode_access_token(raw_token)
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expirée.") from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Jeton invalide.") from exc

    user_id = str(payload.get("sub") or "")
    try:
        user_id = str(uuid.UUID(user_id))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Jeton invalide.") from exc

    explicit_org_id: Optional[str] = None
    if x_org_id is not None:
        try:
            explicit_org_id = str(uuid.UUID(x_org_id.strip()))
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="En-tête X-Org-Id invalide (UUID attendu).",
            ) from exc

    requested_org = explicit_org_id or payload.get("org_id")

    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT u.id, u.email, u.status, u.email_verified_at,
                       p.platform_role, p.requires_guardian_consent
                FROM users u
                LEFT JOIN user_profiles p ON p.user_id = u.id
                WHERE u.id = %s::uuid
                """,
                (user_id,),
            )
            user = cur.fetchone()
            if not user or user["status"] in ("suspended", "deleted"):
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Compte inactif ou supprimé.")

            verified_org_id: Optional[str] = None
            if requested_org:
                try:
                    cur.execute(
                        """
                        SELECT organization_id
                        FROM organization_memberships
                        WHERE user_id = %s::uuid
                          AND organization_id = %s::uuid
                          AND membership_status = 'active'
                        """,
                        (user_id, str(requested_org)),
                    )
                    mem = cur.fetchone()
                    if mem:
                        verified_org_id = str(mem["organization_id"])
                except Exception as exc:
                    if explicit_org_id is not None:
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN,
                            detail="Accès organisation refusé : vérification d'appartenance impossible.",
                        ) from exc
                    verified_org_id = None

                if explicit_org_id is not None and verified_org_id is None:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Accès organisation refusé : appartenance active requise.",
                    )

    return AuthPrincipal(
        user_id=str(user["id"]),
        email=str(user["email"]),
        platform_role=str(user["platform_role"] or "learner"),
        email_verified=user["email_verified_at"] is not None,
        active_org_id=verified_org_id,
        requires_guardian_consent=bool(user["requires_guardian_consent"]),
        account_status=str(user["status"]),
    )


def require_active_user(principal: AuthPrincipal = Depends(get_current_user)) -> AuthPrincipal:
    """Block accounts with status='pending' (unactivated) from AI, Admin, Guardian, and write endpoints."""
    if principal.account_status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Compte en attente d'activation : confirmez votre adresse e-mail avant d'accéder à cette action.",
        )
    return principal


def require_verified_user(principal: AuthPrincipal = Depends(require_active_user)) -> AuthPrincipal:
    """Enforce F-001: unverified accounts cannot publish or join shared courses."""
    if not principal.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Adresse e-mail non vérifiée : confirmez votre compte avant cette action (F-001).",
        )
    return principal


def require_roles(*allowed_roles: str):
    def _dep(principal: AuthPrincipal = Depends(require_active_user)) -> AuthPrincipal:
        if principal.platform_role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission refusée pour le rôle '{principal.platform_role}' (F-002).",
            )
        return principal

    return _dep
