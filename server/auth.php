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
        $sent = $_SERVER['HTTP_X_API_KEY'] ?? '';
        if ($sent === '' && function_exists('getallheaders')) {
            $headers = getallheaders();
            foreach ([$headers['X-Api-Key'] ?? '', $headers['x-api-key'] ?? ''] as $h) {
                if ($h !== '') { $sent = $h; break; }
            }
        }
        if (!is_string($sent) || !hash_equals(API_KEY, trim($sent))) {
            Api::fail('کلید API نامعتبر یا ارسال نشده است', 401);
        }
    }

    /* ---------- ورود ---------- */
    public static function login(string $username, string $password): array
    {
        $username = trim($username);
        if ($username === '' || $password === '') {
            Api::fail('نام کاربری و گذرواژه الزامی است', 400);
        }
        $user = Db::one('SELECT * FROM fk_users WHERE username = ? LIMIT 1', [$username]);
        if (!$user || !self::verifyPassword($password, (string)$user['password_hash'])) {
            // پیام یکسان برای جلوگیری از کشف نام کاربری
            Api::fail('نام کاربری یا گذرواژه نادرست است', 401);
        }
        if ((int)$user['active'] !== 1) {
            Api::fail('این کاربر غیرفعال شده است', 403);
        }
        $token = self::issueToken((string)$user['id'], (string)$user['role'], (string)$user['username']);
        Db::run('UPDATE fk_users SET last_login_at = NOW(), login_count = login_count + 1 WHERE id = ?', [$user['id']]);
        return [
            'token' => $token,
            'user' => [
                'id' => $user['id'],
                'username' => $user['username'],
                'name' => $user['name'],
                'role' => $user['role'],
            ],
            'expiresAt' => date('c', time() + TOKEN_TTL),
        ];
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
            'INSERT INTO fk_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, FROM_UNIXTIME(?), NOW())',
            [hash('sha256', $token), $userId, $expires]
        );
        return $token;
    }

    public static function parseToken(?string $token): ?array
    {
        if (!$token || substr_count($token, '.') !== 1) {
            return null;
        }
        [$payload, $sig] = explode('.', $token);
        if (!hash_equals(hash_hmac('sha256', $payload, TOKEN_SECRET), $sig)) {
            return null;
        }
        $data = json_decode(base64_decode($payload) ?: '', true);
        if (!is_array($data) || empty($data['exp']) || (int)$data['exp'] < time()) {
            return null;
        }
        $row = Db::one('SELECT id FROM fk_tokens WHERE token_hash = ? AND revoked_at IS NULL LIMIT 1', [hash('sha256', $token)]);
        if (!$row) {
            return null;
        }
        return $data;
    }

    public static function currentUser(): ?array
    {
        $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
        if ($header === '' && function_exists('getallheaders')) {
            $h = getallheaders();
            $header = $h['Authorization'] ?? $h['authorization'] ?? '';
        }
        if (preg_match('/^Bearer\s+(.+)$/i', trim($header), $m)) {
            return self::parseToken($m[1]);
        }
        return null;
    }

    public static function logout(): bool
    {
        $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
        if (preg_match('/^Bearer\s+(.+)$/i', trim($header), $m)) {
            Db::run('UPDATE fk_tokens SET revoked_at = NOW() WHERE token_hash = ?', [hash('sha256', $m[1])]);
            return true;
        }
        return false;
    }

    /* ---------- کنترل دسترسی بر اساس نقش ---------- */
    private const LEVELS = ['viewer' => 10, 'sales' => 40, 'warehouse' => 50, 'accountant' => 70, 'admin' => 100];

    public static function requireRole(int $minLevel): void
    {
        $user = self::currentUser();
        if (!$user) {
            Api::fail('برای این عملیات باید وارد شوید (توکن معتبر نیست)', 401);
        }
        $level = self::LEVELS[$user['role'] ?? ''] ?? 0;
        if ($level < $minLevel) {
            Api::fail('سطح دسترسی برای این عملیات کافی نیست', 403);
        }
    }

    public static function level(?string $role): int
    {
        return self::LEVELS[$role ?? ''] ?? 0;
    }
}
