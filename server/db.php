<?php
/**
 * فاکتوریار — لایه پایگاه داده (PDO)
 * همه پرس‌وجوها با Prepared Statement انجام می‌شوند (محافظت در برابر SQL Injection).
 */

declare(strict_types=1);
require_once __DIR__ . '/config.php';

final class Db
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        if (self::$pdo instanceof PDO) {
            return self::$pdo;
        }
        $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=%s', DB_HOST, DB_PORT, DB_NAME, DB_CHARSET);
        try {
            self::$pdo = new PDO($dsn, DB_USER, DB_PASS, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::MYSQL_ATTR_INIT_COMMAND => "SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci",
            ]);
        } catch (PDOException $e) {
            Api::fail('خطا در اتصال به پایگاه داده' . (DEBUG_MODE ? ': ' . $e->getMessage() : ''), 500);
        }
        return self::$pdo;
    }

    /** اجرای پرس‌وجو با پارامترها */
    public static function run(string $sql, array $params = []): PDOStatement
    {
        $st = self::pdo()->prepare($sql);
        foreach ($params as $k => $v) {
            $key = is_int($k) ? $k + 1 : $k;
            $type = is_int($v) ? PDO::PARAM_INT : (is_bool($v) ? PDO::PARAM_BOOL : PDO::PARAM_STR);
            $st->bindValue($key, is_bool($v) ? ($v ? 1 : 0) : $v, $type);
        }
        $st->execute();
        self::$lastStmt = $st;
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

    /** آخرین ID درج‌شده (پشتیبانی از issueApiKey در auth.php). */
    public static function lastInsertId(): string
    {
        return (string)self::pdo()->lastInsertId();
    }

    /** تعداد ردیف‌های تحت تأثیر آخرین پرس‌وجو (پشتیبانی از revokeApiKey). */
    public static function rowCount(): int
    {
        // آخرین statement ذخیره‌شده را برمی‌گرداند
        return self::$lastStmt ? self::$lastStmt->rowCount() : 0;
    }

    private static ?PDOStatement $lastStmt = null;
}
