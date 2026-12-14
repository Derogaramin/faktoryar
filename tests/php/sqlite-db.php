<?php
/**
 * فاکتوریار — لایه پایگاه داده SQLite برای آزمون یکپارچگی
 * ------------------------------------------------------------------
 * همان رابط کلاس Db واقعی (server/db.php) را دارد تا بتوان api.php و auth.php
 * واقعی را بدون MySQL اجرا کرد. پرس‌وجوهای MySQL-محور به SQLite ترجمه می‌شوند.
 * فقط برای آزمون — در محیط عملیاتی server/db.php استفاده می‌شود.
 */

declare(strict_types=1);

// پیکربندی (ثابت‌ها) باید پیش از این فایل بارگذاری شود؛ در آزمون یکپارچگی
// integration-config.php به‌جای server/config.php کپی می‌شود. اگر api.php مستقیم
// اجرا شود هم اینجا config.php را می‌خوانیم تا ثابت‌ها تعریف‌شده باشند.
require_once __DIR__ . '/config.php';

final class Db
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        if (self::$pdo instanceof PDO) {
            return self::$pdo;
        }
        $file = __DIR__ . '/fk_test.sqlite';
        try {
            self::$pdo = new PDO('sqlite:' . $file, null, null, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            ]);
            self::$pdo->exec('PRAGMA journal_mode = MEMORY');
            self::$pdo->exec('PRAGMA synchronous = OFF');
            self::schema();
        } catch (PDOException $e) {
            Api::fail('خطا در اتصال به پایگاه داده آزمون: ' . $e->getMessage(), 500, 'db_error');
        }
        return self::$pdo;
    }

    private static function schema(): void
    {
        $p = self::$pdo;
        $p->exec('CREATE TABLE IF NOT EXISTS fk_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, ext_id TEXT NOT NULL,
            payload TEXT NOT NULL, name TEXT, updated_at TEXT NOT NULL, created_at TEXT NOT NULL,
            device_id TEXT NOT NULL DEFAULT "server", deleted INTEGER NOT NULL DEFAULT 0,
            rev INTEGER NOT NULL DEFAULT 1, UNIQUE(entity, ext_id))');
        $p->exec('CREATE TABLE IF NOT EXISTS fk_users (
            id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL DEFAULT "",
            password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT "viewer", email TEXT,
            active INTEGER NOT NULL DEFAULT 1, must_change_password INTEGER NOT NULL DEFAULT 0,
            last_login_at TEXT, login_count INTEGER NOT NULL DEFAULT 0,
            failed_login_count INTEGER NOT NULL DEFAULT 0, locked_until TEXT,
            created_at TEXT, updated_at TEXT)');
        $p->exec('CREATE TABLE IF NOT EXISTS fk_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT UNIQUE NOT NULL, user_id INTEGER NOT NULL,
            created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, last_ip TEXT)');
        $p->exec('CREATE TABLE IF NOT EXISTS fk_sync_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, sent_count INTEGER NOT NULL DEFAULT 0,
            received_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)');
        $p->exec('CREATE TABLE IF NOT EXISTS fk_backups (
            id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL DEFAULT "unknown", note TEXT,
            payload BLOB NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, compressed INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL)');
        // رفع V-11/V-16: جداول امنیتی برای integration test
        $p->exec('CREATE TABLE IF NOT EXISTS fk_api_keys (
            id INTEGER PRIMARY KEY AUTOINCREMENT, key_hash TEXT UNIQUE NOT NULL, key_prefix TEXT,
            label TEXT, device_id TEXT, user_id INTEGER, expires_at TEXT, revoked_at TEXT,
            last_used_at TEXT, last_ip TEXT, use_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
        $p->exec('CREATE TABLE IF NOT EXISTS fk_audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            user_id INTEGER, username TEXT, device_id TEXT, ip TEXT,
            action TEXT NOT NULL, entity TEXT, detail TEXT, ok INTEGER NOT NULL DEFAULT 1)');
        $p->exec('CREATE TABLE IF NOT EXISTS fk_settings (
            id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL DEFAULT "global",
            key_name TEXT NOT NULL, value TEXT, updated_by INTEGER,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(scope, key_name))');

        // کاربران آزمون (اگر نبودند)
        $st = $p->prepare('SELECT COUNT(*) AS c FROM fk_users');
        $st->execute();
        if ((int)($st->fetch()['c'] ?? 0) === 0) {
            $ins = $p->prepare('INSERT INTO fk_users (username, name, password_hash, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, datetime("now"), datetime("now"))');
            $ins->execute(['admin', 'مدیر آزمون', password_hash('Admin@1404', PASSWORD_BCRYPT, ['cost' => 8]), 'admin']);
            $ins->execute(['sales1', 'فروشنده آزمون', password_hash('Sales@1404', PASSWORD_BCRYPT, ['cost' => 8]), 'sales']);
            $ins->execute(['viewer1', 'ناظر آزمون', password_hash('Viewer@1404', PASSWORD_BCRYPT, ['cost' => 8]), 'viewer']);
        }
    }

    /** ترجمه ساختارهای MySQL به SQLite */
    private static function translate(string $sql): string
    {
        if (stripos($sql, 'information_schema') !== false) {
            return 'SELECT 0 AS v';   // حجم پایگاه داده در آزمون معنا ندارد
        }
        $s = str_ireplace('FROM_UNIXTIME(?)', "datetime(?, 'unixepoch')", $sql);
        $s = str_ireplace('UNIX_TIMESTAMP(updated_at)', "CAST(strftime('%s', updated_at) AS INTEGER)", $s);
        $s = str_ireplace('NOW()', "datetime('now')", $s);
        return $s;
    }

    /**
     * شمارش جای‌نگهدارهای `?` در یک پرس‌وجو (خارج از رشته‌های نقل‌قولی).
     * ترجمه MySQL→SQLite ممکن است جای‌نگهدارها را حذف کند (مثل information_schema)؛
     * در آن صورت مقیدکردن پارامتر اضافی خطای «column index out of range» می‌دهد.
     */
    private static function countPlaceholders(string $sql): int
    {
        $n = 0;
        $inStr = false;
        $len = strlen($sql);
        for ($i = 0; $i < $len; $i++) {
            $c = $sql[$i];
            if ($c === "'" || $c === '"') {
                // '' یا "" = نقل‌قول فرار داخل رشته
                if ($inStr && $i + 1 < $len && $sql[$i + 1] === $c) { $i++; continue; }
                $inStr = !$inStr;
                continue;
            }
            if (!$inStr && $c === '?') { $n++; }
        }
        return $n;
    }

    public static function run(string $sql, array $params = []): PDOStatement
    {
        $translated = self::translate($sql);
        $st = self::pdo()->prepare($translated);

        // اگر ترجمه جای‌نگهدارها را حذف کرد، فقط تا همان تعداد مقید کن
        $have = self::countPlaceholders($translated);
        if ($params && $have < count($params)) {
            $params = array_slice(array_values($params), 0, $have);
        }

        foreach ($params as $k => $v) {
            $key = is_int($k) ? $k + 1 : $k;
            $type = is_int($v) ? PDO::PARAM_INT : (is_bool($v) ? PDO::PARAM_BOOL : PDO::PARAM_STR);
            $st->bindValue($key, is_bool($v) ? ($v ? 1 : 0) : $v, $type);
        }
        $st->execute();
        return $st;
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
        $v = self::run($sql, $params)->fetchColumn();
        return $v === false ? null : $v;
    }
}
