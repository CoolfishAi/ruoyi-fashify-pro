#!/usr/bin/env bash
set -euo pipefail

echo "Deploying RuoYi-Fastify-Pro..."

if [ -d .git ] && git remote get-url origin >/dev/null 2>&1; then
  git pull --ff-only
fi

echo "Building production images..."
docker compose -f docker-compose.prod.yml build

echo "Ensuring PostgreSQL and Redis are healthy..."
docker compose -f docker-compose.prod.yml up -d --wait postgres redis

echo "Running database migrations before starting backend..."
docker compose -f docker-compose.prod.yml run --rm --no-deps backend node dist/migrate.js

echo "Starting backend and frontend services..."
docker compose -f docker-compose.prod.yml up -d --remove-orphans backend frontend

echo "Waiting for backend readiness..."
for i in $(seq 1 30); do
  if docker exec ruoyi-backend wget -qO- http://127.0.0.1:3000/health >/dev/null 2>&1; then
    break
  fi
  if [ "$i" -eq 30 ]; then
    echo "Backend failed to become healthy within 60s" >&2
    exit 1
  fi
  sleep 2
done

docker image prune -f
echo "Deploy complete."
