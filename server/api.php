<?php
/**
 * فاکتوریار — نقطه ورود REST API
 * ------------------------------------------------------------------
 * همه درخواست‌ها به این فایل می‌آیند و با پارامتر action مسیریابی می‌شوند.
 * مستندات کامل: docs/API.md
 */

declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth.php';

final class Api
{
    public static function run(): void
    {
        self::sendCors();
        self::guardMethod();
        self::rateLimit();

        $action = strtolower(trim((string)($_GET['action'] ?? 'ping')));

        // عملیات‌های بدون نیاز به کلید API
        if ($action === 'ping') {
            self::ok([
                'app' => 'faktoryar-api',
                'version' => APP_VERSION,
                'time' => date('c'),
                'php' => PHP_VERSION,
                'db' => self::dbCheck(),
            ]);
        }

        // بقیه عملیات‌ها کلید API می‌خواهند
        Auth::checkApiKey();
        $input = self::readJson();

        switch ($action) {
            case 'login':
                $u = $input['username'] ?? '';
                $p = $input['password'] ?? '';
                // پشتیبان: اگر توکن در بدنه نبود، از query هم خوانده شود
                $res = Auth::login(is_string($u) ? $u : '', is_string($p) ? $p : '');
                $res['ttlSeconds'] = TOKEN_TTL;
                $res['serverTime'] = date('c');
                self::ok($res);
                break;

            case 'logout':
                Auth::logout();
                self::ok(['loggedOut' => true]);
                break;

            case 'me':
                // همیشه 200؛ وضعیت توکن در بدنه گزارش می‌شود تا کلاینت بتواند تصمیم بگیرد
                $session = Auth::sessionInfo();
                self::ok([
                    'user' => $session['valid'] ? Auth::currentUser() : null,
                    'session' => $session,
                    'serverTime' => date('c'),
                ]);
                break;

            case 'verify':
                // بررسی سلامت پیکربندی: کلید API پذیرفته شده (چون تا اینجا رسیده‌ایم)،
                // وضعیت توکن و سلامت پایگاه داده گزارش می‌شود.
                self::ok([
                    'apiKey' => true,
                    'session' => Auth::sessionInfo(),
                    'db' => self::dbCheck(),
                    'serverTime' => date('c'),
                    'appVersion' => APP_VERSION,
                ]);
                break;

            case 'stats':
                self::ok(self::stats());
                break;

            case 'entities':
                self::ok(self::listEntities($input));
                break;

            case 'create':
                Auth::requireRole(40);
                self::ok(self::upsert($input, true));
                break;

            case 'update':
                Auth::requireRole(40);
                self::ok(self::upsert($input, false));
                break;

            case 'delete':
                Auth::requireRole(70);
                self::ok(self::delete($input));
                break;

            case 'get':
                self::ok(self::getRecord($input));
                break;

            case 'sync':
                Auth::requireRole(40);
                self::ok(self::sync($input));
                break;

            case 'backup_push':
                Auth::requireRole(70);
                self::ok(self::backupPush($input));
                break;

            case 'backup_pull':
                Auth::requireRole(70);
                self::ok(self::backupPull($_GET['id'] ?? null));
                break;

            case 'backup_list':
                Auth::requireRole(70);
                self::ok(['items' => Db::all('SELECT id, device_id, note, size_bytes, created_at FROM fk_backups ORDER BY created_at DESC LIMIT 50')]);
                break;

            default:
                self::fail('عملیات ناشناخته: ' . $action, 400);
        }
    }

    /* ================ دریافت یک رکورد (برای حل تعارض) ================ */
    private static function getRecord(array $in): array
    {
        $entity = self::str($_GET['entity'] ?? ($in['entity'] ?? ''), 32);
        if (!in_array($entity, ALLOWED_ENTITIES, true)) {
            self::fail('موجودیت نامعتبر', 400);
        }
        $id = self::str($_GET['id'] ?? ($in['id'] ?? ''), 64);
        if ($id === '') {
            self::fail('شناسه رکورد الزامی است', 400);
        }
        $row = Db::one('SELECT payload, deleted, updated_at, device_id FROM fk_records WHERE entity = ? AND ext_id = ? LIMIT 1', [$entity, $id]);
        if (!$row) {
            self::fail('رکورد یافت نشد', 404);
        }
        $data = json_decode((string)$row['payload'], true);
        return [
            'entity' => $entity,
            'id' => $id,
            'data' => is_array($data) ? $data : null,
            'deleted' => (int)$row['deleted'] === 1,
            'updatedAt' => $row['updated_at'],
            'deviceId' => $row['device_id'],
        ];
    }

    /* ================ همگام‌سازی ================ */
    private static function sync(array $in): array
    {
        $deviceId = self::str($in['deviceId'] ?? '', 64) ?: 'unknown';
        $since = self::str($in['since'] ?? '', 40);
        $full = !empty($in['full']);
        $changes = $in['changes'] ?? [];
        if (!is_array($changes)) {
            self::fail('changes باید آرایه باشد', 400);
        }
        if (count($changes) > MAX_SYNC_ROWS) {
            self::fail('تعداد تغییرات بیش از حد مجاز است', 413);
        }

        $applied = 0; $skipped = 0; $conflicts = [];
        $pdo = Db::pdo();
        $pdo->beginTransaction();
        try {
            foreach ($changes as $ch) {
                if (!is_array($ch)) { $skipped++; continue; }
                $entity = self::str($ch['entity'] ?? '', 32);
                if (!in_array($entity, ALLOWED_ENTITIES, true)) { $skipped++; continue; }
                $data = $ch['data'] ?? null;
                $extId = self::str($ch['id'] ?? ($data['id'] ?? ''), 64);
                if ($extId === '') { $skipped++; continue; }
                $op = ($ch['op'] ?? 'upsert') === 'delete' ? 'delete' : 'upsert';
                $updatedAt = self::str($ch['at'] ?? ($data['updatedAt'] ?? date('c')), 40);

                if ($op === 'delete') {
                    Db::run('UPDATE fk_records SET deleted = 1, updated_at = ?, device_id = ? WHERE entity = ? AND ext_id = ?',
                        [date('Y-m-d H:i:s'), $deviceId, $entity, $extId]);
                    $applied++;
                    continue;
                }
                if (!is_array($data)) { $skipped++; continue; }

                $payload = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                if ($payload === false || strlen($payload) > MAX_BODY_BYTES) { $skipped++; continue; }

                $existing = Db::one('SELECT id, updated_at, device_id FROM fk_records WHERE entity = ? AND ext_id = ? LIMIT 1', [$entity, $extId]);
                if ($existing && $existing['device_id'] !== $deviceId && $full === false) {
                    // مقایسه زمان به‌روزرسانی برای حل تعارض (آخرین نوشتن برنده)
                    if (strtotime((string)$existing['updated_at']) > strtotime($updatedAt)) {
                        $conflicts[] = ['entity' => $entity, 'id' => $extId, 'reason' => 'server_newer'];
                        $skipped++;
                        continue;
                    }
                }
                $name = self::str($data['name'] ?? $data['docNumber'] ?? '', 255);
                if ($existing) {
                    Db::run('UPDATE fk_records SET payload = ?, name = ?, updated_at = ?, device_id = ?, deleted = 0, rev = rev + 1 WHERE id = ?',
                        [$payload, $name, date('Y-m-d H:i:s', strtotime($updatedAt) ?: time()), $deviceId, $existing['id']]);
                } else {
                    Db::run('INSERT INTO fk_records (entity, ext_id, payload, name, updated_at, device_id, created_at, rev)
                             VALUES (?, ?, ?, ?, ?, ?, NOW(), 1)',
                        [$entity, $extId, $payload, $name, date('Y-m-d H:i:s', strtotime($updatedAt) ?: time()), $deviceId]);
                }
                $applied++;
            }

            // تغییرات سمت سرور برای ارسال به کلاینت
            $out = [];
            if ($since !== '') {
                $ts = strtotime($since);
                if ($ts === false) { $ts = 0; }
                $rows = Db::all(
                    'SELECT entity, ext_id, payload, deleted, updated_at FROM fk_records
                     WHERE (UNIX_TIMESTAMP(updated_at) > ? OR created_at > FROM_UNIXTIME(?)) AND device_id <> ?
                     ORDER BY updated_at ASC LIMIT ' . (int)MAX_SYNC_ROWS,
                    [$ts, $ts, $deviceId]
                );
            } else {
                $rows = Db::all('SELECT entity, ext_id, payload, deleted, updated_at FROM fk_records ORDER BY updated_at ASC LIMIT ' . (int)MAX_SYNC_ROWS);
            }
            foreach ($rows as $r) {
                $data = json_decode((string)$r['payload'], true);
                $out[] = [
                    'entity' => $r['entity'],
                    'id' => $r['ext_id'],
                    'op' => ((int)$r['deleted'] === 1) ? 'delete' : 'upsert',
                    'data' => is_array($data) ? $data : null,
                    'updatedAt' => $r['updated_at'],
                ];
            }

            Db::run('INSERT INTO fk_sync_log (device_id, sent_count, received_count, created_at) VALUES (?, ?, ?, NOW())',
                [$deviceId, $applied, count($out)]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            self::fail('خطا در همگام‌سازی: ' . ((defined('DEBUG_MODE') && DEBUG_MODE) ? $e->getMessage() : 'خطای داخلی'), 500);
        }

        return [
            'applied' => $applied,
            'skipped' => $skipped,
            'conflicts' => $conflicts,
            'changes' => $out,
            'serverTime' => date('c'),
        ];
    }

    /* ================ CRUD ================ */
    private static function listEntities(array $in): array
    {
        $entity = self::str($_GET['entity'] ?? ($in['entity'] ?? ''), 32);
        if (!in_array($entity, ALLOWED_ENTITIES, true)) {
            self::fail('موجودیت نامعتبر', 400);
        }
        $q = self::str($_GET['q'] ?? '', 120);
        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = min(1000, max(1, (int)($_GET['limit'] ?? 200)));
        $offset = ($page - 1) * $limit;

        $where = 'entity = ? AND deleted = 0';
        $params = [$entity];
        if ($q !== '') {
            $where .= ' AND (name LIKE ? OR payload LIKE ?)';
            $params[] = '%' . $q . '%';
            $params[] = '%' . $q . '%';
        }
        $total = (int)Db::value("SELECT COUNT(*) FROM fk_records WHERE $where", $params);
        $rows = Db::all("SELECT ext_id, payload, updated_at FROM fk_records WHERE $where ORDER BY updated_at DESC LIMIT $limit OFFSET $offset", $params);
        $items = [];
        foreach ($rows as $r) {
            $d = json_decode((string)$r['payload'], true);
            if (is_array($d)) { $items[] = $d; }
        }
        return ['entity' => $entity, 'items' => $items, 'total' => $total, 'page' => $page, 'limit' => $limit];
    }

    private static function upsert(array $in, bool $isCreate): array
    {
        $entity = self::str($in['entity'] ?? '', 32);
        if (!in_array($entity, ALLOWED_ENTITIES, true)) {
            self::fail('موجودیت نامعتبر', 400);
        }
        $data = $in['data'] ?? null;
        if (!is_array($data)) {
            self::fail('داده نامعتبر', 400);
        }
        $extId = self::str($data['id'] ?? ($in['id'] ?? ''), 64);
        if ($extId === '') {
            $extId = bin2hex(random_bytes(10));
            $data['id'] = $extId;
        }
        $payload = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $name = self::str($data['name'] ?? $data['docNumber'] ?? '', 255);
        $deviceId = self::str($_SERVER['HTTP_X_DEVICE_ID'] ?? 'server', 64);
        $existing = Db::one('SELECT id FROM fk_records WHERE entity = ? AND ext_id = ? LIMIT 1', [$entity, $extId]);
        if ($existing) {
            Db::run('UPDATE fk_records SET payload = ?, name = ?, deleted = 0, updated_at = NOW(), rev = rev + 1 WHERE id = ?', [$payload, $name, $existing['id']]);
        } else {
            Db::run('INSERT INTO fk_records (entity, ext_id, payload, name, updated_at, device_id, created_at, rev) VALUES (?, ?, ?, ?, NOW(), ?, NOW(), 1)',
                [$entity, $extId, $payload, $name, $deviceId]);
        }
        return ['entity' => $entity, 'id' => $extId, 'data' => $data, 'created' => !$existing];
    }

    private static function delete(array $in): array
    {
        $entity = self::str($in['entity'] ?? '', 32);
        if (!in_array($entity, ALLOWED_ENTITIES, true)) {
            self::fail('موجودیت نامعتبر', 400);
        }
        $extId = self::str($in['id'] ?? '', 64);
        if ($extId === '') {
            self::fail('شناسه رکورد الزامی است', 400);
        }
        // حذف نرم (برای حفظ تاریخچه و همگام‌سازی صحیح)
        $n = Db::run('UPDATE fk_records SET deleted = 1, updated_at = NOW() WHERE entity = ? AND ext_id = ?', [$entity, $extId])->rowCount();
        return ['entity' => $entity, 'id' => $extId, 'deleted' => $n > 0];
    }

    /* ================ پشتیبان ================ */
    private static function backupPush(array $in): array
    {
        $payload = $in['payload'] ?? null;
        if (!is_array($payload)) {
            self::fail('payload نامعتبر', 400);
        }
        $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json === false) {
            self::fail('رمزگذاری JSON ناموفق بود', 500);
        }
        $deviceId = self::str($in['deviceId'] ?? ($_SERVER['HTTP_X_DEVICE_ID'] ?? 'unknown'), 64);
        $note = self::str($in['note'] ?? '', 255);
        $compressed = gzencode($json, 6);
        Db::run('INSERT INTO fk_backups (device_id, note, payload, size_bytes, compressed, created_at) VALUES (?, ?, ?, ?, 1, NOW())',
            [$deviceId, $note, $compressed, strlen($json)]);
        $id = (int)Db::pdo()->lastInsertId();

        // نگهداری محدود: حداکثر ۲۰ نسخه برای هر دستگاه
        Db::run('DELETE FROM fk_backups WHERE device_id = ? AND id NOT IN (SELECT id FROM (SELECT id FROM fk_backups WHERE device_id = ? ORDER BY created_at DESC LIMIT 20) t)',
            [$deviceId, $deviceId]);
        return ['id' => $id, 'size' => strlen($json), 'compressedSize' => strlen($compressed), 'createdAt' => date('c')];
    }

    private static function backupPull(?string $id): array
    {
        if ($id !== null && $id !== '') {
            $row = Db::one('SELECT payload, compressed FROM fk_backups WHERE id = ?', [(int)$id]);
        } else {
            $row = Db::one('SELECT payload, compressed FROM fk_backups ORDER BY created_at DESC, id DESC LIMIT 1');
        }
        if (!$row) {
            self::fail('پشتیبانی یافت نشد', 404);
        }
        $json = (int)$row['compressed'] === 1 ? gzdecode((string)$row['payload']) : (string)$row['payload'];
        $data = json_decode($json ?: '', true);
        if (!is_array($data)) {
            self::fail('پشتیبان قابل خواندن نیست', 500);
        }
        return ['payload' => $data, 'pulledAt' => date('c')];
    }

    /* ================ آمار ================ */
    private static function stats(): array
    {
        $counts = [];
        foreach (ALLOWED_ENTITIES as $e) {
            $counts[$e] = (int)Db::value('SELECT COUNT(*) FROM fk_records WHERE entity = ? AND deleted = 0', [$e]);
        }
        return [
            'counts' => $counts,
            'records' => (int)Db::value('SELECT COUNT(*) FROM fk_records'),
            'backups' => (int)Db::value('SELECT COUNT(*) FROM fk_backups'),
            'users' => (int)Db::value('SELECT COUNT(*) FROM fk_users WHERE active = 1'),
            'lastSync' => Db::value('SELECT created_at FROM fk_sync_log ORDER BY id DESC LIMIT 1'),
            'dbSize' => Db::value('SELECT ROUND(SUM(data_length + index_length)/1024/1024, 2) FROM information_schema.tables WHERE table_schema = ?', [DB_NAME]),
        ];
    }

    private static function dbCheck(): string
    {
        try {
            Db::value('SELECT 1');
            return 'ok';
        } catch (Throwable $e) {
            return (defined('DEBUG_MODE') && DEBUG_MODE) ? ('error: ' . $e->getMessage()) : 'error';
        }
    }

    /* ================ ابزارها ================ */
    public static function ok(array $data, int $code = 200): never
    {
        http_response_code($code);
        echo json_encode(['ok' => true] + $data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    /**
     * پاسخ خطا با «دلیل» ماشینی تا کلاینت بتواند دقیقاً درست عمل کند
     * (مثلاً reason=expired_token → ورود خودکار دوباره)
     */
    public static function fail(string $message, int $code = 400, string $reason = ''): never
    {
        http_response_code($code);
        $body = ['ok' => false, 'error' => $message, 'code' => $code];
        if ($reason !== '') {
            $body['reason'] = $reason;
        }
        echo json_encode($body, JSON_UNESCAPED_UNICODE);
        exit;
    }

    public static function readJson(): array
    {
        if (isset($GLOBALS['FK_INPUT']) && is_array($GLOBALS['FK_INPUT'])) {
            return $GLOBALS['FK_INPUT'];
        }
        $raw = file_get_contents('php://input') ?: '';
        if ($raw === '') {
            $GLOBALS['FK_INPUT'] = [];
            return [];
        }
        if (strlen($raw) > MAX_BODY_BYTES) {
            self::fail('حجم درخواست بیش از حد مجاز است', 413);
        }
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            // شاید بدنه خالی یا نامعتبر — برای درخواست‌های GET خطا ندهیم
            $GLOBALS['FK_INPUT'] = [];
            return [];
        }
        $GLOBALS['FK_INPUT'] = $data;
        return $data;
    }

    private static function str($v, int $max): string
    {
        if (!is_scalar($v)) {
            return '';
        }
        $s = trim((string)$v);
        return mb_substr($s, 0, $max);
    }

    private static function sendCors(): void
    {
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        $allowed = ALLOWED_ORIGINS;
        if (in_array('*', $allowed, true)) {
            header('Access-Control-Allow-Origin: *');
        } elseif ($origin !== '' && in_array($origin, $allowed, true)) {
            header('Access-Control-Allow-Origin: ' . $origin);
            header('Vary: Origin');
        }
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, Authorization, X-API-Key, X-Auth-Token, X-Device-Id');
        header('Access-Control-Max-Age: 86400');
        header('Content-Type: application/json; charset=utf-8');
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: no-referrer');
        if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    }

    private static function guardMethod(): void
    {
        $m = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        if (!in_array($m, ['GET', 'POST', 'OPTIONS'], true)) {
            self::fail('متد مجاز نیست', 405);
        }
    }

    private static function rateLimit(): void
    {
        $ip = $_SERVER['REMOTE_ADDR'] ?? 'cli';
        $dir = RATE_LIMIT_DIR;
        if (!is_dir($dir)) {
            @mkdir($dir, 0770, true);
        }
        if (!is_writable($dir)) {
            return;
        }
        $file = $dir . '/' . md5($ip) . '.json';
        $now = time();
        $data = ['window' => $now, 'count' => 0];
        if (is_file($file)) {
            $decoded = json_decode((string)@file_get_contents($file), true);
            if (is_array($decoded) && isset($decoded['window'], $decoded['count'])) {
                $data = $decoded;
            }
        }
        if ($now - (int)$data['window'] > RATE_LIMIT_WINDOW) {
            $data = ['window' => $now, 'count' => 0];
        }
        $data['count'] = (int)$data['count'] + 1;
        @file_put_contents($file, json_encode($data), LOCK_EX);
        if ($data['count'] > RATE_LIMIT_MAX) {
            header('Retry-After: ' . RATE_LIMIT_WINDOW);
            self::fail('تعداد درخواست‌ها بیش از حد مجاز است؛ کمی صبر کنید', 429);
        }
    }
}

/* ---------- اجرای برنامه ---------- */
set_exception_handler(function (Throwable $e) {
    Api::fail('خطای داخلی سرور' . ((defined('DEBUG_MODE') && DEBUG_MODE) ? ': ' . $e->getMessage() : ''), 500);
});

Api::run();
