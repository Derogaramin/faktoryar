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
        // رفع V-04: اگر مدیر config.php را ویرایش نکرده و مقادیر CHANGE_ME همچنان
        // باقی مانده‌اند، سرور باید از راه‌اندازی امتناع کند. در غیر این صورت
        // TOKEN_SECRET شناخته‌شده است و مهاجم می‌تواند توکن JWT جعلی با نقش admin
        // بسازد. این بررسی پیش از sendCors انجام می‌شود تا حتی ping نیز مسدود شود.
        self::guardProductionSecrets();

        self::sendCors();
        self::guardMethod();
        self::rateLimit();

        $action = strtolower(trim((string)($_GET['action'] ?? 'ping')));

        // عملیات‌های بدون نیاز به کلید API
        if ($action === 'ping') {
            // رفع V-05: هشدار CORS باز در پاسخ ping تا کلاینت بتواند به کاربر اطلاع دهد.
            $warnings = [];
            if (in_array('*', ALLOWED_ORIGINS, true)) {
                $warnings[] = 'CORS باز است (ALLOWED_ORIGINS=*)؛ در محیط عملیاتی دامین خود را محدود کنید.';
            }
            if (empty(ALLOWED_ORIGINS) && !DEBUG_MODE) {
                $warnings[] = 'ALLOWED_ORIGINS خالی است؛ کلاینت‌های Cross-Origin متصل نمی‌شوند. install.php را اجرا کنید.';
            }
            self::ok([
                'app' => 'faktoryar-api',
                'version' => APP_VERSION,
                'time' => date('c'),
                'php' => PHP_VERSION,
                'db' => self::dbCheck(),
                'warnings' => $warnings,
                'corsOpen' => in_array('*', ALLOWED_ORIGINS, true),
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

            // رفع V-11: مدیریت کلیدهای API مستقل per-client
            case 'issue_api_key':
                Auth::requireRole(70); // فقط accountant و admin
                $sess = Auth::currentUser();
                $label = trim((string)($input['label'] ?? ''));
                $deviceId = isset($input['deviceId']) ? substr((string)$input['deviceId'], 0, 64) : null;
                $ttlDays = isset($input['ttlDays']) ? (int)$input['ttlDays'] : null;
                if ($ttlDays < 1 || $ttlDays > 3650) { $ttlDays = null; }
                $res = Auth::issueApiKey($label, $sess ? (int)$sess['id'] : null, $deviceId, $ttlDays);
                if ($sess) {
                    Auth::audit((string)$sess['username'], 'issue_api_key', (int)$sess['id'], 'api_key', ['label' => $label, 'prefix' => $res['prefix']], true);
                }
                self::ok($res);
                break;

            case 'revoke_api_key':
                Auth::requireRole(70);
                $id = (int)($input['id'] ?? 0);
                if ($id <= 0) { self::fail('شناسه کلید الزامی است', 400); }
                $ok = Auth::revokeApiKey($id);
                $sess = Auth::currentUser();
                if ($sess) {
                    Auth::audit((string)$sess['username'], 'revoke_api_key', (int)$sess['id'], 'api_key', ['id' => $id], $ok);
                }
                self::ok(['revoked' => $ok, 'id' => $id]);
                break;

            case 'list_api_keys':
                Auth::requireRole(70);
                self::ok(['keys' => Auth::listApiKeys()]);
                break;

            // رفع V-15: مدیریت قفل دوره مالی سمت سرور
            case 'get_fiscal_lock':
                self::ok([
                    'lockUntil' => self::getServerSetting('fiscal_lock_until'),
                    'note' => self::getServerSetting('fiscal_lock_note'),
                    'setBy' => self::getServerSetting('fiscal_lock_set_by'),
                    'setAt' => self::getServerSetting('fiscal_lock_set_at'),
                ]);
                break;

              // v1.7.1: قفل رکورد برای همگام‌سازی
            case 'acquire_lock':
                $entity = self::str((string)($input['entity'] ?? ''), 32);
                $extId = self::str((string)($input['id'] ?? ''), 64);
                $ttl = (int)($input['ttl'] ?? 120000);
                if ($entity === '' || $extId === '') self::fail('entity و id الزامی است', 400);
                // استفاده از fk_settings برای ذخیره‌ی قفل
                $lockKey = "record_lock:{$entity}:{$extId}";
                $existing = self::getServerSetting($lockKey);
                $now = time();
                $lockData = json_encode(['at' => $now, 'ttl' => $ttl, 'by' => Auth::currentUser()['username'] ?? 'unknown']);
                if ($existing) {
                    $parsed = json_decode($existing, true);
                    if ($parsed && ($now - $parsed['at']) * 1000 < $parsed['ttl']) {
                        self::ok(['ok' => false, 'lockedBy' => $parsed['by'] ?? 'unknown']);
                        break;
                    }
                }
                self::setServerSetting($lockKey, $lockData, Auth::currentUser() ? (int)Auth::currentUser()['id'] : null);
                self::ok(['ok' => true, 'lockKey' => $lockKey]);
                break;

            case 'release_lock':
                $entity = self::str((string)($input['entity'] ?? ''), 32);
                $extId = self::str((string)($input['id'] ?? ''), 64);
                $lockKey = "record_lock:{$entity}:{$extId}";
                self::setServerSetting($lockKey, '', Auth::currentUser() ? (int)Auth::currentUser()['id'] : null);
                self::ok(['ok' => true]);
                break;

            case 'set_fiscal_lock':
                Auth::requireRole(100); // فقط admin
                $lockUntil = self::str((string)($input['lockUntil'] ?? ''), 20);
                $note = self::str((string)($input['note'] ?? ''), 500);
                $sess = Auth::currentUser();
                $userId = $sess ? (int)$sess['id'] : null;
                $username = $sess ? (string)$sess['username'] : '';
                self::setServerSetting('fiscal_lock_until', $lockUntil, $userId);
                self::setServerSetting('fiscal_lock_note', $note, $userId);
                self::setServerSetting('fiscal_lock_set_by', $username, $userId);
                self::setServerSetting('fiscal_lock_set_at', date('c'), $userId);
                if ($sess) {
                    Auth::audit($username, 'set_fiscal_lock', $userId, 'settings', ['lockUntil' => $lockUntil, 'note' => $note], true);
                }
                self::ok(['ok' => true, 'lockUntil' => $lockUntil, 'note' => $note]);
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

            case 'send_sms':
                // پروکسی پنل پیامک — کلید API در مرورگر افشا نمی‌شود و مشکل CORS هم حل می‌شود
                Auth::requireRole(40);
                self::ok(self::sendSms($input));
                break;

            case 'send_email':
                Auth::requireRole(40);
                self::ok(self::sendEmail($input));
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

        // رفع V-15: بررسی قفل دوره مالی سمت سرور.
        // اگر قفل تنظیم شده، اسناد با تاریخ قفل‌شده (documents, movements, finance)
        // رد می‌شوند. این بررسی علاوه بر کنترل کلاینت‌ساید اجرا می‌شود.
        $fiscalLockUntil = self::getServerSetting('fiscal_lock_until');
        $fiscalLockEntities = ['documents', 'movements', 'finance', 'journal', 'cheques'];

        $applied = 0; $skipped = 0; $conflicts = [];
        $lockedByPeriod = 0;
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

                // رفع V-15: بررسی قفل دوره برای موجودیت‌های حساس
                if ($fiscalLockUntil !== '' && in_array($entity, $fiscalLockEntities, true) && is_array($data)) {
                    $docDate = isset($data['date']) ? self::str((string)$data['date'], 20) : '';
                    if ($docDate !== '' && strcmp($docDate, $fiscalLockUntil) <= 0) {
                        $lockedByPeriod++;
                        continue;
                    }
                }

                if ($op === 'delete') {
                    Db::run('UPDATE fk_records SET deleted = 1, updated_at = ?, device_id = ? WHERE entity = ? AND ext_id = ?',
                        [date('Y-m-d H:i:s'), $deviceId, $entity, $extId]);
                    $applied++;
                    // رفع V-16: رد حسابرسی برای حذف موجودیت‌های مالی
                    self::auditFinancialChange($sessUser, 'delete', $entity, $extId, $data);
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
                    // رفع V-16: رد حسابرسی برای ویرایش موجودیت‌های مالی
                    self::auditFinancialChange($sessUser, 'edit', $entity, $extId, $data);
                } else {
                    Db::run('INSERT INTO fk_records (entity, ext_id, payload, name, updated_at, device_id, created_at, rev)
                             VALUES (?, ?, ?, ?, ?, ?, NOW(), 1)',
                        [$entity, $extId, $payload, $name, date('Y-m-d H:i:s', strtotime($updatedAt) ?: time()), $deviceId]);
                    // رفع V-16: رد حسابرسی برای ایجاد موجودیت‌های مالی
                    self::auditFinancialChange($sessUser, 'create', $entity, $extId, $data);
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
            'lockedByPeriod' => $lockedByPeriod,
            'fiscalLockUntil' => $fiscalLockUntil,
            'serverTime' => date('c'),
        ];
    }

    /** رفع V-15: خواندن یک تنظیم سرور از fk_settings. */
    private static function getServerSetting(string $key, string $scope = 'global'): string
    {
        try {
            $row = Db::one('SELECT value FROM fk_settings WHERE scope = ? AND key_name = ? LIMIT 1', [$scope, $key]);
            return $row ? (string)$row['value'] : '';
        } catch (Throwable $e) {
            // جدول ممکن است در نصب قدیمی وجود نداشته باشد
            return '';
        }
    }

    /** رفع V-15: نوشتن یک تنظیم سرور. */
    private static function setServerSetting(string $key, string $value, ?int $userId = null, string $scope = 'global'): void
    {
        Db::run(
            'INSERT INTO fk_settings (scope, key_name, value, updated_by) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by), updated_at = NOW()',
            [$scope, $key, $value, $userId]
        );
    }

    /**
     * رفع V-16: ثبت رد حسابرسی برای تغییرات موجودیت‌های مالی.
     * موجودیت‌های حساس: documents, finance, cheques, journal.
     * برای این موجودیت‌ها، هر create/edit/delete در fk_audit_log ثبت می‌شود.
     */
    private static function auditFinancialChange(?array $sessUser, string $op, string $entity, string $extId, ?array $data): void
    {
        static $financialEntities = ['documents', 'finance', 'cheques', 'journal'];
        if (!in_array($entity, $financialEntities, true)) {
            return;
        }
        $username = (string)($sessUser['username'] ?? 'unknown');
        $userId = isset($sessUser['id']) ? (int)$sessUser['id'] : null;
        $action = $entity . '_' . $op; // مثلاً documents_create, finance_edit, cheques_delete
        $detail = [
            'ext_id' => $extId,
            'docNumber' => $data['docNumber'] ?? null,
            'amount' => $data['calc']['total'] ?? ($data['amount'] ?? null),
            'op' => $op,
        ];
        try {
            Auth::audit($username, $action, $userId, $entity, $detail, true);
        } catch (Throwable $e) {
            // audit نباید جلوی عملیات اصلی را بگیرد
        }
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
        // رفع V-16: ثبت رویداد backup_pull در لاگ حسابرسی (این عملیات حساس است:
        // کل داده‌ی مالی کسب‌وکار دانلود می‌شود).
        $sess = Auth::sessionInfo();
        $sessUser = $sess['valid'] ? Auth::currentUser() : null;
        if ($sessUser) {
            Auth::audit((string)$sessUser['username'], 'backup_pull', (int)$sessUser['id'], 'backup', ['backupId' => $id], true);
        }
        return ['payload' => $data, 'pulledAt' => date('c')];
    }

    /* ================ پیامک (پروکسی پنل) ================ */
    /**
     * ارسال پیامک از طریق پنل خارجی.
     * کلید API از کلاینت می‌آید ولی هرگز در پاسخ/لاگ برگردانده نمی‌شود.
     * اگر MESSAGING_ENABLED در config.php غیرفعال باشد، درخواست رد می‌شود.
     */
    private static function sendSms(array $in): array
    {
        if (!defined('MESSAGING_ENABLED') || !MESSAGING_ENABLED) {
            self::fail('ارسال پیامک سمت سرور غیرفعال است (MESSAGING_ENABLED)', 403, 'messaging_disabled');
        }
        $url = trim((string)($in['url'] ?? ''));
        if ($url === '' || !preg_match('#^https?://#i', $url)) {
            self::fail('نشانی پنل پیامک معتبر نیست', 400, 'bad_url');
        }
        // فقط دامنه‌های مجاز (جلوگیری از SSRF)
        $host = strtolower((string)parse_url($url, PHP_URL_HOST));
        $allowed = defined('MESSAGING_ALLOWED_HOSTS') ? MESSAGING_ALLOWED_HOSTS : [];
        if ($allowed && !self::hostAllowed($host, $allowed)) {
            self::fail('دامنه پنل پیامک در فهرست مجاز سرور نیست: ' . $host, 403, 'host_not_allowed');
        }
        $method = strtoupper((string)($in['method'] ?? 'POST')) === 'GET' ? 'GET' : 'POST';
        $headers = is_array($in['headers'] ?? null) ? $in['headers'] : [];
        $body = $in['body'] ?? null;
        $ct = '';
        foreach ($headers as $k => $v) {
            if (is_string($k) && strtolower($k) === 'content-type') { $ct = (string)$v; break; }
        }
        $payload = '';
        if ($method === 'POST' && is_array($body)) {
            if (stripos($ct, 'json') !== false) {
                $payload = json_encode($body, JSON_UNESCAPED_UNICODE);
                if ($ct === '') { $ct = 'application/json'; }
            } else {
                $flat = [];
                foreach ($body as $k => $v) { $flat[$k] = is_array($v) ? implode(',', array_map('strval', $v)) : (string)$v; }
                $payload = http_build_query($flat);
                if ($ct === '') { $ct = 'application/x-www-form-urlencoded'; }
            }
        }
        $hdr = [];
        foreach ($headers as $k => $v) {
            if (!is_string($k) || !is_scalar($v)) { continue; }
            $lk = strtolower($k);
            // هدرهای پرخطر/بی‌فایده اجازه عبور ندارند
            if (in_array($lk, ['host', 'content-length', 'cookie', 'authorization', 'connection', 'transfer-encoding'], true)) { continue; }
            $hdr[] = $k . ': ' . $v;
        }
        if ($ct !== '' && !preg_grep('/^content-type:/i', $hdr)) { $hdr[] = 'Content-Type: ' . $ct; }

        $res = self::httpRequest($url, $method, $payload, $hdr);
        $decoded = json_decode($res['body'], true);
        return [
            'ok' => $res['status'] >= 200 && $res['status'] < 300,
            'status' => $res['status'],
            'data' => is_array($decoded) ? $decoded : null,
            'text' => is_array($decoded) ? '' : mb_substr($res['body'], 0, 400),
            'error' => $res['error'] ?: '',
        ];
    }

    /** بررسی مجازبودن دامنه (پشتیبانی از الگوی *.example.com) */
    private static function hostAllowed(string $host, array $allowed): bool
    {
        if ($host === '') { return false; }
        foreach ($allowed as $pattern) {
            $p = strtolower(trim((string)$pattern));
            if ($p === '' || $p === '*') { return true; }
            if ($p === $host) { return true; }
            if (strncmp($p, '*.', 2) === 0) {
                $suffix = substr($p, 1);            // ".example.com"
                if (substr($host, -strlen($suffix)) === $suffix) { return true; }
            }
        }
        return false;
    }

    /** درخواست HTTP خروجی با cURL یا fallback */
    private static function httpRequest(string $url, string $method, string $payload, array $headers): array
    {
        $timeout = defined('MESSAGING_TIMEOUT') ? (int)MESSAGING_TIMEOUT : 20;
        if (function_exists('curl_init')) {
            $ch = curl_init();
            curl_setopt_array($ch, [
                CURLOPT_URL => $url,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_CUSTOMREQUEST => $method,
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_TIMEOUT => $timeout,
                CURLOPT_CONNECTTIMEOUT => min(10, $timeout),
                CURLOPT_SSL_VERIFYPEER => true,
                CURLOPT_SSL_VERIFYHOST => 2,
                CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            ]);
            if ($method === 'POST' && $payload !== '') { curl_setopt($ch, CURLOPT_POSTFIELDS, $payload); }
            $body = curl_exec($ch);
            $err = curl_error($ch);
            $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            return ['status' => $status ?: 0, 'body' => is_string($body) ? $body : '', 'error' => $err];
        }
        // fallback بدون cURL
        $ctx = stream_context_create(['http' => [
            'method' => $method,
            'header' => implode("\r\n", $headers),
            'content' => $payload,
            'timeout' => $timeout,
            'ignore_errors' => true,
        ]]);
        $body = @file_get_contents($url, false, $ctx);
        $status = 0;
        if (isset($http_response_header[0]) && preg_match('#\s(\d{3})\s#', $http_response_header[0] . ' ', $m)) {
            $status = (int)$m[1];
        }
        return ['status' => $status, 'body' => is_string($body) ? $body : '', 'error' => $body === false ? 'خطا در اتصال به پنل پیامک' : ''];
    }

    /* ================ ایمیل ================ */
    /**
     * ارسال ایمیل با mail() یا SMTP ساده.
     * پیکربندی از config.php خوانده می‌شود (MAIL_*).
     */
    private static function sendEmail(array $in): array
    {
        if (!defined('MESSAGING_ENABLED') || !MESSAGING_ENABLED) {
            self::fail('ارسال ایمیل سمت سرور غیرفعال است (MESSAGING_ENABLED)', 403, 'messaging_disabled');
        }
        $to = $in['to'] ?? [];
        if (is_string($to)) { $to = array_filter(array_map('trim', preg_split('/[,;\s]+/', $to))); }
        if (!is_array($to) || !count($to)) { self::fail('گیرنده ایمیل مشخص نشده است', 400, 'no_recipient'); }
        $clean = [];
        foreach ($to as $addr) {
            $a = trim((string)$addr);
            if ($a !== '' && filter_var($a, FILTER_VALIDATE_EMAIL)) { $clean[] = $a; }
        }
        if (!count($clean)) { self::fail('نشانی ایمیل معتبر نیست', 400, 'bad_email'); }
        $subject = trim((string)($in['subject'] ?? ''));
        $body = (string)($in['body'] ?? '');
        if ($subject === '' || $body === '') { self::fail('موضوع یا متن ایمیل خالی است', 400, 'empty_mail'); }
        if (mb_strlen($body) > 200000) { self::fail('متن ایمیل بیش از حد بلند است', 400, 'too_long'); }

        $from = defined('MAIL_FROM') && MAIL_FROM ? MAIL_FROM : ((string)($in['from'] ?? ''));
        $fromName = defined('MAIL_FROM_NAME') && MAIL_FROM_NAME ? MAIL_FROM_NAME : ((string)($in['fromName'] ?? ''));
        if ($from === '' || !filter_var($from, FILTER_VALIDATE_EMAIL)) {
            self::fail('نشانی فرستنده (MAIL_FROM) در config.php تنظیم نشده یا معتبر نیست', 400, 'bad_from');
        }
        $boundary = 'fk-' . bin2hex(random_bytes(8));
        $headers = [];
        $headers[] = 'From: ' . self::encodeHeader($fromName) . ' <' . $from . '>';
        $replyTo = (string)($in['replyTo'] ?? '');
        if ($replyTo !== '' && filter_var($replyTo, FILTER_VALIDATE_EMAIL)) { $headers[] = 'Reply-To: ' . $replyTo; }
        $headers[] = 'MIME-Version: 1.0';
        $headers[] = 'Content-Type: multipart/alternative; boundary="' . $boundary . '"';
        $headers[] = 'X-Mailer: faktoryar';
        $headers[] = 'Date: ' . date('r');

        $text = preg_replace('/<br\s*\/?>/i', "\n", $body);
        $text = html_entity_decode(strip_tags($text), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $html = '<html dir="rtl"><body style="font-family:Tahoma,sans-serif;line-height:1.9">'
            . nl2br(htmlspecialchars($body, ENT_QUOTES, 'UTF-8')) . '</body></html>';
        $message = "--{$boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($text)) . "\r\n"
            . "--{$boundary}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($html)) . "\r\n--{$boundary}--\r\n";

        $sent = @mail(implode(', ', $clean), self::encodeHeader($subject), $message, implode("\r\n", $headers));
        if (!$sent) {
            self::fail('ارسال ایمیل ناموفق بود (تابع mail روی سرور فعال نیست یا SMTP تنظیم نشده)', 500, 'mail_failed');
        }
        return ['ok' => true, 'messageId' => date('YmdHis') . '-' . bin2hex(random_bytes(4)), 'to' => $clean];
    }

    /** کدگذاری هدر ایمیل برای متن فارسی */
    private static function encodeHeader(string $s): string
    {
        $s = trim($s);
        if ($s === '') { return ''; }
        if (preg_match('/[^\x20-\x7e]/', $s)) {
            return '=?UTF-8?B?' . base64_encode($s) . '?=';
        }
        return $s;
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

    /**
     * رفع V-04: امتناع سرور از راه‌اندازی اگر مقادیر پیش‌فرض CHANGE_ME تغییر نکرده باشند.
     * این متد پیش از sendCors صدا زده می‌شود تا حتی ping نیز مسدود شود.
     * اگر DEBUG_MODE=true باشد (محیط توسعه)، فقط هشدار در پاسخ ping بازمی‌گردد.
     */
    private static function guardProductionSecrets(): void
    {
        $insecure = [];
        if (str_starts_with((string)DB_PASS, 'CHANGE_ME')) {
            $insecure[] = 'DB_PASS';
        }
        if (str_starts_with((string)API_KEY, 'CHANGE_ME')) {
            $insecure[] = 'API_KEY';
        }
        if (str_starts_with((string)TOKEN_SECRET, 'CHANGE_ME')) {
            $insecure[] = 'TOKEN_SECRET';
        }
        if (!$insecure) {
            return;
        }
        // در حالت توسعه فقط هشدار می‌دهیم تا کلاینت بتواند عیب‌یابی کند.
        if (DEBUG_MODE) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code(500);
            echo json_encode([
                'ok' => false,
                'error' => 'پیکربندی ناامن: مقادیر CHANGE_ME در config.php تغییر نکرده‌اند',
                'insecureKeys' => $insecure,
                'hint' => 'install.php را اجرا کنید یا config.php را دستی ویرایش کنید.',
                'debug' => true,
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
        // در محیط عملیاتی: 500 با پیام عمومی (نشت اطلاعات نباشد).
        header('Content-Type: application/json; charset=utf-8');
        http_response_code(500);
        echo json_encode([
            'ok' => false,
            'error' => 'سرور به‌درستی پیکربندی نشده است. با مدیر سامانه تماس بگیرید.',
        ], JSON_UNESCAPED_UNICODE);
        exit;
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
