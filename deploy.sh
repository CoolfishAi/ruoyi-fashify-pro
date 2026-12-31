#!/usr/bin/env bash
set -euo pipefail

echo "Deploying RuoYi-Fastify-Pro..."

if [ -d .git ] && git remote get-url origin >/dev/null 2>&1; then
  git pull --ff-only
fi

docker compose -f docker-compose.prod.yml up -d --build --remove-orphans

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

echo "Running database migrations..."
docker exec ruoyi-backend node dist/migrate.js

docker image prune -f
echo "Deploy complete."
