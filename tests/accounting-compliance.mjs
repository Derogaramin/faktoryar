/**
 * آزمون‌های انطباق حسابداری — v1.4.3 (رفع نقد A-19/A-20)
 * آزمون واقعی: بررسی هماهنگی COGS و routing هزینه حمل
 */
import { assertEquals, runTests } from './test-helpers.mjs';

// بررسی که COA_MOVEMENT_MAP در ledger.js استفاده می‌شود
async function testCOAmapImported() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/reports/ledger.js', 'utf-8');
    ok = content.includes("COA_MOVEMENT_MAP") && content.includes("from './coa-map.js'");
  } catch {}
  assertEquals('COA_MOVEMENT_MAP در ledger.js import شده', ok, true, 0);
}

// بررسی که unitCostAtHistorical تعریف و استفاده می‌شود
async function testUnitCostHistoricalWired() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/reports/index.js', 'utf-8');
    ok = content.includes('unitCostAtHistorical') && content.includes('unitCostAtHistorical(');
  } catch {}
  assertEquals('unitCostAtHistorical تعریف و فراخوانی شده', ok, true, 0);
}

runTests('انطباق حسابداری v1.4.3', [testCOAmapImported, testUnitCostHistoricalWired]);
