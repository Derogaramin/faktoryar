<?php
/**
 * فاکتوریار — خودآزمون پیکربندی سرور
 * ------------------------------------------------------------------
 * این فایل را در مرورگر باز کنید:  https://example.com/faktoryar/server/check.php
 * همه بررسی‌های لازم برای رفع خطاهایی مثل «توکن معتبر نیست» یا
 * «کلید API نامعتبر» را یک‌جا انجام می‌دهد.
 *
 * ⚠ پس از راه‌اندازی، این فایل را حذف کنید (یا در .htaccess دسترسی‌اش را ببندید)
 *   چون نام کاربران و وضعیت پیکربندی را نشان می‌دهد.
 */

declare(strict_types=1);

/* --- کلاس Api ساختگی تا بتوان Auth را بدون اجرای API صدا زد --- */
final class Api
{
    public static function fail(string $message, int $code = 400, string $reason = ''): never
    {
        throw new RuntimeException($message . ($reason ? " [$reason]" : ''), $code);
    }
    public static function ok(array $data, int $code = 200): never
    {
        throw new RuntimeException(json_encode($data, JSON_UNESCAPED_UNICODE), $code);
    }
}

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth.php';

$results = [];
function chk(string $group, string $title, string $level, string $detail = ''): void
{
    global $results;
    $results[] = ['group' => $group, 'title' => $title, 'level' => $level, 'detail' => $detail];
}
function e($v): string { return htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8'); }

/* ================= ۱. محیط PHP ================= */
$phpOk = version_compare(PHP_VERSION, '8.0.0', '>=');
chk('محیط', 'نسخه PHP', $phpOk ? 'ok' : 'bad', PHP_VERSION . ($phpOk ? '' : ' — حداقل ۸.۰ لازم است'));
foreach ([
    'pdo_mysql' => 'اتصال به MySQL',
    'json' => 'رمزگشایی JSON',
    'mbstring' => 'رشته‌های چندبایتی',
    'zlib' => 'فشرده‌سازی پشتیبان‌ها',
    'openssl' => 'توکن تصادفی امن',
] as $ext => $label) {
    chk('محیط', 'افزونه ' . $ext, extension_loaded($ext) ? 'ok' : ($ext === 'zlib' || $ext === 'openssl' ? 'warn' : 'bad'), $label);
}
chk('محیط', 'زمان سرور', 'ok', date('Y-m-d H:i:s') . ' (' . date_default_timezone_get() . ') — کلاینت از همین زمان برای همگام‌سازی استفاده می‌کند');

/* ================= ۲. پیکربندی ================= */
$isDefault = function (string $v): bool {
    return $v === '' || str_contains($v, 'CHANGE_ME');
};
chk('پیکربندی', 'DB_PASS', $isDefault(DB_PASS) ? 'bad' : 'ok', $isDefault(DB_PASS) ? 'هنوز مقدار پیش‌فرض است — در config.php تغییر دهید' : 'تنظیم شده');
chk('پیکربندی', 'API_KEY', $isDefault(API_KEY) ? 'bad' : (strlen(API_KEY) < 32 ? 'warn' : 'ok'),
    $isDefault(API_KEY) ? 'هنوز مقدار پیش‌فرض است' : ('طول ' . strlen(API_KEY) . ' — ' . substr(API_KEY, 0, 6) . '…'));
chk('پیکربندی', 'TOKEN_SECRET', $isDefault(TOKEN_SECRET) ? 'bad' : 'ok',
    $isDefault(TOKEN_SECRET) ? 'هنوز مقدار پیش‌فرض است — تا وقتی تغییر نکند توکن‌ها امن نیستند' : 'تنظیم شده');
chk('پیکربندی', 'TOKEN_TTL', TOKEN_TTL < 3600 ? 'warn' : 'ok', round(TOKEN_TTL / 3600) . ' ساعت');
chk('پیکربندی', 'ALLOWED_ORIGINS', in_array('*', ALLOWED_ORIGINS, true) ? 'warn' : 'ok',
    implode(', ', ALLOWED_ORIGINS) . (in_array('*', ALLOWED_ORIGINS, true) ? ' — برای محیط عملیاتی دامین خود را بنویسید' : ''));
chk('پیکربندی', 'DEBUG_MODE', DEBUG_MODE ? 'warn' : 'ok', DEBUG_MODE ? 'روشن است — در محیط عملیاتی خاموش کنید' : 'خاموش');
chk('پیکربندی', 'پوشه محدودیت نرخ', is_dir(RATE_LIMIT_DIR) || @mkdir(RATE_LIMIT_DIR, 0770, true) ? (is_writable(RATE_LIMIT_DIR) ? 'ok' : 'warn') : 'warn',
    RATE_LIMIT_DIR . (is_writable(RATE_LIMIT_DIR) ? ' — قابل نوشتن' : ' — قابل نوشتن نیست (محدودیت نرخ غیرفعال می‌شود)'));

/* ================= ۳. هدرهای احراز هویت (مهم‌ترین بخش) ================= */
$authHeader = Auth::header('Authorization');
chk('هدرها', 'Authorization در این درخواست', $authHeader !== '' ? 'ok' : 'info',
    $authHeader !== '' ? 'به PHP می‌رسد ✓' : 'در این درخواست ارسال نشده (طبیعی است — از آزمون زنده پایین صفحه استفاده کنید)');
chk('هدرها', 'X-Api-Key در این درخواست', Auth::header('X-API-Key') !== '' ? 'ok' : 'info',
    Auth::header('X-API-Key') !== '' ? 'به PHP می‌رسد ✓' : 'در این درخواست ارسال نشده');
$ht = is_file(__DIR__ . '/.htaccess') ? (string)file_get_contents(__DIR__ . '/.htaccess') : '';
chk('هدرها', 'قانون عبور Authorization در .htaccess',
    ($ht !== '' && str_contains($ht, 'HTTP_AUTHORIZATION')) ? 'ok' : 'bad',
    ($ht !== '' && str_contains($ht, 'HTTP_AUTHORIZATION'))
        ? 'تعریف شده ✓'
        : 'یافت نشد! در هاست‌های CGI/FastCGI بدون آن، توکن هرگز به PHP نمی‌رسد و خطای «توکن معتبر نیست» می‌گیرید.');
$sapi = PHP_SAPI;
chk('هدرها', 'حالت اجرای PHP', $sapi === 'apache2handler' ? 'ok' : 'info',
    $sapi . ' — در حالت‌های cgi-fpm / litespeed، عبور هدر Authorization باید در پیکربندی وب‌سرور هم تضمین شود (nginx: fastcgi_param HTTP_AUTHORIZATION $http_authorization;)');
chk('هدرها', 'getallheaders()', function_exists('getallheaders') ? 'ok' : 'warn',
    function_exists('getallheaders') ? 'در دسترس' : 'در دسترس نیست — فقط از $_SERVER و X-Auth-Token استفاده می‌شود');
chk('هدرها', 'HTTPS', (($_SERVER['HTTPS'] ?? '') === 'on' || (int)($_SERVER['SERVER_PORT'] ?? 0) === 444) ? 'ok' : 'warn',
    (($_SERVER['HTTPS'] ?? '') === 'on') ? 'فعال ✓' : 'غیرفعال — ارسال کلید و گذرواژه بدون HTTPS امن نیست');

/* ================= ۴. پایگاه داده ================= */
$dbOk = false;
try {
    Db::value('SELECT 1');
    $dbOk = true;
    chk('پایگاه داده', 'اتصال', 'ok', DB_NAME . '@' . DB_HOST . ':' . DB_PORT);
} catch (Throwable $ex) {
    chk('پایگاه داده', 'اتصال', 'bad', $ex->getMessage());
}
$tables = ['fk_users', 'fk_tokens', 'fk_records', 'fk_backups', 'fk_sync_log'];
$counts = [];
if ($dbOk) {
    foreach ($tables as $t) {
        try {
            $exists = (int)Db::value('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ? AND table_name = ?', [DB_NAME, $t]);
            if ($exists) {
                $counts[$t] = (int)Db::value("SELECT COUNT(*) FROM `$t`");
                chk('پایگاه داده', 'جدول ' . $t, 'ok', $counts[$t] . ' رکورد');
            } else {
                chk('پایگاه داده', 'جدول ' . $t, 'bad', 'ساخته نشده — schema.sql را اجرا کنید');
            }
        } catch (Throwable $ex) {
            chk('پایگاه داده', 'جدول ' . $t, 'bad', $ex->getMessage());
        }
    }
    if (isset($counts['fk_users'])) {
        $users = Db::all('SELECT username, name, role, active, last_login_at FROM fk_users ORDER BY id');
        foreach ($users as $u) {
            chk('کاربران', $u['username'], (int)$u['active'] === 1 ? 'ok' : 'warn',
                'نقش: ' . $u['role'] . ' — ' . ((int)$u['active'] === 1 ? 'فعال' : 'غیرفعال')
                . ' — آخرین ورود: ' . ($u['last_login_at'] ?: 'هرگز'));
        }
        if (!$users) {
            chk('کاربران', 'هیچ کاربری تعریف نشده', 'bad', 'install.php را اجرا کنید یا کاربر را با schema.sql/دستی بسازید — بدون کاربر، ورود و در نتیجه همگام‌سازی ممکن نیست.');
        }
        $minLevel = ['viewer' => 10, 'sales' => 40, 'warehouse' => 50, 'accountant' => 70, 'admin' => 100];
        $canSync = 0;
        foreach ($users as $u) {
            if ((int)$u['active'] === 1 && ($minLevel[$u['role']] ?? 0) >= 40) { $canSync++; }
        }
        chk('کاربران', 'کاربر مجاز به همگام‌سازی', $canSync ? 'ok' : 'bad',
            $canSync ? $canSync . ' کاربر با سطح ≥ sales' : 'هیچ کاربر فعالی سطح دسترسی همگام‌سازی (sales/accountant/admin) ندارد');
    }
    if (isset($counts['fk_tokens'])) {
        try {
            $expired = (int)Db::value('SELECT COUNT(*) FROM fk_tokens WHERE expires_at < NOW()');
            chk('توکن‌ها', 'توکن‌های منقضی', $expired ? 'warn' : 'ok', $expired . ' مورد (هنگام ورود پاک می‌شوند)');
        } catch (Throwable $ex) {
            chk('توکن‌ها', 'توکن‌های منقضی', 'info', $ex->getMessage());
        }
    }
}

/* ================= ۵. فایل‌ها ================= */
foreach (['api.php', 'auth.php', 'db.php', 'config.php', 'schema.sql', '.htaccess'] as $f) {
    chk('فایل‌ها', $f, is_file(__DIR__ . '/' . $f) ? 'ok' : 'bad', is_file(__DIR__ . '/' . $f) ? 'وجود دارد' : 'یافت نشد');
}
chk('فایل‌ها', 'مسدودسازی دسترسی مستقیم به config.php',
    ($ht !== '' && str_contains($ht, 'config\\.php')) ? 'ok' : 'warn',
    ($ht !== '' && str_contains($ht, 'config\\.php')) ? 'قانون FilesMatch وجود دارد' : 'در .htaccess یافت نشد');

$groups = [];
foreach ($results as $r) { $groups[$r['group']][] = $r; }
$bad = count(array_filter($results, fn($r) => $r['level'] === 'bad'));
$warn = count(array_filter($results, fn($r) => $r['level'] === 'warn'));
?>
<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>خودآزمون سرور فاکتوریار</title>
<style>
  :root { --bg:#f4f6fb; --card:#fff; --text:#1b2431; --mut:#6b7688; --line:#e2e7f0; --ok:#12a150; --warn:#d97706; --bad:#dc2626; --info:#2563eb; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:15px/1.9 Tahoma,system-ui,sans-serif; padding:22px; }
  .wrap { max-width: 980px; margin: 0 auto; }
  h1 { font-size: 1.25rem; margin: 0 0 4px; }
  .sub { color: var(--mut); font-size: .85rem; margin-bottom: 18px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:14px 16px; margin-bottom:14px; }
  .card h2 { font-size: .95rem; margin:0 0 10px; padding-bottom:7px; border-bottom:1px solid var(--line); }
  .row { display:flex; gap:10px; align-items:flex-start; padding:7px 0; border-bottom:1px dashed var(--line); font-size:.86rem; }
  .row:last-child { border-bottom:0; }
  .row .t { min-width: 240px; font-weight:600; }
  .row .d { color: var(--mut); flex:1; word-break: break-word; direction: ltr; text-align: left; font-family: ui-monospace,monospace; font-size:.78rem; }
  .lv { min-width: 58px; text-align:center; border-radius:999px; padding:1px 8px; font-size:.72rem; font-weight:700; }
  .lv.ok { background:#e7f7ee; color:var(--ok); }
  .lv.warn { background:#fef3e2; color:var(--warn); }
  .lv.bad { background:#fde8e8; color:var(--bad); }
  .lv.info { background:#e8f0fe; color:var(--info); }
  .summary { display:flex; gap:10px; flex-wrap:wrap; }
  .pill { padding:8px 14px; border-radius:10px; background:var(--card); border:1px solid var(--line); font-size:.85rem; }
  .pill b { font-size:1.05rem; }
  label { display:block; font-size:.8rem; color:var(--mut); margin-bottom:3px; }
  input { width:100%; padding:9px 10px; border:1px solid var(--line); border-radius:9px; font:inherit; font-size:.85rem; }
  .grid { display:grid; grid-template-columns: repeat(auto-fit,minmax(220px,1fr)); gap:12px; }
  button { background:var(--info); color:#fff; border:0; border-radius:9px; padding:10px 18px; font:inherit; font-size:.86rem; cursor:pointer; }
  button:hover { filter:brightness(1.08); }
  button.ghost { background:#eef1f7; color:var(--text); }
  pre { background:#0f172a; color:#e2e8f0; padding:12px; border-radius:10px; overflow:auto; font-size:.75rem; direction:ltr; text-align:left; max-height:320px; }
  .step { padding:8px 0; border-bottom:1px dashed var(--line); font-size:.86rem; }
  .warnbox { background:#fff7ed; border:1px solid #fed7aa; color:#9a3412; padding:11px 13px; border-radius:10px; font-size:.84rem; margin-bottom:14px; }
  code { background:#eef1f7; padding:1px 5px; border-radius:5px; font-size:.8em; direction:ltr; display:inline-block; }
</style>
</head>
<body>
<div class="wrap">
  <h1>خودآزمون سرور فاکتوریار</h1>
  <div class="sub">نسخه API: <?= e(APP_VERSION) ?> — PHP <?= e(PHP_VERSION) ?> — <?= e(date('Y-m-d H:i:s')) ?></div>

  <div class="warnbox">
    ⚠ این صفحه اطلاعات پیکربندی و نام کاربران را نشان می‌دهد. <b>پس از اطمینان از صحت راه‌اندازی، فایل <code>server/check.php</code> را حذف کنید.</b>
  </div>

  <div class="card summary">
    <div class="pill">✅ سالم: <b><?= count(array_filter($results, fn($r) => $r['level'] === 'ok')) ?></b></div>
    <div class="pill">⚠️ هشدار: <b><?= $warn ?></b></div>
    <div class="pill">❌ خطا: <b><?= $bad ?></b></div>
    <div class="pill"><?= $bad === 0 ? '🎉 پیکربندی برای شروع آماده است' : '🛠 ابتدا موارد قرمز را برطرف کنید' ?></div>
  </div>

  <?php foreach ($groups as $g => $items): ?>
  <div class="card">
    <h2><?= e($g) ?></h2>
    <?php foreach ($items as $r): ?>
      <div class="row">
        <span class="lv <?= e($r['level']) ?>"><?= ['ok' => 'سالم', 'warn' => 'هشدار', 'bad' => 'خطا', 'info' => 'اطلاع'][$r['level']] ?></span>
        <span class="t"><?= e($r['title']) ?></span>
        <span class="d"><?= e($r['detail']) ?></span>
      </div>
    <?php endforeach; ?>
  </div>
  <?php endforeach; ?>

  <div class="card">
    <h2>آزمون زنده API (از همین مرورگر)</h2>
    <p style="font-size:.84rem;color:var(--mut)">
      این آزمون دقیقاً همان مسیر کلاینت را طی می‌کند: <code>ping</code> ← <code>verify</code> (کلید API) ← <code>login</code> ← <code>me</code> (توکن) ← <code>stats</code>.
      اگر <b>ورود موفق بود ولی <code>me</code> خطای توکن داد</b>، یعنی هدر <code>Authorization</code> توسط وب‌سرور حذف می‌شود
      (راه‌حل: قوانین <code>.htaccess</code> یا <code>fastcgi_param</code> در nginx — کلاینت به‌صورت خودکار هدر جایگزین <code>X-Auth-Token</code> را هم می‌فرستد).
    </p>
    <div class="grid" style="margin-bottom:12px">
      <div><label>آدرس پایه (baseUrl)</label><input id="base" value="<?= e(rtrim((($_SERVER['HTTPS'] ?? '') === 'on' ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost') . rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/server'), '/\\'), '/')) ?>"></div>
      <div><label>کلید API</label><input id="key" value="" placeholder="مقدار API_KEY را اینجا بچسبانید"></div>
      <div><label>نام کاربری</label><input id="user" value="admin"></div>
      <div><label>گذرواژه</label><input id="pass" type="password" value=""></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button onclick="runAll()">▶ اجرای آزمون کامل</button>
      <button class="ghost" onclick="document.getElementById('out').textContent=''">پاک‌کردن خروجی</button>
    </div>
    <div id="steps" style="margin-top:12px"></div>
    <pre id="out" style="display:none"></pre>
  </div>
</div>

<script>
const $ = (id) => document.getElementById(id);
function line(text, kind) {
  const d = document.createElement('div');
  d.className = 'step';
  const color = kind === 'ok' ? 'var(--ok)' : kind === 'bad' ? 'var(--bad)' : kind === 'warn' ? 'var(--warn)' : 'var(--text)';
  d.innerHTML = '<b style="color:' + color + '">' + (kind === 'ok' ? '✓ ' : kind === 'bad' ? '✗ ' : '• ') + '</b>' + text;
  $('steps').appendChild(d);
  return d;
}
async function call(action, { body = null, key = '', token = '' } = {}) {
  const base = $('base').value.replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (key) headers['X-API-Key'] = key;
  if (token) { headers['Authorization'] = 'Bearer ' + token; headers['X-Auth-Token'] = token; }
  const res = await fetch(base + '/api.php?action=' + action, {
    method: body ? 'POST' : 'GET', headers, cache: 'no-store', body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (e) { /* پاسخ غیر JSON */ }
  return { status: res.status, data, text };
}
async function runAll() {
  $('steps').innerHTML = '';
  const key = $('key').value.trim();
  let token = '';
  try {
    // ۱) ping
    let r = await call('ping');
    if (r.status === 200 && r.data && r.data.ok) line('ping — نسخه ' + r.data.version + '، پایگاه داده: ' + r.data.db, 'ok');
    else { line('ping ناموفق (' + r.status + '): ' + r.text.slice(0, 160), 'bad'); return; }

    // ۲) کلید API
    r = await call('verify', { key });
    if (r.status === 200 && r.data && r.data.apiKey) line('verify — کلید API پذیرفته شد', 'ok');
    else { line('verify — کلید API رد شد (' + r.status + '): ' + (r.data && r.data.error ? r.data.error + ' [' + (r.data.reason || '') + ']' : r.text.slice(0, 160)), 'bad'); return; }

    // ۳) ورود
    r = await call('login', { key, body: { username: $('user').value.trim(), password: $('pass').value } });
    if (r.status === 200 && r.data && r.data.token) {
      token = r.data.token;
      line('login — توکن دریافت شد (نقش: ' + (r.data.user && r.data.user.role) + '، انقضا: ' + r.data.expiresAt + ')', 'ok');
    } else {
      line('login ناموفق (' + r.status + '): ' + (r.data && r.data.error ? r.data.error : r.text.slice(0, 160)) + ' — نام کاربری/گذرواژه در جدول fk_users را بررسی کنید', 'bad');
      return;
    }

    // ۴) توکن
    r = await call('me', { key, token });
    if (r.status === 200 && r.data && r.data.session && r.data.session.valid) {
      line('me — توکن معتبر است (کاربر: ' + r.data.session.user + ') → همگام‌سازی کار خواهد کرد', 'ok');
    } else if (r.status === 401) {
      line('me — سرور توکن را نپذیرفت (' + ((r.data && r.data.reason) || '') + '): ' + ((r.data && r.data.error) || '') + ' ⇒ هدر Authorization به PHP نمی‌رسد؛ .htaccess/nginx را اصلاح کنید', 'bad');
      // آزمون با هدر جایگزین
      const base = $('base').value.replace(/\/+$/, '');
      const r2 = await fetch(base + '/api.php?action=me', { headers: { 'Content-Type': 'application/json', 'X-API-Key': key, 'X-Auth-Token': token }, cache: 'no-store' });
      const d2 = await r2.json().catch(() => null);
      line('me با هدر جایگزین X-Auth-Token: ' + (d2 && d2.session && d2.session.valid ? 'کار می‌کند ✓ (کلاینت فاکتوریار همین مسیر را به‌صورت خودکار استفاده می‌کند)' : 'کار نکرد ✗'), d2 && d2.session && d2.session.valid ? 'ok' : 'bad');
    } else {
      line('me — پاسخ غیرمنتظره (' + r.status + '): ' + r.text.slice(0, 160), 'warn');
    }

    // ۵) عملیات دارای سطح دسترسی
    r = await call('stats', { key, token });
    if (r.status === 200 && r.data && r.data.ok) line('stats — ' + r.data.records + ' رکورد، ' + r.data.users + ' کاربر فعال، حجم پایگاه داده: ' + r.data.dbSize + 'MB', 'ok');
    else line('stats ناموفق (' + r.status + '): ' + (r.data && r.data.error ? r.data.error : r.text.slice(0, 140)), 'bad');

    line('پایان آزمون — اکنون در سامانه: «داده، پشتیبان و سرور ← اتصال به سرور» را با همین کلید و نام کاربری/گذرواژه پر کنید و «آزمون کامل اتصال» را بزنید.', 'info');
  } catch (err) {
    line('خطای شبکه/CORS: ' + err.message, 'bad');
  }
}
</script>
</body>
</html>
