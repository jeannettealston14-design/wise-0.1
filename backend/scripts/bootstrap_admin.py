"""Explicit CLI bootstrap script to provision/promote an initial admin user cleanly (never via public signup)."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

# Allow running from repo root or backend/
_BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.core.db import db_transaction  # noqa: E402
from app.core.security import hash_password  # noqa: E402


def bootstrap_admin(*, email: str, password: str, display_name: str = "Administrateur") -> str:
    """Create or promote an admin account via privileged app_admin DB role."""
    if not email or "@" not in email:
        raise ValueError("BOOTSTRAP_ADMIN_EMAIL invalide.")
    if len(password) < 12:
        raise ValueError("BOOTSTRAP_ADMIN_PASSWORD doit contenir au moins 12 caractères.")

    pw_hash = hash_password(password)
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM users WHERE lower(email) = lower(%s)", (email,))
            existing = cur.fetchone()
            if existing:
                uid = str(existing["id"])
                cur.execute(
                    """
                    UPDATE users
                    SET password_hash = %s, status = 'active',
                        email_verified_at = COALESCE(email_verified_at, now()),
                        failed_login_attempts = 0, locked_until = NULL, updated_at = now()
                    WHERE id = %s::uuid
                    """,
                    (pw_hash, uid),
                )
                cur.execute(
                    """
                    UPDATE user_profiles
                    SET platform_role = 'admin', requires_guardian_consent = false, updated_at = now()
                    WHERE user_id = %s::uuid
                    """,
                    (uid,),
                )
            else:
                cur.execute(
                    """
                    INSERT INTO users (email, password_hash, status, email_verified_at)
                    VALUES (%s, %s, 'active', now())
                    RETURNING id
                    """,
                    (email, pw_hash),
                )
                uid = str(cur.fetchone()["id"])
                cur.execute(
                    """
                    INSERT INTO user_profiles (
                        user_id, display_name, preferred_language, country_code,
                        age_band, requires_guardian_consent, platform_role
                    )
                    VALUES (%s::uuid, %s, 'fr', 'FR', 'adult', false, 'admin')
                    """,
                    (uid, display_name),
                )

            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'admin.bootstrap', 'user', %s::uuid, %s::jsonb)
                """,
                (uid, uid, json.dumps({"email": email})),
            )
    return uid


def main() -> int:
    parser = argparse.ArgumentParser(description="Provision or promote an admin user safely outside public signup.")
    parser.add_argument("--email", default=os.getenv("BOOTSTRAP_ADMIN_EMAIL", ""))
    parser.add_argument("--password", default=os.getenv("BOOTSTRAP_ADMIN_PASSWORD", ""))
    parser.add_argument("--display-name", default=os.getenv("BOOTSTRAP_ADMIN_NAME", "Administrateur"))
    args = parser.parse_args()
    uid = bootstrap_admin(email=args.email, password=args.password, display_name=args.display_name)
    print(f"Admin account ready: {uid}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
