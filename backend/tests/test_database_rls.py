"""PostgreSQL 16+ Real Execution & RLS Security Test Suite (Phase 2 & Phase 8).

Requires a live PostgreSQL 16+ instance with pgvector, citext, pgcrypto and migrations
000 -> 001 -> 002 -> 003 applied. Run automatically in Docker/CI (`pytest -v backend/tests/test_database_rls.py`).
"""

from __future__ import annotations

import os
import uuid

import pytest

try:
    import psycopg
except ImportError:
    psycopg = None


PG_AVAILABLE = bool(psycopg and os.getenv("RUN_POSTGRES_TESTS") == "1")
skip_no_pg = pytest.mark.skipif(
    not PG_AVAILABLE,
    reason="Requiert PostgreSQL 16+ actif avec RUN_POSTGRES_TESTS=1 (voir docker-compose.yml & CI).",
)


@skip_no_pg
def test_table_counts_and_force_rls():
    from app.core.db import db_transaction

    with db_transaction(role="migrator") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT relname, relrowsecurity, relforcerowsecurity
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind = 'r'
                """
            )
            rows = cur.fetchall()
            assert len(rows) == 39, f"Expected 39 tables (30 v1 + 7 v2 + 2 v2.0.1), got {len(rows)}"
            for r in rows:
                assert r["relrowsecurity"] is True, f"RLS disabled on {r['relname']}"
                assert r["relforcerowsecurity"] is True, f"FORCE RLS disabled on {r['relname']}"


@skip_no_pg
def test_multi_tenant_and_multi_user_rls_isolation():
    from app.core.db import db_transaction

    user_a = str(uuid.uuid4())
    user_b = str(uuid.uuid4())
    org_a = str(uuid.uuid4())
    org_b = str(uuid.uuid4())

    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            for uid, email in [(user_a, f"a-{user_a[:8]}@test.cm"), (user_b, f"b-{user_b[:8]}@test.cm")]:
                cur.execute(
                    "INSERT INTO users (id, email, status, email_verified_at) VALUES (%s::uuid, %s, 'active', now())",
                    (uid, email),
                )
                cur.execute(
                    "INSERT INTO user_profiles (user_id, display_name, platform_role) VALUES (%s::uuid, %s, 'teacher')",
                    (uid, email),
                )
            cur.execute("INSERT INTO organizations (id, name, slug, created_by) VALUES (%s::uuid, 'Org A', %s, %s::uuid)", (org_a, f"org-a-{org_a[:6]}", user_a))
            cur.execute("INSERT INTO organizations (id, name, slug, created_by) VALUES (%s::uuid, 'Org B', %s, %s::uuid)", (org_b, f"org-b-{org_b[:6]}", user_b))
            cur.execute("INSERT INTO organization_memberships (organization_id, user_id, member_role, membership_status) VALUES (%s::uuid, %s::uuid, 'owner', 'active')", (org_a, user_a))
            cur.execute("INSERT INTO organization_memberships (organization_id, user_id, member_role, membership_status) VALUES (%s::uuid, %s::uuid, 'owner', 'active')", (org_b, user_b))

    # User A creates a private course & private conversation
    with db_transaction(role="app_runtime", user_id=user_a, org_id=org_a) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO courses (organization_id, owner_user_id, title, visibility) VALUES (%s::uuid, %s::uuid, 'Cours Secret A', 'private') RETURNING id",
                (org_a, user_a),
            )
            course_a = str(cur.fetchone()["id"])
            cur.execute(
                "INSERT INTO conversations (user_id, course_id, title) VALUES (%s::uuid, %s::uuid, 'Chat Privé A') RETURNING id",
                (user_a, course_a),
            )
            conv_a = str(cur.fetchone()["id"])

    # User B in Org B MUST see 0 rows of User A's course & conversation
    with db_transaction(role="app_runtime", user_id=user_b, org_id=org_b) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM courses WHERE id = %s::uuid", (course_a,))
            assert cur.fetchone() is None, "Inter-tenant course leak detected!"
            cur.execute("SELECT id FROM conversations WHERE id = %s::uuid", (conv_a,))
            assert cur.fetchone() is None, "Inter-user conversation leak detected!"


@skip_no_pg
def test_app_runtime_cannot_read_assessment_answer_keys():
    from app.core.db import db_transaction

    with db_transaction(role="app_runtime", user_id=str(uuid.uuid4())) as conn:
        with conn.cursor() as cur:
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                cur.execute("SELECT is_correct FROM assessment_choices LIMIT 1")
            conn.rollback()
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                cur.execute("SELECT explanation, rubric FROM assessment_items LIMIT 1")
            conn.rollback()
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                cur.execute("SELECT is_correct, awarded_points, feedback FROM assessment_answers LIMIT 1")
