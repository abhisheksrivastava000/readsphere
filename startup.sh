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
#   4. Start the NestJS API in watch mode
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

  api_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 1 http://127.0.0.1:3000/ || true)"
  if [ "$api_status" != "000" ]; then
    echo "An API is already responding on port 3000. Stop the other startup script with Ctrl+C before starting this one." >&2
    exit 1
  fi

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
pnpm -C apps/api run prisma:migrate

echo "🔧 Generating Prisma client..."
pnpm -C apps/api run prisma:generate

# 3. Seed the database
echo "🌱 Seeding the database..."
pnpm -C apps/api run seed

# 4. Start API and Web in parallel (using & for background)
echo "🚀 Starting NestJS API..."
pnpm -C apps/api run dev &
API_PID=$!

echo "🚀 Starting Vite web UI..."
pnpm -C apps/web run dev &
WEB_PID=$!

# 5. Cleanup handler
function cleanup() {
  echo "\n🛑 Stopping background processes..."
  kill $API_PID $WEB_PID 2>/dev/null || true
  echo "🧹 Bringing down Docker compose stack..."
  docker compose -f "$DockerComposeFile" down
  exit 0
}
trap cleanup SIGINT SIGTERM EXIT

# Keep script running until interrupted
while true; do sleep 60; done