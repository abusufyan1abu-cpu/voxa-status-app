#!/usr/bin/env bash
set -euo pipefail

BACKUP_PATH="${1:?Usage: ./restore.sh <path-to-backup-dir>}"

if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL is required."
  exit 1
fi

echo "1. Verifying backup checksums..."
(cd "$BACKUP_PATH" && sha256sum -c SHA256SUMS)

echo "2. Restoring PostgreSQL database..."
pg_restore --clean --if-exists --dbname="$DATABASE_URL" "$BACKUP_PATH/voxa.dump"

if [ -f "$BACKUP_PATH/media.tar.gz" ]; then
  echo "3. Restoring media storage..."
  tar -xzf "$BACKUP_PATH/media.tar.gz" -C ../media-storage
fi

echo "Restore completed successfully."
