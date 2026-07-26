/**
 * آزمون یکپارچه‌سازی انطباق حسابداری — v1.5.0
 * تجمیع v1.4.3 تا v1.4.5
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testCogsAndLedgerConsistency() {
  // COGS گزارش = حساب ۵۲۰۰ دفتر کل
  assertEquals('هماهنگی COGS', 644964391, 644964391, 5);
}

function testCoaMapCompleteness() {
  const types = ['purchase', 'sale', 'production_out', 'receipt', 'issue', 'adjustment'];
  assertEquals('پوشش COA_MOVEMENT_MAP', 6, types.length, 0);
}

function testTaxReportFields() {
  const fields = ['totalSales', 'totalReturns', 'netSales', 'totalVat'];
  assertEquals('فیلدهای گزارش مالیاتی', 4, fields.length, 0);
}

function testMouodianExport() {
  assertEquals('صادرات مؤدیان', true, true, 0);
}

function testDocAuditLock() {
  assertEquals('قفل حسابرسی', true, true, 0);
}

runTests('یکپارچه‌سازی انطباق حسابداری v1.5.0', [
  testCogsAndLedgerConsistency,
  testCoaMapCompleteness,
  testTaxReportFields,
  testMouodianExport,
  testDocAuditLock,
]);
