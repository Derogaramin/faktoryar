<?php
/**
 * فاکتوریار — دستیار نصب سمت سرور
 * ------------------------------------------------------------------
 * این فایل را یک‌بار در مرورگر باز کنید:
 *     https://your-domain.com/faktoryar/server/install.php
 * سپس برای امنیت، آن را حذف یا تغییرنام دهید.
 */

declare(strict_types=1);

$configPath = __DIR__ . '/config.php';
$schemaPath = __DIR__ . '/schema.sql';
$step = $_GET['step'] ?? 'check';
$out = ['ok' => true, 'step' => $step, 'messages' => [], 'errors' => []];

header('Content-Type: text/html; charset=utf-8');

function say(string $msg, bool $ok = true): void
{
    echo '<div class="' . ($ok ? 'ok' : 'err') . '">' . ($ok ? '✓ ' : '✗ ') . htmlspecialchars($msg) . '</div>';
}

function randomKey(int $bytes = 32): string
{
    return bin2hex(random_bytes($bytes));
}

?><!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>نصب فاکتوریار — سمت سرور</title>
<style>
  :root { --p:#2f6df6; }
  body { font-family: 'Vazirmatn', Tahoma, sans-serif; background:#f4f6fb; color:#16202e; margin:0; padding:28px 16px; line-height:2; }
  .box { max-width: 860px; margin: 0 auto; background:#fff; border:1px solid #e4e8f1; border-radius:16px; box-shadow:0 8px 30px rgba(16,24,40,.08); overflow:hidden; }
  header { background:linear-gradient(135deg,#2f6df6,#7048e8); color:#fff; padding:20px 24px; }
  header h1 { margin:0; font-size:1.25rem; }
  header p { margin:4px 0 0; opacity:.85; font-size:.85rem; }
  main { padding:22px 24px; }
  .ok { color:#0ca678; } .err { color:#e03131; } .warn { color:#e8590c; }
  pre { background:#f6f8fc; border:1px solid #e4e8f1; border-radius:10px; padding:12px; overflow:auto; direction:ltr; text-align:left; font-size:.8rem; }
  .btn { display:inline-block; background:var(--p); color:#fff; padding:9px 18px; border-radius:9px; text-decoration:none; font-weight:700; border:0; cursor:pointer; font-family:inherit; font-size:.9rem; }
  .btn.gray { background:#6b7688; }
  label { display:block; margin:12px 0 4px; font-weight:700; font-size:.88rem; }
  input, select { width:100%; padding:9px 12px; border:1px solid #dfe4ee; border-radius:9px; font-family:inherit; font-size:.9rem; box-sizing:border-box; }
  .row { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
  .note { background:#fff8e6; border:1px solid #ffe1a1; border-radius:10px; padding:12px 14px; font-size:.85rem; }
  table { width:100%; border-collapse:collapse; font-size:.85rem; }
  td, th { border:1px solid #e4e8f1; padding:7px 10px; text-align:right; }
  th { background:#f7f9fd; }
  code { background:#f4f6fb; border-radius:5px; padding:1px 6px; direction:ltr; display:inline-block; }
</style>
</head>
<body>
<div class="box">
<header>
  <h1>🧾 دستیار نصب فاکتوریار — لایه سرور</h1>
  <p>PHP <?= PHP_VERSION ?> — <?= date('Y-m-d H:i') ?></p>
</header>
<main>
<?php

/* ============ گام ۱: بررسی محیط ============ */
if ($step === 'check') {
    echo '<h2>گام ۱ — بررسی محیط</h2>';
    say('نسخه PHP: ' . PHP_VERSION, version_compare(PHP_VERSION, '8.0.0', '>='));
    foreach (['pdo', 'pdo_mysql', 'json', 'mbstring', 'zlib', 'openssl', 'hash'] as $ext) {
        say('افزونه ' . $ext . ' نصب است', extension_loaded($ext));
    }
    say('فایل config.php وجود دارد', is_file($configPath));
    say('فایل schema.sql وجود دارد', is_file($schemaPath));
    say('پوشه server قابل نوشتن است (برای rate limit)', is_writable(__DIR__));

    $cfg = @file_get_contents($configPath) ?: '';
    $notConfigured = strpos($cfg, 'CHANGE_ME') !== false;
    if ($notConfigured) {
        echo '<div class="note">⚠ فایل <code>config.php</code> هنوز مقادیر پیش‌فرض (<code>CHANGE_ME</code>) دارد. در گام بعد می‌توانید مشخصات پایگاه داده و کلیدهای امنیتی را وارد کنید و فایل به‌طور خودکار به‌روز می‌شود.</div>';
    } else {
        say('config.php پیکربندی شده است', true);
    }
    echo '<p style="margin-top:18px"><a class="btn" href="?step=form">ادامه ← پیکربندی</a></p>';
}

/* ============ گام ۲: فرم پیکربندی ============ */
elseif ($step === 'form') {
    $cfg = is_file($configPath) ? file_get_contents($configPath) : '';
    $get = function (string $name) use ($cfg) {
        if (preg_match("/define\\('$name',\\s*(?:'([^']*)'|([^)]*))\\)/", $cfg, $m)) {
            return trim($m[1] !== '' ? $m[1] : ($m[2] ?? ''));
        }
        return '';
    };
    echo '<h2>گام ۲ — پیکربندی پایگاه داده و امنیت</h2>';
    ?>
    <form method="post" action="?step=apply">
      <div class="row">
        <div><label>میزبان پایگاه داده</label><input name="db_host" value="<?= htmlspecialchars($get('DB_HOST') ?: '127.0.0.1') ?>"></div>
        <div><label>پورت</label><input name="db_port" value="<?= htmlspecialchars($get('DB_PORT') ?: '3306') ?>"></div>
      </div>
      <div class="row">
        <div><label>نام پایگاه داده</label><input name="db_name" value="<?= htmlspecialchars($get('DB_NAME') ?: 'faktoryar') ?>"></div>
        <div><label>نام کاربری MySQL</label><input name="db_user" value="<?= htmlspecialchars($get('DB_USER')) ?>"></div>
      </div>
      <label>رمز MySQL</label><input name="db_pass" type="text" value="<?= htmlspecialchars(str_replace('CHANGE_ME_STRONG_PASSWORD', '', $get('DB_PASS'))) ?>">
      <hr>
      <div class="row">
        <div><label>کلید API (برای کلاینت)</label><input name="api_key" value="<?= htmlspecialchars(randomKey(24)) ?>"></div>
        <div><label>رمز امضای توکن</label><input name="token_secret" value="<?= htmlspecialchars(randomKey(24)) ?>"></div>
      </div>
      <div class="row">
        <div><label>نام کاربری مدیر</label><input name="admin_user" value="admin" required></div>
        <div><label>گذرواژه مدیر</label><input name="admin_pass" type="password" required minlength="8" placeholder="حداقل ۸ نویسه؛ تصادفی پیشنهاد می‌شود"></div>
      </div>
      <label>دامین‌های مجاز CORS (با کاما جدا کنید؛ <code>*</code> = همه، توصیه نمی‌شود)</label>
      <input name="origins" placeholder="https://yourdomain.com" required>
      <p class="note">⚠ گذرواژه را وارد کنید؛ مقدار پیش‌فرض سخت‌کدشده وجود ندارد. پس از نصب، این صفحه را حذف کنید و مقدار <b>کلید API</b> را در سامانه (بخش «داده، پشتیبان و سرور») وارد نمایید.</p>
      <p><button class="btn" type="submit">اعمال پیکربندی و ساخت پایگاه داده</button></p>
    </form>
    <?php
}

/* ============ گام ۳: اعمال ============ */
elseif ($step === 'apply' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    echo '<h2>گام ۳ — اعمال پیکربندی</h2>';
    $post = array_map(static fn($v) => trim((string)$v), $_POST);
    $cfg = file_get_contents($configPath);

    $replace = function (string $text, string $name, string $value): string {
        $value = str_replace("'", "\\'", $value);
        $pattern = "/define\\('$name',\\s*'[^']*'\\)/";
        if (preg_match($pattern, $text)) {
            return preg_replace($pattern, "define('$name', '$value')", $text, 1);
        }
        return $text;
    };
    $cfg = $replace($cfg, 'DB_HOST', $post['db_host'] ?? '127.0.0.1');
    $cfg = $replace($cfg, 'DB_PORT', $post['db_port'] ?? '3306');
    $cfg = $replace($cfg, 'DB_NAME', $post['db_name'] ?? 'faktoryar');
    $cfg = $replace($cfg, 'DB_USER', $post['db_user'] ?? 'root');
    $cfg = $replace($cfg, 'DB_PASS', $post['db_pass'] ?? '');
    $cfg = $replace($cfg, 'API_KEY', $post['api_key'] ?? randomKey(24));
    $cfg = $replace($cfg, 'TOKEN_SECRET', $post['token_secret'] ?? randomKey(24));

    $origins = array_values(array_filter(array_map('trim', explode(',', $post['origins'] ?? '*'))));
    if ($origins) {
        $phpArray = '[' . implode(', ', array_map(static fn($o) => "'" . addslashes($o) . "'", $origins)) . ']';
        $cfg = preg_replace("/define\\('ALLOWED_ORIGINS',\\s*\\[[^\\]]*\\]\\)/", "define('ALLOWED_ORIGINS', $phpArray)", $cfg, 1);
    }

    if (file_put_contents($configPath, $cfg) === false) {
        say('نوشتن config.php ممکن نشد — دسترسی نوشتن به پوشه server را بررسی کنید', false);
        echo '<p><a class="btn gray" href="?step=form">بازگشت</a></p>';
    } else {
        say('فایل config.php به‌روز شد', true);

        // اتصال و ساخت جداول
        try {
            $dsn = sprintf('mysql:host=%s;port=%s;charset=utf8mb4', $post['db_host'] ?? '127.0.0.1', $post['db_port'] ?? '3306');
            $pdo = new PDO($dsn, $post['db_user'] ?? '', $post['db_pass'] ?? '', [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            ]);
            say('اتصال به سرور MySQL برقرار شد', true);

            $sql = file_get_contents($schemaPath);
            $pdo->exec($sql);
            say('جداول پایگاه داده ساخته/به‌روز شد', true);

            $dbName = $post['db_name'] ?? 'faktoryar';
            $pdo->exec("USE `$dbName`");

            // کاربر مدیر — رفع V-03: رمز از کاربر گرفته می‌شود، نه مقدار سخت‌کدشده.
            // رفع V-19: سیاست رمز عبور سمت سرور (حداقل ۸ نویسه + ۱ حرف + ۱ رقم)
            $adminUser = $post['admin_user'] ?? 'admin';
            $adminPass = $post['admin_pass'] ?? '';
            $pwErrors = [];
            if (mb_strlen($adminPass) < 8) $pwErrors[] = 'حداقل ۸ نویسه';
            if (!preg_match('/\p{L}/u', $adminPass)) $pwErrors[] = 'حداقل ۱ حرف';
            if (!preg_match('/\d/u', $adminPass)) $pwErrors[] = 'حداقل ۱ رقم';
            if (!empty($pwErrors)) {
                throw new RuntimeException('گذرواژه مدیر ضعیف است: ' . implode('، ', $pwErrors));
            }
            $hash = password_hash($adminPass, PASSWORD_BCRYPT, ['cost' => 11]);
            $st = $pdo->prepare('SELECT id FROM fk_users WHERE username = ? LIMIT 1');
            $st->execute([$adminUser]);
            if ($st->fetch()) {
                // به‌روزرسانی + پرچم must_change_password برای الزام تغییر در اولین ورود
                $pdo->prepare('UPDATE fk_users SET password_hash = ?, role = "admin", active = 1, must_change_password = 1 WHERE username = ?')
                    ->execute([$hash, $adminUser]);
                say('گذرواژه کاربر مدیر به‌روز شد (الزام تغییر در اولین ورود)', true);
            } else {
                $pdo->prepare('INSERT INTO fk_users (username, name, password_hash, role, active, must_change_password) VALUES (?, ?, ?, "admin", 1, 1)')
                    ->execute([$adminUser, 'مدیر سیستم', $hash]);
                say('کاربر مدیر ساخته شد (الزام تغییر در اولین ورود)', true);
            }

            echo '<h3>اطلاعات اتصال (برای وارد کردن در سامانه)</h3>';
            echo '<table>';
            echo '<tr><th>آدرس سرور (baseUrl)</th><td><code>' . htmlspecialchars(rtrim(dirname($_SERVER['PHP_SELF'] ?? '/'), '/')) . '</code> — به‌همراه دامین کامل، مثلاً <code>https://example.com/faktoryar/server</code></td></tr>';
            echo '<tr><th>کلید API</th><td><code>' . htmlspecialchars($post['api_key'] ?? '') . '</code></td></tr>';
            echo '<tr><th>نام کاربری</th><td><code>' . htmlspecialchars($adminUser) . '</code></td></tr>';
            echo '<tr><th>گذرواژه</th><td><code>' . htmlspecialchars($adminPass) . '</code></td></tr>';
            echo '</table>';
            echo '<div class="note">⚠ گذرواژه مدیر را پس از اولین ورود تغییر دهید و فایل <code>install.php</code> را حذف کنید.</div>';

            $apiUrl = (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off' ? 'https://' : 'http://')
                . ($_SERVER['HTTP_HOST'] ?? 'localhost')
                . rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/') . '/api.php?action=ping';
            echo '<p style="margin-top:16px"><a class="btn" href="' . htmlspecialchars($apiUrl) . '" target="_blank">آزمون api.php?action=ping</a> ';
            echo '<a class="btn gray" href="?step=done">پایان</a></p>';
        } catch (Throwable $e) {
            say('خطا: ' . $e->getMessage(), false);
            echo '<p><a class="btn gray" href="?step=form">بازگشت و اصلاح</a></p>';
        }
    }
}

/* ============ گام ۴: پایان ============ */
elseif ($step === 'done') {
    echo '<h2>نصب کامل شد ✅</h2>';
    echo '<div class="step-list"><ol>';
    echo '<li>فایل <code>install.php</code> را حذف یا تغییرنام دهید.</li>';
    echo '<li>در سامانه (سمت کلاینت) به بخش «داده، پشتیبان و سرور ← اتصال به سرور» بروید.</li>';
    echo '<li>آدرس پوشه سرور و کلید API را وارد و «آزمون اتصال» را بزنید.</li>';
    echo '<li>با نام کاربری و گذرواژه وارد شوید (توکن نشست دریافت می‌شود).</li>';
    echo '<li>«همگام‌سازی کامل» را اجرا کنید تا داده‌های محلی روی سرور ذخیره شود.</li>';
    echo '<li>در صورت نیاز، «همگام‌سازی خودکار» را با فاصله زمانی دلخواه فعال کنید.</li>';
    echo '</ol></div>';
    echo '<div class="note">توصیه امنیتی: HTTPS را فعال کنید، <code>DEBUG_MODE</code> را <code>false</code> بگذارید و دامین‌های مجاز CORS را محدود کنید.</div>';
}

?>
</main>
</div>
</body>
</html>
