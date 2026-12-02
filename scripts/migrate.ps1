# Script PowerShell d'application séquentielle des migrations PostgreSQL (000 -> 005)
param(
    [string]$DbUrl = $env:DATABASE_MIGRATOR_URL
)
if (-not $DbUrl) {
    $DbUrl = "postgresql://postgres:postgres@localhost:5432/agent_pedagogique"
}
$MigDir = Join-Path $PSScriptRoot "..\backend\migrations"

Write-Host "[1/6] Creating roles (app_runtime, app_worker, app_admin)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "000_create_roles.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[2/6] Applying schema v1.0 (30 tables)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "001_schema_postgresql_v1.0.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[3/6] Applying migration v2.0 (+7 tables -> 37 tables + RLS/FORCE RLS)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "002_MPD_PostgreSQL_v2.0_migration.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[4/6] Applying hardening v2.0.1 (+2 P0 tables, D-21..D-29)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "003_v2_0_1_p0_hardening.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$Mig004 = Join-Path $MigDir "004_v2_1_security_hardening.sql"
if (Test-Path $Mig004) {
    Write-Host "[5/6] Applying security hardening v2.1 (004)..."
    psql $DbUrl -v ON_ERROR_STOP=1 -f $Mig004
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} else {
    Write-Host "[5/6] Skipping 004_v2_1_security_hardening.sql (not present)"
}

$Mig005 = Join-Path $MigDir "005_v2_2_convergence_and_rls_hardening.sql"
if (Test-Path $Mig005) {
    Write-Host "[6/6] Applying v2.2 convergence & RLS hardening (005)..."
    psql $DbUrl -v ON_ERROR_STOP=1 -f $Mig005
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} else {
    Write-Host "[6/6] Skipping 005_v2_2_convergence_and_rls_hardening.sql (not present)"
}

Write-Host "Migrations completed cleanly."
