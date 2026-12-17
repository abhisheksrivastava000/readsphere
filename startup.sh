#!/usr/bin/env bash
set -e
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# ------------------------------------------------------------
# Startup script for ReadSphere MVP (local development)
# ------------------------------------------------------------
# This script will:
#   1. Bring up PostgreSQL, Redis, and S3-compatible storage with Docker Compose
#   2. Run Prisma migrations and generate the client
#   3. Seed the database with initial data
#   4. Start the customer NestJS API in watch mode
#   5. Start the Vite/React web UI in watch mode
#
# Prerequisites:
#   - Docker Desktop running (or Docker daemon available)
#   - pnpm installed globally (`npm i -g pnpm`)
#   - Node.js >= 20
#   - In a terminal that supports background jobs (e.g., zsh, bash)
#
# Usage:
#   chmod +x startup.sh   # make executable (once)
#   ./startup.sh          # run the script
#
# ------------------------------------------------------------

# 1. Start Docker services
echo "🚀 Starting Docker compose stack..."
DockerComposeFile="$SCRIPT_DIR/infra/docker-compose.yml"
if [ -f "$DockerComposeFile" ]; then
  if ! docker info > /dev/null 2>&1; then
    echo "❌ Docker is not running. Start Docker Desktop and try again." >&2
    exit 1
  fi
  if [ ! -f "$SCRIPT_DIR/infra/.env" ]; then
    echo "❌ Missing infra/.env. Create it from the local development settings before starting." >&2
    exit 1
  fi
  set -a
  source "$SCRIPT_DIR/infra/.env"
  set +a
  # Compose service names resolve inside containers, not in host-run dev processes.
  DATABASE_URL="${DATABASE_URL/@postgres:5432/@localhost:5432}"
  REDIS_URL="${REDIS_URL/@redis:6379/@localhost:6379}"
  MINIO_ENDPOINT="${MINIO_ENDPOINT:-http://localhost:9000}"
  MINIO_ENDPOINT="${MINIO_ENDPOINT/minio:9000/localhost:9000}"
  export DATABASE_URL REDIS_URL MINIO_ENDPOINT

  for port in 3000 5173; do
    port_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 1 "http://127.0.0.1:$port/" || true)"
    if [ "$port_status" != "000" ]; then
      echo "A service is already responding on port $port. Stop that service before starting ./startup.sh." >&2
      exit 1
    fi
  done

  docker compose -f "$DockerComposeFile" up -d postgres redis minio
else
  echo "❌ Docker compose file not found at $DockerComposeFile" >&2
  exit 1
fi

# Wait for PostgreSQL to become ready
echo "⏳ Waiting for PostgreSQL to be ready..."
PostgresReady=false
for i in {1..30}; do
  if docker compose -f "$DockerComposeFile" exec -T postgres pg_isready -U postgres > /dev/null 2>&1; then
    echo "✅ PostgreSQL is ready"
    PostgresReady=true
    break
  fi
  sleep 1
done
if [ "$PostgresReady" != true ]; then
  echo "❌ PostgreSQL did not become ready in time." >&2
  exit 1
fi

echo "⏳ Waiting for S3-compatible storage to be ready..."
MinioReady=false
for i in {1..30}; do
  if curl --fail --silent "${MINIO_ENDPOINT%/}/minio/health/ready" > /dev/null; then
    echo "✅ S3-compatible storage is ready"
    MinioReady=true
    break
  fi
  sleep 1
done
if [ "$MinioReady" != true ]; then
  echo "❌ S3-compatible storage did not become ready in time." >&2
  exit 1
fi

# 2. Run Prisma migrations & generate client
echo "🔧 Running Prisma migrations..."
pnpm -C apps/api exec prisma migrate deploy

echo "🔧 Generating Prisma client..."
pnpm -C apps/api run prisma:generate

# 3. Seed the database
echo "🌱 Seeding the database..."
pnpm -C apps/api run seed

# 4. Start the API and wait until it is accepting requests before starting the web UI.
API_PID=
WEB_PID=

function cleanup() {
  trap - EXIT SIGINT SIGTERM
  echo
  echo "🛑 Stopping customer API and web processes..."
  for pid in "$API_PID" "$WEB_PID"; do
    if [ -n "$pid" ]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
  echo "Database, Redis, and object-storage containers remain running so the admin panel can continue using them."
}
trap cleanup EXIT
trap 'exit 130' SIGINT
trap 'exit 143' SIGTERM

echo "🚀 Starting NestJS API..."
export PORT=3000
pnpm -C apps/api run dev &
API_PID=$!

echo "⏳ Waiting for the customer API to be ready..."
ApiReady=false
for i in {1..60}; do
  if ! kill -0 "$API_PID" 2>/dev/null; then
    echo "❌ The customer API stopped before it became ready. Check the API output above." >&2
    exit 1
  fi
  api_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 1 "http://127.0.0.1:3000/books?take=1" || true)"
  if [ "$api_status" != "000" ]; then
    echo "✅ Customer API is ready"
    ApiReady=true
    break
  fi
  sleep 1
done
if [ "$ApiReady" != true ]; then
  echo "❌ Customer API did not become ready within 60 seconds. Check the API output above." >&2
  exit 1
fi

echo "🚀 Starting Vite web UI..."
pnpm -C apps/web run dev &
WEB_PID=$!

# Keep script running until interrupted
while true; do sleep 60; done