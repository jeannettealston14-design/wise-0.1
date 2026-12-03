"""Pure Python + psycopg PostgreSQL migration runner (000 -> 008).

Applies the sequential schema, hardening, convergence, Lot C/D, and v2.5.1 ISO
hardening migrations without requiring the external `psql` CLI binary, tracks
applied versions idempotently in `app.schema_migrations`, and verifies 49 public
tables with 100% ENABLE + FORCE ROW LEVEL SECURITY.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import sys
from pathlib import Path

import psycopg

DEFAULT_DSN = "postgresql://postgres:postgres@localhost:5432/agent_pedagogique"
DEFAULT_MIGRATIONS_DIR = Path(__file__).resolve().parents[1] / "backend" / "migrations"


def _count_public_tables(conn: psycopg.Connection) -> int:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT count(*)
            FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
            """
        )
        row = cur.fetchone()
        return int(row[0]) if row else 0


def _count_tables_missing_rls(conn: psycopg.Connection) -> list[str]:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT c.relname
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public'
              AND c.relkind = 'r'
              AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)
            ORDER BY c.relname
            """
        )
        return [str(r[0]) for r in cur.fetchall()]


def _pgcrypto_available(conn: psycopg.Connection) -> bool:
    with conn.cursor() as cur:
        cur.execute("SELECT 1 FROM pg_available_extensions WHERE name = 'pgcrypto'")
        return cur.fetchone() is not None


def _ensure_schema_migrations_table(conn: psycopg.Connection) -> None:
    with conn.cursor() as cur:
        cur.execute("CREATE SCHEMA IF NOT EXISTS app")
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS app.schema_migrations (
                version     text PRIMARY KEY,
                checksum    text NOT NULL,
                applied_at  timestamptz NOT NULL DEFAULT now()
            )
            """
        )


def _get_applied_checksum(conn: psycopg.Connection, version: str) -> str | None:
    with conn.cursor() as cur:
        cur.execute("SELECT checksum FROM app.schema_migrations WHERE version = %s", (version,))
        row = cur.fetchone()
        return str(row[0]) if row else None


def _record_applied_migration(conn: psycopg.Connection, version: str, checksum: str) -> None:
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO app.schema_migrations (version, checksum)
            VALUES (%s, %s)
            ON CONFLICT (version) DO NOTHING
            """,
            (version, checksum),
        )


def _split_sql_statements(sql: str) -> list[str]:
    """Split a PostgreSQL script into individual statements, preserving $$ dollar-quoted blocks."""
    stmts: list[str] = []
    buf: list[str] = []
    in_dollar = False
    tag: str | None = None
    in_single_quote = False
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        if not in_dollar and ch == "'" and (i == 0 or sql[i - 1] != "\\"):
            in_single_quote = not in_single_quote
            buf.append(ch)
            i += 1
            continue
        if not in_single_quote and ch == "$":
            j = i + 1
            while j < n and (sql[j].isalnum() or sql[j] == "_"):
                j += 1
            if j < n and sql[j] == "$":
                found_tag = sql[i : j + 1]
                if not in_dollar:
                    in_dollar = True
                    tag = found_tag
                elif found_tag == tag:
                    in_dollar = False
                    tag = None
                buf.append(found_tag)
                i = j + 1
                continue
        if not in_single_quote and not in_dollar and sql[i : i + 2] == "--":
            nl = sql.find("\n", i)
            i = n if nl == -1 else nl + 1
            continue
        if not in_single_quote and not in_dollar and ch == ";":
            stmt = "".join(buf).strip()
            if stmt:
                stmts.append(stmt)
            buf = []
            i += 1
            continue
        buf.append(ch)
        i += 1
    tail = "".join(buf).strip()
    if tail:
        stmts.append(tail)
    return stmts


def _exec_sql_file(
    conn: psycopg.Connection,
    path: Path,
    *,
    skip_pgcrypto: bool = False,
    statement_by_statement: bool = False,
) -> None:
    sql = path.read_text(encoding="utf-8")
    if skip_pgcrypto:
        sql = "\n".join(
            line for line in sql.splitlines()
            if line.strip().lower() != "create extension if not exists pgcrypto;"
        )
    with conn.cursor() as cur:
        if statement_by_statement:
            for stmt in _split_sql_statements(sql):
                cur.execute(stmt)
        else:
            cur.execute(sql)
            while cur.nextset():
                pass


def run_migrations(dsn: str, migrations_dir: Path) -> None:
    """Execute migrations 000 -> 008 sequentially & idempotently and verify schema & RLS."""
    use_set_local_role = os.getenv("DB_USE_SET_LOCAL_ROLE", "").lower() in {"1", "true", "yes"}

    steps: list[tuple[str, int | None, bool, str]] = [
        ("000_create_roles.sql", None, True, "Create non-owner NOBYPASSRLS roles"),
        ("001_schema_postgresql_v1.0.sql", 30, True, "Apply v1.0 schema (30 tables)"),
        ("002_MPD_PostgreSQL_v2.0_migration.sql", 37, True, "Apply v2.0 migration (37 tables + RLS)"),
        ("003_v2_0_1_p0_hardening.sql", 39, True, "Apply v2.0.1 P0 hardening (39 tables)"),
        ("004_v2_1_security_hardening.sql", None, True, "Apply v2.1 security hardening"),
        ("005_v2_2_convergence_and_rls_hardening.sql", 45, True, "Apply v2.2 convergence & RLS hardening (45 tables)"),
        ("006_v2_4_lot_c_sheets_exams_diagrams.sql", 48, True, "Apply v2.4 Lot C sheets, exams & diagrams (48 tables)"),
        ("007_v2_5_lot_d_cognitive_sessions.sql", 49, True, "Apply v2.5 Lot D active recall sessions (49 tables)"),
        ("008_v2_5_1_iso_hardening.sql", 49, True, "Apply v2.5.1 ISO hardening (49 tables)"),
    ]

    with psycopg.connect(dsn, autocommit=True, prepare_threshold=None) as conn:
        _ensure_schema_migrations_table(conn)
        skip_pgcrypto = use_set_local_role and not _pgcrypto_available(conn)
        for idx, (filename, expected_exact_tables, required, label) in enumerate(steps, start=1):
            sql_path = migrations_dir / filename
            if not sql_path.exists():
                if required:
                    raise FileNotFoundError(f"Required migration missing: {sql_path}")
                print(f"[{idx}/{len(steps)}] Skipping {filename} (not present)")
                continue

            checksum = hashlib.sha256(sql_path.read_bytes()).hexdigest()
            existing_checksum = _get_applied_checksum(conn, filename)
            if existing_checksum is not None:
                if existing_checksum != checksum:
                    raise RuntimeError(
                        f"Checksum mismatch for already-applied migration {filename}: "
                        f"db={existing_checksum}, file={checksum}"
                    )
                print(f"[{idx}/{len(steps)}] Already applied {filename} (checksum verified)")
                continue

            print(f"[{idx}/{len(steps)}] {label} ({filename})...")
            try:
                _exec_sql_file(
                    conn,
                    sql_path,
                    skip_pgcrypto=skip_pgcrypto,
                    statement_by_statement=use_set_local_role,
                )
            except (psycopg.errors.FeatureNotSupported, psycopg.errors.InsufficientPrivilege) as exc:
                if filename == "000_create_roles.sql" and use_set_local_role:
                    print(
                        f"      [WARN] Skipping role creation in PGlite single-user mode: {exc}",
                        file=sys.stderr,
                    )
                    _record_applied_migration(conn, filename, checksum)
                    continue
                raise

            _record_applied_migration(conn, filename, checksum)

            table_count = _count_public_tables(conn)
            if expected_exact_tables is not None:
                print(f"      Tables: {table_count} (expected: {expected_exact_tables})")
                if table_count != expected_exact_tables:
                    raise RuntimeError(
                        f"Table count mismatch after {filename}: got {table_count}, expected {expected_exact_tables}"
                    )
            elif filename == "004_v2_1_security_hardening.sql":
                print(f"      Tables after v2.1 hardening: {table_count} (expected >= 39)")
                if table_count < 39:
                    raise RuntimeError(
                        f"Unexpected table count after {filename}: got {table_count}, expected >= 39"
                    )

        final_count = _count_public_tables(conn)
        if final_count != 49:
            raise RuntimeError(f"Expected 49 public tables after 008, got {final_count}")

        missing_rls = _count_tables_missing_rls(conn)
        if missing_rls:
            raise RuntimeError(f"Tables missing ENABLE/FORCE ROW LEVEL SECURITY: {missing_rls}")

    print("All migrations applied and verified (49 tables, 100% ENABLE + FORCE RLS).")


def main() -> int:
    parser = argparse.ArgumentParser(description="Apply PostgreSQL migrations 000->008 via psycopg.")
    parser.add_argument(
        "--dsn",
        default=os.getenv("DATABASE_MIGRATOR_URL", DEFAULT_DSN),
        help="PostgreSQL migrator DSN (defaults to DATABASE_MIGRATOR_URL).",
    )
    parser.add_argument(
        "--migrations-dir",
        type=Path,
        default=DEFAULT_MIGRATIONS_DIR,
        help="Directory containing SQL migration files.",
    )
    args = parser.parse_args()
    run_migrations(args.dsn, args.migrations_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
