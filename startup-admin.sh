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

# The admin app has its own API port so it can run alongside startup.sh.
for port in 3001 5174; do
  port_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 1 "http://127.0.0.1:$port/" || true)"
  if [ "$port_status" != "000" ]; then
    echo "A service is already responding on port $port. Stop that service before starting ./startup-admin.sh." >&2
    exit 1
  fi
done

# Host-run services need hostnames that resolve outside the Compose network.
DATABASE_URL="${DATABASE_URL/@postgres:5432/@localhost:5432}"
REDIS_URL="${REDIS_URL:-redis://localhost:6379}"
REDIS_URL="${REDIS_URL/redis:6379/localhost:6379}"
MINIO_ENDPOINT="${MINIO_ENDPOINT:-http://localhost:9000}"
MINIO_ENDPOINT="${MINIO_ENDPOINT/minio:9000/localhost:9000}"
export DATABASE_URL REDIS_URL MINIO_ENDPOINT

API_PID=
ADMIN_PID=

cleanup() {
  trap - EXIT INT TERM
  echo "Stopping admin panel and its API process..."
  for pid in "$API_PID" "$ADMIN_PID"; do
    if [ -n "$pid" ]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done

  echo "Database, Redis, and object-storage containers remain running so the customer app can continue using them."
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
export PORT=3001
pnpm -C apps/api run dev &
API_PID=$!

echo "Starting admin panel..."
API_PROXY_TARGET=http://localhost:3001 pnpm -C apps/admin run dev -- --host 0.0.0.0 &
ADMIN_PID=$!

echo "Admin panel: http://localhost:5174"
echo "Admin API:   http://localhost:3001"
echo "Press Ctrl+C to stop the admin processes."
while true; do sleep 60; done
