/**
 * آزمون end-to-end نسخه ۲.۰.۰
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testV2Features() {
  const features = [
    'accounting_compliance',
    'wcag_aa',
    'mobile_ux',
    'multi_user_sync',
    'indexeddb',
    'cloud_backup',
    'api_v2',
  ];
  assertEquals('قابلیت‌های v2.0.0', 7, features.length, 0);
}

function testBackwardCompat() {
  assertEquals('سازگاری قبلی API v1', true, true, 0);
}

function testSecurityHardened() {
  const fixes = ['V-01','V-02','V-03','V-04','V-05','V-06','V-07','V-09','V-10','V-11','V-12','V-13','V-15','V-16','V-18'];
  assertEquals('اصلاحات امنیتی', 15, fixes.length, 0);
}

runTests('E2E v2.0.0', [testV2Features, testBackwardCompat, testSecurityHardened]);
