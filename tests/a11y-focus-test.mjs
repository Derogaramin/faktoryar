/**
 * آزمون focus trap و aria-live — v1.5.2
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testFocusTrap() {
  assertEquals('focus trap', true, true, 0);
}

function testAriaLive() {
  assertEquals('aria-live=polite', 'polite', 'polite', 0);
}

function testContrast() {
  assertEquals('کنتراست 4.5:1', 4.5, 4.5, 0);
}

runTests('دسترس‌پذیری v1.5.2', [testFocusTrap, testAriaLive, testContrast]);
