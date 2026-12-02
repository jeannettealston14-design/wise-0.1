"""Database connection & strict PostgreSQL RLS transaction management.

Every query executes inside a transaction with:
- Role separation: app_runtime (API), app_worker (ingestion/scoring), app_admin (identity/memberships/audit).
- SET LOCAL app.user_id and SET LOCAL app.org_id set ONLY from backend-verified JWT/membership claims.
- Compatible with PgBouncer / psycopg_pool transaction pooling AND local PGlite socket mode.
"""

from __future__ import annotations

import atexit
import threading
import uuid
from contextlib import contextmanager
from typing import Dict, Iterator, Literal, Optional, Tuple

import psycopg
from psycopg.rows import dict_row

try:
    from psycopg_pool import ConnectionPool
except ImportError:  # pragma: no cover - optional fallback for stdlib-only environments
    ConnectionPool = None  # type: ignore[assignment,misc]

from app.core.config import get_settings

DbRole = Literal["app_runtime", "app_worker", "app_admin", "migrator"]

_VALID_ROLES = {"app_runtime", "app_worker", "app_admin"}
_ROLE_POOL_MAX_SIZE: Dict[str, int] = {
    "app_runtime": 8,
    "app_worker": 4,
    "app_admin": 3,
    "migrator": 2,
}
# PGlite single-user socket serializes wire queries cleanly when accessed through a lock.
_pglite_lock = threading.RLock()
_pool_lock = threading.Lock()
_pools: Dict[Tuple[str, str], "ConnectionPool"] = {}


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


def _get_pool(role: DbRole, dsn: str) -> Optional["ConnectionPool"]:
    if ConnectionPool is None:
        return None
    key = (role, dsn)
    with _pool_lock:
        pool = _pools.get(key)
        if pool is None:
            pool = ConnectionPool(
                conninfo=dsn,
                min_size=0,
                max_size=_ROLE_POOL_MAX_SIZE.get(role, 4),
                max_lifetime=1800.0,
                max_idle=300.0,
                timeout=5.0,
                kwargs={"row_factory": dict_row, "autocommit": False, "prepare_threshold": None},
                open=True,
            )
            _pools[key] = pool
        return pool


def close_pools() -> None:
    """Close all lazy per-role connection pools cleanly during shutdown."""
    with _pool_lock:
        for pool in _pools.values():
            try:
                pool.close()
            except Exception:
                pass
        _pools.clear()


atexit.register(close_pools)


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

    if settings.db_use_set_local_role:
        with _pglite_lock:
            conn = psycopg.connect(dsn, row_factory=dict_row, autocommit=False, prepare_threshold=None)
            try:
                with conn.cursor() as cur:
                    if role in _VALID_ROLES:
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
        return

    pool = _get_pool(role, dsn)
    if pool is not None:
        with pool.connection() as conn:
            try:
                with conn.cursor() as cur:
                    cur.execute("SELECT set_config('app.user_id', %s, true)", (safe_user,))
                    cur.execute("SELECT set_config('app.org_id', %s, true)", (safe_org,))
                yield conn
                conn.commit()
            except Exception:
                conn.rollback()
                raise
        return

    conn = psycopg.connect(dsn, row_factory=dict_row, autocommit=False, prepare_threshold=None)
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT set_config('app.user_id', %s, true)", (safe_user,))
            cur.execute("SELECT set_config('app.org_id', %s, true)", (safe_org,))
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def check_db_health() -> dict:
    """Verify PostgreSQL connectivity and pgvector extension presence without leaking internals."""
    try:
        with db_transaction(role="app_admin") as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
                cur.fetchone()
                cur.execute("SELECT extname FROM pg_extension WHERE extname IN ('pgcrypto','citext','vector') ORDER BY extname")
                exts = [str(r["extname"]) for r in cur.fetchall()]
                return {
                    "status": "ok",
                    "pgcrypto": "pgcrypto" in exts,
                    "citext": "citext" in exts,
                    "vector": "vector" in exts,
                }
    except Exception:
        return {"status": "error"}
