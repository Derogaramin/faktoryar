<?php
/**
 * فاکتوریار — پیکربندی آزمون یکپارچگی (جایگزین server/config.php)
 * فقط برای اجرای api.php واقعی روی SQLite در آزمون‌ها.
 */

declare(strict_types=1);

define('DB_HOST', '127.0.0.1');
define('DB_PORT', '3306');
define('DB_NAME', 'fk_test');
define('DB_USER', 'test');
define('DB_PASS', 'test');
define('DB_CHARSET', 'utf8mb4');

define('API_KEY', 'INTEGRATION_TEST_KEY_0123456789abcdef0123456789abcdef');
// محیط آزمون: backward-compat فعال تا integration test با API_KEY جهانی کار کند.
// در production باید false یا تعریف‌نشده باشد.
define('ALLOW_LEGACY_API_KEY', true);
define('TOKEN_SECRET', 'INTEGRATION_TEST_SECRET_0123456789');
define('TOKEN_TTL', 3600);

define('ALLOWED_ORIGINS', ['*']);

define('MAX_BODY_BYTES', 64 * 1024 * 1024);
define('RATE_LIMIT_MAX', 100000);
define('RATE_LIMIT_WINDOW', 60);
define('RATE_LIMIT_DIR', __DIR__ . '/.ratelimit');
define('MAX_SYNC_ROWS', 20000);

define('ALLOWED_ENTITIES', [
    'categories', 'products', 'parties', 'warehouses', 'accounts',
    'documents', 'movements', 'finance', 'production', 'stocktakes',
    'cheques', 'journal', 'assets',
    'installmentPlans', 'installmentContracts', 'loans',
    'crm', 'messages', 'campaigns', 'coupons', 'priceLists', 'letters',
    'users', 'logs',
]);

define('MESSAGING_ENABLED', true);
define('MESSAGING_ALLOWED_HOSTS', ['api.kavenegar.com', '*.kavenegar.com', 'example.com']);
define('MESSAGING_TIMEOUT', 10);
define('MAIL_FROM', 'noreply@faktoryar.test');
define('MAIL_FROM_NAME', 'Faktoryar Test');

date_default_timezone_set('UTC');
define('APP_VERSION', '1.1.1-integration');
define('DEBUG_MODE', true);

// پاسخ‌ها باید JSON خالص بمانند
ini_set('display_errors', '0');
error_reporting(E_ALL & ~E_DEPRECATED);
