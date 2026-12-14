<?php
/**
 * فاکتوریار — احراز هویت و کنترل دسترسی سمت سرور
 * - کلید API اشتراکی (X-API-Key) برای همه درخواست‌ها الزامی است
 * - ورود کاربر → توکن نشست امضاشده (HMAC) با عمر محدود
 */

declare(strict_types=1);
require_once __DIR__ . '/db.php';

final class Auth
{
    /* ---------- کلید API ---------- */
    public static function checkApiKey(): void
    {
        $sent = self::header('X-API-Key');
        if ($sent === '') {
            Api::fail('کلید API ارسال نشده است', 401, 'no_api_key');
        }
        // رفع V-11: کلید API اشتراکی (API_KEY جهانی) حذف شد.
        // هر کلاینت باید کلید مستقل خود را از fk_api_keys داشته باشد.
        // کلید جهانی backward-compat فقط در صورتی پذیرفته می‌شود که صریحاً
        // با define('ALLOW_LEGACY_API_KEY', true) فعال شده باشد (برای مهاجرت).
        $hash = hash('sha256', $sent);
        $row = Db::one(
            'SELECT id, expires_at, revoked_at FROM fk_api_keys WHERE key_hash = ? LIMIT 1',
            [$hash]
        );
        if (!$row) {
            // backward-compat فقط در صورت فعال‌سازی صریح (مهاجرت تدریجی)
            if (defined('ALLOW_LEGACY_API_KEY') && ALLOW_LEGACY_API_KEY === true && defined('API_KEY') && API_KEY !== '' && API_KEY !== 'CHANGE_ME_TO_A_LONG_RANDOM_STRING_64_CHARS' && hash_equals(API_KEY, $sent)) {
                return;
            }
            Api::fail('کلید API نامعتبر است', 401, 'bad_api_key');
        }
        if ($row['revoked_at'] !== null) {
            Api::fail('کلید API ابطال شده است', 401, 'revoked_api_key');
        }
        if ($row['expires_at'] !== null && strtotime((string)$row['expires_at']) < time()) {
            Api::fail('کلید API منقضی شده است', 401, 'expired_api_key');
        }
        // به‌روزرسانی آمار استفاده (best-effort، بدون توقف در صورت خطا)
        try {
            $ip = substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45);
            Db::run(
                'UPDATE fk_api_keys SET last_used_at = NOW(), last_ip = ?, use_count = use_count + 1 WHERE id = ?',
                [$ip, $row['id']]
            );
        } catch (Throwable $e) { /* best-effort */ }
    }

    /**
     * رفع V-11: صدور کلید API مستقل برای یک کلاینت.
     * کلید به‌صورت plaintext یک‌بار به کاربر نشان داده می‌شود و سپس فقط هش آن
     * ذخیره می‌شود. فرمت کلید: fk_live_<48 hex> (طول کل: ۵۶ نویسه).
     *
     * @return array{key: string, id: int, label: string, createdAt: string}
     */
    public static function issueApiKey(string $label, ?int $userId = null, ?string $deviceId = null, ?int $ttlDays = null): array
    {
        $label = trim($label);
        if ($label === '') {
            Api::fail('برچسب کلید الزامی است', 400);
        }
        $plain = 'fk_live_' . bin2hex(random_bytes(24));
        $hash = hash('sha256', $plain);
        $prefix = substr($plain, 0, 12);
        $expires = $ttlDays ? date('Y-m-d H:i:s', time() + $ttlDays * 86400) : null;
        Db::run(
            'INSERT INTO fk_api_keys (key_hash, key_prefix, label, device_id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NOW())',
            [$hash, $prefix, $label, $deviceId, $userId, $expires]
        );
        $id = (int)Db::lastInsertId();
        return [
            'key' => $plain,
            'id' => $id,
            'label' => $label,
            'prefix' => $prefix,
            'expiresAt' => $expires,
            'createdAt' => date('c'),
            'note' => 'این کلید فقط یک‌بار نشان داده می‌شود. آن را در جای امن ذخیره کنید.',
        ];
    }

    /** ابطال یک کلید API مستقل (رفع V-11). */
    public static function revokeApiKey(int $id): bool
    {
        Db::run('UPDATE fk_api_keys SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL', [$id]);
        return Db::rowCount() > 0;
    }

    /** فهرست کلیدهای API (بدون خود کلیدها — فقط prefix و metadata). */
    public static function listApiKeys(): array
    {
        return Db::all(
            'SELECT id, key_prefix, label, device_id, user_id, created_at, expires_at, revoked_at, last_used_at, last_ip, use_count FROM fk_api_keys ORDER BY created_at DESC LIMIT 200'
        );
    }

    /**
     * خواندن یک هدر به‌شکل پایدار بین Apache/Nginx/LiteSpeed/CGI/FastCGI
     * (رفع C-32: در بعضی هاست‌ها هدر Authorization دور ریخته می‌شود)
     */
    public static function header(string $name): string
    {
        $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
        foreach ([$key, 'REDIRECT_' . $key] as $k) {
            $v = $_SERVER[$k] ?? '';
            if (is_string($v) && $v !== '') {
                return trim($v);
            }
        }
        if (function_exists('getallheaders')) {
            $headers = @getallheaders();
            if (is_array($headers)) {
                foreach ($headers as $hk => $hv) {
                    if (strcasecmp($hk, $name) === 0 && is_string($hv) && $hv !== '') {
                        return trim($hv);
                    }
                }
            }
        }
        // برخی پیکربندی‌ها هدر را با نام جایگزین منتقل می‌کنند
        if (strcasecmp($name, 'Authorization') === 0) {
            $alt = $_SERVER['HTTP_X_AUTH_TOKEN'] ?? '';
            if (is_string($alt) && $alt !== '') {
                return 'Bearer ' . trim($alt);
            }
        }
        return '';
    }

    /* ---------- ورود ---------- */
    /** حد آستانه‌ی قفل حساب و مدت قفل */
    private const LOCKOUT_THRESHOLD = 5;
    private const LOCKOUT_DURATION_SEC = 900; // ۱۵ دقیقه

    public static function login(string $username, string $password): array
    {
        $username = trim($username);
        if ($username === '' || $password === '') {
            Api::fail('نام کاربری و گذرواژه الزامی است', 400);
        }
        $user = Db::one('SELECT * FROM fk_users WHERE username = ? LIMIT 1', [$username]);

        // رفع V-17: بررسی قفل حساب پس از تلاش‌های ناموفق متوالی
        if ($user && !empty($user['locked_until']) && strtotime((string)$user['locked_until']) > time()) {
            $remaining = strtotime((string)$user['locked_until']) - time();
            self::audit((string)$username, 'failed_login', null, null, ['reason' => 'account_locked', 'remaining_sec' => $remaining], false);
            Api::fail('این حساب پس از تلاش‌های ناموفق متوالی قفل شده است. ' . ceil($remaining / 60) . ' دقیقه دیگر تلاش کنید.', 429, 'account_locked');
        }

        if (!$user || !self::verifyPassword($password, (string)$user['password_hash'])) {
            // پیام یکسان برای جلوگیری از کشف نام کاربری
            self::audit((string)$username, 'failed_login', null, null, ['reason' => 'bad_credentials'], false);
            // رفع V-17: شمارش تلاش ناموفق و قفل حساب
            if ($user) {
                try {
                    Db::run('UPDATE fk_users SET failed_login_count = failed_login_count + 1 WHERE username = ?', [$username]);
                } catch (Throwable $e) { /* best-effort */ }
            }
            Api::fail('نام کاربری یا گذرواژه نادرست است', 401);
        }
        if ((int)$user['active'] !== 1) {
            self::audit((string)$username, 'failed_login', null, null, ['reason' => 'inactive'], false);
            Api::fail('این کاربر غیرفعال شده است', 403);
        }
        // رفع V-17: ورود موفق → صفر کردن شمارش تلاش‌های ناموفق
        try {
            Db::run('UPDATE fk_users SET failed_login_count = 0, locked_until = NULL WHERE id = ?', [$user['id']]);
        } catch (Throwable $e) { /* best-effort: ستون‌ها ممکن است در نصب قدیم نباشند */ }

        $token = self::issueToken((string)$user['id'], (string)$user['role'], (string)$user['username']);
        Db::run('UPDATE fk_users SET last_login_at = NOW(), login_count = login_count + 1 WHERE id = ?', [$user['id']]);
        self::audit((string)$username, 'login', (int)$user['id'], null, ['role' => (string)$user['role']], true);
        return [
            'token' => $token,
            'user' => [
                'id' => $user['id'],
                'username' => $user['username'],
                'name' => $user['name'],
                'role' => $user['role'],
                'mustChangePassword' => (int)($user['must_change_password'] ?? 0) === 1,
            ],
            'expiresAt' => date('c', time() + TOKEN_TTL),
        ];
    }

    /**
     * ثبت رویداد در fk_audit_log (رفع V-16).
     * اگر جدول وجود نداشت (مثلاً پیش از migrate)، خطا خاموش بلعیده می‌شود
     * تا جلوی ورود کاربر را نگیرد. در نصب‌های جدید، schema.sql این جدول را می‌سازد.
     */
    public static function audit(string $username, string $action, ?int $userId = null, ?string $entity = null, ?array $detail = null, bool $ok = true): void
    {
        try {
            $ip = substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45);
            $deviceId = substr((string)($_SERVER['HTTP_X_DEVICE_ID'] ?? ''), 0, 64) ?: 'unknown';
            Db::run(
                'INSERT INTO fk_audit_log (at, user_id, username, device_id, ip, action, entity, detail, ok) VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?, ?)',
                [$userId, $username, $deviceId, $ip, $action, $entity, $detail ? json_encode($detail, JSON_UNESCAPED_UNICODE) : null, $ok ? 1 : 0]
            );
        } catch (Throwable $e) {
            // جدول ممکن است وجود نداشته باشد (نصب قدیمی)؛ لاگ حسابرسی نباید جلوی
            // عملیات اصلی را بگیرد. در DEBUG_MODE خطا چاپ می‌شود.
            if (defined('DEBUG_MODE') && DEBUG_MODE) {
                error_log('[audit] ' . $e->getMessage());
            }
        }
    }

    public static function verifyPassword(string $plain, string $hash): bool
    {
        if ($hash === '') {
            return false;
        }
        return password_verify($plain, $hash);
    }

    public static function hashPassword(string $plain): string
    {
        return password_hash($plain, PASSWORD_BCRYPT, ['cost' => 11]);
    }

    /**
     * رفع V-19: سیاست رمز عبور — حداقل ۸ نویسه + ۱ حرف + ۱ رقم.
     * در install.php (ایجاد کاربر) و change_password (تغییر رمز) فراخوانی می‌شود.
     * @return array{ok: bool, errors: string[]}
     */
    public static function validatePasswordPolicy(string $plain): array
    {
        $errors = [];
        if (mb_strlen($plain) < 8) {
            $errors[] = 'حداقل ۸ نویسه';
        }
        if (!preg_match('/\p{L}/u', $plain)) {
            $errors[] = 'حداقل ۱ حرف';
        }
        if (!preg_match('/\d/u', $plain)) {
            $errors[] = 'حداقل ۱ رقم';
        }
        return ['ok' => empty($errors), 'errors' => $errors];
    }

    /**
     * اعتبارسنجی رمز و در صورت نامعتبر بودن، Api::fail.
     */
    public static function assertPasswordPolicy(string $plain): void
    {
        $check = self::validatePasswordPolicy($plain);
        if (!$check['ok']) {
            Api::fail('رمز عبور ضعیف است: ' . implode('، ', $check['errors']), 400, 'weak_password');
        }
    }

    /* ---------- توکن ---------- */
    private static function issueToken(string $userId, string $role, string $username): string
    {
        $random = bin2hex(random_bytes(24));
        $expires = time() + TOKEN_TTL;
        $payload = base64_encode(json_encode([
            'uid' => $userId, 'role' => $role, 'user' => $username,
            'exp' => $expires, 'rnd' => $random,
        ], JSON_UNESCAPED_UNICODE));
        $sig = hash_hmac('sha256', $payload, TOKEN_SECRET);
        $token = $payload . '.' . $sig;
        Db::run(
            'INSERT INTO fk_tokens (token_hash, user_id, expires_at, created_at, last_ip) VALUES (?, ?, FROM_UNIXTIME(?), NOW(), ?)',
            [hash('sha256', $token), $userId, $expires, substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45)]
        );
        // پاک‌سازی توکن‌های منقضی (سبک و بدون نیاز به کرون)
        Db::run('DELETE FROM fk_tokens WHERE expires_at < NOW()');
        return $token;
    }

    /** استخراج توکن از مسیرهای امن: Authorization، X-Auth-Token، بدنه POST.
     *  رفع V-09: مسیر ?token= در query string حذف شد. توکن در URL می‌تواند به
     *  access log وب‌سرور، تاریخچه‌ی مرورگر، و هدر Referer به سایت‌های خارجی
     *  نشت کند. در صورت نیاز به پاس توکن در URL (مانند دانلود مستقیم)، کلاینت
     *  باید یک توکن کوتاه‌عمر با scope محدود صادر کند (در نسخه‌های بعدی). */
    public static function bearerToken(): string
    {
        $header = self::header('Authorization');
        if ($header !== '' && preg_match('/^Bearer\s+(.+)$/i', $header, $m)) {
            return trim($m[1]);
        }
        $alt = self::header('X-Auth-Token');
        if ($alt !== '') {
            return $alt;
        }
        $body = $GLOBALS['FK_INPUT'] ?? null;
        if (is_array($body) && isset($body['token']) && is_string($body['token']) && $body['token'] !== '') {
            return trim($body['token']);
        }
        return '';
    }

    /**
     * بررسی دقیق توکن به‌جای صرفاً «معتبر/نامعتبر»
     * @return array{state:string, data:?array, expiresAt:int}
     * state: none|malformed|bad_signature|expired|revoked|unknown|ok
     */
    public static function inspectToken(?string $token = null): array
    {
        $token = $token === null ? self::bearerToken() : $token;
        if ($token === '') {
            return ['state' => 'none', 'data' => null, 'expiresAt' => 0];
        }
        if (substr_count($token, '.') !== 1) {
            return ['state' => 'malformed', 'data' => null, 'expiresAt' => 0];
        }
        [$payload, $sig] = explode('.', $token);
        if (!hash_equals(hash_hmac('sha256', $payload, TOKEN_SECRET), $sig)) {
            return ['state' => 'bad_signature', 'data' => null, 'expiresAt' => 0];
        }
        $data = json_decode(base64_decode($payload) ?: '', true);
        if (!is_array($data) || empty($data['exp'])) {
            return ['state' => 'malformed', 'data' => null, 'expiresAt' => 0];
        }
        $exp = (int)$data['exp'];
        if ($exp < time()) {
            return ['state' => 'expired', 'data' => $data, 'expiresAt' => $exp];
        }
        $row = Db::one('SELECT id, revoked_at, expires_at FROM fk_tokens WHERE token_hash = ? LIMIT 1', [hash('sha256', $token)]);
        if (!$row) {
            // توکن امضا معتبر است ولی در پایگاه داده نیست (مثلاً پاک‌سازی یا تغییر TOKEN_SECRET)
            return ['state' => 'unknown', 'data' => $data, 'expiresAt' => $exp];
        }
        if ($row['revoked_at'] !== null) {
            return ['state' => 'revoked', 'data' => $data, 'expiresAt' => $exp];
        }
        if (strtotime((string)$row['expires_at']) < time()) {
            return ['state' => 'expired', 'data' => $data, 'expiresAt' => $exp];
        }
        return ['state' => 'ok', 'data' => $data, 'expiresAt' => $exp];
    }

    public static function parseToken(?string $token = null): ?array
    {
        $r = self::inspectToken($token);
        return $r['state'] === 'ok' ? $r['data'] : null;
    }

    public static function currentUser(): ?array
    {
        return self::parseToken();
    }

    /** وضعیت کنونی نشست برای action=me و action=verify */
    public static function sessionInfo(): array
    {
        $r = self::inspectToken();
        return [
            'valid' => $r['state'] === 'ok',
            'state' => $r['state'],
            'user' => $r['state'] === 'ok' ? ($r['data']['user'] ?? '') : '',
            'role' => $r['state'] === 'ok' ? ($r['data']['role'] ?? '') : '',
            'expiresAt' => $r['expiresAt'] ? date('c', $r['expiresAt']) : null,
            'ttlSeconds' => $r['expiresAt'] ? max(0, $r['expiresAt'] - time()) : 0,
        ];
    }

    public static function logout(): bool
    {
        $token = self::bearerToken();
        if ($token !== '') {
            $parsed = self::parseToken($token);
            Db::run('UPDATE fk_tokens SET revoked_at = NOW() WHERE token_hash = ?', [hash('sha256', $token)]);
            if ($parsed) {
                $uid = (int)($parsed['uid'] ?? 0) ?: null;
                self::audit((string)($parsed['user'] ?? ''), 'logout', $uid, null, null, true);
            }
            return true;
        }
        return false;
    }

    /* ---------- کنترل دسترسی بر اساس نقش ---------- */
    private const LEVELS = ['viewer' => 10, 'sales' => 40, 'warehouse' => 50, 'accountant' => 70, 'admin' => 100];

    public static function requireRole(int $minLevel): void
    {
        $r = self::inspectToken();
        if ($r['state'] !== 'ok') {
            $msgs = [
                'none'          => 'برای این عملیات باید وارد شوید (توکنی ارسال نشده است)',
                'malformed'     => 'توکن ارسالی نامعتبر است',
                'bad_signature' => 'امضای توکن با TOKEN_SECRET سرور نمی‌خواند (توکن معتبر نیست)',
                'expired'       => 'توکن منقضی شده است — دوباره وارد شوید',
                'revoked'       => 'توکن باطل شده است — دوباره وارد شوید',
                'unknown'       => 'توکن در پایگاه داده سرور یافت نشد (احتمالاً پاک‌سازی شده یا TOKEN_SECRET تغییر کرده است)',
            ];
            Api::fail($msgs[$r['state']] ?? 'برای این عملیات باید وارد شوید (توکن معتبر نیست)', 401, $r['state'] === 'none' ? 'no_token' : $r['state'] . '_token');
        }
        $user = $r['data'];
        $level = self::LEVELS[$user['role'] ?? ''] ?? 0;
        if ($level < $minLevel) {
            Api::fail('سطح دسترسی برای این عملیات کافی نیست (نقش: ' . ($user['role'] ?? '—') . ')', 403, 'insufficient_role');
        }
    }

    public static function level(?string $role): int
    {
        return self::LEVELS[$role ?? ''] ?? 0;
    }
}
