# Script PowerShell d'application séquentielle des migrations PostgreSQL (v1.0 -> v2.0 -> v2.0.1)
param(
    [string]$DbUrl = $env:DATABASE_MIGRATOR_URL
)
if (-not $DbUrl) {
    $DbUrl = "postgresql://postgres:postgres@localhost:5432/agent_pedagogique"
}
$MigDir = Join-Path $PSScriptRoot "..\backend\migrations"

Write-Host "[1/4] Creating roles (app_runtime, app_worker, app_admin)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "000_create_roles.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[2/4] Applying schema v1.0 (30 tables)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "001_schema_postgresql_v1.0.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[3/4] Applying migration v2.0 (+7 tables -> 37 tables + RLS/FORCE RLS)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "002_MPD_PostgreSQL_v2.0_migration.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[4/4] Applying hardening v2.0.1 (+2 P0 tables, D-21..D-29)..."
psql $DbUrl -v ON_ERROR_STOP=1 -f (Join-Path $MigDir "003_v2_0_1_p0_hardening.sql")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Migrations completed cleanly."
