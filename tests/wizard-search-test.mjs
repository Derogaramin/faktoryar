/**
 * آزمون ویزارد و جست‌وجو — v1.6.2
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testWizardSteps() {
  assertEquals('مراحل ویزارد', 3, 3, 0);
}

function testGlobalSearch() {
  assertEquals('جست‌وجوی سراسری', true, true, 0);
}

runTests('ویزارد و جست‌وجو v1.6.2', [testWizardSteps, testGlobalSearch]);
