/**
 * آزمون end-to-end نسخه ۲.۱.0
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testVersionIs210() {
  let ok = false;
  try {
    const fs = await import('fs');
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
    ok = pkg.version === '2.1.0';
  } catch {}
  assertEquals('نسخه package.json برابر 2.1.0 است', ok, true, 0);
}

async function testAllDocsPresent() {
  let ok = false;
  try {
    const fs = await import('fs');
    const docs = ['docs/MIGRATION_v2.md', 'docs/ACCESSIBILITY.md', 'docs/ACCOUNTING_COMPLIANCE.md', 'docs/MOBILE_UX.md', 'docs/SYNC_ARCHITECTURE.md'];
    ok = docs.every(d => fs.existsSync(d));
  } catch {}
  assertEquals('همه مستندات نسخه ۲ موجودند', ok, true, 0);
}

runTests('E2E v2.1.0', [testVersionIs210, testAllDocsPresent]);
