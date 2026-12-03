# Lanceur côte-à-côte WISE v3.4 (Port 3001) — n'interfère pas avec l'ancien WISE (Port 3000)
param(
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$WebDir = Join-Path $Root 'apps\web'
$StandaloneDir = Join-Path $WebDir '.next\standalone'
$BackendDir = Join-Path $Root 'backend'
$PgLocalDir = Join-Path $Root 'scripts\pg_local'
$PgDataDir = Join-Path $Root 'data\pglite_v34'
$LogsDir = Join-Path $Root 'data\logs_v34'

New-Item -ItemType Directory -Force -Path $PgDataDir | Out-Null
New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

function Test-TcpPort {
    param([string]$TargetHost, [int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($TargetHost, $Port, $null, $null)
        $wait = $iar.AsyncWaitHandle.WaitOne(750, $false)
        if (-not $wait) { return $false }
        $client.EndConnect($iar)
        return $true
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

function Test-HttpOk {
    param([string]$Url)
    try {
        $resp = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 2
        return ($resp.StatusCode -eq 200)
    } catch {
        return $false
    }
}

function Wait-Until {
    param([scriptblock]$Condition, [int]$TimeoutSeconds = 25, [string]$Label = 'service')
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (& $Condition) { return }
        Start-Sleep -Milliseconds 350
    }
    throw "Timeout en attendant le démarrage de : $Label"
}

$NodeExe = (Get-Command node.exe -ErrorAction Stop).Source
$PythonExe = Join-Path $BackendDir '.venv\Scripts\python.exe'
$UvicornExe = Join-Path $BackendDir '.venv\Scripts\uvicorn.exe'

if (-not (Test-Path $PythonExe) -or -not (Test-Path $UvicornExe)) {
    throw "Environnement backend introuvable dans $BackendDir\.venv"
}

# 1. PostgreSQL 16 (PGlite isolé sur port 5459) + migrations 000..008
$env:PGSSLMODE = 'disable'
if (-not (Test-TcpPort -TargetHost '127.0.0.1' -Port 5459)) {
    $env:PG_HOST = '127.0.0.1'
    $env:PG_PORT = '5459'
    $env:PG_DATA_DIR = $PgDataDir
    Start-Process -FilePath $NodeExe `
        -ArgumentList @((Join-Path $PgLocalDir 'server.mjs')) `
        -WorkingDirectory $PgLocalDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $LogsDir 'pglite.out.log') `
        -RedirectStandardError (Join-Path $LogsDir 'pglite.err.log') | Out-Null

    Wait-Until -TimeoutSeconds 25 -Label 'PostgreSQL PGlite (5459)' -Condition {
        Test-TcpPort -TargetHost '127.0.0.1' -Port 5459
    }
}

& $PythonExe (Join-Path $Root 'scripts\migrate_python.py') --dsn 'postgresql://postgres:postgres@127.0.0.1:5459/postgres' | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Échec de migration SQL PGlite sur le port 5459"
}

# 2. Backend FastAPI sur port 8000
if (-not (Test-HttpOk -Url 'http://127.0.0.1:8000/api/v1/health')) {
    $env:APP_ENV = 'development'
    $env:DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5459/postgres'
    $env:DATABASE_WORKER_URL = 'postgresql://postgres:postgres@127.0.0.1:5459/postgres'
    $env:DATABASE_ADMIN_URL = 'postgresql://postgres:postgres@127.0.0.1:5459/postgres'
    $env:DATABASE_MIGRATOR_URL = 'postgresql://postgres:postgres@127.0.0.1:5459/postgres'
    $env:DB_USE_SET_LOCAL_ROLE = 'true'
    $env:LLM_PROVIDER = 'mock'
    $env:CORS_ORIGINS = 'http://localhost:3001,http://127.0.0.1:3001,http://localhost:3000,http://127.0.0.1:3000'
    $env:RATE_LIMIT_REQUESTS_PER_MINUTE = '5000'

    Start-Process -FilePath $UvicornExe `
        -ArgumentList @('app.main:app', '--host', '127.0.0.1', '--port', '8000') `
        -WorkingDirectory $BackendDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $LogsDir 'backend.out.log') `
        -RedirectStandardError (Join-Path $LogsDir 'backend.err.log') | Out-Null

    Wait-Until -TimeoutSeconds 30 -Label 'FastAPI Backend (8000)' -Condition {
        Test-HttpOk -Url 'http://127.0.0.1:8000/api/v1/health'
    }
}

# 3. Frontend Next.js WISE v3.4 sur port 3001 (cohabitation avec ancien port 3000)
$StandaloneServer = Join-Path $StandaloneDir 'server.js'
if (-not (Test-Path $StandaloneServer)) {
    Push-Location $WebDir
    try {
        & (Join-Path $WebDir 'node_modules\.bin\next.cmd') build
        if ($LASTEXITCODE -ne 0) {
            throw "Échec du build Next.js dans $WebDir"
        }
    } finally {
        Pop-Location
    }
}

$StaticSrc = Join-Path $WebDir '.next\static'
$StaticDst = Join-Path $StandaloneDir '.next\static'
$PublicSrc = Join-Path $WebDir 'public'
$PublicDst = Join-Path $StandaloneDir 'public'
$SrcBuildId = Join-Path $WebDir '.next\BUILD_ID'
$DstBuildId = Join-Path $StandaloneDir '.next\BUILD_ID'

$NeedsAssetSync = -not (Test-Path $StaticDst) -or -not (Test-Path $PublicDst)
if (-not $NeedsAssetSync -and (Test-Path $SrcBuildId) -and (Test-Path $DstBuildId)) {
    $NeedsAssetSync = ((Get-Content $SrcBuildId -Raw).Trim() -ne (Get-Content $DstBuildId -Raw).Trim())
}
if ($NeedsAssetSync) {
    if (Test-Path $StaticDst) { Remove-Item $StaticDst -Recurse -Force }
    Copy-Item -Path $StaticSrc -Destination $StaticDst -Recurse -Force
    if (Test-Path $PublicDst) { Remove-Item $PublicDst -Recurse -Force }
    Copy-Item -Path $PublicSrc -Destination $PublicDst -Recurse -Force
}

if (-not (Test-HttpOk -Url 'http://127.0.0.1:3001')) {
    $env:PORT = '3001'
    $env:HOSTNAME = '127.0.0.1'
    $env:NODE_ENV = 'production'
    $env:INTERNAL_API_URL = 'http://127.0.0.1:8000'

    Start-Process -FilePath $NodeExe `
        -ArgumentList @($StandaloneServer) `
        -WorkingDirectory $StandaloneDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $LogsDir 'web.out.log') `
        -RedirectStandardError (Join-Path $LogsDir 'web.err.log') | Out-Null

    Wait-Until -TimeoutSeconds 30 -Label 'Next.js Frontend WISE v3.4 (3001)' -Condition {
        Test-HttpOk -Url 'http://127.0.0.1:3001'
    }
}

# 4. Ouverture en fenêtre d'application sur http://localhost:3001
if (-not $NoBrowser) {
    $LaunchUrl = 'http://127.0.0.1:3001'
    $EdgeExe = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
    $ChromeExe = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
    if (Test-Path $EdgeExe) {
        Start-Process -FilePath $EdgeExe -ArgumentList @("--app=$LaunchUrl", '--new-window') | Out-Null
    } elseif (Test-Path $ChromeExe) {
        Start-Process -FilePath $ChromeExe -ArgumentList @("--app=$LaunchUrl", '--new-window') | Out-Null
    } else {
        Start-Process $LaunchUrl | Out-Null
    }
}
