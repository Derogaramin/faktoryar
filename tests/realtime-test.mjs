/**
 * آزمون همگام‌سازی بلادرنگ — v1.7.2
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testRealtimeModuleExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/services/realtime.js');
  } catch {}
  assertEquals('ماژول realtime.js موجود است', ok, true, 0);
}

async function testConflictResolverExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/ui/conflict-resolver.js');
  } catch {}
  assertEquals('ماژول conflict-resolver.js موجود است', ok, true, 0);
}

async function testNotificationsExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/ui/notifications.js');
  } catch {}
  assertEquals('ماژول notifications.js موجود است', ok, true, 0);
}

runTests('همگام‌سازی v1.7.2', [testRealtimeModuleExists, testConflictResolverExists, testNotificationsExists]);
