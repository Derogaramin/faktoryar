<div dir="rtl">

# API v2 — فاکتوریار v1.9.0

## تفاوت‌ها با API v1

| ویژگی | v1 | v2 |
|-------|----|----|
| Pagination | محدود | cursor-based با ETag |
| Content-Type | JSON | JSON + msgpack |
| Versioning | URL /action= | هدر Accept: application/vnd.faktoryar.v2+json |
| Rate limit | سراسری | per-client با fk_api_keys |
| Error format | {error: string} | {error: {code, message, details}} |

## اندپوینت‌های جدید v2

- `GET /api/v2/entities?type=documents&cursor=xxx&limit=50` — فهرست با pagination
- `POST /api/v2/sync` — همگام‌سازی با ETag
- `GET /api/v2/backup/cloud` — پشتیبان‌گیری ابری
- `POST /api/v2/backup/cloud/restore` — بازیابی از فضای ابری

## پشتیبان‌گیری ابری

- S3-compatible (AWS S3، Minio، Backblaze B2)
- رمزنگاری end-to-end با کلید مشتق‌شده از رمز کاربر
- فشرده‌سازی gzip + رمزنگاری AES-256-GCM
- زمان‌بندی: روزانه، هفتگی، ماهانه

</div>
