"""Database connection & strict PostgreSQL RLS transaction management.

Every query executes inside a transaction with:
- Role separation: app_runtime (API), app_worker (ingestion/scoring), app_admin (identity/memberships/audit).
- SET LOCAL app.user_id and SET LOCAL app.org_id set ONLY from backend-verified JWT/membership claims.
- Compatible with PgBouncer transaction pooling AND local PGlite socket mode.
"""

from __future__ import annotations

import threading
import uuid
from contextlib import contextmanager
from typing import Iterator, Literal, Optional

import psycopg
from psycopg.rows import dict_row

from app.core.config import get_settings

DbRole = Literal["app_runtime", "app_worker", "app_admin", "migrator"]

_VALID_ROLES = {"app_runtime", "app_worker", "app_admin"}
# PGlite single-user socket serializes wire queries cleanly when accessed through a lock.
_pglite_lock = threading.RLock()


def _validate_uuid(value: Optional[str]) -> str:
    if not value:
        return ""
    return str(uuid.UUID(str(value)))


def _dsn_for_role(role: DbRole) -> str:
    settings = get_settings()
    if settings.db_use_set_local_role:
        return settings.database_migrator_url
    if role == "app_runtime":
        return settings.database_url
    if role == "app_worker":
        return settings.database_worker_url
    if role == "app_admin":
        return settings.database_admin_url
    return settings.database_migrator_url


@contextmanager
def db_transaction(
    *,
    role: DbRole = "app_runtime",
    user_id: Optional[str] = None,
    org_id: Optional[str] = None,
) -> Iterator[psycopg.Connection]:
    """Open a PostgreSQL transaction scoped to a specific DB role and verified RLS claims.

    NEVER trusts client-provided org_id or user_id without prior backend verification.
    """
    settings = get_settings()
    safe_user = _validate_uuid(user_id)
    safe_org = _validate_uuid(org_id)
    dsn = _dsn_for_role(role)

    lock_ctx = _pglite_lock if settings.db_use_set_local_role else _NullLock()
    with lock_ctx:
        conn = psycopg.connect(dsn, row_factory=dict_row, autocommit=False)
        try:
            with conn.cursor() as cur:
                if settings.db_use_set_local_role and role in _VALID_ROLES:
                    # Enforces non-owner, NOBYPASSRLS role inside the transaction.
                    cur.execute(f"SET LOCAL ROLE {role}")
                cur.execute("SELECT set_config('app.user_id', %s, true)", (safe_user,))
                cur.execute("SELECT set_config('app.org_id', %s, true)", (safe_org,))
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


class _NullLock:
    def __enter__(self) -> None:
        return None

    def __exit__(self, exc_type, exc, tb) -> None:
        return None


def check_db_health() -> dict:
    """Verify PostgreSQL connectivity and pgvector extension presence."""
    try:
        with db_transaction(role="app_admin") as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT current_user AS role_name, version() AS pg_version")
                row = cur.fetchone()
                cur.execute("SELECT extname, extversion FROM pg_extension WHERE extname IN ('pgcrypto','citext','vector') ORDER BY extname")
                exts = {r["extname"]: r["extversion"] for r in cur.fetchall()}
                return {
                    "status": "ok",
                    "role": row["role_name"],
                    "pg_version": row["pg_version"],
                    "extensions": exts,
                }
    except Exception as exc:
        return {"status": "error", "detail": str(exc)}
