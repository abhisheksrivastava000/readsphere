#!/usr/bin/env bash
set -e

# ------------------------------------------------------------
# Startup script for ReadSphere MVP (local development)
# ------------------------------------------------------------
# This script will:
#   1. Bring up PostgreSQL and Redis with Docker Compose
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
DockerComposeFile="infra/docker-compose.yml"
if [ -f "$DockerComposeFile" ]; then
  if ! docker info > /dev/null 2>&1; then
    echo "❌ Docker is not running. Start Docker Desktop and try again." >&2
    exit 1
  fi
  docker compose -f "$DockerComposeFile" up -d postgres redis
else
  echo "❌ Docker compose file not found at $DockerComposeFile" >&2
  exit 1
fi

# Wait a few seconds for DB to become ready
echo "⏳ Waiting for PostgreSQL to be ready..."
for i in {1..10}; do
  if pg_isready -h localhost -p 5432 > /dev/null 2>&1; then
    echo "✅ PostgreSQL is ready"
    break
  fi
  sleep 1
done

# 2. Run Prisma migrations & generate client
echo "🔧 Running Prisma migrations..."
pnpm -C apps/api run prisma:migrate dev --name init

echo "🔧 Generating Prisma client..."
pnpm -C apps/api run prisma:generate

# 3. Seed the database
echo "🌱 Seeding the database..."
node scripts/seed.ts

# 4. Start API and Web in parallel (using & for background)
# Ensure we are in project root
cd "$(dirname "$0")"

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