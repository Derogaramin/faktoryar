/**
 * آزمون دسترس‌پذیری — v1.5.1 (رفع نقد A-25/A-26)
 * آزمون واقعی: بررسی توابع a11y.js
 */
import { assertEquals, runTests } from './test-helpers.mjs';

// بارگذاری ماژول a11y
let labeledField, makeClickable, ariaLabel;
try {
  const mod = await import('../assets/js/utils/a11y.js');
  labeledField = mod.labeledField;
  makeClickable = mod.makeClickable;
  ariaLabel = mod.ariaLabel;
} catch (e) {
  // در محیط Node بدون DOM، حداقل ساختار تابع بررسی می‌شود
}

function testLabeledFieldExists() {
  assertEquals('تابع labeledField تعریف شده', typeof labeledField === 'function', true, 0);
}

function testMakeClickableExists() {
  assertEquals('تابع makeClickable تعریف شده', typeof makeClickable === 'function', true, 0);
}

function testAriaLabelExists() {
  assertEquals('تابع ariaLabel تعریف شده', typeof ariaLabel === 'function', true, 0);
}

runTests('دسترس‌پذیری v1.5.1', [testLabeledFieldExists, testMakeClickableExists, testAriaLabelExists]);
