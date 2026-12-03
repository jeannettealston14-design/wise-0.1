#!/usr/bin/env bash
set -euo pipefail

# Executed automatically by postgres:16 entrypoint on fresh database volume.
# Strictly enforces the v1.0 (30) -> v2.0 (37) -> v2.0.1 (39) -> v2.1 -> v2.2 (45) -> v2.4 (48) -> v2.5 (49) -> v2.5.1 (49 hardened) chain.

echo "=== [DB-INIT 1/9] Creating least-privilege NOBYPASSRLS roles ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/000_create_roles.sql

echo "=== [DB-INIT 2/9] Applying schema v1.0 (expected: 30 tables) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/001_schema_postgresql_v1.0.sql
T1=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v1.0: $T1"
test "$T1" -eq 30

echo "=== [DB-INIT 3/9] Applying additive migration v2.0 (expected: 37 tables + RLS/FORCE RLS) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/002_MPD_PostgreSQL_v2.0_migration.sql
T2=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v2.0: $T2"
test "$T2" -eq 37

echo "=== [DB-INIT 4/9] Applying v2.0.1 P0 hardening (expected: 39 tables, D-21..D-29) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/003_v2_0_1_p0_hardening.sql
T3=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v2.0.1 hardening: $T3"
test "$T3" -eq 39

echo "=== [DB-INIT 5/9] Applying v2.1 security hardening (004) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/004_v2_1_security_hardening.sql
T4=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v2.1 hardening: $T4"
test "$T4" -ge 39

echo "=== [DB-INIT 6/9] Applying v2.2 convergence & RLS hardening (005, expected: 45 tables) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/005_v2_2_convergence_and_rls_hardening.sql
T5=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v2.2 convergence: $T5"
test "$T5" -eq 45

echo "=== [DB-INIT 7/9] Applying v2.4 Lot C sheets, exams & diagrams (006, expected: 48 tables) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/006_v2_4_lot_c_sheets_exams_diagrams.sql
T6=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v2.4 Lot C: $T6"
test "$T6" -eq 48

echo "=== [DB-INIT 8/9] Applying v2.5 Lot D cognitive sessions (007, expected: 49 tables) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/007_v2_5_lot_d_cognitive_sessions.sql
T7=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v2.5 Lot D: $T7"
test "$T7" -eq 49

echo "=== [DB-INIT 9/9] Applying v2.5.1 ISO hardening (008, expected: 49 tables) ==="
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /migrations/008_v2_5_1_iso_hardening.sql
T8=$(psql -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables after v2.5.1 ISO hardening: $T8"
test "$T8" -eq 49

RLS_MISSING=$(psql -tAc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity);" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB")
echo "Tables missing ENABLE/FORCE RLS: $RLS_MISSING"
test "$RLS_MISSING" -eq 0

echo "=== PostgreSQL database fully initialized and verified (49 tables, 100% FORCE RLS) ==="
