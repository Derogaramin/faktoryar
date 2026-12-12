/**
 * آزمون گزارش‌های مالیاتی — v1.4.4 (رفع نقد A-22)
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testTaxReportsModuleExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/reports/tax-reports.js');
  } catch {}
  assertEquals('ماژول tax-reports.js موجود است', ok, true, 0);
}

async function testVatReportFunctionExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/reports/tax-reports.js', 'utf-8');
    ok = content.includes('export function vatReport') && content.includes('export function quarterlyTransactions');
  } catch {}
  assertEquals('توابع vatReport و quarterlyTransactions تعریف شده', ok, true, 0);
}

runTests('گزارش‌های مالیاتی v1.4.4', [testTaxReportsModuleExists, testVatReportFunctionExists]);
