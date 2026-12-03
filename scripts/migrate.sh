#!/usr/bin/env bash
set -euo pipefail

# Strict sequential migration order (CDC Annexe A.4 & v2.1..v2.5.1 hardening: 000 -> 008, 49 tables)
# WARNING: 001 & 002 are non-idempotent and MUST run once on a fresh DB.

DB_URL="${DATABASE_MIGRATOR_URL:-postgresql://postgres:postgres@localhost:5432/agent_pedagogique}"
MIG_DIR="$(cd "$(dirname "$0")/../backend/migrations" && pwd)"

echo "[1/9] Creating non-owner NOBYPASSRLS roles..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/000_create_roles.sql"

echo "[2/9] Applying schema v1.0 (30 tables)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/001_schema_postgresql_v1.0.sql"
T1=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v1.0: $T1 (expected: 30)"
test "$T1" -eq 30

echo "[3/9] Applying additive migration v2.0 (+7 tables -> 37 tables + RLS/FORCE RLS)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/002_MPD_PostgreSQL_v2.0_migration.sql"
T2=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v2.0: $T2 (expected: 37)"
test "$T2" -eq 37

echo "[4/9] Applying documented v2.0.1 P0 hardening (D-21..D-29)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/003_v2_0_1_p0_hardening.sql"
T3=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v2.0.1 hardening: $T3 (expected: 39)"
test "$T3" -eq 39

echo "[5/9] Applying v2.1 security hardening (004)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/004_v2_1_security_hardening.sql"
T4=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v2.1 hardening: $T4 (expected: >= 39)"
test "$T4" -ge 39

echo "[6/9] Applying v2.2 convergence & RLS hardening (005)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/005_v2_2_convergence_and_rls_hardening.sql"
T5=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v2.2 convergence: $T5 (expected: 45)"
test "$T5" -eq 45

echo "[7/9] Applying v2.4 Lot C sheets, exams & diagrams (006)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/006_v2_4_lot_c_sheets_exams_diagrams.sql"
T6=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v2.4 Lot C: $T6 (expected: 48)"
test "$T6" -eq 48

echo "[8/9] Applying v2.5 Lot D cognitive sessions (007)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/007_v2_5_lot_d_cognitive_sessions.sql"
T7=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v2.5 Lot D: $T7 (expected: 49)"
test "$T7" -eq 49

echo "[9/9] Applying v2.5.1 ISO hardening (008)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/008_v2_5_1_iso_hardening.sql"
T8=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v2.5.1 ISO hardening: $T8 (expected: 49)"
test "$T8" -eq 49

RLS_MISSING=$(psql "$DB_URL" -tAc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity);")
test "$RLS_MISSING" -eq 0

echo "Migration chain completed and verified (49 tables, 100% FORCE RLS)."
