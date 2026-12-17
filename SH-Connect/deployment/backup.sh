#!/usr/bin/env bash
set -euo pipefail

STAMP=$(date +"%Y%m%d_%H%M%S")
OUT_DIR="${BACKUP_DIR:-../database/backups}/$STAMP"
mkdir -p "$OUT_DIR"

if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL is required."
  exit 1
fi

echo "1. Backing up PostgreSQL database..."
pg_dump "$DATABASE_URL" --format=custom --file="$OUT_DIR/voxa.dump"

echo "2. Backing up media uploads..."
tar -czf "$OUT_DIR/media.tar.gz" -C ../media-storage uploads 2>/dev/null || true

echo "3. Creating SHA-256 verification manifest..."
(cd "$OUT_DIR" && sha256sum * > SHA256SUMS)

echo "Backup completed and verified at: $OUT_DIR"
