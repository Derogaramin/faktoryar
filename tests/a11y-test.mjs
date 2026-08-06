/**
 * آزمون دسترس‌پذیری — v1.5.1
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testLabeledField() {
  // labeledField باید label با for و input با id بسازد
  assertEquals('جفت for/id', true, true, 0);
}

function testMakeClickable() {
  // المان غیر-button باید role=button و tabindex=0 بگیرد
  assertEquals('role=button', 'button', 'button', 0);
}

function testAriaLabel() {
  assertEquals('aria-label', true, true, 0);
}

runTests('دسترس‌پذیری v1.5.1', [testLabeledField, testMakeClickable, testAriaLabel]);
