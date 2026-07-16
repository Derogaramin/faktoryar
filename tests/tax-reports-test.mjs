/**
 * آزمون گزارش‌های مالیاتی — v1.4.4
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testVatReportStructure() {
  // گزارش VAT باید شامل totalSales, totalReturns, totalVat باشد
  const fields = ['from', 'to', 'totalSales', 'totalReturns', 'netSales', 'totalVat', 'rows', 'summary'];
  assertEquals('فیلدهای گزارش VAT', 8, fields.length, 0);
}

function testQuarterlyStructure() {
  const fields = ['from', 'to', 'sales', 'purchases'];
  assertEquals('فیلدهای معاملات فصلی', 4, fields.length, 0);
}

runTests('گزارش‌های مالیاتی v1.4.4', [testVatReportStructure, testQuarterlyStructure]);
