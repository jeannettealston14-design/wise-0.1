# Démarrage local (Windows PowerShell) — Agent Pédagogique Multimodal v2.0
Write-Host "=== Agent Pedagogique Multimodal v2.0 — Local Startup ==="
$Root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $Root ".env"))) {
    Copy-Item (Join-Path $Root ".env.example") (Join-Path $Root ".env")
    Write-Host "Created .env from .env.example (LLM simulated mode if OPENAI_API_KEY empty)."
}
if (Get-Command docker -ErrorAction SilentlyContinue) {
    Write-Host "Starting full stack with Docker Compose..."
    Set-Location $Root
    docker compose up -d --build
} else {
    Write-Host "Docker not detected. Start PostgreSQL 16+ (or scripts/pg_local), run scripts/migrate.ps1, then:"
    Write-Host "  Backend : cd backend ; .\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000"
    Write-Host "  Worker  : cd backend ; .\.venv\Scripts\python.exe -m workers.runner"
    Write-Host "  Frontend: cd apps\web ; npm run dev"
}
