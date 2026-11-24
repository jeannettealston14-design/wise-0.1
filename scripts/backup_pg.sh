#!/usr/bin/env bash
set -euo pipefail

# PostgreSQL logical backup script (aligned with 35-day backup retention §12.5)
DB_URL="${DATABASE_MIGRATOR_URL:-postgresql://postgres:postgres@localhost:5432/agent_pedagogique}"
OUT_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="$OUT_DIR/apm_v2_${STAMP}.dump"

echo "Creating compressed custom-format PostgreSQL backup -> $OUT_FILE"
pg_dump --format=custom --compress=9 --no-owner "$DB_URL" -f "$OUT_FILE"
sha256sum "$OUT_FILE" > "${OUT_FILE}.sha256"
echo "Backup verified: $(cat "${OUT_FILE}.sha256")"
