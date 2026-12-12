/**
 * آزمون ویزارد و جست‌وجو — v1.6.2
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testWizardModuleExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/ui/invoice-wizard.js');
  } catch {}
  assertEquals('ماژول invoice-wizard.js موجود است', ok, true, 0);
}

async function testGlobalSearchInLayout() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/ui/layout.js', 'utf-8');
    ok = content.includes('openGlobalSearch') && content.includes('globalSearch');
  } catch {}
  assertEquals('جست‌وجوی سراسری در layout.js موجود است', ok, true, 0);
}

runTests('ویزارد و جست‌وجو v1.6.2', [testWizardModuleExists, testGlobalSearchInLayout]);
