<div dir="rtl">

# 📡 مرجع REST API — لایه سرور فاکتوریار

**نقطه ورود:** `server/api.php`
**قالب داده:** JSON با کدگذاری UTF-8
**متدها:** `GET` (خواندن) و `POST` (نوشتن)

---

## ۱) اصول عمومی

### ۱-۱ احراز هویت دو لایه

| لایه | هدر | توضیح |
|------|-----|-------|
| **کلید API** | `X-API-Key: <API_KEY>` | برای همه عملیات‌ها (به‌جز `ping`) الزامی است. مقدار آن در `server/config.php` تعریف می‌شود. |
| **توکن نشست** | `Authorization: Bearer <token>` | برای عملیات نوشتن و داده‌های حساس؛ از عملیات `login` دریافت می‌شود. |
| **شناسه دستگاه** | `X-Device-Id: <id>` | برای تفکیک کلاینت‌ها در همگام‌سازی (اختیاری ولی توصیه‌شده). |

### ۱-۲ سطوح دسترسی (نقش‌ها)

| نقش | سطح | عملیات مجاز |
|-----|-----|-------------|
| `viewer` | ۱۰ | فقط خواندن (`ping`, `stats`, `entities`) |
| `sales` | ۴۰ | خواندن + `create`, `update`, `sync` |
| `warehouse` | ۵۰ | مانند sales |
| `accountant` | ۷۰ | + `delete`, `backup_push`, `backup_pull` |
| `admin` | ۱۰۰ | همه عملیات‌ها |

### ۱-۳ قالب پاسخ

**موفق:**
```json
{ "ok": true, "...": "..." }
```
**خطا:**
```json
{ "ok": false, "error": "شرح خطا به فارسی", "code": 400 }
```

### ۱-۴ کدهای وضعیت

| کد | معنا |
|----|------|
| ۲۰۰ | موفق |
| ۴۰۰ | پارامتر نامعتبر / عملیات ناشناخته |
| ۴۰۱ | کلید API نامعتبر یا توکن منقضی |
| ۴۰۳ | سطح دسترسی ناکافی / کاربر غیرفعال |
| ۴۰۴ | رکورد یافت نشد |
| ۴۰۵ | متد مجاز نیست |
| ۴۱۳ | حجم درخواست بیش از حد مجاز |
| ۴۲۹ | عبور از محدودیت نرخ درخواست |
| ۵۰۰ | خطای داخلی سرور |

### ۱-۵ محدودیت نرخ (Rate Limiting)
پیش‌فرض: **۲۴۰ درخواست در ۶۰ ثانیه** برای هر IP (قابل تغییر در `config.php`). در صورت عبور، پاسخ `429` با هدر `Retry-After` برگردانده می‌شود.

### ۱-۶ موجودیت‌های مجاز
`categories` · `products` · `parties` · `warehouses` · `accounts` · `documents` · `movements` · `finance` · `production` · `stocktakes` · `users` · `logs`

---

## ۲) عملیات‌ها

### ۲-۱ `ping` — بررسی سلامت سرور
```http
GET /server/api.php?action=ping
```
پاسخ:
```json
{
  "ok": true,
  "app": "faktoryar-api",
  "version": "1.0.0",
  "time": "2026-10-08T11:30:00+03:30",
  "php": "8.2.20",
  "db": "ok"
}
```
> نیازی به کلید API ندارد — برای «آزمون اتصال» در کلاینت استفاده می‌شود.

---

### ۲-۲ `login` — ورود و دریافت توکن
```http
POST /server/api.php?action=login
X-API-Key: <API_KEY>
Content-Type: application/json

{ "username": "admin", "password": "Faktoryar@1404" }
```
پاسخ:
```json
{
  "ok": true,
  "token": "eyJ1aWQiOiIxIiwi... .8f3a9c...",
  "user": { "id": "1", "username": "admin", "name": "مدیر سیستم", "role": "admin" },
  "expiresAt": "2026-10-15T11:30:00+03:30"
}
```
> عمر توکن: `TOKEN_TTL` (پیش‌فرض ۷ روز). توکن با HMAC-SHA256 امضا و هش آن در جدول `fk_tokens` ذخیره می‌شود.

---

### ۲-۳ `logout` — خروج (باطل‌سازی توکن)
```http
POST /server/api.php?action=logout
Authorization: Bearer <token>
```

---

### ۲-۴ `me` — اطلاعات کاربر جاری
```http
GET /server/api.php?action=me
Authorization: Bearer <token>
```

---

### ۲-۵ `stats` — آمار پایگاه داده
```http
GET /server/api.php?action=stats
X-API-Key: <API_KEY>
```
پاسخ:
```json
{
  "ok": true,
  "counts": { "products": 27, "documents": 165, "movements": 302, "...": 0 },
  "records": 812,
  "backups": 3,
  "users": 2,
  "lastSync": "2026-10-08 11:25:41",
  "dbSize": "4.82"
}
```

---

### ۲-۶ `entities` — فهرست رکوردهای یک موجودیت
```http
GET /server/api.php?action=entities&entity=products&q=صندلی&page=1&limit=200
X-API-Key: <API_KEY>
```
| پارامتر | نوع | پیش‌فرض | توضیح |
|---------|-----|---------|-------|
| `entity` | رشته | — | نام موجودیت (الزامی) |
| `q` | رشته | — | جست‌وجو در `name` و `payload` |
| `page` | عدد | ۱ | شماره صفحه |
| `limit` | عدد | ۲۰۰ | تعداد در صفحه (حداکثر ۱۰۰۰) |

پاسخ:
```json
{ "ok": true, "entity": "products", "items": [ { "id": "pr_xxx", "code": "FG-4001", "name": "صندلی اداری…" } ], "total": 27, "page": 1, "limit": 200 }
```

---

### ۲-۷ `create` / `update` — ایجاد و به‌روزرسانی رکورد
```http
POST /server/api.php?action=create
X-API-Key: <API_KEY>
Authorization: Bearer <token>
X-Device-Id: dev-abc123

{
  "entity": "products",
  "data": { "id": "pr_x1", "code": "FG-4001", "name": "صندلی اداری", "salePrice": 3650000 }
}
```
پاسخ:
```json
{ "ok": true, "entity": "products", "id": "pr_x1", "data": { "...": "..." }, "created": true }
```
> اگر `data.id` ارسال نشود، سرور یک شناسه تصادفی تولید می‌کند.
> `create` و `update` هر دو **upsert** هستند (در صورت وجود رکورد، به‌روز می‌شود).

---

### ۲-۸ `delete` — حذف نرم رکورد
```http
POST /server/api.php?action=delete
X-API-Key: <API_KEY>
Authorization: Bearer <token>

{ "entity": "products", "id": "pr_x1" }
```
> حذف به‌صورت **نرم** (`deleted = 1`) انجام می‌شود تا کلاینت‌های دیگر در همگام‌سازی بعدی از حذف آگاه شوند.

---

### ۲-۹ `sync` — همگام‌سازی افزایشی ⭐
```http
POST /server/api.php?action=sync
X-API-Key: <API_KEY>
Authorization: Bearer <token>
X-Device-Id: dev-abc123

{
  "deviceId": "dev-abc123",
  "since": "2026-10-01T08:00:00.000Z",
  "appVersion": "1.0.0",
  "full": false,
  "changes": [
    { "entity": "products", "id": "pr_x1", "op": "upsert", "at": "2026-10-08T09:00:00Z", "data": { "...": "..." } },
    { "entity": "documents", "id": "doc_y2", "op": "delete", "at": "2026-10-08T09:05:00Z" }
  ]
}
```
پاسخ:
```json
{
  "ok": true,
  "applied": 2,
  "skipped": 0,
  "conflicts": [ { "entity": "documents", "id": "doc_z3", "reason": "server_newer" } ],
  "changes": [
    { "entity": "parties", "id": "pa_9", "op": "upsert", "data": { "...": "..." }, "updatedAt": "2026-10-07 18:22:10" }
  ],
  "serverTime": "2026-10-08T11:30:00+03:30"
}
```

**الگوریتم همگام‌سازی**
1. کلاینت رکوردهایی را که `updatedAt` آن‌ها از `meta.lastSyncAt` جدیدتر است ارسال می‌کند.
2. سرور برای هر تغییر:
   - اگر رکورد وجود نداشته باشد → درج؛
   - اگر وجود داشته باشد و از **دستگاه دیگری** آمده باشد و `updated_at` سرور جدیدتر باشد → **تعارض** (`server_newer`) و رد کردن؛
   - در غیر این صورت → به‌روزرسانی (Last-Write-Wins).
3. سرور رکوردهایی را که پس از `since` تغییر کرده‌اند و **از دستگاه جاری نیامده‌اند** برمی‌گرداند.
4. کلاینت آن‌ها را اعمال می‌کند و `meta.lastSyncAt` را به `serverTime` به‌روز می‌کند.

> در حالت `full: true` همه رکوردها ارسال و همه رکوردهای سرور دریافت می‌شوند (برای همگام‌سازی اولیه).

---

### ۲-۱۰ `backup_push` — ارسال پشتیبان کامل
```http
POST /server/api.php?action=backup_push
X-API-Key: <API_KEY>
Authorization: Bearer <token>

{
  "deviceId": "dev-abc123",
  "note": "پشتیبان پیش از ارتقا",
  "payload": { "app": "faktoryar", "version": "1.0.0", "data": { "...": "..." } }
}
```
پاسخ:
```json
{ "ok": true, "id": 7, "size": 492134, "compressedSize": 78420, "createdAt": "2026-10-08T11:30:00+03:30" }
```
> `payload` با **gzip** فشرده و در `fk_backups.payload` (LONGBLOB) ذخیره می‌شود. برای هر دستگاه حداکثر ۲۰ نسخه نگه داشته می‌شود.

---

### ۲-۱۱ `backup_pull` — دریافت پشتیبان
```http
POST /server/api.php?action=backup_pull          # آخرین نسخه
POST /server/api.php?action=backup_pull&id=7     # نسخه مشخص
```
پاسخ:
```json
{ "ok": true, "payload": { "app": "faktoryar", "data": { "...": "..." } }, "pulledAt": "2026-10-08T11:30:00+03:30" }
```

---

### ۲-۱۲ `backup_list` — فهرست پشتیبان‌ها
```http
GET /server/api.php?action=backup_list
```

---

## ۳) نمونه کامل با cURL

```bash
# ۱) آزمون سلامت
curl "https://example.com/faktoryar/server/api.php?action=ping"

# ۲) ورود
TOKEN=$(curl -s -X POST "https://example.com/faktoryar/server/api.php?action=login" \
  -H "X-API-Key: YOUR_API_KEY" -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"Faktoryar@1404"}' | php -r 'echo json_decode(stream_get_contents(STDIN))->token;')

# ۳) آمار
curl "https://example.com/faktoryar/server/api.php?action=stats" -H "X-API-Key: YOUR_API_KEY"

# ۴) ایجاد رکورد
curl -X POST "https://example.com/faktoryar/server/api.php?action=create" \
  -H "X-API-Key: YOUR_API_KEY" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"entity":"products","data":{"id":"test1","code":"T-1","name":"کالای آزمایشی","salePrice":1000}}'

# ۵) همگام‌سازی
curl -X POST "https://example.com/faktoryar/server/api.php?action=sync" \
  -H "X-API-Key: YOUR_API_KEY" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"deviceId":"cli","since":"","full":true,"changes":[]}'
```

---

## ۴) نمونه فراخوانی از جاوااسکریپت

```js
const BASE = 'https://example.com/faktoryar/server';
const KEY  = 'YOUR_API_KEY';

async function call(action, payload = null, token = '') {
  const res = await fetch(`${BASE}/api.php?action=${action}`, {
    method: payload ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-API-Key': KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error);
  return data;
}

// ورود
const { token } = await call('login', { username: 'admin', password: 'Faktoryar@1404' });
// همگام‌سازی
const r = await call('sync', { deviceId: 'web1', since: '', full: true, changes: [] }, token);
console.log(r.applied, r.changes.length);
```
> همین منطق در `assets/js/services/server.js` پیاده‌سازی شده است.

---

## ۵) ساختار جداول پایگاه داده

### `fk_records` — رکوردهای کسب‌وکار
| ستون | نوع | توضیح |
|------|-----|-------|
| `id` | BIGINT PK | شناسه داخلی |
| `entity` | VARCHAR(32) | نوع موجودیت |
| `ext_id` | VARCHAR(64) | شناسه رکورد در کلاینت (`entity` + `ext_id` یکتا) |
| `payload` | LONGTEXT | کل رکورد به‌صورت JSON |
| `name` | VARCHAR(255) | نام/شماره سند برای جست‌وجوی سریع |
| `updated_at` | DATETIME | زمان به‌روزرسانی (مبنای همگام‌سازی) |
| `created_at` | DATETIME | زمان ایجاد |
| `device_id` | VARCHAR(64) | دستگاه ایجادکننده |
| `deleted` | TINYINT(1) | حذف نرم |
| `rev` | INT | شماره نسخه |

### `fk_users` — کاربران
`id`, `username` (یکتا), `name`, `password_hash` (bcrypt), `role` (ENUM), `email`, `active`, `last_login_at`, `login_count`

### `fk_tokens` — توکن‌های نشست
`id`, `token_hash` (SHA-256 توکن), `user_id` (FK → `fk_users`, CASCADE), `created_at`, `expires_at`, `revoked_at`, `last_ip`

### `fk_sync_log` — گزارش همگام‌سازی
`id`, `device_id`, `sent_count`, `received_count`, `created_at`

### `fk_backups` — پشتیبان‌های کامل
`id`, `device_id`, `note`, `payload` (LONGBLOB, gzip), `size_bytes`, `compressed`, `created_at`

---

## ۶) پرس‌وجوهای مفید (phpMyAdmin)

```sql
-- تعداد رکوردها به تفکیک موجودیت
SELECT entity, COUNT(*) AS n FROM fk_records WHERE deleted = 0 GROUP BY entity ORDER BY n DESC;

-- جست‌وجوی یک فاکتور
SELECT ext_id, name, updated_at, device_id FROM fk_records
WHERE entity = 'documents' AND name LIKE '%F-1405-%' ORDER BY updated_at DESC;

-- آخرین همگام‌سازی هر دستگاه
SELECT device_id, MAX(created_at) AS last, SUM(sent_count) AS sent, SUM(received_count) AS received
FROM fk_sync_log GROUP BY device_id;

-- مشاهده محتوای یک رکورد
SELECT JSON_EXTRACT(payload, '$.calc.total') AS total
FROM fk_records WHERE entity = 'documents' AND ext_id = 'doc_xxx';

-- پاک‌سازی توکن‌های منقضی
DELETE FROM fk_tokens WHERE expires_at < NOW();

-- گزارش‌های پرفروش‌ترین کالاها (نیازمند استخراج از payload)
SELECT JSON_UNQUOTE(JSON_EXTRACT(payload,'$.name')) AS product,
       CAST(JSON_EXTRACT(payload,'$.salePrice') AS DECIMAL(18,2)) AS price
FROM fk_records WHERE entity='products' AND deleted=0 ORDER BY price DESC LIMIT 10;
```

---

## ۷) امنیت

| تهدید | راهکار پیاده‌سازی‌شده |
|-------|------------------------|
| SQL Injection | PDO + Prepared Statement در همه پرس‌وجوها |
| سرقت رمز | `password_hash` (bcrypt, cost 11) و `password_verify` |
| درخواست بدون مجوز | الزام `X-API-Key` با مقایسه زمان‌ثابت (`hash_equals`) |
| جعل توکن | امضای HMAC-SHA256 + ذخیره هش توکن + انقضا + امکان ابطال |
| کشف نام کاربری | پیام یکسان برای «نام کاربری» و «گذرواژه» نادرست |
| حملات Brute-force | محدودیت نرخ درخواست (۲۴۰ در دقیقه) |
| CORS سوءاستفاده | فهرست دامین‌های مجاز در `config.php` |
| XSS در پاسخ‌ها | `Content-Type: application/json` + `X-Content-Type-Options: nosniff` |
| افشای اطلاعات خطا | `DEBUG_MODE=false` در محیط عملیاتی |
| دسترسی مستقیم به فایل‌ها | `.htaccess` → `Require all denied` برای `config.php`, `db.php`, `auth.php`, `install.php`, `schema.sql` |
| حجم بیش از حد | `MAX_BODY_BYTES` و `MAX_SYNC_ROWS` |

**توصیه‌های استقرار**
- حتماً **HTTPS** فعال باشد (توکن و رمز عبور در هدر ارسال می‌شوند).
- `DEBUG_MODE` را `false` بگذارید.
- `ALLOWED_ORIGINS` را به دامین واقعی محدود کنید.
- `install.php` را پس از نصب **حذف** کنید.
- `API_KEY` و `TOKEN_SECRET` را با `php server/make-password.php --key` تولید کنید.
- از پایگاه داده، پشتیبان دوره‌ای (`mysqldump`) بگیرید.

</div>
