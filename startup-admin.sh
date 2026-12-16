#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

COMPOSE_FILE="$SCRIPT_DIR/infra/docker-compose.yml"
ENV_FILE="$SCRIPT_DIR/infra/.env"

if [ ! -f "$ENV_FILE" ]; then
  echo "Missing infra/.env. Create it from .env.example and set the admin credentials." >&2
  exit 1
fi

if ! docker info > /dev/null 2>&1; then
  echo "Docker is not running. Start Docker Desktop and try again." >&2
  exit 1
fi

set -a
source "$ENV_FILE"
set +a

if [ -z "${ADMIN_EMAIL:-}" ] || [ -z "${ADMIN_PASSWORD:-}" ]; then
  echo "Set ADMIN_EMAIL and ADMIN_PASSWORD in infra/.env before starting the admin panel." >&2
  exit 1
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "Set DATABASE_URL in infra/.env before starting the admin panel." >&2
  exit 1
fi
if [ "${#ADMIN_PASSWORD}" -lt 12 ]; then
  echo "ADMIN_PASSWORD must be at least 12 characters long." >&2
  exit 1
fi

# Do not start a second API or admin dev server. The existing process may have
# been launched with a storage endpoint that is only resolvable inside Compose.
api_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 1 http://127.0.0.1:3000/ || true)"
if [ "$api_status" != "000" ]; then
  echo "An API is already responding on port 3000. Stop the other startup script with Ctrl+C, then rerun ./startup-admin.sh." >&2
  exit 1
fi
admin_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 1 http://127.0.0.1:5174/ || true)"
if [ "$admin_status" != "000" ]; then
  echo "An admin app is already responding on port 5174. Stop the other admin process with Ctrl+C, then rerun ./startup-admin.sh." >&2
  exit 1
fi

# Host-run services need hostnames that resolve outside the Compose network.
DATABASE_URL="${DATABASE_URL/@postgres:5432/@localhost:5432}"
REDIS_URL="${REDIS_URL:-redis://localhost:6379}"
REDIS_URL="${REDIS_URL/redis:6379/localhost:6379}"
MINIO_ENDPOINT="${MINIO_ENDPOINT:-http://localhost:9000}"
MINIO_ENDPOINT="${MINIO_ENDPOINT/minio:9000/localhost:9000}"
export DATABASE_URL REDIS_URL MINIO_ENDPOINT

POSTGRES_WAS_RUNNING=false
REDIS_WAS_RUNNING=false
MINIO_WAS_RUNNING=false
API_PID=
ADMIN_PID=

was_running() {
  docker compose -f "$COMPOSE_FILE" ps --status running -q "$1" | grep -q .
}

if was_running postgres; then POSTGRES_WAS_RUNNING=true; fi
if was_running redis; then REDIS_WAS_RUNNING=true; fi
if was_running minio; then MINIO_WAS_RUNNING=true; fi

cleanup() {
  trap - EXIT INT TERM
  echo
  echo "Stopping admin and API processes..."
  for pid in "$API_PID" "$ADMIN_PID"; do
    if [ -n "$pid" ]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done

  local services_to_stop=()
  if [ "$POSTGRES_WAS_RUNNING" = false ]; then services_to_stop+=(postgres); fi
  if [ "$REDIS_WAS_RUNNING" = false ]; then services_to_stop+=(redis); fi
  if [ "$MINIO_WAS_RUNNING" = false ]; then services_to_stop+=(minio); fi
  if [ "${#services_to_stop[@]}" -gt 0 ]; then
    docker compose -f "$COMPOSE_FILE" stop "${services_to_stop[@]}" >/dev/null
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "Starting PostgreSQL, Redis, and MinIO..."
docker compose -f "$COMPOSE_FILE" up -d postgres redis minio

echo "Waiting for PostgreSQL..."
postgres_ready=false
for _ in {1..30}; do
  if docker compose -f "$COMPOSE_FILE" exec -T postgres pg_isready -U postgres > /dev/null 2>&1; then
    postgres_ready=true
    break
  fi
  sleep 1
done
if [ "$postgres_ready" != true ]; then
  echo "PostgreSQL did not become ready in time." >&2
  exit 1
fi

echo "Waiting for MinIO..."
minio_ready=false
for _ in {1..30}; do
  if curl --fail --silent "${MINIO_ENDPOINT%/}/minio/health/ready" > /dev/null; then
    minio_ready=true
    break
  fi
  sleep 1
done
if [ "$minio_ready" != true ]; then
  echo "MinIO did not become ready in time." >&2
  exit 1
fi

echo "Applying database migrations..."
pnpm -C apps/api exec prisma migrate deploy

echo "Generating Prisma client..."
pnpm -C apps/api run prisma:generate

echo "Seeding the admin account..."
pnpm -C apps/api run seed

echo "Starting API..."
pnpm -C apps/api run dev &
API_PID=$!

echo "Starting admin panel..."
pnpm -C apps/admin run dev -- --host 0.0.0.0 &
ADMIN_PID=$!

echo "Admin panel: http://localhost:5174"
echo "API:         http://localhost:3000"
echo "Press Ctrl+C to stop the admin and API processes."
while true; do sleep 60; done
