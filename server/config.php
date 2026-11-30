<?php
/**
 * فاکتوریار — پیکربندی سرور
 * ------------------------------------------------------------------
 * این فایل را مطابق محیط خود ویرایش کنید.
 * نکته امنیتی: در صورت امکان این فایل را بیرون از document root قرار دهید
 * یا با .htaccess دسترسی مستقیم به آن را ببندید.
 */

declare(strict_types=1);

/* ---------- ۱. پایگاه داده ---------- */
define('DB_HOST', '127.0.0.1');
define('DB_PORT', '3306');
define('DB_NAME', 'faktoryar');
define('DB_USER', 'faktoryar_user');
define('DB_PASS', 'CHANGE_ME_STRONG_PASSWORD');
define('DB_CHARSET', 'utf8mb4');

/* ---------- ۲. کلید API ---------- */
/* یک رشته طولانی و تصادفی بگذارید؛ همان مقدار را در تنظیمات کلاینت وارد کنید.
   تولید پیشنهادی:  php -r "echo bin2hex(random_bytes(32));" */
define('API_KEY', 'CHANGE_ME_TO_A_LONG_RANDOM_STRING_64_CHARS');

/* ---------- ۳. توکن نشست ---------- */
define('TOKEN_SECRET', 'CHANGE_ME_ANOTHER_LONG_RANDOM_STRING');
define('TOKEN_TTL', 86400 * 7);   // عمر توکن: ۷ روز

/* ---------- ۴. دامین‌های مجاز (CORS) ---------- */
/* '*' = همه (فقط برای تست). در محیط عملیاتی دامین خود را بنویسید. */
define('ALLOWED_ORIGINS', ['*']);

/* ---------- ۵. محدودیت‌ها ---------- */
define('MAX_BODY_BYTES', 64 * 1024 * 1024);   // حداکثر اندازه بدنه درخواست (۶۴ مگابایت)
define('RATE_LIMIT_MAX', 240);                 // تعداد درخواست در پنجره زمانی
define('RATE_LIMIT_WINDOW', 60);               // پنجره زمانی (ثانیه)
define('RATE_LIMIT_DIR', __DIR__ . '/.ratelimit');
define('MAX_SYNC_ROWS', 20000);                // حداکثر رکورد در هر همگام‌سازی

/* ---------- ۶. موجودیت‌های مجاز ---------- */
define('ALLOWED_ENTITIES', [
    'categories', 'products', 'parties', 'warehouses', 'accounts',
    'documents', 'movements', 'finance', 'production', 'stocktakes',
    'cheques', 'journal', 'assets',
    'installmentPlans', 'installmentContracts', 'loans',
    'crm', 'messages', 'campaigns', 'letters',
    'users', 'logs',
]);

/* ---------- ۷. منطقه زمانی و زبان ---------- */
date_default_timezone_set('Asia/Tehran');
define('APP_VERSION', '1.0.0');
define('DEBUG_MODE', false);   // در محیط عملیاتی حتماً false باشد

/* ---------- ۸. تنظیمات نمایش خطا ---------- */
if (DEBUG_MODE) {
    ini_set('display_errors', '1');
    error_reporting(E_ALL);
} else {
    ini_set('display_errors', '0');
    error_reporting(E_ALL & ~E_DEPRECATED);
}
