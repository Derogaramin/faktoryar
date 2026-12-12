/**
 * آزمون صادرات مؤدیان — v1.4.5 (رفع نقد A-23/A-24)
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testMouodianModuleExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/services/mouodian-export.js');
  } catch {}
  assertEquals('ماژول mouodian-export.js موجود است', ok, true, 0);
}

async function testExportFunctionsExist() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/services/mouodian-export.js', 'utf-8');
    ok = content.includes('export function exportMouodianCSV') && content.includes('export function exportMouodianXML');
  } catch {}
  assertEquals('توابع exportMouodianCSV و exportMouodianXML تعریف شده', ok, true, 0);
}

async function testDocLockModuleExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/domain/doc-lock.js');
  } catch {}
  assertEquals('ماژول doc-lock.js موجود است', ok, true, 0);
}

runTests('صادرات مؤدیان و قفل سند v1.4.5', [testMouodianModuleExists, testExportFunctionsExist, testDocLockModuleExists]);
