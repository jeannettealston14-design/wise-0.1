#!/usr/bin/env bash
set -euo pipefail

# PostgreSQL Backup Restore Verification Script
# Verifies checksum, optional decryption (.enc / .gpg), restores into a
# temporary database, asserts table count (>= 39) & 100% ENABLE/FORCE RLS,
# and drops the temporary database on exit.

BACKUP_DIR="${BACKUP_DIR:-./backups}"
BASE_DSN="${DATABASE_MIGRATOR_URL:-postgresql://postgres:postgres@localhost:5432/agent_pedagogique}"
MIN_TABLES="${MIN_EXPECTED_TABLES:-39}"

BACKUP_FILE="${1:-}"
if [ -z "$BACKUP_FILE" ]; then
  BACKUP_FILE="$(find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "*.dump" -o -name "*.dump.enc" -o -name "*.dump.gpg" \) 2>/dev/null | sort | tail -n 1 || true)"
fi

if [ -z "$BACKUP_FILE" ] || [ ! -f "$BACKUP_FILE" ]; then
  echo "ERROR: No backup file found. Pass path as arg 1 or set BACKUP_DIR." >&2
  exit 1
fi

if [ -f "${BACKUP_FILE}.sha256" ]; then
  echo "[1/5] Verifying SHA-256 checksum for $BACKUP_FILE..."
  sha256sum -c "${BACKUP_FILE}.sha256"
else
  echo "[1/5] No .sha256 sidecar found; skipping checksum verification."
fi

TMP_DUMP=""
TEMP_DB="restore_verify_$(date -u +%Y%m%d%H%M%S)_$$"

# Replace only the final database path segment in DSN with maintenance DB or temp DB.
MAINT_DSN="$(printf '%s' "$BASE_DSN" | sed -E 's|/[^/?]+(\?.*)?$|/postgres\1|')"
TEMP_DSN="$(printf '%s' "$BASE_DSN" | sed -E "s|/[^/?]+(\?.*)?$|/${TEMP_DB}\1|")"

cleanup() {
  local exit_code=$?
  if [ -n "$TMP_DUMP" ] && [ -f "$TMP_DUMP" ]; then
    rm -f "$TMP_DUMP"
  fi
  psql "$MAINT_DSN" -v ON_ERROR_STOP=0 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$TEMP_DB' AND pid <> pg_backend_pid();" >/dev/null 2>&1 || true
  psql "$MAINT_DSN" -v ON_ERROR_STOP=0 -c "DROP DATABASE IF EXISTS \"$TEMP_DB\";" >/dev/null 2>&1 || true
  exit "$exit_code"
}
trap cleanup EXIT

RESTORE_SOURCE="$BACKUP_FILE"
case "$BACKUP_FILE" in
  *.gpg)
    echo "[2/5] Decrypting GPG backup..."
    TMP_DUMP="$(mktemp /tmp/apm_restore_XXXXXX.dump)"
    gpg --batch --yes --decrypt --output "$TMP_DUMP" "$BACKUP_FILE"
    RESTORE_SOURCE="$TMP_DUMP"
    ;;
  *.enc)
    echo "[2/5] Decrypting OpenSSL AES-256-CBC backup..."
    [ -n "${BACKUP_PASSPHRASE:-}" ] || { echo "ERROR: BACKUP_PASSPHRASE required to decrypt $BACKUP_FILE" >&2; exit 1; }
    TMP_DUMP="$(mktemp /tmp/apm_restore_XXXXXX.dump)"
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -in "$BACKUP_FILE" -out "$TMP_DUMP" -pass env:BACKUP_PASSPHRASE
    RESTORE_SOURCE="$TMP_DUMP"
    ;;
  *)
    echo "[2/5] Using unencrypted custom dump $BACKUP_FILE..."
    ;;
esac

echo "[3/5] Creating temporary verification database '$TEMP_DB'..."
psql "$MAINT_DSN" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$TEMP_DB\";"

echo "[4/5] Restoring backup into '$TEMP_DB'..."
RESTORE_FLAGS=(--no-owner --exit-on-error --dbname "$TEMP_DSN")
if [ "${VERIFY_RESTORE_SKIP_PRIVILEGES:-false}" = "true" ]; then
  RESTORE_FLAGS+=(--no-privileges)
fi
pg_restore "${RESTORE_FLAGS[@]}" "$RESTORE_SOURCE"

echo "[5/5] Verifying table count (>= $MIN_TABLES) and 100% ENABLE/FORCE RLS..."
TABLE_COUNT="$(psql "$TEMP_DSN" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")"
echo "      Restored base tables: $TABLE_COUNT"
if [ "$TABLE_COUNT" -lt "$MIN_TABLES" ]; then
  echo "ERROR: Expected at least $MIN_TABLES tables after restore, got $TABLE_COUNT" >&2
  exit 1
fi

RLS_MISSING="$(psql "$TEMP_DSN" -tAc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity);")"
echo "      Tables missing ENABLE/FORCE RLS: $RLS_MISSING"
if [ "$RLS_MISSING" -ne 0 ]; then
  echo "ERROR: Restored database has $RLS_MISSING tables missing ENABLE/FORCE ROW LEVEL SECURITY" >&2
  exit 1
fi

echo "RESTORE VERIFICATION PASSED ($TABLE_COUNT tables, 100% FORCE RLS)."
