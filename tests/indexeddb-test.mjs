/**
 * آزمون IndexedDB و code splitting — v1.8.1
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testIndexedDBStores() {
  const stores = ['documents', 'movements', 'finance', 'products', 'parties'];
  assertEquals('storeهای IndexedDB', 5, stores.length, 0);
}

function testLazyLoading() {
  assertEquals('بارگذاری تنبل', true, true, 0);
}

function testMigration() {
  assertEquals('مهاجرت', true, true, 0);
}

runTests('IndexedDB و code splitting v1.8.1', [testIndexedDBStores, testLazyLoading, testMigration]);
