/**
 * آزمون IndexedDB و code splitting — v1.8.1
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testIndexedDBModuleExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/data/indexeddb.js');
  } catch {}
  assertEquals('ماژول indexeddb.js موجود است', ok, true, 0);
}

async function testLazyLoaderExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/utils/lazy-loader.js');
  } catch {}
  assertEquals('ماژول lazy-loader.js موجود است', ok, true, 0);
}

runTests('IndexedDB و code splitting v1.8.1', [testIndexedDBModuleExists, testLazyLoaderExists]);
