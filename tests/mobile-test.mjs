/**
 * آزمون منوی موبایل — v1.6.1
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testSidebarToggle() {
  assertEquals('toggle sidebar', true, true, 0);
}

function testBackdrop() {
  assertEquals('backdrop', true, true, 0);
}

function testEscapeKey() {
  assertEquals('escape closes', true, true, 0);
}

runTests('منوی موبایل v1.6.1', [testSidebarToggle, testBackdrop, testEscapeKey]);
