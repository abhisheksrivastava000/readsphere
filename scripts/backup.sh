#!/usr/bin/env bash
set -euo pipefail

# Back up the ReadSphere PostgreSQL database and, optionally, the object-storage volume.
# Usage:
#   ./scripts/backup.sh
#   BACKUP_OBJECTS=1 ./scripts/backup.sh
# Environment:
#   BACKUP_DIR      Output folder (default: ./backups)
#   DATABASE_URL    PostgreSQL URL for a direct pg_dump. Otherwise Docker Compose is used.
#   BACKUP_OBJECTS  Set to 1 to archive the object-storage Docker volume.
#   MINIO_VOLUME    Object-storage Docker volume name (default: infra_miniodata)

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$BACKUP_DIR"
BACKUP_DIR_ABS="$(cd "$BACKUP_DIR" && pwd)"
DUMP_FILE="$BACKUP_DIR_ABS/readsphere-$STAMP.dump"

if [[ -n "${DATABASE_URL:-}" ]] && command -v pg_dump >/dev/null 2>&1; then
  pg_dump "$DATABASE_URL" --format=custom --no-owner > "$DUMP_FILE"
elif command -v docker >/dev/null 2>&1; then
  docker compose -f infra/docker-compose.yml exec -T postgres \
    pg_dump -U postgres -d readsphere --format=custom --no-owner > "$DUMP_FILE"
else
  echo "Need DATABASE_URL with pg_dump, or Docker." >&2
  exit 1
fi

if [[ ! -s "$DUMP_FILE" ]]; then
  echo "Database backup failed: file is empty." >&2
  exit 1
fi
chmod 600 "$DUMP_FILE"
echo "Database backup: $DUMP_FILE"

if [[ "${BACKUP_OBJECTS:-0}" == "1" ]]; then
  command -v docker >/dev/null 2>&1 || { echo "Docker is needed for object backups." >&2; exit 1; }
  VOLUME="${MINIO_VOLUME:-infra_miniodata}"
  OBJECTS_FILE="$BACKUP_DIR_ABS/objects-$STAMP.tar.gz"
  docker run --rm -v "$VOLUME":/data:ro -v "$BACKUP_DIR_ABS":/backup alpine \
    tar czf "/backup/$(basename "$OBJECTS_FILE")" -C /data .
  chmod 600 "$OBJECTS_FILE"
  echo "Object backup: $OBJECTS_FILE"
fi

echo "Copy backups off the server and test a restore regularly."
