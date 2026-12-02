"""Cryptographic primitives, JWT tokens, password hashing and minor consent policy."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

try:
    import jwt
except ImportError:
    jwt = None  # type: ignore[assignment]

from app.core.config import get_settings

# Digital consent age thresholds by country (CDC §12.3 — never apply a single universal age).
# Reference: EU GDPR Art. 8 (13–16 depending on member state), Cameroon pilot requires legal review.
CONSENT_AGE_BAND_REQUIRES_GUARDIAN: Dict[str, set[str]] = {
    "CM": {"under_13", "13_15", "16_17"},  # Prudence maximale en pilote Cameroun avant avis juridique local
    "FR": {"under_13", "13_15"},           # RGPD France : 15 ans
    "DE": {"under_13", "13_15"},           # RGPD Allemagne : 16 ans (16_17 adulte numerique)
    "BE": {"under_13"},                    # RGPD Belgique : 13 ans
    "SN": {"under_13", "13_15", "16_17"},
    "CI": {"under_13", "13_15", "16_17"},
    "CA": {"under_13", "13_15"},
    "US": {"under_13"},
    "DEFAULT": {"under_13", "13_15", "16_17"},
}


_KNOWN_AGE_BANDS = {"under_13", "13_15", "16_17", "adult", "unspecified"}


def requires_guardian_consent(country_code: Optional[str], age_band: Optional[str]) -> bool:
    if not age_band or age_band == "unspecified" or age_band not in _KNOWN_AGE_BANDS:
        return True
    if age_band == "adult":
        return False
    code = (country_code or "DEFAULT").upper()
    bands = CONSENT_AGE_BAND_REQUIRES_GUARDIAN.get(code, CONSENT_AGE_BAND_REQUIRES_GUARDIAN["DEFAULT"])
    return age_band in bands


def hash_password(password: str) -> str:
    """Hash password with scrypt + 16-byte random salt."""
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt$16384$8$1${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored_hash: Optional[str]) -> bool:
    if not stored_hash:
        return False
    try:
        algo, n_s, r_s, p_s, salt_hex, dk_hex = stored_hash.split("$")
        if algo != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(dk_hex)
        derived = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n_s),
            r=int(r_s),
            p=int(p_s),
            dklen=len(expected),
        )
        return hmac.compare_digest(derived, expected)
    except Exception:
        return False


def sha256_hex(data: bytes | str) -> str:
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def generate_opaque_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def generate_invite_code(length: int = 8) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(length))


def create_access_token(
    *,
    user_id: str,
    email: str,
    platform_role: str,
    active_org_id: Optional[str] = None,
) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload: Dict[str, Any] = {
        "sub": user_id,
        "email": email,
        "role": platform_role,
        "org_id": active_org_id,
        "jti": str(uuid.uuid4()),
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.jwt_access_token_expire_minutes)).timestamp()),
        "type": "access",
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> Dict[str, Any]:
    settings = get_settings()
    payload = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
    if payload.get("type") != "access":
        raise jwt.InvalidTokenError("Token type must be access")
    return payload


def create_signed_download_token(storage_key: str, user_id: str, ttl_seconds: Optional[int] = None) -> str:
    settings = get_settings()
    ttl = ttl_seconds or settings.presigned_url_ttl_seconds
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "storage_key": storage_key,
        "exp": int((now + timedelta(seconds=ttl)).timestamp()),
        "type": "download",
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def verify_signed_download_token(token: str) -> Dict[str, Any]:
    settings = get_settings()
    payload = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
    if payload.get("type") != "download":
        raise jwt.InvalidTokenError("Invalid download token")
    return payload
