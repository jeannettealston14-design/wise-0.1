#!/usr/bin/env bash
set -euo pipefail

# Executed automatically by postgres:16 entrypoint on fresh database volume.
# Strictly enforces the v1.0 (30 tables) -> v2.0 (37 tables) -> v2.0.1 (39 tables) chain.

echo "=== [DB-INIT 1/4] Creating least-privilege NOBYPASSRLS roles ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/000_create_roles.sql

echo "=== [DB-INIT 2/4] Applying schema v1.0 (expected: 30 tables) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/001_schema_postgresql_v1.0.sql
T1=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v1.0: $T1"
test "$T1" -eq 30

echo "=== [DB-INIT 3/4] Applying additive migration v2.0 (expected: 37 tables + RLS/FORCE RLS) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/002_MPD_PostgreSQL_v2.0_migration.sql
T2=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v2.0: $T2"
test "$T2" -eq 37

echo "=== [DB-INIT 4/4] Applying v2.0.1 P0 hardening (expected: 39 tables, D-21..D-29) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/003_v2_0_1_p0_hardening.sql
T3=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v2.0.1 hardening: $T3"
test "$T3" -eq 39

RLS_MISSING=$(psql -tAc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity);" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables missing ENABLE/FORCE RLS: $RLS_MISSING"
test "$RLS_MISSING" -eq 0

echo "=== PostgreSQL v2.0.1 database fully initialized and verified (39 tables, 100% FORCE RLS) ==="
