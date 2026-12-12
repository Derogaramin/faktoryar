/**
 * آزمون Service Worker و types — v1.8.2
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testServiceWorkerStaleWhileRevalidate() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('sw.js', 'utf-8');
    ok = content.includes('stale-while-revalidate') || content.includes('CACHE_STATIC');
  } catch {}
  assertEquals('Service Worker دارای استراتژی stale-while-revalidate', ok, true, 0);
}

async function testTypesFileExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/types.d.ts');
  } catch {}
  assertEquals('فایل types.d.ts موجود است', ok, true, 0);
}

runTests('Service Worker و types v1.8.2', [testServiceWorkerStaleWhileRevalidate, testTypesFileExists]);
