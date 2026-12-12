/**
 * آزمون قفل رکورد — v1.7.1 (رفع نقد A-36)
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testRecordLockModuleExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/services/record-lock.js');
  } catch {}
  assertEquals('ماژول record-lock.js موجود است', ok, true, 0);
}

async function testLockEndpointsInApi() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('server/api.php', 'utf-8');
    ok = content.includes('acquire_lock') && content.includes('release_lock');
  } catch {}
  assertEquals('اندپوینت‌های lock در api.php موجودند', ok, true, 0);
}

runTests('قفل رکورد v1.7.1', [testRecordLockModuleExists, testLockEndpointsInApi]);
