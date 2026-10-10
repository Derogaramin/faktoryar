/**
 * فاکتوریار — آزمون E2E اختیاری با مرورگر واقعی (Puppeteer)
 * ------------------------------------------------------------------
 * نیازمندی: npm i puppeteer  (و دانلود Chromium)
 * اجرا:
 *   python3 tools/serve.py 8080 &
 *   node tests/e2e.mjs            # یا: E2E_URL=http://localhost:9000 node tests/e2e.mjs
 *
 * اگر Puppeteer در دسترس نباشد، آزمون با پیام «رد شد» و کد خروج ۰ پایان می‌یابد
 * تا زنجیره CI/آزمون‌های اصلی نشکند (نقد C-27).
 */
const URL_BASE = process.env.E2E_URL || 'http://127.0.0.1:8080';
const SHOTS = process.env.E2E_SHOTS || '/tmp/faktoryar-e2e';

let puppeteer;
try {
  puppeteer = (await import('puppeteer')).default;
} catch {
  console.log('⏭ Puppeteer در دسترس نیست — آزمون E2E رد شد (برای اجرا: npm i puppeteer)');
  process.exit(0);
}

import fs from 'node:fs';
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 950 });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? (pass++, console.log('  ✓ ' + n)) : (fail++, console.log('  ✗ ' + n + (x ? ' — ' + x : ''))); };

await page.goto(URL_BASE + '/index.html', { waitUntil: 'networkidle2', timeout: 30000 });
await page.evaluate(async () => {
  const db = await import('/assets/js/data/db.js');
  const seed = await import('/assets/js/data/seed.js');
  db.init(); seed.seed({ replace: true });
});
await page.reload({ waitUntil: 'networkidle2' });
await new Promise(r => setTimeout(r, 1500));

const routes = ['dashboard', 'sale', 'doc-form?type=sale&new=1', 'inventory', 'cheques', 'ledger', 'assets', 'report-pnl', 'mouodian', 'settings', 'data'];
for (const r of routes) {
  await page.evaluate(h => { location.hash = '#/' + h; }, r);
  await new Promise(res => setTimeout(res, 900));
  const txt = await page.evaluate(() => document.querySelector('#content h1')?.textContent || '');
  ok(`مسیر /${r} رندر شد`, txt.length > 0, txt);
  await page.screenshot({ path: `${SHOTS}/${r.replace(/[^a-z0-9]/gi, '_')}.png` });
}

// بازکردن تقویم
await page.evaluate(() => { location.hash = '#/sale'; });
await new Promise(r => setTimeout(r, 800));
await page.click('.dp-btn').catch(() => {});
await new Promise(r => setTimeout(r, 300));
ok('تقویم باز می‌شود', await page.evaluate(() => !!document.querySelector('.dp-pop')));

ok('بدون خطای کنسول/صفحه', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n  E2E: ${pass} موفق، ${fail} ناموفق — اسکرین‌شات‌ها: ${SHOTS}`);
await browser.close();
process.exit(fail ? 1 : 0);
