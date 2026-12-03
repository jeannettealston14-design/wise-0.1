# Script PowerShell d'application séquentielle des migrations PostgreSQL (000 -> 008, 49 tables)
param(
    [string]$DbUrl = $env:DATABASE_MIGRATOR_URL
)
if (-not $DbUrl) {
    $DbUrl = "postgresql://postgres:postgres@localhost:5432/agent_pedagogique"
}
$MigDir = Join-Path $PSScriptRoot "..\backend\migrations"

Write-Host "[1/9] Creating roles (app_runtime, app_worker, app_admin)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "000_create_roles.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[2/9] Applying schema v1.0 (30 tables)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "001_schema_postgresql_v1.0.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[3/9] Applying migration v2.0 (+7 tables -> 37 tables + RLS/FORCE RLS)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "002_MPD_PostgreSQL_v2.0_migration.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[4/9] Applying hardening v2.0.1 (+2 P0 tables -> 39 tables, D-21..D-29)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "003_v2_0_1_p0_hardening.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[5/9] Applying security hardening v2.1 (004)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "004_v2_1_security_hardening.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[6/9] Applying v2.2 convergence & RLS hardening (005 -> 45 tables)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "005_v2_2_convergence_and_rls_hardening.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[7/9] Applying v2.4 Lot C sheets, exams & diagrams (006 -> 48 tables)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "006_v2_4_lot_c_sheets_exams_diagrams.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[8/9] Applying v2.5 Lot D cognitive sessions (007 -> 49 tables)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "007_v2_5_lot_d_cognitive_sessions.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[9/9] Applying v2.5.1 ISO hardening (008 -> 49 tables)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "008_v2_5_1_iso_hardening.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$TableCount = (psql $DbUrl -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';").Trim()
if ([int]$TableCount -ne 49) {
    Write-Error "Unexpected public table count: $TableCount (expected 49)"
    exit 1
}

$RlsMissing = (psql $DbUrl -tAc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity);").Trim()
if ([int]$RlsMissing -ne 0) {
    Write-Error "Tables missing ENABLE/FORCE ROW LEVEL SECURITY: $RlsMissing"
    exit 1
}

Write-Host "Migrations completed and verified cleanly (49 tables, 100% ENABLE + FORCE RLS)."
