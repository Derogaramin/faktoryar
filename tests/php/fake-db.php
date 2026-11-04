<?php
/**
 * فاکتوریار — پایگاه داده ساختگی برای آزمون auth.php بدون MySQL
 * همان امضای کلاس Db واقعی را دارد و فقط پرس‌وجوهای استفاده‌شده در auth.php را پشتیبانی می‌کند.
 */

declare(strict_types=1);

if (!defined('API_KEY')) { define('API_KEY', 'TEST_API_KEY_0123456789abcdef0123456789abcdef'); }
if (!defined('TOKEN_SECRET')) { define('TOKEN_SECRET', 'TEST_TOKEN_SECRET_0123456789'); }
if (!defined('TOKEN_TTL')) { define('TOKEN_TTL', 3600); }
if (!defined('DEBUG_MODE')) { define('DEBUG_MODE', true); }

final class FakeStatement
{
    private array $rows;
    private int $affected;
    public function __construct(array $rows = [], int $affected = 0) { $this->rows = $rows; $this->affected = $affected; }
    public function fetch(): array|false { return $this->rows[0] ?? false; }
    public function fetchAll(): array { return $this->rows; }
    public function fetchColumn() { return $this->rows[0]['v'] ?? false; }
    public function rowCount(): int { return $this->affected; }
}

final class Db
{
    /** @var array<string,array<string,array>> */
    public static array $users = [];
    public static array $tokens = [];
    public static int $now = 0;
    public static array $log = [];

    public static function reset(): void
    {
        self::$users = [];
        self::$tokens = [];
        self::$now = time();
        self::$log = [];
    }

    public static function addUser(string $user, string $pass, string $role = 'admin', int $active = 1): void
    {
        self::$users[$user] = [
            'id' => count(self::$users) + 1,
            'username' => $user,
            'name' => $user . ' تست',
            'password_hash' => password_hash($pass, PASSWORD_BCRYPT, ['cost' => 4]),
            'role' => $role,
            'active' => $active,
            'last_login_at' => null,
            'login_count' => 0,
        ];
    }

    public static function pdo(): PDO { throw new RuntimeException('pdo() در آزمون پشتیبانی نمی‌شود'); }

    public static function run(string $sql, array $params = []): FakeStatement
    {
        self::$log[] = $sql;
        $s = preg_replace('/\s+/', ' ', trim($sql));

        if (str_starts_with($s, 'SELECT * FROM fk_users WHERE username = ?')) {
            $u = self::$users[$params[0] ?? ''] ?? null;
            return new FakeStatement($u ? [$u] : []);
        }
        if (str_starts_with($s, 'UPDATE fk_users SET last_login_at')) {
            foreach (self::$users as &$u) {
                if ((string)$u['id'] === (string)$params[0]) { $u['last_login_at'] = date('Y-m-d H:i:s', self::$now); $u['login_count']++; }
            }
            return new FakeStatement([], 1);
        }
        if (str_starts_with($s, 'INSERT INTO fk_tokens')) {
            self::$tokens[$params[0]] = [
                'id' => count(self::$tokens) + 1,
                'token_hash' => $params[0],
                'user_id' => $params[1],
                'expires_at_unix' => (int)$params[2],
                'expires_at' => date('Y-m-d H:i:s', (int)$params[2]),
                'revoked_at' => null,
                'last_ip' => $params[3] ?? null,
            ];
            return new FakeStatement([], 1);
        }
        if (str_starts_with($s, 'DELETE FROM fk_tokens WHERE expires_at < NOW()')) {
            $n = 0;
            foreach (self::$tokens as $k => $t) {
                if ($t['expires_at_unix'] < self::$now) { unset(self::$tokens[$k]); $n++; }
            }
            return new FakeStatement([], $n);
        }
        if (str_starts_with($s, 'SELECT id, revoked_at, expires_at FROM fk_tokens WHERE token_hash = ?')) {
            $t = self::$tokens[$params[0] ?? ''] ?? null;
            return new FakeStatement($t ? [['id' => $t['id'], 'revoked_at' => $t['revoked_at'], 'expires_at' => $t['expires_at']]] : []);
        }
        if (str_starts_with($s, 'UPDATE fk_tokens SET revoked_at = NOW() WHERE token_hash = ?')) {
            if (isset(self::$tokens[$params[0]])) { self::$tokens[$params[0]]['revoked_at'] = date('Y-m-d H:i:s', self::$now); return new FakeStatement([], 1); }
            return new FakeStatement([], 0);
        }
        throw new RuntimeException('پرس‌وجوی پشتیبانی‌نشده در آزمون: ' . $s);
    }

    public static function one(string $sql, array $params = []): ?array
    {
        $row = self::run($sql, $params)->fetch();
        return $row === false ? null : $row;
    }

    public static function all(string $sql, array $params = []): array
    {
        return self::run($sql, $params)->fetchAll();
    }

    public static function value(string $sql, array $params = [])
    {
        return self::run($sql, $params)->fetchColumn();
    }
}
