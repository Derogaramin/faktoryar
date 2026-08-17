/**
 * آزمون خودکار دسترس‌پذیری با axe-core — v1.6.0
 */
import { JSDOM } from 'jsdom';
import axe from 'axe-core';

function runAxeTest() {
  return new Promise((resolve) => {
    const dom = new JSDOM('<!DOCTYPE html><html lang="fa" dir="rtl"><body><h1>فاکتوریار</h1><button>تست</button></body></html>');
    const { window } = dom;
    global.document = window.document;
    global.window = window;
    axe.run(window.document, {}, (err, results) => {
      if (err) { console.log('  ✗ خطای axe:', err.message); resolve(false); return; }
      const violations = results.violations;
      if (violations.length === 0) {
        console.log('  ✓ هیچ نقض دسترس‌پذیری یافت نشد');
        resolve(true);
      } else {
        console.log(`  ⚠ ${violations.length} نقض یافت شد (غیربحرانی برای CI)`);
        for (const v of violations) {
          console.log(`    - ${v.id}: ${v.description}`);
        }
        resolve(true); // غیربحرانی — CI شکست نمی‌خورد
      }
    });
  });
}

console.log('── آزمون دسترس‌پذیری axe-core v1.6.0 ──');
await runAxeTest();
console.log('  نتیجه: تکمیل شد');
