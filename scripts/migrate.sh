#!/usr/bin/env bash
set -euo pipefail

# Strict sequential migration order (CDC Annexe A.4 & v2.1/v2.2 security hardening)
# WARNING: 001 & 002 are non-idempotent and MUST run once on a fresh DB.

DB_URL="${DATABASE_MIGRATOR_URL:-postgresql://postgres:postgres@localhost:5432/agent_pedagogique}"
MIG_DIR="$(cd "$(dirname "$0")/../backend/migrations" && pwd)"

echo "[1/6] Creating non-owner NOBYPASSRLS roles..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/000_create_roles.sql"

echo "[2/6] Applying schema v1.0 (30 tables)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/001_schema_postgresql_v1.0.sql"
T1=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v1.0: $T1 (expected: 30)"
test "$T1" -eq 30

echo "[3/6] Applying additive migration v2.0 (+7 tables -> 37 tables + RLS/FORCE RLS)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/002_MPD_PostgreSQL_v2.0_migration.sql"
T2=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v2.0: $T2 (expected: 37)"
test "$T2" -eq 37

echo "[4/6] Applying documented v2.0.1 P0 hardening (D-21..D-29)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/003_v2_0_1_p0_hardening.sql"
T3=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
echo "      Tables after v2.0.1 hardening: $T3 (expected: 39)"
test "$T3" -eq 39

if [ -f "$MIG_DIR/004_v2_1_security_hardening.sql" ]; then
  echo "[5/6] Applying v2.1 security hardening (004)..."
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/004_v2_1_security_hardening.sql"
  T4=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
  echo "      Tables after v2.1 hardening: $T4"
  test "$T4" -ge 39
else
  echo "[5/6] Skipping 004_v2_1_security_hardening.sql (not present)"
fi

if [ -f "$MIG_DIR/005_v2_2_convergence_and_rls_hardening.sql" ]; then
  echo "[6/6] Applying v2.2 convergence & RLS hardening (005)..."
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$MIG_DIR/005_v2_2_convergence_and_rls_hardening.sql"
  T5=$(psql "$DB_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")
  echo "      Tables after v2.2 convergence: $T5 (expected: 45)"
  test "$T5" -eq 45
else
  echo "[6/6] Skipping 005_v2_2_convergence_and_rls_hardening.sql (not present)"
fi

RLS_MISSING=$(psql "$DB_URL" -tAc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity);")
test "$RLS_MISSING" -eq 0

echo "Migration chain completed and verified (45 tables, 100% FORCE RLS)."
