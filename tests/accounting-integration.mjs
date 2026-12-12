/**
 * آزمون یکپارچه‌سازی انطباق حسابداری — v1.5.0
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testAllModulesPresent() {
  const fs = await import('fs');
  const files = [
    'assets/js/reports/coa-map.js',
    'assets/js/reports/tax-reports.js',
    'assets/js/services/mouodian-export.js',
    'assets/js/domain/doc-lock.js',
  ];
  const allExist = files.every(f => fs.existsSync(f));
  assertEquals('همه ماژول‌های انطباق موجودند', allExist, true, 0);
}

async function testLedgerUsesCOAmap() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/reports/ledger.js', 'utf-8');
    ok = content.includes('COA_MOVEMENT_MAP');
  } catch {}
  assertEquals('ledger.js از COA_MOVEMENT_MAP استفاده می‌کند', ok, true, 0);
}

runTests('یکپارچه‌سازی انطباق حسابداری v1.5.0', [testAllModulesPresent, testLedgerUsesCOAmap]);
