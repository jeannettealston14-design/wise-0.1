#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ ! -f "$ROOT/.env" ]; then
  cp "$ROOT/.env.example" "$ROOT/.env"
fi
docker compose -f "$ROOT/docker-compose.yml" up -d --build
bash "$ROOT/scripts/migrate.sh"
echo "Stack ready: Frontend http://localhost:3000 | API http://localhost:8000/docs"
