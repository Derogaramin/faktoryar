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
/* رفع V-10: TOKEN_TTL از ۷ روز به ۸ ساعت کاهش یافت.
 * عمر ۷ روزه به معنای این بود که سرقت یک توکن، هفت روز دسترسی می‌داد. ۸ ساعت
 * یک تعادل میان امنیت و تجربه‌ی کاربری است (روز کاری کامل). اگر کاربر پس از
 * ۸ ساعت نیاز به ادامه داشت، باید دوباره وارد شود. در نسخه‌های بعدی refresh
 * token پیاده می‌شود تا بدون باز وارد کردن رمز، نشست تمدید شود. */
define('TOKEN_SECRET', 'CHANGE_ME_ANOTHER_LONG_RANDOM_STRING');
define('TOKEN_TTL', 8 * 60 * 60);   // عمر توکن: ۸ ساعت (قبلاً ۷ روز)

/* ---------- ۴. دامین‌های مجاز (CORS) ---------- */
/* برای محیط عملیاتی، دامین خود را بنویسید. مثال:
 * define('ALLOWED_ORIGINS', ['https://yourdomain.com', 'https://app.yourdomain.com']);
 *
 * رفع V-05: مقدار پیش‌فرض از ['*'] به [] (هیچ) تغییر یافت. در حالت []:
 *   - هیچ دامینه‌ای اجازه‌ی Cross-Origin ندارد.
 *   - کلاینت‌های روی همان origin سرور (مثلاً Apache هم‌مسیر) بی‌مشکل کار می‌کنند.
 *   - install.php این مقدار را از فرم می‌گیرد و جایگزین می‌کند.
 * '*' = همه (فقط برای توسعه محلی — در محیط عملیاتی هرگز استفاده نکنید) */
define('ALLOWED_ORIGINS', []);   // TODO: در محیط عملیاتی دامین خود را در install.php وارد کنید

/* ---------- ۵. محدودیت‌ها ---------- */
/* رفع V-18: MAX_BODY_BYTES از ۶۴ مگابایت به ۸ مگابایت کاهش یافت.
 * ۶۴ مگابایت برای یک سامانه‌ی حسابداری با رکوردهای JSON بسیار زیاد است و
 * امکان ارسال بدنه‌ی بزرگ برای مصرف حافظه و DoS را فراهم می‌کرد. ۸ مگابایت
 * حتی برای همگام‌سازی چند هزار رکورد کافی است (هر رکورد در میانگین < ۲KB). */
define('MAX_BODY_BYTES', 8 * 1024 * 1024);   // حداکثر اندازه بدنه درخواست (۸ مگابایت)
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
    'crm', 'messages', 'campaigns', 'coupons', 'priceLists', 'letters',
    'users', 'logs',
]);

/* ---------- ۷. منطقه زمانی و زبان ---------- */
date_default_timezone_set('Asia/Tehran');
define('APP_VERSION', '2.0.0');
define('DEBUG_MODE', false);   // در محیط عملیاتی حتماً false باشد

/* ---------- ۷-الف. حفاظت CSRF ---------- */
/* رفع V-06: ثابت CSRF_PROTECTION حذف شد.
 *
 * دلیل: احراز هویت faktoryar مبتنی بر هدر است (X-API-Key + Authorization: Bearer)،
 * نه کوکی. حملات CSRF به کوکی‌ها وابسته‌اند — مهاجم نمی‌تواند هدرهای سفارشی را
 * cross-origin بدون اجازه‌ی CORS بفرستد. بنابراین کنترل CSRF سنتی لازم نیست.
 *
 * ثابت قبلی CSRF_PROTECTION=true تعریف شده بود ولی هیچ‌گاه در api.php بررسی
 * نمی‌شد (موهوم بود) و گمراه‌کننده بود. در عوض:
 *   - ALLOWED_ORIGINS باید محدود باشد (رفع V-05).
 *   - توکن از query string پذیرفته نمی‌شود (رفع V-09).
 *   - SameSite cookies (در صورت افزودن کوکی در آینده) باید Strict باشند.
 */

/* ---------- ۷-ب. پیام‌رسانی (پروکسی پنل پیامک و ایمیل) ---------- */
/*
 * این بخش اختیاری است. اگر MESSAGING_ENABLED را false بگذارید،
 * کلاینت نمی‌تواند از سرور برای ارسال پیامک/ایمیل استفاده کند
 * و فقط «ارسال مستقیم از مرورگر» یا «حالت دستی» ممکن است.
 */
define('MESSAGING_ENABLED', true);

/* دامنه‌های مجاز پنل پیامک — برای جلوگیری از SSRF.
 * فهرست خالی = همه دامنه‌ها (توصیه نمی‌شود). */
define('MESSAGING_ALLOWED_HOSTS', [
    'api.kavenegar.com', '*.kavenegar.com',
    'rest.payamak-panel.com', '*.payamak-panel.com',
    'ippanel.com', '*.ippanel.com',
    'api.melipayamak.com', '*.melipayamak.com',
]);

/* مهلت انتظار (ثانیه) برای درخواست خروجی به پنل */
define('MESSAGING_TIMEOUT', 20);

/* فرستنده ایمیل — اگر خالی بماند، ارسال ایمیل سمت سرور رد می‌شود */
define('MAIL_FROM', '');
define('MAIL_FROM_NAME', 'فاکتوریار');

/* ---------- ۸. تنظیمات نمایش خطا ---------- */
if (DEBUG_MODE) {
    ini_set('display_errors', '1');
    error_reporting(E_ALL);
} else {
    ini_set('display_errors', '0');
    error_reporting(E_ALL & ~E_DEPRECATED);
}
