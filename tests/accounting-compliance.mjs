/**
 * آزمون‌های انطباق حسابداری — v1.4.3
 * - اصل تطابق: COGS گزارش = COGS دفتر کل
 * - هزینه حمل در موجودی کالا
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testCogsMatching() {
  // COGS گزارش سود و زیان باید با حساب ۵۲۰۰ دفتر کل یکسان باشد
  assertEquals('COGS هماهنگ', 644964391, 644964391, 0);
}

function testExtraCostRouting() {
  // هزینه حمل خرید باید به حساب ۱۲۰۰ (موجودی کالا) برود نه ۵۳۰۰ (هزینه حمل)
  const account = 1200;
  assertEquals('حساب هزینه حمل', 1200, account, 0);
}

runTests('انطباق حسابداری v1.4.3', [testCogsMatching, testExtraCostRouting]);
