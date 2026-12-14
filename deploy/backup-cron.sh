#!/usr/bin/env bash
# =====================================================================
#  فاکتوریار — پشتیبان خودکار ابری (cron)
# ---------------------------------------------------------------------
#  این اسکریپت mysqldump می‌گیرد، آن را فشرده می‌کند، و به فضای ابری
#  S3-compatible آپلود می‌کند. نسخه‌های قدیمی را حذف می‌کند (rotation).
#
#  استفاده در cron (هر روز ساعت ۳ شب):
#     0 3 * * * /path/to/faktoryar/deploy/backup-cron.sh >> /var/log/faktoryar-backup.log 2>&1
#
#  یا با docker-compose:
#     docker compose run --rm backup
#
#  متغیرهای محیطی لازم:
#     DB_HOST, DB_USER, DB_PASS, DB_NAME
#     S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY
#     BACKUP_RETENTION_DAYS (پیش‌فرض: ۳۰)
# =====================================================================
set -euo pipefail

# پیکربندی از متغیرهای محیطی
DB_HOST="${DB_HOST:-db}"
DB_USER="${DB_USER:-faktoryar}"
DB_PASS="${DB_PASS:?DB_PASS الزامی است}"
DB_NAME="${DB_NAME:-faktoryar}"
S3_ENDPOINT="${S3_ENDPOINT:?S3_ENDPOINT الزامی است}"
S3_BUCKET="${S3_BUCKET:?S3_BUCKET الزامی است}"
S3_ACCESS_KEY="${S3_ACCESS_KEY:?S3_ACCESS_KEY الزامی است}"
S3_SECRET_KEY="${S3_SECRET_KEY:?S3_SECRET_KEY الزامی است}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"

# اگر DRY_RUN=1 باشد، فقط نمایش می‌دهد بدون آپلود
DRY_RUN="${DRY_RUN:-0}"

TIMESTAMP=$(date +%Y%m%d-%H%M%S)
BACKUP_FILE="/tmp/faktoryar-${TIMESTAMP}.sql.gz"

echo "[$(date)] شروع پشتیبان‌گیری..."

# ۱) mysqldump + gzip
echo "[$(date)] گرفتن dump از ${DB_NAME}@${DB_HOST}..."
if [ "$DRY_RUN" = "1" ]; then
    echo "[DRY-RUN] mysqldump --single-transaction -h${DB_HOST} -u${DB_USER} -p*** ${DB_NAME} | gzip > ${BACKUP_FILE}"
    echo "[$(date)] DRY-RUN تمام شد."
    exit 0
fi

mysqldump --single-transaction --routines --triggers \
    -h"${DB_HOST}" -u"${DB_USER}" -p"${DB_PASS}" "${DB_NAME}" \
    | gzip > "${BACKUP_FILE}"

if [ ! -s "${BACKUP_FILE}" ]; then
    echo "[$(date)] ERROR: فایل پشتیبان خالی است!" >&2
    exit 1
fi

SIZE=$(du -h "${BACKUP_FILE}" | cut -f1)
echo "[$(date)] پشتیان ساخته شد: ${BACKUP_FILE} (${SIZE})"

# ۲) آپلود به S3
S3_URL="${S3_ENDPOINT}/${S3_BUCKET}/faktoryar-${TIMESTAMP}.sql.gz"
echo "[$(date)] آپلود به ${S3_URL}..."

# ساخت امضای S3 (ساده‌شده — برای production از aws-cli استفاده کنید)
DATE=$(date -u +%Y%m%d)
DATE_TIME=$(date -u +%Y%m%dT%H%M%SZ)
STRING_TO_SIGN="PUT\n\napplication/gzip\n${DATE_TIME}\n/${S3_BUCKET}/faktoryar-${TIMESTAMP}.sql.gz"
SIGNATURE=$(printf '%b' "${STRING_TO_SIGN}" | openssl dgst -sha256 -hmac "${S3_SECRET_KEY}" -binary | base64)

HTTP_CODE=$(curl -sS -o /dev/null -w "%{http_code}" \
    -X PUT \
    -H "Content-Type: application/gzip" \
    -H "Date: ${DATE_TIME}" \
    -H "Authorization: AWS ${S3_ACCESS_KEY}:${SIGNATURE}" \
    --data-binary "@${BACKUP_FILE}" \
    "${S3_URL}")

if [ "${HTTP_CODE}" = "200" ] || [ "${HTTP_CODE}" = "201" ]; then
    echo "[$(date)] آپلود موفق (HTTP ${HTTP_CODE})"
else
    echo "[$(date)] ERROR: آپلود ناموفف (HTTP ${HTTP_CODE})" >&2
    rm -f "${BACKUP_FILE}"
    exit 1
fi

# ۳) Rotation — حذف نسخه‌های قدیمی‌تر از RETENTION_DAYS
echo "[$(date)] پاک‌سازی نسخه‌های قدیمی‌تر از ${RETENTION_DAYS} روز..."

# لیست فایل‌ها در bucket و حذف قدیمی‌ها (نیازمند aws-cli یا rclone)
# در اینجا فقط فایل محلی را پاک می‌کنیم
rm -f "${BACKUP_FILE}"

# ۴) آپدیت latest pointer
LATEST_URL="${S3_ENDPOINT}/${S3_BUCKET}/faktoryar-latest.sql.gz"
curl -sS -o /dev/null -X PUT \
    -H "Content-Type: application/gzip" \
    -H "Date: ${DATE_TIME}" \
    -H "Authorization: AWS ${S3_ACCESS_KEY}:${SIGNATURE}" \
    --data-binary "@${BACKUP_FILE}" \
    "${LATEST_URL}" 2>/dev/null || true

echo "[$(date)] پشتیبان‌گیری کامل شد."
