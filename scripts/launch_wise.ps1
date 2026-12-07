param(
  [switch]$NoBrowser,
  [switch]$Stop
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $RepoRoot "data"
$PgDataDir = Join-Path $DataDir "pglite"
$PidFile = Join-Path $DataDir "wise_pids.json"

New-Item -ItemType Directory -Force -Path $DataDir, $PgDataDir | Out-Null

function Stop-WiseProcesses {
  $stopped = @()
  if (Test-Path $PidFile) {
    try {
      $saved = Get-Content -Raw -Path $PidFile | ConvertFrom-Json
      foreach ($name in @("frontend", "backend", "pglite")) {
        $procId = $saved.$name
        if ($procId) {
          $proc = Get-Process -Id ([int]$procId) -ErrorAction SilentlyContinue
          if ($proc) {
            Stop-Process -Id ([int]$procId) -Force -ErrorAction SilentlyContinue
            $stopped += "$name (PID $procId)"
          }
        }
      }
    } catch {
      # Ignore malformed pid file
    }
    Remove-Item -Force -ErrorAction SilentlyContinue $PidFile
  }

  foreach ($port in @(3000, 8000, 5439)) {
    try {
      $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
      foreach ($c in $conns) {
        if ($c.OwningProcess -gt 4) {
          $p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
          if ($p -and ($p.ProcessName -in @("node", "python", "uvicorn"))) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
            $stopped += "port $port ($($p.ProcessName) PID $($p.Id))"
          }
        }
      }
    } catch {
      # Ignore if Get-NetTCPConnection unavailable
    }
  }

  if ($stopped.Count -gt 0) {
    Write-Host "Processus WISE arretes : $($stopped -join ', ')"
  } else {
    Write-Host "Aucun serveur WISE actif a arreter."
  }
}

if ($Stop) {
  Stop-WiseProcesses
  exit 0
}

Write-Host "=== Demarrage de WISE (Agent Pedagogique Multimodal) ==="
Stop-WiseProcesses | Out-Null

$PythonExe = Join-Path $RepoRoot "backend\.venv\Scripts\python.exe"
$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
$NpmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
$NextBin = Join-Path $RepoRoot "apps\web\node_modules\next\dist\bin\next"

if (-not $NodeCmd) { throw "Node.js est introuvable dans le PATH." }
if (-not $NpmCmd) { throw "npm.cmd est introuvable dans le PATH." }
if (-not (Test-Path $PythonExe)) { throw "Python .venv introuvable : $PythonExe" }
if (-not (Test-Path $NextBin)) { throw "Next.js introuvable dans apps\web\node_modules (executez npm install dans apps\web)." }

# 1. Start PGlite PostgreSQL 16 (port 5439)
Write-Host "[1/4] Demarrage PostgreSQL local (PGlite :5439)..."
$env:PG_PORT = "5439"
$env:PG_HOST = "127.0.0.1"
$env:PG_DATA_DIR = $PgDataDir
$PgProc = Start-Process -FilePath $NodeCmd.Source `
  -ArgumentList @("server.mjs") `
  -WorkingDirectory (Join-Path $RepoRoot "scripts\pg_local") `
  -RedirectStandardOutput (Join-Path $DataDir "pglite.out.log") `
  -RedirectStandardError (Join-Path $DataDir "pglite.err.log") `
  -WindowStyle Hidden `
  -PassThru

$pgReady = $false
for ($i = 0; $i -lt 40; $i++) {
  try {
    $tcp = [System.Net.Sockets.TcpClient]::new()
    $tcp.Connect("127.0.0.1", 5439)
    $tcp.Close()
    $pgReady = $true
    break
  } catch {
    Start-Sleep -Milliseconds 500
  }
}
if (-not $pgReady) { throw "Echec du demarrage PGlite sur 127.0.0.1:5439 (voir data\pglite.err.log)." }

# 2. Apply idempotent SQL migrations 000 -> 005
Write-Host "[2/4] Verification des migrations SQL (ENABLE + FORCE RLS)..."
$Dsn = "postgresql://postgres:postgres@127.0.0.1:5439/postgres?sslmode=disable"
$env:DB_USE_SET_LOCAL_ROLE = "true"
& $PythonExe (Join-Path $RepoRoot "scripts\migrate_python.py") --dsn $Dsn
if ($LASTEXITCODE -ne 0) { throw "Echec des migrations SQL." }

# 3. Build frontend if needed & start FastAPI backend (port 8000)
$BuildIdPath = Join-Path $RepoRoot "apps\web\.next\BUILD_ID"
if (-not (Test-Path $BuildIdPath)) {
  Write-Host "[3/4] Construction du frontend Next.js (premiere execution)..."
  Push-Location (Join-Path $RepoRoot "apps\web")
  try {
    & $NpmCmd.Source run build
    if ($LASTEXITCODE -ne 0) { throw "Echec de npm run build." }
  } finally {
    Pop-Location
  }
}

Write-Host "[3/4] Demarrage API FastAPI (:8000)..."
$env:DATABASE_URL = $Dsn
$env:DATABASE_WORKER_URL = $Dsn
$env:DATABASE_ADMIN_URL = $Dsn
$env:DATABASE_MIGRATOR_URL = $Dsn
$env:DB_USE_SET_LOCAL_ROLE = "true"
if (-not $env:LLM_PROVIDER) { $env:LLM_PROVIDER = "mock" }
if (-not $env:JWT_SECRET) { $env:JWT_SECRET = "dev-local-wise-jwt-secret-key-min-32-chars!" }
$env:CORS_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"

$ApiProc = Start-Process -FilePath $PythonExe `
  -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000") `
  -WorkingDirectory (Join-Path $RepoRoot "backend") `
  -RedirectStandardOutput (Join-Path $DataDir "backend.out.log") `
  -RedirectStandardError (Join-Path $DataDir "backend.err.log") `
  -WindowStyle Hidden `
  -PassThru

$apiReady = $false
for ($i = 0; $i -lt 60; $i++) {
  try {
    $res = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:8000/api/v1/health" -TimeoutSec 2
    if ($res.StatusCode -eq 200) { $apiReady = $true; break }
  } catch {
    Start-Sleep -Milliseconds 500
  }
}
if (-not $apiReady) { throw "Echec du demarrage FastAPI sur 127.0.0.1:8000 (voir data\backend.err.log)." }

# 4. Start Next.js frontend (port 3000)
Write-Host "[4/4] Demarrage Frontend Next.js (:3000)..."
$WebProc = Start-Process -FilePath $NodeCmd.Source `
  -ArgumentList @($NextBin, "start", "-H", "127.0.0.1", "-p", "3000") `
  -WorkingDirectory (Join-Path $RepoRoot "apps\web") `
  -RedirectStandardOutput (Join-Path $DataDir "frontend.out.log") `
  -RedirectStandardError (Join-Path $DataDir "frontend.err.log") `
  -WindowStyle Hidden `
  -PassThru

$webReady = $false
for ($i = 0; $i -lt 60; $i++) {
  try {
    $res = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:3000" -TimeoutSec 2
    if ($res.StatusCode -eq 200) { $webReady = $true; break }
  } catch {
    Start-Sleep -Milliseconds 500
  }
}
if (-not $webReady) { throw "Echec du demarrage Next.js sur 127.0.0.1:3000 (voir data\frontend.err.log)." }

$pids = [ordered]@{
  pglite   = $PgProc.Id
  backend  = $ApiProc.Id
  frontend = $WebProc.Id
  url      = "http://127.0.0.1:3000"
}
[System.IO.File]::WriteAllText($PidFile, ($pids | ConvertTo-Json) + "`n", [System.Text.UTF8Encoding]::new($false))

Write-Host ""
Write-Host "WISE est pret !"
Write-Host "  Frontend : http://127.0.0.1:3000  (ou http://localhost:3000)"
Write-Host "  Backend  : http://127.0.0.1:8000/api/v1/health"
Write-Host "  PGlite   : 127.0.0.1:5439 (donnees dans data\pglite)"
Write-Host "Pour arreter proprement : double-cliquez sur ARRETER_WISE.bat"

if (-not $NoBrowser) {
  Start-Process "http://127.0.0.1:3000"
}
exit 0
