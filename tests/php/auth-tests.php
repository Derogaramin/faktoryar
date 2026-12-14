<?php
/**
 * فاکتوریار — آزمون‌های سمت سرور (auth.php) بدون نیاز به MySQL
 * ------------------------------------------------------------------
 * اجرا:  php tests/php/auth-tests.php
 * این آزمون‌ها دقیقاً همان مسیری را می‌سنجند که خطای
 * «برای این عملیات باید وارد شوید (توکن معتبر نیست)» از آن برمی‌خاست (نقد C-32).
 */

declare(strict_types=1);

/* ---------- کلاس Api ساختگی (fail/ok به‌جای exit، استثنا می‌دهند) ---------- */
final class ApiFail extends RuntimeException
{
    public int $httpCode;
    public string $reason;
    public function __construct(string $m, int $c = 400, string $reason = '')
    {
        parent::__construct($m, $c);
        $this->httpCode = $c;
        $this->reason = $reason;
    }
}
final class ApiOk extends RuntimeException
{
    public array $payload;
    public function __construct(array $p) { parent::__construct('ok'); $this->payload = $p; }
}
final class Api
{
    public static function fail(string $message, int $code = 400, string $reason = ''): never
    {
        throw new ApiFail($message, $code, $reason);
    }
    public static function ok(array $data, int $code = 200): never
    {
        throw new ApiOk(['ok' => true] + $data);
    }
}

/* ---------- getallheaders ساختگی برای سنجش مسیر جایگزین ---------- */
$GLOBALS['FAKE_HEADERS'] = [];
if (!function_exists('getallheaders')) {
    function getallheaders(): array { return $GLOBALS['FAKE_HEADERS']; }
}

/* ---------- آماده‌سازی محیط: auth.php واقعی + db.php ساختگی ---------- */
$root = dirname(__DIR__, 2);
$dir = sys_get_temp_dir() . '/fk-php-auth';
if (!is_dir($dir)) { mkdir($dir, 0777, true); }
copy($root . '/server/auth.php', $dir . '/auth.php');
copy(__DIR__ . '/fake-db.php', $dir . '/db.php');
require_once $dir . '/auth.php';

/* ---------- چارچوب آزمون ---------- */
$pass = 0; $fail = 0; $results = [];
$section = '';
function sec(string $t): void { global $section; $section = $t; echo "\n▌ $t\n"; }
function ok(string $name, bool $cond, string $extra = ''): void
{
    global $pass, $fail, $results, $section;
    if ($cond) { $pass++; echo "  ✓ $name\n"; }
    else { $fail++; echo "  ✗ $name" . ($extra ? " — $extra" : '') . "\n"; }
    $results[] = ['group' => $section, 'name' => $name, 'ok' => $cond];
}
function failsWith(string $name, callable $fn, string $expectReason, int $expectCode = 0): void
{
    try {
        $fn();
        ok($name, false, 'انتظار خطا داشتیم ولی موفق بود');
    } catch (ApiFail $e) {
        $good = $e->reason === $expectReason && ($expectCode === 0 || $e->httpCode === $expectCode);
        ok($name, $good, $good ? '' : "reason={$e->reason} code={$e->httpCode} (انتظار: $expectReason/$expectCode)");
    } catch (Throwable $e) {
        ok($name, false, 'استثنای غیرمنتظره: ' . get_class($e) . ' ' . $e->getMessage());
    }
}
function resetServer(array $headers = [], array $get = [], array $body = null): void
{
    $_SERVER = ['REQUEST_METHOD' => 'POST', 'REMOTE_ADDR' => '127.0.0.1'];
    foreach ($headers as $k => $v) {
        $_SERVER['HTTP_' . strtoupper(str_replace('-', '_', $k))] = $v;
    }
    $_GET = $get;
    $GLOBALS['FAKE_HEADERS'] = $headers;
    if ($body !== null) { $GLOBALS['FK_INPUT'] = $body; } else { unset($GLOBALS['FK_INPUT']); }
    Db::reset();
}

echo "═══════════════════════════════════════════════════════\n";
echo "  آزمون‌های سمت سرور فاکتوریار (auth.php)\n";
echo "═══════════════════════════════════════════════════════\n";

/* ================= ۱. خواندن هدرها ================= */
sec('خواندن هدرها (C-32)');
resetServer(['Authorization' => 'Bearer abc.def']);
ok('Authorization از $_SERVER خوانده می‌شود', Auth::header('Authorization') === 'Bearer abc.def');
ok('bearerToken از هدر Authorization', Auth::bearerToken() === 'abc.def');

resetServer();
$_SERVER['REDIRECT_HTTP_AUTHORIZATION'] = 'Bearer redirect.token';
ok('REDIRECT_HTTP_AUTHORIZATION (حالت CGI) خوانده می‌شود', Auth::bearerToken() === 'redirect.token');

resetServer();
$GLOBALS['FAKE_HEADERS'] = ['authorization' => 'Bearer lower.case'];
ok('getallheaders با بزرگ/کوچکی متفاوت خوانده می‌شود', Auth::bearerToken() === 'lower.case');

resetServer(['X-Auth-Token' => 'alt.token']);
ok('هدر جایگزین X-Auth-Token خوانده می‌شود', Auth::bearerToken() === 'alt.token');

resetServer([], ['token' => 'query+token/abc==']);
ok('توکن از query string با بازیابی «+»', Auth::bearerToken() === 'query+token/abc==');

resetServer([], [], ['token' => 'body.token']);
ok('توکن از بدنه POST', Auth::bearerToken() === 'body.token');

resetServer();
ok('بدون هیچ منبعی، توکن خالی است', Auth::bearerToken() === '');
failsWith('checkApiKey بدون کلید → no_api_key', fn() => Auth::checkApiKey(), 'no_api_key', 401);

// V-11: کلید API اشتراکی حذف شد — فقط کلیدهای fk_api_keys معتبرند
resetServer(['X-API-Key' => API_KEY]);
failsWith('checkApiKey با کلید جهانی (منسوخ) → bad_api_key', fn() => Auth::checkApiKey(), 'bad_api_key', 401);

// کلید مستقل per-client
$validKey = 'fk_live_' . str_repeat('a1', 24);
resetServer(['X-API-Key' => $validKey]);
Db::addApiKey($validKey, 'کلاینت آزمون'); // بعد از resetServer چون reset() apiKeys را پاک می‌کند
try { Auth::checkApiKey(); ok('checkApiKey با کلید fk_api_keys موفق است', true); }
catch (Throwable $e) { ok('checkApiKey با کلید fk_api_keys موفق است', false, $e->getMessage()); }

resetServer(['X-API-Key' => 'WRONG_KEY']);
failsWith('checkApiKey با کلید نادرست → bad_api_key', fn() => Auth::checkApiKey(), 'bad_api_key', 401);

/* ================= ۲. ورود ================= */
sec('ورود (login)');
resetServer();
Db::addUser('admin', 'Secret@1404', 'admin');
Db::addUser('sales1', 'Sales@1404', 'sales');
Db::addUser('off', 'Off@1404', 'admin', 0);

$r = Auth::login('admin', 'Secret@1404');
ok('ورود موفق توکن می‌دهد', !empty($r['token']) && substr_count($r['token'], '.') === 1);
ok('ورود موفق نقش را برمی‌گرداند', ($r['user']['role'] ?? '') === 'admin');
ok('ورود موفق زمان انقضا را برمی‌گرداند', !empty($r['expiresAt']) && strtotime($r['expiresAt']) > time());
ok('توکن در پایگاه داده ثبت شد', count(Db::$tokens) === 1);
ok('آخرین ورود کاربر به‌روز شد', Db::$users['admin']['login_count'] === 1);

failsWith('ورود با گذرواژه نادرست → ۴۰۱', fn() => Auth::login('admin', 'wrong'), '', 401);
failsWith('ورود با کاربر ناموجود → ۴۰۱', fn() => Auth::login('ghost', 'x'), '', 401);
failsWith('ورود کاربر غیرفعال → ۴۰۳', fn() => Auth::login('off', 'Off@1404'), '', 403);
failsWith('ورود بدون نام کاربری → ۴۰۰', fn() => Auth::login('', 'x'), '', 400);

/* ----- رفع V-17: قفل حساب پس از ۵ تلاش ناموفق ----- */
sec('قفل حساب (account lockout)');
resetServer();
Db::addUser('lockme', 'Correct@1404', 'admin');

// ۴ تلاش ناموفق → هنوز قفل نشده
for ($i = 1; $i <= 4; $i++) {
    failsWith("تلاش ناموفق $i → ۴۰۱", fn() => Auth::login('lockme', 'wrong'), '', 401);
}
ok('پس از ۴ تلاش ناموفق، failed_login_count = ۴', (Db::$users['lockme']['failed_login_count'] ?? 0) === 4);
ok('پس از ۴ تلاش ناموفق، حساب هنوز قفل نشده', empty(Db::$users['lockme']['locked_until']));

// تلاش پنجم → قفل
failsWith('تلاش ناموفق ۵ → ۴۰۱', fn() => Auth::login('lockme', 'wrong'), '', 401);
ok('پس از ۵ تلاش ناموفق، حساب قفل شد', !empty(Db::$users['lockme']['locked_until']));

// تلاش با رمز درست هنگام قفل → ۴۲۹
failsWith('ورود با رمز درست هنگام قفل → ۴۲۹', fn() => Auth::login('lockme', 'Correct@1404'), 'account_locked', 429);

// شبیه‌سازی انقضای قفل
Db::$users['lockme']['locked_until'] = date('Y-m-d H:i:s', time() - 1);
Db::$users['lockme']['failed_login_count'] = 0;
$r = Auth::login('lockme', 'Correct@1404');
ok('پس از انقضای قفل، ورود موفق', !empty($r['token']));
ok('ورود موفق failed_login_count را صفر کرد', (Db::$users['lockme']['failed_login_count'] ?? -1) === 0);

/* ----- رفع V-19: سیاست رمز عبور ----- */
sec('سیاست رمز عبور (password policy)');
$weak1 = Auth::validatePasswordPolicy('short');
ok('رمز کوتاه رد می‌شود', !$weak1['ok'] && in_array('حداقل ۸ نویسه', $weak1['errors'], true));
$weak2 = Auth::validatePasswordPolicy('12345678');
ok('رمز بدون حرف رد می‌شود', !$weak2['ok'] && in_array('حداقل ۱ حرف', $weak2['errors'], true));
$weak3 = Auth::validatePasswordPolicy('abcdefgh');
ok('رمز بدون رقم رد می‌شود', !$weak3['ok'] && in_array('حداقل ۱ رقم', $weak3['errors'], true));
$strong = Auth::validatePasswordPolicy('Admin@1404');
ok('رمز قوی قبول می‌شود', $strong['ok']);
failsWith('assertPasswordPolicy با رمز ضعیف → ۴۰۰', fn() => Auth::assertPasswordPolicy('short'), 'weak_password', 400);

/* ================= ۳. وضعیت توکن ================= */
sec('وضعیت توکن (inspectToken)');

/** ست‌کردن هدر احراز هویت برای درخواست جاری */
function setAuth(string $tok): void
{
    $_SERVER['HTTP_AUTHORIZATION'] = 'Bearer ' . $tok;
    $GLOBALS['FAKE_HEADERS'] = ['Authorization' => 'Bearer ' . $tok];
}
function clearAuth(): void
{
    unset($_SERVER['HTTP_AUTHORIZATION']);
    $GLOBALS['FAKE_HEADERS'] = [];
}

resetServer();
Db::addUser('admin', 'Secret@1404', 'admin');
Db::addUser('sales1', 'Sales@1404', 'sales');
$token = Auth::login('admin', 'Secret@1404')['token'];
setAuth($token);

$st = Auth::inspectToken();
ok('توکن تازه → وضعیت ok', $st['state'] === 'ok', 'state=' . $st['state']);
ok('currentUser کاربر را برمی‌گرداند', (Auth::currentUser()['user'] ?? '') === 'admin');
ok('sessionInfo معتبر است', Auth::sessionInfo()['valid'] === true && Auth::sessionInfo()['role'] === 'admin');
ok('sessionInfo زمان انقضا دارد', strtotime((string)Auth::sessionInfo()['expiresAt']) > time());

$bad = $token;
$bad[strlen($bad) - 1] = $bad[strlen($bad) - 1] === 'a' ? 'b' : 'a';
ok('امضای دست‌خورده → bad_signature', Auth::inspectToken($bad)['state'] === 'bad_signature');
ok('توکن بدون نقطه → malformed', Auth::inspectToken('nodothere')['state'] === 'malformed');
ok('توکن خالی → none', Auth::inspectToken('')['state'] === 'none');
clearAuth();
ok('بدون هدر → none', Auth::inspectToken()['state'] === 'none');
setAuth($token);

// ساخت توکن منقضی با همان TOKEN_SECRET
$payload = base64_encode(json_encode(['uid' => '1', 'role' => 'admin', 'user' => 'admin', 'exp' => time() - 10, 'rnd' => 'x']));
$expiredTok = $payload . '.' . hash_hmac('sha256', $payload, TOKEN_SECRET);
ok('توکن منقضی → expired', Auth::inspectToken($expiredTok)['state'] === 'expired');

// توکن با امضای درست ولی ناموجود در پایگاه داده (پاک‌سازی یا تغییر TOKEN_SECRET)
Db::$tokens = [];
ok('توکن ناشناخته در پایگاه داده → unknown', Auth::inspectToken($token)['state'] === 'unknown');

// باطل‌سازی با logout
$token = Auth::login('admin', 'Secret@1404')['token'];
setAuth($token);
ok('logout توکن را باطل می‌کند', Auth::logout() === true);
ok('توکن باطل‌شده → revoked', Auth::inspectToken($token)['state'] === 'revoked');

/* ================= ۴. سطح دسترسی ================= */
sec('سطح دسترسی (requireRole)');
Db::$tokens = [];
clearAuth();
failsWith('بدون توکن → no_token (همان خطای گزارش‌شده کاربر)', fn() => Auth::requireRole(40), 'no_token', 401);

$adminTok = Auth::login('admin', 'Secret@1404')['token'];
setAuth($adminTok);
try { Auth::requireRole(100); ok('مدیر برای سطح ۱۰۰ مجاز است', true); }
catch (Throwable $e) { ok('مدیر برای سطح ۱۰۰ مجاز است', false, $e->getMessage()); }

$salesTok = Auth::login('sales1', 'Sales@1404')['token'];
setAuth($salesTok);
try { Auth::requireRole(40); ok('فروشنده برای همگام‌سازی (۴۰) مجاز است', true); }
catch (Throwable $e) { ok('فروشنده برای همگام‌سازی (۴۰) مجاز است', false, $e->getMessage()); }
failsWith('فروشنده برای پشتیبان (۷۰) مجاز نیست', fn() => Auth::requireRole(70), 'insufficient_role', 403);

setAuth($expiredTok);
failsWith('توکن منقضی → expired_token', fn() => Auth::requireRole(40), 'expired_token', 401);

setAuth($bad);
failsWith('توکن با امضای نادرست → bad_signature_token', fn() => Auth::requireRole(40), 'bad_signature_token', 401);

// هدر جایگزین X-Auth-Token باید همان اثر Authorization را داشته باشد
clearAuth();
Db::$tokens = [];
$t2 = Auth::login('admin', 'Secret@1404')['token'];
$_SERVER['HTTP_X_AUTH_TOKEN'] = $t2;
try { Auth::requireRole(40); ok('هدر جایگزین X-Auth-Token برای requireRole کافی است', true); }
catch (Throwable $e) { ok('هدر جایگزین X-Auth-Token برای requireRole کافی است', false, $e->getMessage()); }

/* ---------- جمع‌بندی ---------- */
echo "\n═══════════════════════════════════════════════════════\n";
echo "  نتیجه: $pass موفق، $fail ناموفق از " . ($pass + $fail) . " آزمون\n";
echo "═══════════════════════════════════════════════════════\n";
exit($fail ? 1 : 0);
