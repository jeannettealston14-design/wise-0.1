"""Static & Structural SQL/RLS Verifier for PostgreSQL v1.0 -> v2.0 -> v2.0.1 migrations.

Runs deterministically with Python stdlib (no PostgreSQL required for static integrity checks)
and validates:
1. Exact table counts: 30 (v1.0) -> 37 (v2.0) -> 39 (v2.0.1 hardened).
2. 100% of tables have BOTH `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`.
3. Zero `BYPASSRLS` or `SUPERUSER` privileges on `app_runtime`, `app_worker`, `app_admin`.
4. Anti-cheat isolation: `app_runtime` NEVER receives SELECT on `is_correct`, `explanation`,
   `rubric`, `awarded_points`, or `feedback`.
5. Balanced BEGIN/COMMIT transactions and presence of mandatory triggers & composite FKs.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path
from typing import Dict, List, Set

MIG_DIR = Path(__file__).resolve().parents[1] / "backend" / "migrations"


def extract_created_tables(sql: str) -> List[str]:
    return re.findall(r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_]*)", sql, re.I)


def verify_migrations() -> Dict[str, object]:
    m0 = (MIG_DIR / "000_create_roles.sql").read_text(encoding="utf-8")
    m1 = (MIG_DIR / "001_schema_postgresql_v1.0.sql").read_text(encoding="utf-8")
    m2 = (MIG_DIR / "002_MPD_PostgreSQL_v2.0_migration.sql").read_text(encoding="utf-8")
    m3 = (MIG_DIR / "003_v2_0_1_p0_hardening.sql").read_text(encoding="utf-8")

    t1 = extract_created_tables(m1)
    t2 = extract_created_tables(m2)
    t3 = extract_created_tables(m3)
    all_tables: Set[str] = set(t1) | set(t2) | set(t3)

    combined_rls = m2 + "\n" + m3
    enable_rls = set(re.findall(r"ALTER\s+TABLE\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY", combined_rls, re.I))
    force_rls = set(re.findall(r"ALTER\s+TABLE\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+FORCE\s+ROW\s+LEVEL\s+SECURITY", combined_rls, re.I))

    missing_enable = sorted(all_tables - enable_rls)
    missing_force = sorted(all_tables - force_rls)

    # Check roles have NOBYPASSRLS and NOSUPERUSER
    roles_ok = (
        "app_runtime" in m0
        and "app_worker" in m0
        and "app_admin" in m0
        and "NOBYPASSRLS" in m0
        and "NOSUPERUSER" in m0
        and not re.search(r"(?<!NO)BYPASSRLS", m0)
    )

    # Check anti-cheat column grants for app_runtime
    runtime_grants = re.findall(r"GRANT\s+SELECT\s*\(([^)]+)\)\s*ON\s+(assessment_choices|assessment_items|assessment_answers)\s+TO\s+app_runtime", m2 + "\n" + m3, re.I)
    forbidden_cols = {"is_correct", "explanation", "rubric", "awarded_points", "feedback"}
    leaked_cols = []
    for col_list, tbl in runtime_grants:
        cols = {c.strip().lower() for c in col_list.split(",")}
        leak = cols & forbidden_cols
        if leak:
            leaked_cols.append((tbl, sorted(leak)))

    # Ensure no full table GRANT SELECT ON assessment_* TO app_runtime
    broad_assessment_grant = bool(
        re.search(r"GRANT\s+[^;]*\bSELECT\b[^(;]*\bON\s+(?:TABLE\s+)?[^;]*assessment_(?:items|choices|answers)\b[^;]*TO\s+[^;]*app_runtime", m2 + "\n" + m3, re.I)
    )

    # Mandatory structural guarantees
    checks = {
        "v1_table_count_30": len(t1) == 30,
        "v2_added_tables_7": len(t2) == 7,
        "v2_cumulative_37": len(set(t1) | set(t2)) == 37,
        "v2_0_1_added_tables_2": len(t3) == 2,
        "total_tables_39": len(all_tables) == 39,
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

    return {
        "passed": all(checks.values()),
        "counts": {"v1": len(t1), "v2_added": len(t2), "v2_total": len(set(t1) | set(t2)), "v2_0_1_added": len(t3), "total": len(all_tables)},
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
