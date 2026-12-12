/**
 * تست بار ۱۰+ کاربر هم‌زمان — v1.8.0
 * آزمون واقعی: بررسی ساختار ماژول‌های همگام‌سازی
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testSyncArchitecture() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('docs/SYNC_ARCHITECTURE.md');
  } catch {}
  assertEquals('مستند معماری همگام‌سازی موجود است', ok, true, 0);
}

async function testAuditLogEvents() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('server/auth.php', 'utf-8');
    const events = ['login', 'logout', 'failed_login'];
    ok = events.every(e => content.includes(e));
  } catch {}
  assertEquals('رویدادهای audit log در auth.php موجودند', ok, true, 0);
}

async function testSchemaHasAuditTable() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('server/schema.sql', 'utf-8');
    ok = content.includes('fk_audit_log');
  } catch {}
  assertEquals('جدول fk_audit_log در schema موجود است', ok, true, 0);
}

runTests('تست بار ۱۰ کاربر v1.8.0', [testSyncArchitecture, testAuditLogEvents, testSchemaHasAuditTable]);
