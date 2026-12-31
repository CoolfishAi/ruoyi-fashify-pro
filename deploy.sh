#!/usr/bin/env bash
set -euo pipefail

FRONTEND="${FRONTEND:-vue}"
case "$FRONTEND" in
  vue)
    export FRONTEND_DIR=frontend
    SERVICES=(backend frontend)
    ;;
  react)
    export FRONTEND_DIR=frontend-react
    SERVICES=(backend frontend)
    ;;
  both)
    export FRONTEND_DIR=frontend
    SERVICES=(backend frontend frontend-react)
    ;;
  *)
    echo "Invalid FRONTEND value: '$FRONTEND' (expected: vue | react | both)" >&2
    exit 1
    ;;
esac

COMPOSE_CMD=(docker compose -f docker-compose.prod.yml)
if [ "$FRONTEND" = "both" ]; then
  COMPOSE_CMD+=(--profile dual)
fi

echo "Deploying RuoYi-Fastify-Pro (FRONTEND=${FRONTEND})..."

if [ -d .git ] && git remote get-url origin >/dev/null 2>&1; then
  git pull --ff-only
fi

echo "Building production images..."
"${COMPOSE_CMD[@]}" build

echo "Ensuring PostgreSQL and Redis are healthy..."
docker compose -f docker-compose.prod.yml up -d --wait postgres redis

echo "Running database migrations before starting backend..."
docker compose -f docker-compose.prod.yml run --rm --no-deps backend node dist/migrate.js

echo "Starting ${SERVICES[*]} services..."
if [ "$FRONTEND" != "both" ]; then
  docker compose -f docker-compose.prod.yml --profile dual rm -sf frontend-react
fi
"${COMPOSE_CMD[@]}" up -d --remove-orphans "${SERVICES[@]}"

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
