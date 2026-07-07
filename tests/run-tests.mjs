/**
 * فاکتوریار — اجرای آزمون‌ها در Node (بدون مرورگر)
 * فرمان:  node tests/run-tests.mjs
 *
 * این فایل همان مجموعه آزمون «tests/core-tests.js» را اجرا می‌کند
 * که در مرورگر توسط «tests/test.html» نیز استفاده می‌شود.
 */

// ---------- شبیه‌ساز محیط مرورگر ----------
const mem = new Map();
globalThis.localStorage = {
  get length() { return mem.size; },
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
  key: i => [...mem.keys()][i] ?? null,
};
globalThis.Blob = class Blob { constructor(p) { this.size = (p || []).reduce((a, x) => a + String(x).length, 0); } };
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = undefined;

// ---------- اجرا ----------
const { runAll, getGroups } = await import('./core-tests.js');

console.log('═══════════════════════════════════════════════════════════════');
console.log('  آزمون‌های هسته فاکتوریار');
console.log('═══════════════════════════════════════════════════════════════');

const t0 = Date.now();
const res = await runAll((g) => { if (g !== 'done') console.log('\n▌ ' + g); });
const ms = Date.now() - t0;

const groups = getGroups(res.results);
for (const g of groups) {
  const fails = g.items.filter(i => !i.ok);
  console.log(`  ${fails.length ? '✗' : '✓'} ${g.name}: ${g.pass}/${g.items.length}`);
  for (const f of fails) console.log(`      ✗ ${f.name} — ${f.message}`);
}

console.log('\n═══════════════════════════════════════════════════════════════');
console.log(`  نتیجه: ${res.pass} موفق، ${res.fail} ناموفق از ${res.total} آزمون  (${(ms / 1000).toFixed(2)} ثانیه)`);
console.log(`  داده نمونه: ${JSON.stringify(res.stats.seed)}`);
console.log(`  حجم داده: ${res.stats.storage.appSizeText}`);
console.log('═══════════════════════════════════════════════════════════════\n');
process.exit(res.fail ? 1 : 0);
