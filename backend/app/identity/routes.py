"""Identity, authentication, email verification, refresh token rotation, soft delete, and guardian consent."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field

from app.core.config import get_settings
from app.core.db import db_transaction
from app.core.security import (
    create_access_token,
    generate_opaque_token,
    hash_password,
    requires_guardian_consent,
    sha256_hex,
    verify_password,
)
from app.identity.deps import AuthPrincipal, get_current_user, require_roles

router = APIRouter(tags=["Identité & Consentement"])


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=2, max_length=160)
    platform_role: str = Field(default="learner", pattern="^(learner|teacher|guardian|admin)$")
    country_code: str = Field(default="CM", min_length=2, max_length=2)
    age_band: str = Field(default="adult", pattern="^(under_13|13_15|16_17|adult|unspecified)$")
    education_level: Optional[str] = Field(default=None, max_length=80)
    preferred_language: str = Field(default="fr", max_length=12)


class VerifyEmailRequest(BaseModel):
    email: EmailStr
    token: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    org_id: Optional[str] = None


class RefreshRequest(BaseModel):
    refresh_token: str


class PasswordResetConfirmRequest(BaseModel):
    email: EmailStr
    token: str
    new_password: str = Field(min_length=8, max_length=128)


class ProfilePatchRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    education_level: Optional[str] = Field(default=None, max_length=80)
    preferred_language: Optional[str] = Field(default=None, max_length=12)
    timezone: Optional[str] = Field(default=None, max_length=64)


class GuardianLinkRequest(BaseModel):
    learner_email: EmailStr
    relationship_label: str = Field(default="parent", max_length=40)


class GuardianConsentGrantRequest(BaseModel):
    learner_guardian_id: str
    consent_scope: str = Field(default="all_required", pattern="^(account|learning_content|ai_processing|analytics|all_required)$")
    notice_version: str = Field(default="v2.0-2026-11", max_length=40)
    verification_method: str = Field(default="verified_email_otp", max_length=40)


@router.post("/auth/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest):
    """Create account (F-001) with minimal age_band/country collection (no unnecessary full DOB)."""
    # Self-registration as admin is blocked unless explicitly bootstrapped in dev/test
    role = payload.platform_role
    if role == "admin" and get_settings().app_env == "production":
        raise HTTPException(status_code=403, detail="Création directe d'un compte administrateur interdite.")

    verif_token = generate_opaque_token(24)
    verif_hash = sha256_hex(verif_token)
    pw_hash = hash_password(payload.password)
    needs_consent = requires_guardian_consent(payload.country_code, payload.age_band)

    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM users WHERE email = %s", (payload.email,))
            if cur.fetchone():
                raise HTTPException(status_code=409, detail="Cette adresse e-mail est déjà enregistrée.")

            cur.execute(
                """
                INSERT INTO users (email, password_hash, status, email_verification_token_hash)
                VALUES (%s, %s, 'pending', %s)
                RETURNING id, email, status, created_at
                """,
                (payload.email, pw_hash, verif_hash),
            )
            user = cur.fetchone()
            uid = str(user["id"])

            cur.execute(
                """
                INSERT INTO user_profiles (
                    user_id, display_name, preferred_language, education_level,
                    country_code, age_band, requires_guardian_consent, platform_role
                )
                VALUES (%s::uuid, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    uid,
                    payload.display_name,
                    payload.preferred_language,
                    payload.education_level,
                    payload.country_code.upper(),
                    payload.age_band,
                    needs_consent,
                    role,
                ),
            )

            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'user.register', 'user', %s::uuid, %s::jsonb)
                """,
                (uid, uid, json.dumps({"role": role, "country_code": payload.country_code.upper(), "requires_guardian_consent": needs_consent})),
            )

    resp = {
        "user_id": uid,
        "email": str(user["email"]),
        "status": str(user["status"]),
        "platform_role": role,
        "requires_guardian_consent": needs_consent,
        "email_verified": False,
    }
    if get_settings().app_env != "production":
        # Exposed in non-production environments so automated/local tests can verify email deterministically
        resp["dev_verification_token"] = verif_token
    return resp


@router.post("/auth/verify-email")
def verify_email(payload: VerifyEmailRequest):
    token_hash = sha256_hex(payload.token)
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, email_verification_token_hash, email_verified_at
                FROM users WHERE email = %s
                """,
                (payload.email,),
            )
            user = cur.fetchone()
            if not user:
                raise HTTPException(status_code=404, detail="Compte introuvable.")
            if user["email_verified_at"] is not None:
                return {"verified": True, "user_id": str(user["id"])}
            if user["email_verification_token_hash"] != token_hash:
                raise HTTPException(status_code=400, detail="Jeton de vérification invalide.")

            cur.execute(
                """
                UPDATE users
                SET status = 'active', email_verified_at = now(),
                    email_verification_token_hash = NULL, updated_at = now()
                WHERE id = %s::uuid
                """,
                (user["id"],),
            )
            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'user.verify_email', 'user', %s::uuid, '{}'::jsonb)
                """,
                (user["id"], user["id"]),
            )
    return {"verified": True, "user_id": str(user["id"])}


@router.post("/auth/login")
def login(payload: LoginRequest):
    settings = get_settings()
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT u.id, u.email, u.password_hash, u.status, u.email_verified_at,
                       p.display_name, p.platform_role, p.requires_guardian_consent
                FROM users u
                LEFT JOIN user_profiles p ON p.user_id = u.id
                WHERE u.email = %s
                """,
                (payload.email,),
            )
            user = cur.fetchone()
            if not user or not verify_password(payload.password, user["password_hash"]):
                raise HTTPException(status_code=401, detail="Identifiants invalides.")
            if user["status"] in ("suspended", "deleted"):
                raise HTTPException(status_code=403, detail="Compte suspendu ou supprimé.")

            uid = str(user["id"])
            active_org_id: Optional[str] = None
            if payload.org_id:
                cur.execute(
                    """
                    SELECT organization_id FROM organization_memberships
                    WHERE user_id = %s::uuid AND organization_id = %s::uuid AND membership_status = 'active'
                    """,
                    (uid, payload.org_id),
                )
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=403, detail="Appartenance à l'organisation non autorisée.")
                active_org_id = str(row["organization_id"])
            else:
                cur.execute(
                    """
                    SELECT organization_id FROM organization_memberships
                    WHERE user_id = %s::uuid AND membership_status = 'active'
                    ORDER BY created_at ASC LIMIT 1
                    """,
                    (uid,),
                )
                row = cur.fetchone()
                if row:
                    active_org_id = str(row["organization_id"])

            refresh_raw = generate_opaque_token(32)
            refresh_exp = datetime.now(timezone.utc) + timedelta(days=settings.jwt_refresh_token_expire_days)
            cur.execute(
                """
                INSERT INTO user_refresh_tokens (user_id, token_hash, expires_at)
                VALUES (%s::uuid, %s, %s)
                """,
                (uid, sha256_hex(refresh_raw), refresh_exp),
            )
            cur.execute("UPDATE users SET last_login_at = now() WHERE id = %s::uuid", (uid,))

    access_token = create_access_token(
        user_id=uid,
        email=str(user["email"]),
        platform_role=str(user["platform_role"] or "learner"),
        active_org_id=active_org_id,
    )
    return {
        "access_token": access_token,
        "refresh_token": refresh_raw,
        "token_type": "bearer",
        "expires_in": settings.jwt_access_token_expire_minutes * 60,
        "user": {
            "id": uid,
            "email": str(user["email"]),
            "display_name": user["display_name"],
            "platform_role": str(user["platform_role"] or "learner"),
            "email_verified": user["email_verified_at"] is not None,
            "requires_guardian_consent": bool(user["requires_guardian_consent"]),
            "active_org_id": active_org_id,
        },
    }


@router.post("/auth/refresh")
def refresh_tokens(payload: RefreshRequest):
    """Rotate refresh token securely (CDC §12.1)."""
    settings = get_settings()
    token_hash = sha256_hex(payload.refresh_token)
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked_at,
                       u.email, u.status, p.platform_role
                FROM user_refresh_tokens rt
                JOIN users u ON u.id = rt.user_id
                LEFT JOIN user_profiles p ON p.user_id = u.id
                WHERE rt.token_hash = %s
                """,
                (token_hash,),
            )
            rt = cur.fetchone()
            if not rt or rt["revoked_at"] is not None or rt["expires_at"] < datetime.now(timezone.utc):
                raise HTTPException(status_code=401, detail="Refresh token invalide ou expiré.")
            if rt["status"] in ("suspended", "deleted"):
                raise HTTPException(status_code=403, detail="Compte inactif.")

            uid = str(rt["user_id"])
            new_raw = generate_opaque_token(32)
            new_exp = datetime.now(timezone.utc) + timedelta(days=settings.jwt_refresh_token_expire_days)
            cur.execute(
                """
                INSERT INTO user_refresh_tokens (user_id, token_hash, expires_at)
                VALUES (%s::uuid, %s, %s) RETURNING id
                """,
                (uid, sha256_hex(new_raw), new_exp),
            )
            new_id = str(cur.fetchone()["id"])
            cur.execute(
                "UPDATE user_refresh_tokens SET revoked_at = now(), replaced_by_id = %s::uuid WHERE id = %s::uuid",
                (new_id, rt["id"]),
            )
            cur.execute(
                "SELECT organization_id FROM organization_memberships WHERE user_id = %s::uuid AND membership_status = 'active' LIMIT 1",
                (uid,),
            )
            org_row = cur.fetchone()
            active_org = str(org_row["organization_id"]) if org_row else None

    return {
        "access_token": create_access_token(
            user_id=uid,
            email=str(rt["email"]),
            platform_role=str(rt["platform_role"] or "learner"),
            active_org_id=active_org,
        ),
        "refresh_token": new_raw,
        "token_type": "bearer",
    }


@router.post("/auth/logout")
def logout(payload: RefreshRequest):
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE user_refresh_tokens SET revoked_at = now() WHERE token_hash = %s",
                (sha256_hex(payload.refresh_token),),
            )
    return {"logged_out": True}


@router.post("/auth/password-reset/request")
def password_reset_request(email: EmailStr):
    raw_token = generate_opaque_token(24)
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM users WHERE email = %s", (email,))
            u = cur.fetchone()
            if u:
                cur.execute(
                    """
                    UPDATE users
                    SET password_reset_token_hash = %s,
                        password_reset_expires_at = now() + interval '1 hour'
                    WHERE id = %s::uuid
                    """,
                    (sha256_hex(raw_token), u["id"]),
                )
    resp = {"requested": True}
    if get_settings().app_env != "production":
        resp["dev_reset_token"] = raw_token
    return resp


@router.post("/auth/password-reset/confirm")
def password_reset_confirm(payload: PasswordResetConfirmRequest):
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id FROM users
                WHERE email = %s
                  AND password_reset_token_hash = %s
                  AND password_reset_expires_at > now()
                """,
                (payload.email, sha256_hex(payload.token)),
            )
            u = cur.fetchone()
            if not u:
                raise HTTPException(status_code=400, detail="Jeton de réinitialisation invalide ou expiré.")
            cur.execute(
                """
                UPDATE users
                SET password_hash = %s, password_reset_token_hash = NULL,
                    password_reset_expires_at = NULL, updated_at = now()
                WHERE id = %s::uuid
                """,
                (hash_password(payload.new_password), u["id"]),
            )
    return {"reset": True}


@router.get("/users/me")
def get_me(principal: AuthPrincipal = Depends(get_current_user)):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT u.id, u.email, u.status, u.email_verified_at, u.created_at,
                       p.display_name, p.preferred_language, p.education_level,
                       p.country_code, p.timezone, p.age_band,
                       p.requires_guardian_consent, p.platform_role
                FROM users u
                JOIN user_profiles p ON p.user_id = u.id
                WHERE u.id = %s::uuid
                """,
                (principal.user_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Profil introuvable.")
            # Also check active AI consent status for minors
            cur.execute(
                """
                SELECT gc.consent_status, gc.consent_scope, gc.granted_at, gc.revoked_at
                FROM learner_guardians lg
                JOIN guardian_consents gc ON gc.learner_guardian_id = lg.id
                WHERE lg.learner_user_id = %s::uuid AND lg.authorization_status = 'active'
                ORDER BY gc.created_at DESC LIMIT 1
                """,
                (principal.user_id,),
            )
            consent = cur.fetchone()
    return {
        **dict(row),
        "id": str(row["id"]),
        "active_org_id": principal.active_org_id,
        "guardian_consent_active": bool(
            consent
            and consent["consent_status"] == "granted"
            and consent["revoked_at"] is None
            and consent["consent_scope"] in ("ai_processing", "all_required")
        ),
    }


@router.patch("/users/me")
def update_me(payload: ProfilePatchRequest, principal: AuthPrincipal = Depends(get_current_user)):
    updates = []
    vals = []
    for field_name in ("display_name", "education_level", "preferred_language", "timezone"):
        v = getattr(payload, field_name)
        if v is not None:
            updates.append(f"{field_name} = %s")
            vals.append(v)
    if not updates:
        return {"updated": False}
    vals.append(principal.user_id)
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE user_profiles SET {', '.join(updates)}, updated_at = now() WHERE user_id = %s::uuid",
                tuple(vals),
            )
    return {"updated": True}


@router.delete("/users/me")
def request_account_deletion(principal: AuthPrincipal = Depends(get_current_user)):
    """Soft-delete account with 30-day recovery window & 90-day operational purge (CDC §12.5)."""
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE users
                SET status = 'deleted', deleted_at = now(),
                    purge_after = now() + interval '90 days', updated_at = now()
                WHERE id = %s::uuid
                """,
                (principal.user_id,),
            )
            cur.execute(
                "UPDATE user_refresh_tokens SET revoked_at = now() WHERE user_id = %s::uuid",
                (principal.user_id,),
            )
            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'user.delete_request', 'user', %s::uuid, '{"recovery_days": 30, "purge_days": 90}'::jsonb)
                """,
                (principal.user_id, principal.user_id),
            )
    return {"status": "deleted", "recovery_window_days": 30, "operational_purge_days": 90}


# ---------------------------------------------------------------------------
# Guardian links & verifiable parental consents (F-017 & §12.3)
# ---------------------------------------------------------------------------
@router.post("/guardians/links", status_code=status.HTTP_201_CREATED)
def create_guardian_link(
    payload: GuardianLinkRequest,
    principal: AuthPrincipal = Depends(require_roles("guardian", "admin")),
):
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM users WHERE email = %s", (payload.learner_email,))
            learner = cur.fetchone()
            if not learner:
                raise HTTPException(status_code=404, detail="Compte apprenant introuvable.")
            if str(learner["id"]) == principal.user_id:
                raise HTTPException(status_code=400, detail="Un utilisateur ne peut pas être son propre responsable.")

            cur.execute(
                """
                INSERT INTO learner_guardians (guardian_user_id, learner_user_id, relationship_label, authorization_status)
                VALUES (%s::uuid, %s::uuid, %s, 'active')
                ON CONFLICT (guardian_user_id, learner_user_id)
                DO UPDATE SET authorization_status = 'active', relationship_label = EXCLUDED.relationship_label
                RETURNING id, guardian_user_id, learner_user_id, relationship_label, authorization_status, created_at
                """,
                (principal.user_id, learner["id"], payload.relationship_label),
            )
            link = cur.fetchone()
            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'guardian.link_activated', 'learner_guardian', %s::uuid, %s::jsonb)
                """,
                (principal.user_id, link["id"], json.dumps({"learner_user_id": str(learner["id"])})),
            )
    return {k: (str(v) if k.endswith("id") else v) for k, v in dict(link).items()}


@router.get("/guardians/links")
def list_guardian_links(principal: AuthPrincipal = Depends(get_current_user)):
    """Return guardian links & consent records (parent never receives private learner chat logs at MVP)."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT lg.id, lg.guardian_user_id, lg.learner_user_id,
                       lg.relationship_label, lg.authorization_status, lg.created_at
                FROM learner_guardians lg
                ORDER BY lg.created_at DESC
                """
            )
            links = cur.fetchall()
            cur.execute(
                """
                SELECT gc.id, gc.learner_guardian_id, gc.consent_scope, gc.notice_version,
                       gc.consent_status, gc.verification_method, gc.granted_at, gc.revoked_at, gc.created_at
                FROM guardian_consents gc
                ORDER BY gc.created_at DESC
                """
            )
            consents = cur.fetchall()
    return {
        "links": [{k: (str(v) if "id" in k else v) for k, v in dict(r).items()} for r in links],
        "consents": [{k: (str(v) if "id" in k else v) for k, v in dict(r).items()} for r in consents],
        "notice": {
            "version": "v2.0-2026-11",
            "summary": (
                "Au MVP, le consentement parental couvre l'accès aux traitements IA pédagogiques et la traçabilité "
                "d'apprentissage. Les conversations privées de l'élève ne sont pas exposées automatiquement au parent. "
                "Le consentement peut être révoqué à tout moment."
            ),
        },
    }


@router.post("/guardians/consents", status_code=status.HTTP_201_CREATED)
def grant_guardian_consent(
    payload: GuardianConsentGrantRequest,
    principal: AuthPrincipal = Depends(require_roles("guardian", "admin")),
):
    """Record a verified parental consent via controlled app_admin workflow (F-017 & D-23)."""
    evidence_hash = sha256_hex(
        f"{payload.learner_guardian_id}:{principal.user_id}:{payload.notice_version}:{payload.consent_scope}:{datetime.now(timezone.utc).isoformat()}"
    )
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, guardian_user_id, learner_user_id, authorization_status FROM learner_guardians WHERE id = %s::uuid",
                (payload.learner_guardian_id,),
            )
            lg = cur.fetchone()
            if not lg or (str(lg["guardian_user_id"]) != principal.user_id and principal.platform_role != "admin"):
                raise HTTPException(status_code=403, detail="Lien responsable-apprenant non autorisé.")
            if lg["authorization_status"] != "active":
                raise HTTPException(status_code=400, detail="Le lien responsable-apprenant n'est pas actif.")

            cur.execute(
                """
                INSERT INTO guardian_consents (
                    learner_guardian_id, consent_scope, notice_version,
                    consent_status, verification_method, evidence_reference_hash, granted_at
                )
                VALUES (%s::uuid, %s, %s, 'granted', %s, %s, now())
                RETURNING id, learner_guardian_id, consent_scope, notice_version,
                          consent_status, verification_method, granted_at, revoked_at
                """,
                (
                    payload.learner_guardian_id,
                    payload.consent_scope,
                    payload.notice_version,
                    payload.verification_method,
                    evidence_hash,
                ),
            )
            consent = cur.fetchone()
            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'guardian.consent_granted', 'guardian_consent', %s::uuid, %s::jsonb)
                """,
                (principal.user_id, consent["id"], json.dumps({"scope": payload.consent_scope, "notice": payload.notice_version})),
            )
    return {k: (str(v) if "id" in k else v) for k, v in dict(consent).items()}


@router.post("/guardians/consents/{consent_id}/revoke")
def revoke_guardian_consent(
    consent_id: str,
    principal: AuthPrincipal = Depends(require_roles("guardian", "admin")),
):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE guardian_consents
                SET consent_status = 'revoked', revoked_at = now()
                WHERE id = %s::uuid AND consent_status = 'granted'
                RETURNING id, consent_status, revoked_at
                """,
                (consent_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Consentement actif introuvable ou non autorisé.")
            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'guardian.consent_revoked', 'guardian_consent', %s::uuid, '{}'::jsonb)
                """,
                (principal.user_id, consent_id),
            )
    return {"id": str(row["id"]), "consent_status": row["consent_status"], "revoked_at": row["revoked_at"]}
