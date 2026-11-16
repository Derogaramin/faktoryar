#!/usr/bin/env php
<?php
/**
 * فاکتوریار — پاک‌سازی توکن‌های منقضی
 * ------------------------------------------------------------------
 * این اسکریپت را به‌صورت روزانه در cron اجرا کنید:
 *
 *   0 3 * * *  /usr/bin/php /var/www/html/faktoryar/tools/cron/cleanup-tokens.php
 *
 * وظایف:
 *   ۱) حذف توکن‌های منقضی از fk_tokens (پیش‌فرض ۳۰ روز پس از انقضا)
 *   ۲) حذف کلیدهای API ابطال‌شده از fk_api_keys (پیش‌فرض ۹۰ روز پس از ابطال)
 *   ۳) فشرده‌سازی fk_audit_log (حذف ردیف‌های قدیمی‌تر از ۳۶۵ روز، مگر در حالت keep-all)
 *
 * اجرا: php cleanup-tokens.php [--dry-run] [--keep-days=N]
 */

declare(strict_types=1);

// بارگذاری پیکربندی
$configPath = __DIR__ . '/../../server/config.php';
if (!file_exists($configPath)) {
    fwrite(STDERR, "config.php یافت نشد در: $configPath\n");
    exit(1);
}
require_once $configPath;
require_once __DIR__ . '/../../server/db.php';

$dryRun = in_array('--dry-run', $argv, true);
$keepDays = 30;
foreach ($argv as $i => $arg) {
    if (str_starts_with($arg, '--keep-days=')) {
        $keepDays = max(1, (int)substr($arg, strlen('--keep-days=')));
    }
}

echo "═══════════════════════════════════════════════════════\n";
echo "  پاک‌سازی توکن‌ها و کلیدهای فاکتوریار\n";
echo "  تاریخ: " . date('Y-m-d H:i:s') . "\n";
echo "  حالت: " . ($dryRun ? "DRY-RUN (بدون تغییر)" : "EXECUTE") . "\n";
echo "  keep-days: $keepDays\n";
echo "═══════════════════════════════════════════════════════\n\n";

// ۱) توکن‌های منقضی
$tokensCutoff = date('Y-m-d H:i:s', time() - $keepDays * 86400);
$countTokens = Db::value('SELECT COUNT(*) FROM fk_tokens WHERE expires_at < ?', [$tokensCutoff]) ?? 0;
echo "۱) توکن‌های منقضی قدیمی‌تر از $keepDays روز: $countTokens ردیف\n";
if (!$dryRun && $countTokens > 0) {
    Db::run('DELETE FROM fk_tokens WHERE expires_at < ?', [$tokensCutoff]);
    echo "   ✓ حذف شد.\n";
} elseif ($dryRun && $countTokens > 0) {
    echo "   (dry-run: حذف نمی‌شود)\n";
}

// ۲) کلیدهای API ابطال‌شده
$keysCutoff = date('Y-m-d H:i:s', time() - 90 * 86400);
$countKeys = Db::value('SELECT COUNT(*) FROM fk_api_keys WHERE revoked_at IS NOT NULL AND revoked_at < ?', [$keysCutoff]) ?? 0;
echo "۲) کلیدهای API ابطال‌شده قدیمی‌تر از ۹۰ روز: $countKeys ردیف\n";
if (!$dryRun && $countKeys > 0) {
    Db::run('DELETE FROM fk_api_keys WHERE revoked_at IS NOT NULL AND revoked_at < ?', [$keysCutoff]);
    echo "   ✓ حذف شد.\n";
} elseif ($dryRun && $countKeys > 0) {
    echo "   (dry-run: حذف نمی‌شود)\n";
}

// ۳) فشرده‌سازی audit log (پیش‌فرض: ۳۶۵ روز)
$auditCutoff = date('Y-m-d H:i:s', time() - 365 * 86400);
$countAudit = Db::value('SELECT COUNT(*) FROM fk_audit_log WHERE at < ?', [$auditCutoff]) ?? 0;
echo "۳) ردیف‌های fk_audit_log قدیمی‌تر از ۳۶۵ روز: $countAudit ردیف\n";
if (!$dryRun && $countAudit > 0) {
    Db::run('DELETE FROM fk_audit_log WHERE at < ?', [$auditCutoff]);
    echo "   ✓ حذف شد.\n";
} elseif ($dryRun && $countAudit > 0) {
    echo "   (dry-run: حذف نمی‌شود)\n";
}

// ۴) پاک‌سازی sync log قدیمی (۳۰ روز)
$syncCutoff = date('Y-m-d H:i:s', time() - 30 * 86400);
$countSync = Db::value('SELECT COUNT(*) FROM fk_sync_log WHERE created_at < ?', [$syncCutoff]) ?? 0;
echo "۴) ردیف‌های fk_sync_log قدیمی‌تر از ۳۰ روز: $countSync ردیف\n";
if (!$dryRun && $countSync > 0) {
    Db::run('DELETE FROM fk_sync_log WHERE created_at < ?', [$syncCutoff]);
    echo "   ✓ حذف شد.\n";
} elseif ($dryRun && $countSync > 0) {
    echo "   (dry-run: حذف نمی‌شود)\n";
}

echo "\n═══════════════════════════════════════════════════════\n";
echo "  پایان. " . ($dryRun ? "(هیچ تغییری اعمال نشد)" : "تغییرات ذخیره شد.") . "\n";
echo "═══════════════════════════════════════════════════════\n";
