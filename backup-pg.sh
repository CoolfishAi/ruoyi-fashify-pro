#!/usr/bin/env bash
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/ruoyi-fastify}"
BACKUP_DIR="${DEPLOY_DIR}/backups/postgres"
CONTAINER_NAME="ruoyi-postgres"
RETENTION_DAYS=7

if [ -f "${DEPLOY_DIR}/.env" ]; then
  set -a
  source "${DEPLOY_DIR}/.env"
  set +a
fi

PG_USER="${POSTGRES_USER:-postgres}"
PG_DB="${POSTGRES_DB:-ruoyi}"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
TARGET_FILE="${BACKUP_DIR}/${PG_DB}_${TIMESTAMP}.sql.gz"
TMP_FILE="${TARGET_FILE}.tmp"

mkdir -p "${BACKUP_DIR}"
trap 'rm -f "${TMP_FILE}"' ERR

docker exec "${CONTAINER_NAME}" pg_dump -U "${PG_USER}" --no-owner --no-acl "${PG_DB}" \
  | gzip -9 > "${TMP_FILE}"

gzip -t "${TMP_FILE}"
mv "${TMP_FILE}" "${TARGET_FILE}"
find "${BACKUP_DIR}" -type f -name "${PG_DB}_*.sql.gz" -mtime +${RETENTION_DAYS} -delete

echo "[$(date '+%F %T')] ✅ 备份完成: ${TARGET_FILE}"
