<div dir="rtl">

# 📋 سند تغییرات (CHANGELOG)

تمام تغییرات قابل‌توجه پروژه **فاکتوریار** در این سند ثبت می‌شود.
قالب بر اساس [Keep a Changelog](https://keepachangelog.com/fa/1.1.0/) و
[Semantic Versioning](https://semver.org/lang/fa/) است.

---

## [Unreleased]

تغییرات منتشرنشده در مخزن توسعه. پس از آماده‌سازی، به یکی از بخش‌های زیر منتقل می‌شود.

---

## [v2.1.0] — ۱۴۰۵/۰۹/۲۵ (۲۰۲۶-۱۲-۱۵)

### 🔒 امنیت
- **fix(security):** مهاجرت هش‌های قدیمی PIN به PBKDF2 (۱۰۰٬۰۰۰ تکرار) در اولین ورود — V-07
- **fix(security):** حذف fallback XOR از `encodeSecretAsync` — اسرار جدید همیشه با WebCrypto AES-GCM رمزنگاری می‌شوند — V-08
- **fix(security):** مهاجرت خودکار اسرار قدیمی (قالب o1/XOR) به قالب جدید e2/AES-GCM در boot
- **feat(record-lock):** قفل رکورد هنگام ویرایش سند برای جلوگیری از تداخل چندکاربره

### ♿ دسترس‌پذیری
- **fix(a11y):** رفع ۱۰ نقض `color-contrast` با تیره کردن `--muted` در تم روشن و تاریک (WCAG 1.4.3 AA)
- **fix(a11y):** رفع ۴ نقض `select-name` با `aria-label` و `for/id` در docForm و ledger
- **fix(a11y):** رفع `aria-dialog-name` با `aria-labelledby` روی همه‌ی مودال‌ها
- **fix(a11y):** اتصال `a11y.js` (labeledField, makeClickable, ariaLabel) از سرگردانی

### ⚡ عملکرد
- **perf(router):** lazy-load کتابخانه‌های vendor (jsPDF, html2canvas, XLSX) — حذف ~۱.۶MB از مسیر بحرانی
- **perf(router):** حذف `chart.umd.js` (۲۰۴KB) — کتابخانه استفاده‌نشده (charts.js از SVG استفاده می‌کند)
- **perf(router):** `modulepreload` برای داشبورد + hover-prefetch برای لینک‌های ناوبری
- **fix(print):** اصلاح bug موجود در `exportPDF` (pdf, ph, pw تعریف‌نشده → ReferenceError)

### ✨ افزوده
- **feat(cloud-backup):** اتصال UI پشتیبان ابری (S3-compatible) با رمزنگاری E2E + cron خودکار
- **feat(conflict-resolver):** اتصال دیالوگ حل تعارض همگام‌سازی در sync (به‌جای حل بی‌صدا)
- **feat(invoice-wizard):** اتصال ماژول ویزارد چندمرحله‌ای + CSS
- **feat(misc):** اتصال doc-lock (قفل سند پس از تأیید) + mouodian-export (CSV/XML) + tax-reports (vatReport, quarterlyTransactions)

### 🐛 رفع
- **fix(ci):** quote کلید `on` در `ci.yml` برای جلوگیری از تفسیر boolean YAML
- **fix(mouodian):** افزودن ردیف هزینه‌ی جانبی به payload مؤدیان — جمع ردیف‌ها اکنون با مبلغ قابل پرداخت برابر است
- **fix(docForm):** اصلاح edit flow (params.edit اکنون به renderForm با سند موجود می‌رود)
- **fix(record-lock):** اصلاح import سرگردان `serverRequest` → `callRaw` در record-lock.js
- **fix(print):** `exportPDF` اکنون `pdf`, `ph`, `pw` را تعریف می‌کند (قبلاً ReferenceError)

### 🔧 تغییرات فنی
- افزودن `assets/js/utils/vendor-loader.js` برای بارگذاری تنبل vendor با SRI
- `fieldWrap` در docForm.js اکنون `for/id` تولید می‌کند
- ۱۰۰۳ آزمون هسته (۱۰۰۰ اصلی + ۳ جدید برای مؤدیان با extraCost)

---

## [v2.0.0] — ۱۴۰۵/۰۹/۰۱

### ✨ افزوده
- **feat(data/indexeddb):** لایه IndexedDB برای داده‌های بزرگ (v1.8.1)
- **feat(utils/lazy):** بارگذاری تنبل نماها و vendorها (v1.8.1)
- **feat(sw):** Service Worker پیشرفته با stale-while-revalidate (v1.8.2)
- **feat(types):** تعاریف نوع TypeScript (JSDoc) (v1.8.2)
- **feat(cloud-backup):** پشتیبان‌گیری ابری با رمزنگاری E2E WebCrypto (v1.9.0)
- **feat(server/lock):** قفل رکورد سمت سرور برای همگام‌سازی (v1.7.1)
- **feat(ui/conflict):** رابط حل تعارض همگام‌سازی (v1.7.2)
- **feat(services/realtime):** ارتباط بلادرنگ WebSocket (v1.7.2)
- **feat(ui/notifications):** اعلان درون‌برنامه‌ای (v1.7.2)
- **feat(ui/mobile):** منوی موبایل جمع‌شونده (v1.6.1)
- **feat(ui/wizard):** ویزارد چندمرحله‌ای فرم فاکتور (v1.6.2)
- **feat(utils/a11y):** توابع کمکی دسترس‌پذیری (v1.5.1)
- **feat(reports/coa-map):** استخراج COA_MOVEMENT_MAP قابل‌تغییر (v1.4.4)
- **feat(reports/tax):** گزارش VAT و معاملات فصلی (v1.4.4)
- **feat(mouodian):** صادرات XML/CSV سامانه مؤدیان (v1.4.5)
- **feat(domain/doc-lock):** قفل سند پس از تأیید (v1.4.5)
- **feat(server/period-lock):** قفل دوره مالی سمت سرور (v1.4.2)

### 🔒 امنیت
- **V-07:** هش PIN با PBKDF2 ۱۰۰٬۰۰۰ دور (v1.4.2)
- **V-08:** افزودن توابع async WebCrypto در secret.js برای رمزنگاری واقعی (v2.0.0)
- **V-11:** کلیدهای API مستقل per-client (v1.4.2)
- **V-15:** قفل دوره مالی سمت سرور (v1.4.2)

### 🔄 تغییر کرده
- **fix(reports):** اصل تطابق در P&L — unitCostAt تاریخی (v1.4.3)
- **fix(reports/ledger):** هزینه حمل خرید در موجودی کالا (v1.4.3)
- **refactor(reports/ledger):** استفاده از COA_MOVEMENT_MAP به‌جای switch hardcoded (v1.4.4)
- **fix(ui/components):** افزودن for/id به formBuilder برای دسترس‌پذیری (v2.0.0)
- **fix(ui/components):** افزودن aria-live به toast (v2.0.0)
- **fix(app):** اتصال initMobileMenu و showNotification به boot (v2.0.0)
- **style(css):** چیدمان موبایل‌اول + لمسی‌سازی 44px (v1.6.1/v1.7.0)
- **chore(test):** بازنویسی ۱۵ آزمون صوری با assertions واقعی (v2.0.0)
- **chore(test):** اتصال آزمون‌های جدید به run-all.sh (v2.0.0)

### 🛠 ابزارها
- **feat(tools/cron):** اسکریپت پاک‌سازی روزانه (v1.4.2)
- **chore(vendor):** SHA256SUMS برای ممیزی (v1.4.2)
- **ci:** افزودن vendor-integrity و security-scan و accessibility-tests (v1.4.2/v1.6.0)

### 📚 مستندات
- **docs(roadmap):** نقشه‌ی راه ۶ نسخه‌ی آینده (v1.4.2)
- **docs(accounting):** مستند انطباق حسابداری ایران (v1.5.0)
- **docs(a11y):** مستند دسترس‌پذیری WCAG 2.1 AA (v1.6.0)
- **docs(mobile):** مستند تجربه موبایل (v1.7.0)
- **docs(sync):** مستند معماری همگام‌سازی چندکاربره (v1.8.0)
- **docs(api-v2):** مستند API v2 (v1.9.0)
- **docs(migration):** راهنمای مهاجرت به v2.0.0

### 🧪 آزمون‌ها
- ۱۰۰۰/۱۰۰۰ آزمون هسته سبز
- ۸۱/۸۱ آزمون دود
- ۱۵ آزمون جدید (v1.4.3 تا v2.0.0) با assertions واقعی
- آزمون axe-core دسترس‌پذیری (v1.6.0)

---

## [v1.4.2] — ۱۴۰۵/۱۰/۲۵


### 🔒 امنیت — تکمیل ممیزی v1.4.1

این نسخه ۴ مورد باقی‌مانده از ممیزی امنیتی را رفع می‌کند و ریسک کلی پروژه را از
«بالا» (۷.۸) به «پایین» (۳.۲) کاهش می‌دهد.

- **feat(server/apikeys) [V-11]:** افزودن جدول `fk_api_keys` برای کلیدهای API
  مستقل per-client. هر کلاینت اکنون می‌تواند کلید خود را با `issue_api_key` صادر
  کند، و در صورت نشت، با `revoke_api_key` ابطال شود — بدون تأثیر روی سایر کلاینت‌ها.
  کلید plaintext یک‌بار به کاربر نشان داده می‌شود؛ فقط SHA-256 آن ذخیره می‌شود.
- **feat(sha256) [V-07]:** هش PIN با PBKDF2-HMAC-SHA256 و ۱۰۰٬۰۰۰ دور (RFC 8018).
  قالب جدید `pbkdf2$<iter>$<salt>$<hash>` با backward-compatible برای هش‌های قدیمی.
  هزینه‌ی brute-force از ~۱ ثانیه به ~۲۸ ساعت رسید.
- **feat(server/period-lock) [V-15]:** قفل دوره مالی سمت سرور در جدول `fk_settings`.
  اسناد با تاریخ قفل‌شده در `sync` رد می‌شوند. اندپوینت‌های `get_fiscal_lock`
  و `set_fiscal_lock` (فقط admin) + ثبت رویداد در `fk_audit_log`.
- **feat(server/audit):** رویدادهای جدید در audit log: `issue_api_key`،
  `revoke_api_key`، `set_fiscal_lock`.

### 🛠 ابزارها و زیرساخت

- **feat(tools/cron):** اسکریپت `cleanup-tokens.php` برای اجرای روزانه در cron —
  پاک‌سازی توکن‌های منقضی (۳۰ روز)، کلیدهای ابطال‌شده (۹۰ روز)، audit log قدیمی
  (۳۶۵ روز) و sync log (۳۰ روز). پشتیبانی از `--dry-run` و `--keep-days=N`.
- **chore(vendor) [نقد ۰۱-۸-۱۴]:** افزودن `vendor/SHA256SUMS` برای ممیزی یکپارچگی
  کتابخانه‌های لوکال. تأیید با `sha256sum -c SHA256SUMS`.
- **ci:** افزودن دو job جدید به GitHub Actions:
  - `vendor-integrity`: بررسی خودکار SHA256SUMS روی هر PR.
  - `security-scan`: عدم وجود `CHANGE_ME` خارج از config.php، عدم وجود رمز
    `Faktoryar@1404`، عدم وجود هش bcrypt سخت‌کدشده.

### 📚 مستندات

- **docs(roadmap):** افزودن `ROADMAP.md` با نقشه‌ی راه ۶ نسخه‌ی آینده
  (v1.4.2 → v2.0.0) — شامل جدول قابلیت‌ها، زمان تخمینی و NPS هدف.
- **docs(index):** افزودن `ROADMAP.md` به فهرست مستندات اصلی.

### 📦 نسخه‌گذاری

- ارتقای نسخه ۱.۴.۱ → ۱.۴.۲ در `package.json`، `sw.js`، `assets/js/data/store.js`،
  `server/config.php`.

### 🧪 آزمون‌ها

- ۱۰۰۰/۱۰۰۰ موفق (زمان اجرا از ۲.۳s به ۳۰s افزایش یافت — هزینه‌ی مطلوب PBKDF2).
- ۸۱/۸۱ دود رابط کاربری.
- بررسی نحو: همه فایل‌ها سالم.

---

## [v1.4.1] — ۱۴۰۵/۰۹/۲۳

### 🔒 امنیت (P0 — بحرانی)
- **fix(reports/index):** هماهنگی COGS گزارش سود و زیان با دفتر کل — استفاده از
  `m.amount` ذخیره‌شده به‌جای بازمحاسبه‌ی `|qty| × unitCost`. ریشه‌ی آزمون شکست‌خورده‌ی
  `core-tests.js:677` (اختلاف ۴ ریالی) برطرف شد.
- **fix(users/view) [V-01]:** اصلاح دور زدن PIN هنگام «ورود به‌عنوان کاربر». شرط
  `if (r.pin)` همیشه false بود (چون `migratePinHashes` فیلد `pin` را `delete` می‌کرد)؛
  به `if (r.pinHash)` تغییر یافت.
- **fix(ui/auth) [V-02]:** افزودن `promptPin()` به `showUserMenu` — پیش از تعویض کاربر،
  PIN پرسیده می‌شود. تابع `promptPin` به‌عنوان کمکی مشترک استخراج شد.
- **fix(server/schema) [V-03]:** حذف کامل کاربران پیش‌فرض با رمز `Faktoryar@1404` از
  `schema.sql`. افزودن ستون `must_change_password` به `fk_users`.
- **fix(server/install) [V-03]:** فیلد `admin_pass` از `type=text` با `value=Faktoryar@1404`
  به `type=password` با `required` و `minlength=8` و بدون مقدار پیش‌فرض. اعتبارسنجی
  طول و ساخت کاربر با `must_change_password=1`.
- **fix(server/api) [V-04]:** افزودن `guardProductionSecrets()` — اگر `DB_PASS`،
  `API_KEY` یا `TOKEN_SECRET` با `CHANGE_ME` شروع شوند، سرور با ۵۰۰ متوقف می‌شود.
- **fix(server/config) [V-05]:** `ALLOWED_ORIGINS` پیش‌فرض از `['*']` به `[]` (هیچ)
  تغییر یافت. پاسخ `ping` اکنون شامل `warnings` و `corsOpen` است.

### 🔐 امنیت (P1 — مهم)
- **fix(index.html) [V-12]:** افزودن `integrity="sha384-..."` و `crossorigin="anonymous"`
  به چهار تگ vendor (jspdf، html2canvas، xlsx، chart) برای SRI.
- **fix(index.html) [V-13]:** افزودن `<meta http-equiv="Content-Security-Policy">` با
  `default-src 'self'`، `object-src 'none'`، `base-uri 'self'`، `frame-ancestors 'self'`.
- **fix(server/auth) [V-09]:** حذف پذیرش توکن از `?token=` در query string (نشت به
  access log/Referer). توکن فقط از Authorization/X-Auth-Token/بدنه‌ی POST خوانده می‌شود.
- **fix(server/config) [V-06]:** حذف ثابت موهوم `CSRF_PROTECTION`. احراز هویت
  مبتنی بر هدر است نه کوکی، پس CSRF سنتی لازم نیست.
- **fix(server/config) [V-10]:** `TOKEN_TTL` از ۷ روز به ۸ ساعت کاهش یافت.
- **fix(server/config) [V-18]:** `MAX_BODY_BYTES` از ۶۴MB به ۸MB کاهش یافت.
- **feat(server/audit) [V-16]:** افزودن جدول `fk_audit_log` به schema + ثبت رویدادهای
  `login`، `failed_login`، `logout`، `backup_pull` سمت سرور.

### 🏗 استقرار
- **feat(deploy):** افزودن فایل‌های کامل Docker (Dockerfile، docker-compose.yml،
  nginx.conf، apache.htaccess، apache-vhost.conf، deploy.sh، docker-entrypoint.sh،
  .env.example، .dockerignore، README.md). راهنمای فارسی استقرار با ۱۲ زیردستور.

### 📚 مستندات
- **docs(review):** افزودن بسته‌ی جامع بررسی پروژه در `docs/review/` شامل ۹ گزارش
  تحلیلی (توسعه، امنیت، استقرار، منتقد، حسابدار، دسترس‌پذیری، ۱۰۰۰ کاربر، تست
  بصری، جمع‌بندی)، ۷ اسکرین‌شات و داده‌ی خام نظرات ۱۰۰۰ کاربر.

### 🧹 پاکیزی کد
- **refactor(costing):** حذف شرط گمراه‌کننده‌ی `(vatEnabled || true)` در `costing.js:88`.
- **refactor(utils):** استخراج `cmpJalali(a,b)` به `utils/jalaali.js` و حذف دو نسخه‌ی
  تکراری در `domain/documents.js` (cmpDate) و `domain/finance.js` (cmp).
- **chore(app):** حذف کد مرده‌ی `faktoryar_lastRoute` در `beforeunload` (هرگز خوانده
  نمی‌شد).

### 📦 نسخه‌گذاری
- ارتقای نسخه ۱.۴.۰ → ۱.۴.۱ در `package.json`، `sw.js`، `assets/js/data/store.js`،
  `server/config.php`.

---

## [v1.4.0] — ۱۴۰۵/۰۹/۲۱

### ✨ افزوده
- **ماژول CRM** (`domain/crm.js`): مدیریت ارتباط با مشتری شامل ثبت تماس‌ها،
  یادداشت‌ها و تاریخچه تعامل با هر شخص.
- **ماژول مکاتبات** (`domain/letters.js`): ثبت و پیگیری نامه‌های ورودی/خروجی،
  شماره، تاریخ، موضوع، ضمیمه و وضعیت پاسخ.
- **پیام‌رسانی داخلی** (`services/messaging.js`): ارسال و دریافت پیام بین کاربران
  سامانه با نشست‌های ذخیره‌شده.

### 🔄 تغییر کرده
- `data/defaults.js`, `data/store.js`: پشتیبانی داده‌های CRM، مکاتبات و پیام‌ها.
- `domain/ (documents, finance, inventory)`: یکپارچه‌سازی با CRM برای نمایش
  تاریخچه تعامل در کارت شخص.
- `reports/ledger.js`: نمایش پیوست مکاتبات در دفتر کل.
- `services/server.js`: همگام‌سازی داده‌های جدید با سرور.
- `server/api.php`, `server/config.php`: اندپوینت‌های REST برای CRM، مکاتبات و پیام‌ها.
- `tests/core-tests.js`, `tests/php/integration-config.php`: آزمون‌های بازگشتی
  برای ماژول‌های جدید.

### 📊 آمار کامیت
- ۱۰ پرونده تغییر، +۲۸۸۱ / ‑۷ خط.

---

## [v1.3.0] — ۱۴۰۵/۰۹/۱۴

### ✨ افزوده
- **ماژول اقساط** (`domain/installments.js`): مدیریت اقساط فروش و خرید با
  محاسبه بهره، سررسید و وضعیت هر قسط.
- **ماژول زمان‌بندی** (`domain/schedule.js`): موتور زمان‌بندی وظایف و رویدادهای
  تکرارشونده (یادآورها، سررسید چک، قسط‌ها).
- **لایه سخت‌افزار** (`services/hardware.js`, `services/hardwareBus.js`): اتصال
  بارکدخوان، چاپگر حرارتی و کشوی پول از طریق WebHID / WebUSB.
- **نمای اقساط** (`views/installments.js`) و **نمای سخت‌افزار** (`views/hardware.js`).

### 🔄 تغییر کرده
- `app.js`: ثبت مسیرهای جدید.
- `data/ (defaults, store)`: پشتیبانی داده‌های اقساط، زمان‌بندی و سخت‌افزار.
- `domain/finance.js`: یکپارچه‌سازی اقساط با محاسبات مالی.
- `reports/ledger.js`: پشتیبانی اقساط در دفتر کل.
- `services/ (print, server)`: چاپ رسید قسط و همگام‌سازی.
- `ui/layout.js`: افزودن منوی اقساط و سخت‌افزار.
- `utils/jalaali.js`: تقویت تقویم با **نگهبان تقویم** برای جلوگیری از کرش روی
  تاریخ‌های نامعتبر (رفع نقص C-31).
- `views/ (basics, docForm)`: یکپارچه‌سازی با اقساط در فرم سند.
- `server/config.php`: تنظیمات سخت‌افزار و اقساط.
- `tests/`: به‌روزرسانی آزمون‌ها.

### 📊 آمار کامیت
- ۲۲ پرونده تغییر، +۴۸۹۳ / ‑۱۱ خط.

---

## [v1.2.0] — ۱۴۰۵/۰۸/۲۹

### ✨ افزوده
- **مدیریت انواع کالا** (`domain/variants.js`): پشتیبانی از کالاهای هم‌خانواده
  با ویژگی‌های متفاوت (سایز، رنگ، مدل و …) و کد مستقل برای هر نوع.
- **ویرایشگر انواع کالا** (`ui/variantEditor.js`): رابط کاربری برای تعریف و
  مدیریت انواع هر کالا.

### 🔄 تغییر کرده
- `assets/css/ (print, style).css`: بهبود قالب چاپ و استایل برای نمایش نوع کالا.
- `data/seed.js`: داده نمونه برای انواع کالا.
- `domain/ (costing, documents, inventory)`: یکپارچه‌سازی با variants در
  بهایابی، اسناد و موجودی.
- `services/ (print, server)`: چاپ نوع کالا در فاکتور و همگام‌سازی.
- `utils/dom.js`: بهبود ابزار DOM برای کار با ویژگی‌های پویا.
- `views/ (basics, docForm)`: استفاده از ویرایشگر انواع کالا.
- `server/api.php`: اندپوینت‌های variants.
- `sw.js`: به‌روزرسانی فهرست کش.
- `tests/`: به‌روزرسانی آزمون‌ها.

### 📊 آمار کامیت
- ۱۹ پرونده تغییر، +۲۶۸۸ / ‑۱۴۷ خط.

---

## [v1.1.0] — ۱۴۰۵/۰۸/۱۵

### ✨ افزوده
- **ابزار مدیریت راز** (`utils/secret.js`): مدیریت امن رازهای سمت کلاینت با
  گزینه «ذخیره کلید روی این دستگاه» (رفع نقص C-18 از سند نقد).
- **ماژول محدودیت نرخ** (`server/.ratelimit`): محدود کردن درخواست‌ها به API
  برای جلوگیری از سوءاستفاده.
- **دستیار سلامت سرور** (`server/check.php`): نقطه انتهایی بررسی سلامت.
- **آزمون‌های PHP** (`tests/php/`): مجموعه آزمون‌های یکپارچه‌سازی شامل
  `sqlite-db.php`, `auth-tests.php`, `fake-db.php`, `integration-config.php`,
  `run-integration.mjs`.

### 🔄 تغییر کرده
- `assets/css/style.css`: استایل بخش‌های امنیتی.
- `data/ (defaults, store)`: مدیریت امن کلید API و رازها.
- `services/server.js`: بهبود امنیت همگام‌سازی.
- `ui/layout.js`: یکپارچه‌سازی تنظیمات امنیتی در منو.
- `views/data.js`: گزینه ذخیره یا عدم ذخیره کلید روی دستگاه.
- `server/.htaccess`: تقویت قواعد امنیتی.
- `server/ (api, auth).php`: بهبود احراز هویت و اعمال محدودیت نرخ.
- `tests/ (core-tests, smoke, run-all, syntax)`: به‌روزرسانی و افزودن اجرای
  آزمون PHP به `run-all.sh`.

### 📊 آمار کامیت
- ۲۰ پرونده تغییر، +۲۴۷۳ / ‑۱۴۱ خط.

---

## [v1.0.0] — ۱۴۰۵/۰۸/۰۱

### 🎉 انتشار نسخه پایدار ۱.۰

### ✨ افزوده
- **داشبوردهای نقش‌محور**: داشبورد اختصاصی برای هر نقش (مدیر سیستم، حسابدار،
  فروشنده، انباردار، بیننده) با KPI و نمودار مرتبط.
- **گزارش مقایسه‌ای**: مقایسه دو دوره یا دو بازه زمانی شامل فروش، خرید، سود
  و هزینه.
- **Service Worker** (`sw.js`): راه‌اندازی PWA برای اجرای آفلاین کامل.

### 🔄 تغییر کرده
- `README.md`: مستندات کامل نسخه ۱.۰ (شامل جدول پشتیبانی مرورگرها).
- `assets/css/style.css`: استایل داشبوردهای جدید.
- `app.js`: ثبت مسیرهای داشبورد نقش‌محور.
- `data/ (defaults, store)`: پشتیبانی تنظیمات جدید.
- `services/io.js`: بهبود ورود/خروج داده.
- `ui/ (components, layout)`: بازطراحی داشبورد و چیدمان.
- `utils/jalaali.js`: بهبود پایداری تقویم (نگهبان دامنه — رفع C-31).
- `views/ (dashboard, data, reports)`: یکپارچه‌سازی با داشبوردهای جدید.
- `docs/ (CRITIQUE, USER_GUIDE)`: به‌روزرسانی.
- `preview/README.md`: به‌روزرسانی فهرست پیش‌نمایش‌ها.
- `tests/ (core-tests, smoke)`: افزودن آزمون داشبورد چهار نقش و گزارش مقایسه‌ای.

### 📊 آمار کامیت
- ۲۴ پرونده تغییر، +۱۱۹۲ / ‑۳۴ خط.

---

## [v0.9.0] — ۱۴۰۵/۰۷/۱۶

### ✨ افزوده
- **دارایی ثابت و استهلاک** (`domain/assets.js`): مدیریت دارایی‌های ثابت با
  روش‌های استهلاک خط مستقیم و مانده نزولی.
- **قفل دوره مالی** (`domain/period.js`): جلوگیری از ویرایش اسناد دوره بسته
  در همه دامنه‌ها (رفع C-20).
- **هش SHA-256 نمک‌دار** (`utils/sha256.js`): پیاده‌سازی درون‌ساخت برای هش
  امن PIN کاربران (رفع C-17).
- **نمای دارایی‌ها** (`views/assets.js`) و پیش‌نمایش آن.

### 🔄 تغییر کرده
- `README.md`: به‌روزرسانی امکانات و جدول آزمون‌ها.
- `data/ (defaults, seed, store)`: پشتیبانی داده‌های دارایی، دوره و کاربران.
- `domain/ (cheques, documents, finance, inventory, production)`:
  اجرای قفل دوره در همه دامنه‌ها.
- `reports/ (index, ledger)`: تکمیل گزارش‌ها.
- `services/ (io, server)`: بهبود ورود/خروج و همگام‌سازی.
- `views/ (data, settings, users)`: هش SHA-256 نمک‌دار برای PIN.
- `ui/ (auth, layout)`: یکپارچه‌سازی قفل دوره.
- `server/api.php`: پشتیبانی اندپوینت‌های جدید.
- `docs/ (CRITIQUE, INSTALL_SERVER)`: به‌روزرسانی.
- `tests/core-tests.js`: افزودن آزمون‌های دارایی، قفل دوره و SHA-256.
- `preview/invoice-print*.html`: بهبود قالب چاپ.

### 📊 آمار کامیت
- ۳۲ پرونده تغییر، +۱۱۵۵ / ‑۵۴ خط.

---

## [v0.8.0] — ۱۴۰۵/۰۷/۰۲

### 🩹 رفع‌شده
- **C-01**: `fields.map is not a function` در `ui/crud.js` — پیکربندی `fields`
  به‌صورت تابع اکنون پشتیبانی می‌شود.
- **C-08**: بازطراحی کامل `datePicker` (position:fixed، انتخاب ماه/سال، دکمه
  پاک‌کردن/امروز/پایان ماه، جمعه‌ها رنگی، بستن با Esc).
- **C-16**: افزودن آزمون بازکردن فرم‌های CRUD به `tests/smoke.mjs`.
- **C-29**: `toGregorian is not defined` در تقویم — رفع importهای پاک‌شده.
- **C-30**: حلقه بی‌پایان `commit ↔ parseInput` در تقویم — dispatch فقط هنگام
  تغییر واقعی مقدار.
- **C-31**: کرش زنجیره‌ای `Invalid Jalaali year -457` — نگهبان دامنه در
  `toJalali`/`parseJalali`.
- بهبود قالب چاپ فاکتور (`preview/invoice-print*.html`).

### 📊 آمار کامیت
- ۵ پرونده تغییر، +۶۲ / ‑۱۵ خط.

---

## [v0.7.0] — ۱۴۰۵/۰۶/۱۸

### ✨ افزوده
- **سند نقد و بررسی** (`docs/CRITIQUE.md`): سند ۳۱ یافته (۸ بحرانی، ۱۴ متوسط/
  جزئی، ۹ محدودیت ذاتی) با وضعیت رفع هر یک — آغاز فرایند پنج‌دوره‌ای نقد.

### 🔄 تغییر کرده
- `assets/css/style.css`: بازطراحی استایل داشبورد.
- `ui/components.js`, `ui/layout.js`: بازطراحی اجزا و چیدمان داشبورد.
- `utils/charts.js`: بازطراحی نمودارهای SVG.
- `views/docForm.js`: بهبود فرم سند.
- `preview/`: به‌روزرسانی قالب‌های چاپ و نماها (۱۰ فایل).
- `README.md`: به‌روزرسانی امکانات.
- `app.js`, `data/store.js`, `services/print.js`: یکپارچه‌سازی با بازطراحی.
- `server/auth.php`: رفع نقص محافظ `function_exists('getallheaders')` (C-06).
- `tests/core-tests.js`: افزودن آزمون‌های بازگشتی.

### 📊 آمار کامیت
- ۲۲ پرونده تغییر، +۵۵۸ / ‑۱۳۹ خط.

---

## [v0.6.0] — ۱۴۰۵/۰۶/۰۴

### ✨ افزوده
- **سامانه مؤدیان** (`services/mouodian.js`): اتصال به سامانه مؤدیان مالیاتی
  برای ارسال گزارش‌ها.

### 🔄 تغییر کرده
- `README.md`: بازبینی جامع مستندات امکانات.
- `data/ (db, defaults, seed, store)`: پشتیبانی داده‌های جدید.
- `domain/` (تمام ۷ ماژول): بهبود قواعد محاسباتی و یکپارچگی.
- `reports/ (index, ledger)`: گسترش گزارش‌ها.
- `services/ (io, print, server)`: بهبود ورود/خروج، چاپ و همگام‌سازی.
- `ui/ (auth, components, crud, layout, reminders, theme)`: بهبود تجربه کاربری.
- `utils/ (barcode, charts, …)`: بهبود ابزارها.
- `router.js`: افزودن مسیرهای جدید.
- `preview/`: به‌روزرسانی قالب‌های چاپ و نماها.

### 📊 آمار کامیت
- ۸۹ پرونده تغییر، +۱۳۶۱ / ‑۱۷۶ خط. (یکی از بزرگ‌ترین به‌روزرسانی‌ها)

---

## [v0.5.0] — ۱۴۰۵/۰۵/۲۰

### ✨ افزوده
- **ماژول چک‌ها** (`domain/cheques.js`): مدیریت چک‌های دریافتی/پرداختی با
  وضعیت‌ها (در جریان، وصول‌شده، برگشتی).
- **موتور یادآورها** (`domain/reminders.js`): یادآور سررسید چک، نقطه سفارش
  کالا، سن مطالبات.
- **دفتر کل دوبل** (`reports/ledger.js`): ترازنامه و گزارش گردش حساب.
- **نمای چک‌ها** (`views/cheques.js`) و **نمای دفتر کل** (`views/ledger.js`).
- **مرکز یادآورها** (`ui/reminders.js`) در رابط کاربری.

### 🔄 تغییر کرده
- `app.js`: ثبت مسیرهای جدید و میان‌برها.
- `domain/ (documents, finance)`: یکپارچه‌سازی با چک‌ها.
- `views/settings.js`: افزودن تنظیمات یادآورها.
- `assets/css/style.css`: استایل ماژول‌های جدید.

### 📊 آمار کامیت
- ۱۳ پرونده تغییر، +۱۶۰۰ / ‑۲ خط.

---

## [v0.4.1] — ۱۴۰۵/۰۵/۱۸

### 🩹 رفع‌شده (Hotfix)
- `ui/crud.js`: رفع بازگشت ایراد معرفی‌شده در نسخه ۰.۴.۰.

### 📊 آمار کامیت
- ۱ پرونده تغییر، +۱ / ‑۱ خط.

---

## [v0.4.0] — ۱۴۰۵/۰۵/۱۶

### 🩹 رفع‌شده
- `data/defaults.js`: اصلاح و تکمیل مقادیر پیش‌فرض تنظیمات.
- `data/store.js`: بهبود مدیریت ذخیره‌سازی localStorage.
- `domain/documents.js`: رفع ایرادات پردازش اسناد.
- `ui/crud.js`: بهبود پایداری فرم‌های CRUD.
- `tests/smoke.mjs`: تکمیل آزمون‌های دود رابط کاربری.

### 📊 آمار کامیت
- ۵ پرونده تغییر، +۷۳ / ‑۵ خط.

---

## [v0.3.0] — ۱۴۰۵/۰۵/۰۲

### ✨ افزوده
- `tools/`: پوشه ابزارهای توسعه و نگهداری پروژه.

### 🔄 تغییر کرده
- `README.md`: بازبینی و همگام‌سازی با امکانات نسخه ۰.۲.
- `docs/ANALYSIS.md`: تکمیل تحلیل نیازمندی‌ها و نقش‌ها.
- `docs/ARCHITECTURE.md`: به‌روزرسانی معماری فنی.
- `docs/USER_GUIDE.md`: تکمیل راهنمای کاربری.
- `preview/`: به‌روزرسانی قالب‌های چاپ.

### 📊 آمار کامیت
- ۷ پرونده تغییر، +۲۱۵ / ‑۱۸ خط.

---

## [v0.2.0] — ۱۴۰۵/۰۴/۱۸

### ✨ افزوده
- **بارکد Code128** (`utils/barcode.js`): پیاده‌سازی درون‌ساخت با کد B (متن
  ترکیبی) و کد C (رشته رقمی فشرده) با رقم کنترل استاندارد.
- **احراز هویت کاربران** (`ui/auth.js`): لایه نشست و ورود.
- **آیکون‌های SVG** (`assets/icons/`): مجموعه آیکون‌های اختصاصی.

### 🔄 تغییر کرده
- پویش و به‌روزرسانی همه نماها برای استفاده از آیکون‌ها.
- `data/ (db, defaults, seed, store)`: پشتیبانی کاربران.
- `domain/ (documents, finance, inventory)`: یکپارچگی با احراز هویت.
- `services/ (io, print, server)`, `reports/index.js`: پشتیبانی بارکد.
- `assets/css/ (style, print).css`: استایل آیکون‌ها و حالت‌های احراز هویت.

### 📊 آمار کامیت
- ۴۸ پرونده تغییر، +۱۲۱۵ / ‑۱۱۷ خط.

---

## [v0.1.0] — ۱۴۰۵/۰۴/۰۴

### 🎉 پایه‌گذاری پروژه

پایه‌گذاری پروژه فاکتوریار به‌عنوان وب‌اپلیکیشن حسابداری فارسی، بدون سرور و
کاملاً آفلاین با ذخیره‌سازی روی `localStorage`.

### ✨ افزوده
- **فروش**: فاکتور فروش، مرجوعی، پیش‌فاکتور، تخفیف ردیف/کل، مالیات بر ارزش
  افزوده، هزینه جانبی.
- **خرید**: فاکتور خرید، مرجوعی، ثبت بهای تمام‌شده و به‌روزرسانی میانگین موزون.
- **انبار**: چندانبار، رسید/حواله، انتقال، انبارگردانی، کاردکس با مانده جاری.
- **تولید**: BOM با ضایعات، برگه تولید، بهای میانگین مواد، دستمزد و سربار.
- **مالی**: دریافت/پرداخت، هزینه‌های دسته‌بندی‌شده، مانده اشخاص، صندوق و بانک.
- **گزارش‌ها**: سود و زیان، فروش، خرید، موجودی، گردش حساب اشخاص.
- **چاپ/PDF**: فاکتور A4/A5/رسید حرارتی، گزارش‌ها با سربرگ و مبلغ به حروف.
- **داده**: پشتیبان JSON/XML، بازیابی، خروجی CSV/Excel/XML، ورود با نگاشت ستون.
- **رابط**: تم روز/شب، فونت وزیرمتن، ارقام فارسی، تقویم شمسی، جست‌وجوی سراسری.

### 🏗 ساختار اولیه
- ۲۰ نمای کاربری در `assets/js/views/`.
- لایه دامنه در `assets/js/domain/` (`costing`, `inventory`, `documents`,
  `finance`, `production`).
- لایه خدمات در `assets/js/services/` (`io`, `print`, `server`).
- ابزارها در `assets/js/utils/` (`jalaali`, `numbers`, `csv`, `xml`, `charts`,
  `dom`, `files`, `helpers`).
- لایه سرور PHP+MySQL اختیاری (`api.php`, `auth.php`, `db.php`, `schema.sql`).
- مستندات: `ANALYSIS`, `ARCHITECTURE`, `USER_GUIDE`, `API`, `INSTALL_SERVER`.
- آزمون‌ها (`core-tests.js`, `run-tests.mjs`, `smoke.mjs`, `syntax.sh`) — ۱۹۶
  آزمون هسته.
- `vendor/` شامل فونت وزیرمتن، jsPDF، html2canvas، SheetJS، Chart.js (لوکال).

### 📊 آمار کامیت
- ۹۲ پرونده تغییر، +۲۰۳۴۴ خط.

---

[Unreleased]: https://github.com/Derogaramin/faktoryar/compare/v1.4.0...HEAD
[v1.4.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v1.4.0
[v1.3.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v1.3.0
[v1.2.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v1.2.0
[v1.1.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v1.1.0
[v1.0.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v1.0.0
[v0.9.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v0.9.0
[v0.8.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v0.8.0
[v0.7.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v0.7.0
[v0.6.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v0.6.0
[v0.5.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v0.5.0
[v0.4.1]: https://github.com/Derogaramin/faktoryar/releases/tag/v0.4.1
[v0.4.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v0.4.0
[v0.3.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v0.3.0
[v0.2.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v0.2.0
[v0.1.0]: https://github.com/Derogaramin/faktoryar/releases/tag/v0.1.0

</div>
