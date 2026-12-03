"""Static & Structural SQL/RLS Verifier for PostgreSQL v1.0 -> v2.5.1 migrations.

Runs deterministically with Python stdlib (no PostgreSQL required for static integrity checks)
and validates:
1. Exact public table counts: 30 (v1.0) -> 37 (v2.0) -> 39 (v2.0.1) -> 45 (v2.2) -> 48 (v2.4) -> 49 (v2.5 / v2.5.1).
2. 100% of public tables have BOTH `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`.
3. Zero `BYPASSRLS` or `SUPERUSER` privileges on `app_runtime`, `app_worker`, `app_admin`.
4. Anti-cheat isolation: `app_runtime` NEVER receives SELECT on `is_correct`, `explanation`,
   `rubric`, `awarded_points`, `feedback`, `correct_answer`, or `explanation_md`.
5. Mandatory sequential migrations (`004` -> `008`), `app.schema_migrations`, balanced BEGIN/COMMIT,
   and v2.5.1 `COALESCE(app.current_org_id(), app.current_user_id())` RLS hardening.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

MIG_DIR = Path(__file__).resolve().parents[1] / "backend" / "migrations"


def extract_created_tables(sql: str) -> list[str]:
    """Extract CREATE TABLE names in `public` (excluding schema-qualified tables like `app.schema_migrations`)."""
    tables: list[str] = []
    for schema, name in re.findall(
        r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:([a-zA-Z_][a-zA-Z0-9_]*)\.)?([a-zA-Z_][a-zA-Z0-9_]*)",
        sql,
        re.IGNORECASE,
    ):
        if not schema or schema.lower() == "public":
            tables.append(name)
    return tables


def _has_balanced_transactions(sql: str) -> bool:
    begins = len(re.findall(r"(?m)^\s*BEGIN\s*;", sql, re.IGNORECASE))
    commits = len(re.findall(r"(?m)^\s*COMMIT\s*;", sql, re.IGNORECASE))
    return begins == commits


def verify_migrations() -> dict[str, object]:
    m0 = (MIG_DIR / "000_create_roles.sql").read_text(encoding="utf-8")
    m1 = (MIG_DIR / "001_schema_postgresql_v1.0.sql").read_text(encoding="utf-8")
    m2 = (MIG_DIR / "002_MPD_PostgreSQL_v2.0_migration.sql").read_text(encoding="utf-8")
    m3 = (MIG_DIR / "003_v2_0_1_p0_hardening.sql").read_text(encoding="utf-8")

    m4_path = MIG_DIR / "004_v2_1_security_hardening.sql"
    has_m4 = m4_path.exists()
    m4 = m4_path.read_text(encoding="utf-8") if has_m4 else ""

    m5_path = MIG_DIR / "005_v2_2_convergence_and_rls_hardening.sql"
    has_m5 = m5_path.exists()
    m5 = m5_path.read_text(encoding="utf-8") if has_m5 else ""

    m6_path = MIG_DIR / "006_v2_4_lot_c_sheets_exams_diagrams.sql"
    has_m6 = m6_path.exists()
    m6 = m6_path.read_text(encoding="utf-8") if has_m6 else ""

    m7_path = MIG_DIR / "007_v2_5_lot_d_cognitive_sessions.sql"
    has_m7 = m7_path.exists()
    m7 = m7_path.read_text(encoding="utf-8") if has_m7 else ""

    m8_path = MIG_DIR / "008_v2_5_1_iso_hardening.sql"
    has_m8 = m8_path.exists()
    m8 = m8_path.read_text(encoding="utf-8") if has_m8 else ""

    t1 = extract_created_tables(m1)
    t2 = extract_created_tables(m2)
    t3 = extract_created_tables(m3)
    t4 = extract_created_tables(m4) if has_m4 else []
    t5 = extract_created_tables(m5) if has_m5 else []
    t6 = extract_created_tables(m6) if has_m6 else []
    t7 = extract_created_tables(m7) if has_m7 else []
    t8 = extract_created_tables(m8) if has_m8 else []

    baseline_tables: set[str] = set(t1) | set(t2) | set(t3)
    v2_2_tables: set[str] = baseline_tables | set(t4) | set(t5)
    v2_4_tables: set[str] = v2_2_tables | set(t6)
    v2_5_tables: set[str] = v2_4_tables | set(t7)
    all_tables: set[str] = v2_5_tables | set(t8)

    combined_rls = "\n".join(part for part in (m2, m3, m4, m5, m6, m7, m8) if part)
    enable_rls = set(
        re.findall(
            r"ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY",
            combined_rls,
            re.IGNORECASE,
        )
    )
    force_rls = set(
        re.findall(
            r"ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s+FORCE\s+ROW\s+LEVEL\s+SECURITY",
            combined_rls,
            re.IGNORECASE,
        )
    )

    missing_enable = sorted(all_tables - enable_rls)
    missing_force = sorted(all_tables - force_rls)

    roles_ok = (
        "app_runtime" in m0
        and "app_worker" in m0
        and "app_admin" in m0
        and "NOBYPASSRLS" in m0
        and "NOSUPERUSER" in m0
        and not re.search(r"(?<!NO)BYPASSRLS", m0)
    )

    runtime_grants = re.findall(
        r"GRANT\s+SELECT\s*\(([^)]+)\)\s*ON\s+(assessment_choices|assessment_items|assessment_answers)\s+TO\s+app_runtime",
        combined_rls,
        re.IGNORECASE,
    )
    forbidden_cols = {"is_correct", "explanation", "rubric", "awarded_points", "feedback"}
    leaked_cols = []
    for col_list, tbl in runtime_grants:
        cols = {c.strip().lower() for c in col_list.split(",")}
        leak = cols & forbidden_cols
        if leak:
            leaked_cols.append((tbl, sorted(leak)))

    broad_assessment_grant = bool(
        re.search(
            r"GRANT\s+[^;]*\bSELECT\b[^(;]*\bON\s+(?:TABLE\s+)?[^;]*assessment_(?:items|choices|answers)\b[^;]*TO\s+[^;]*app_runtime",
            combined_rls,
            re.IGNORECASE,
        )
    )

    expected_v2_2_tables = {
        "exam_compositions",
        "composition_submission_pages",
        "learner_error_entries",
        "fsrs_flashcards",
        "study_schedule_slots",
        "semantic_cache",
    }

    checks: dict[str, bool] = {
        "v1_table_count_30": len(t1) == 30,
        "v2_added_tables_7": len(t2) == 7,
        "v2_cumulative_37": len(set(t1) | set(t2)) == 37,
        "v2_0_1_added_tables_2": len(t3) == 2,
        "total_tables_39": len(baseline_tables) == 39,
        "all_tables_enable_rls": len(missing_enable) == 0,
        "all_tables_force_rls": len(missing_force) == 0,
        "roles_nobypassrls_nosuperuser": roles_ok,
        "no_answer_key_column_leak": len(leaked_cols) == 0 and not broad_assessment_grant,
        "immutability_update_trigger": "trg_resource_version_immutable" in m2,
        "immutability_delete_trigger": "trg_resource_version_no_delete" in m3,
        "fts_french_regconfig": "'french'::regconfig" in m2,
        "embedding_1536_space_isolated": "openai:text-embedding-3-small:1536:v1" in m2 and "DROP INDEX IF EXISTS idx_chunks_embedding_hnsw" in m3,
        "course_member_rls_fix_d21": "app.is_course_member" in m3,
        "audit_restricted_to_admin_d27": "DROP POLICY IF EXISTS audit_events_actor_read" in m3 and "audit_events_admin_read" in m3,
        "assessment_items_provenance_d24": "fk_assessment_items_source_block" in m3 and "question_fingerprint" in m3,
    }

    expected_v2_4_tables = {"study_sheets", "exam_bank_papers", "exam_bank_questions"}
    exam_q_grants = (
        re.findall(
            r"GRANT\s+SELECT\s*\(([^)]+)\)\s*ON\s+exam_bank_questions\s+TO\s+app_runtime",
            m6,
            re.IGNORECASE,
        )
        if has_m6
        else []
    )
    exam_q_leak = any(
        col in {"correct_answer", "explanation_md"}
        for col_list in exam_q_grants
        for col in (c.strip().lower() for c in col_list.split(","))
    )

    checks["v2_1_004_present"] = has_m4
    checks["v2_1_004_balanced_tx"] = has_m4 and _has_balanced_transactions(m4)
    checks["v2_1_total_tables_ge_39"] = has_m4 and len(baseline_tables | set(t4)) >= 39

    checks["v2_2_005_present"] = has_m5
    checks["v2_2_005_balanced_tx"] = has_m5 and _has_balanced_transactions(m5)
    checks["v2_2_schema_migrations_present"] = has_m5 and "app.schema_migrations" in m5
    checks["v2_2_added_tables_6"] = has_m5 and expected_v2_2_tables.issubset(set(t5)) and len(t5) == 6
    checks["v2_2_total_tables_45"] = has_m5 and len(v2_2_tables) == 45
    checks["v2_2_p0_rls_revokes_present"] = has_m5 and (
        "REVOKE ALL ON user_profiles FROM app_runtime" in m5
        and "REVOKE ALL ON learner_guardians FROM app_runtime" in m5
        and "REVOKE ALL ON user_refresh_tokens FROM app_runtime" in m5
        and "REVOKE ALL ON users FROM app_worker" in m5
    )
    checks["v2_2_usage_ledger_and_jobs_columns"] = has_m5 and (
        "idx_usage_ledger_created_desc" in m5
        and "lease_expires_at" in m5
        and "next_retry_at" in m5
    )

    checks["v2_4_006_present"] = has_m6
    checks["v2_4_006_balanced_tx"] = has_m6 and _has_balanced_transactions(m6)
    checks["v2_4_added_tables_3"] = has_m6 and expected_v2_4_tables.issubset(set(t6)) and len(t6) == 3
    checks["v2_4_total_tables_48"] = has_m6 and len(v2_4_tables) == 48
    checks["v2_4_no_exam_bank_answer_leak"] = has_m6 and (
        "REVOKE ALL ON exam_bank_questions FROM PUBLIC, app_runtime" in m6
        and bool(exam_q_grants)
        and not exam_q_leak
    )

    checks["v2_5_007_present"] = has_m7
    checks["v2_5_007_balanced_tx"] = has_m7 and _has_balanced_transactions(m7)
    checks["v2_5_added_tables_1"] = has_m7 and "active_recall_sessions" in set(t7) and len(t7) == 1
    checks["v2_5_total_tables_49"] = has_m7 and len(v2_5_tables) == 49

    checks["v2_5_1_008_present"] = has_m8
    checks["v2_5_1_008_balanced_tx"] = has_m8 and _has_balanced_transactions(m8)
    checks["v2_5_1_added_tables_0"] = has_m8 and len(t8) == 0
    checks["v2_5_1_total_tables_49"] = has_m8 and len(all_tables) == 49
    checks["v2_5_1_008_org_or_user_rls_coalesce"] = has_m8 and bool(
        re.search(
            r"COALESCE\s*\(\s*app\.current_org_id\(\)\s*,\s*app\.current_user_id\(\)\s*\)",
            m8,
            re.IGNORECASE,
        )
    )

    return {
        "passed": all(checks.values()),
        "counts": {
            "v1": len(t1),
            "v2_added": len(t2),
            "v2_total": len(set(t1) | set(t2)),
            "v2_0_1_added": len(t3),
            "v2_1_added": len(t4),
            "v2_2_added": len(t5),
            "v2_4_added": len(t6),
            "v2_5_added": len(t7),
            "v2_5_1_added": len(t8),
            "total": len(all_tables),
        },
        "has_004_v2_1": has_m4,
        "has_005_v2_2": has_m5,
        "has_006_v2_4": has_m6,
        "has_007_v2_5": has_m7,
        "has_008_v2_5_1": has_m8,
        "missing_enable_rls": missing_enable,
        "missing_force_rls": missing_force,
        "leaked_columns": leaked_cols,
        "checks": checks,
    }


if __name__ == "__main__":
    report = verify_migrations()
    for k, v in report["checks"].items():
        print(f"[{'PASS' if v else 'FAIL'}] {k}")
    print("COUNTS:", report["counts"])
    if not report["passed"]:
        print("DETAILS:", report)
        sys.exit(1)
    print("ALL STATIC SQL/RLS CHECKS PASSED.")
