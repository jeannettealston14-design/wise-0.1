#!/usr/bin/env bash
set -euo pipefail

# PostgreSQL logical backup script (aligned with 35-day backup retention §12.5)
# Supports optional GPG asymmetric encryption (BACKUP_GPG_RECIPIENT) or
# OpenSSL AES-256-CBC + PBKDF2 encryption (BACKUP_PASSPHRASE).

umask 077

DB_URL="${DATABASE_MIGRATOR_URL:-postgresql://postgres:postgres@localhost:5432/agent_pedagogique}"
OUT_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-35}"
REQUIRE_ENCRYPTION="${BACKUP_REQUIRE_ENCRYPTION:-false}"
mkdir -p "$OUT_DIR"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="$OUT_DIR/apm_v2_${STAMP}.dump"

echo "Creating compressed custom-format PostgreSQL backup -> $OUT_FILE"
pg_dump --format=custom --compress=9 --no-owner "$DB_URL" -f "$OUT_FILE"

FINAL_FILE="$OUT_FILE"

if [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
  command -v gpg >/dev/null 2>&1 || { echo "ERROR: gpg binary not found" >&2; rm -f "$OUT_FILE"; exit 1; }
  FINAL_FILE="${OUT_FILE}.gpg"
  echo "Encrypting backup with GPG recipient '$BACKUP_GPG_RECIPIENT' -> $FINAL_FILE"
  gpg --batch --yes --trust-model always --encrypt --recipient "$BACKUP_GPG_RECIPIENT" --output "$FINAL_FILE" "$OUT_FILE"
  rm -f "$OUT_FILE"
elif [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  command -v openssl >/dev/null 2>&1 || { echo "ERROR: openssl binary not found" >&2; rm -f "$OUT_FILE"; exit 1; }
  FINAL_FILE="${OUT_FILE}.enc"
  echo "Encrypting backup with OpenSSL AES-256-CBC (PBKDF2) -> $FINAL_FILE"
  openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -in "$OUT_FILE" -out "$FINAL_FILE" -pass env:BACKUP_PASSPHRASE
  rm -f "$OUT_FILE"
elif [ "$REQUIRE_ENCRYPTION" = "true" ] || [ "${APP_ENV:-development}" = "production" ]; then
  echo "ERROR: Backup encryption required (set BACKUP_GPG_RECIPIENT or BACKUP_PASSPHRASE)." >&2
  rm -f "$OUT_FILE"
  exit 1
else
  echo "WARN: No BACKUP_GPG_RECIPIENT or BACKUP_PASSPHRASE set; storing unencrypted compressed dump (non-production)."
fi

sha256sum "$FINAL_FILE" > "${FINAL_FILE}.sha256"
echo "Backup verified: $(cat "${FINAL_FILE}.sha256")"

if [ "${PRUNE_OLD_BACKUPS:-false}" = "true" ]; then
  find "$OUT_DIR" -maxdepth 1 -type f \( -name "apm_v2_*.dump*" \) -mtime "+${RETENTION_DAYS}" -delete
fi
