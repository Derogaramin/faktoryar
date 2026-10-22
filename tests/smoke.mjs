/**
 * فاکتوریار — آزمون دود (Smoke Test) رابط کاربری با jsdom
 * همه نماها با داده نمونه رندر می‌شوند تا خطاهای زمان اجرا شناسایی شود.
 * فرمان: node tests/smoke.mjs
 */
import { JSDOM } from '/tmp/node_modules/jsdom/lib/api.js';

const dom = new JSDOM(`<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8"></head>
<body><div id="boot"></div><div id="app"></div><div id="print-root"></div></body></html>`, {
  url: 'http://localhost/index.html',
  pretendToBeVisual: true,
  resources: undefined,
});
const { window } = dom;

// ---- نصب globalهای مرورگری ----
globalThis.window = window;
globalThis.document = window.document;
globalThis.navigator = window.navigator;
globalThis.location = window.location;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.Element = window.Element;
globalThis.DocumentFragment = window.DocumentFragment;
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
globalThis.KeyboardEvent = window.KeyboardEvent;
globalThis.MouseEvent = window.MouseEvent;
globalThis.getComputedStyle = window.getComputedStyle.bind(window);
globalThis.requestAnimationFrame = cb => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = id => clearTimeout(id);
globalThis.Blob = window.Blob;
globalThis.URL.createObjectURL = () => 'blob:mock';
globalThis.URL.revokeObjectURL = () => {};
globalThis.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
if (!window.matchMedia) window.matchMedia = globalThis.matchMedia;
globalThis.alert = (m) => { console.log('  [alert]', m); };
globalThis.confirm = () => true;
// jsdom خودش localStorage دارد؛ آن را به globalThis می‌دهیم
Object.defineProperty(globalThis, 'localStorage', { value: window.localStorage, configurable: true });

// ---- گزینه: تولید پیش‌نمایش ایستا از نماها ----
const PREVIEW = process.argv.includes('--preview');
const PREVIEW_DIR = '/tmp/shots';
if (PREVIEW) {
  const fs = await import('node:fs');
  fs.mkdirSync(PREVIEW_DIR, { recursive: true });
}
function shellHtml(title, bodyHtml, theme = 'light') {
  return `<!DOCTYPE html><html lang="fa" dir="rtl" data-theme="${theme}"><head><meta charset="utf-8">
<title>${title}</title>
<link rel="stylesheet" href="/vendor/vazirmatn.css">
<link rel="stylesheet" href="/assets/css/style.css">
<link rel="stylesheet" href="/assets/css/print.css">
<style>body{background:var(--bg)}#content{padding:20px 22px}</style>
</head><body><div id="content">${bodyHtml}</div></body></html>`;
}

// ---- راه‌اندازی ----
let pass = 0, fail = 0;
const errors = [];
window.addEventListener('error', e => { errors.push(String(e.error || e.message)); });
const origErr = console.error;
console.error = (...a) => { errors.push(a.map(String).join(' ')); origErr(...a); };

const db = await import('../assets/js/data/db.js');
const storeMod = await import('../assets/js/data/store.js');
const seedMod = await import('../assets/js/data/seed.js');
const app = await import('../assets/js/app.js');
const layout = await import('../assets/js/ui/layout.js');
const router = await import('../assets/js/router.js');

db.init();
seedMod.seed({ replace: true });
app.applySettingsToUI();
const content = layout.buildLayout();
router.setTarget(content);

console.log('═══════════════════════════════════════════');
console.log('  آزمون دود رابط کاربری (jsdom)');
console.log('═══════════════════════════════════════════');

const VIEWS = [
  ['dashboard', () => import('../assets/js/views/dashboard.js'), 'default', {}],
  ['sale list', () => import('../assets/js/views/documents.js'), 'documentsView', {}],
  ['purchase list', () => import('../assets/js/views/documents.js'), 'documentsView', {}],
  ['doc-form (sale new)', () => import('../assets/js/views/docForm.js'), 'default', { type: 'sale', new: '1' }],
  ['doc-form (purchase new)', () => import('../assets/js/views/docForm.js'), 'default', { type: 'purchase', new: '1' }],
  ['inventory', () => import('../assets/js/views/inventory.js'), 'inventoryView', {}],
  ['movements', () => import('../assets/js/views/movements.js'), 'default', {}],
  ['stock-ops', () => import('../assets/js/views/stockOps.js'), 'default', {}],
  ['stocktake', () => import('../assets/js/views/stocktake.js'), 'default', {}],
  ['production', () => import('../assets/js/views/production.js'), 'productionView', {}],
  ['bom', () => import('../assets/js/views/bom.js'), 'default', {}],
  ['finance', () => import('../assets/js/views/finance.js'), 'financeView', {}],
  ['expenses', () => import('../assets/js/views/finance.js'), 'expensesView', {}],
  ['products', () => import('../assets/js/views/basics.js'), 'productsView', {}],
  ['categories', () => import('../assets/js/views/basics.js'), 'categoriesView', {}],
  ['parties', () => import('../assets/js/views/basics.js'), 'partiesView', {}],
  ['customers', () => import('../assets/js/views/basics.js'), 'customersView', {}],
  ['suppliers', () => import('../assets/js/views/basics.js'), 'suppliersView', {}],
  ['warehouses', () => import('../assets/js/views/basics.js'), 'warehousesView', {}],
  ['accounts', () => import('../assets/js/views/basics.js'), 'accountsView', {}],
  ['report-pnl', () => import('../assets/js/views/reports.js'), 'pnlView', {}],
  ['report-sales', () => import('../assets/js/views/reports.js'), 'salesReportView', {}],
  ['report-purchases', () => import('../assets/js/views/reports.js'), 'purchaseReportView', {}],
  ['report-inventory', () => import('../assets/js/views/reports.js'), 'inventoryReportView', {}],
  ['report-accounts', () => import('../assets/js/views/reports.js'), 'accountsReportView', {}],
  ['report-products', () => import('../assets/js/views/reports.js'), 'productsReportView', {}],
  ['report-vat', () => import('../assets/js/views/reports.js'), 'vatReportView', {}],
  ['report-cash', () => import('../assets/js/views/reports.js'), 'cashReportView', {}],
  ['report-production', () => import('../assets/js/views/reports.js'), 'productionReportView', {}],
  ['report-compare', () => import('../assets/js/views/reports.js'), 'compareView', {}],
  ['settings', () => import('../assets/js/views/settings.js'), 'default', {}],
  ['data', () => import('../assets/js/views/data.js'), 'default', {}],
  ['users', () => import('../assets/js/views/users.js'), 'default', {}],
  ['logs', () => import('../assets/js/views/logs.js'), 'default', {}],
  ['cheques', () => import('../assets/js/views/cheques.js'), 'default', {}],
  ['ledger', () => import('../assets/js/views/ledger.js'), 'default', {}],
  ['mouodian', () => import('../assets/js/views/mouodian.js'), 'default', {}],
  ['assets', () => import('../assets/js/views/assets.js'), 'default', {}],
  ['guide', () => import('../assets/js/views/guide.js'), 'default', {}],
  ['about', () => import('../assets/js/views/about.js'), 'aboutView', {}],
  ['notFound', () => import('../assets/js/views/about.js'), 'default', {}],
];

for (const [name, loader, fn, params] of VIEWS) {
  const before = errors.length;
  try {
    const mod = await loader();
    const node = await mod[fn](params, name);
    if (!node || !node.appendChild) throw new Error('نمای خروجی نامعتبر');
    content.innerHTML = '';
    content.appendChild(node);
    const htmlLen = content.innerHTML.length;
    if (htmlLen < 200) throw new Error('محتوای نما بسیار کوتاه است: ' + htmlLen);
    if (errors.length > before) throw new Error('خطای کنسول: ' + errors.slice(before).join(' | ').slice(0, 300));
    pass++;
    console.log(`  ✓ ${name} (${(htmlLen / 1024).toFixed(1)} KB HTML)`);
  } catch (e) {
    fail++;
    console.log(`  ✗ ${name} — ${e.message}`);
    if (e.stack) console.log('     ' + String(e.stack).split('\n').slice(1, 4).join('\n     '));
  }
}

// ---- آزمون بازکردن فرم‌های CRUD (رگرسیون: fields تابعی) ----
const CRUD_VIEWS = [
  ['categories', () => import('../assets/js/views/basics.js'), 'categoriesView'],
  ['parties', () => import('../assets/js/views/basics.js'), 'partiesView'],
  ['warehouses', () => import('../assets/js/views/basics.js'), 'warehousesView'],
  ['accounts', () => import('../assets/js/views/basics.js'), 'accountsView'],
];
for (const [name, loader, fn] of CRUD_VIEWS) {
  const before = errors.length;
  try {
    // پاک‌سازی مودال‌های باقی‌مانده از آزمون‌های قبل
    document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
    document.body.classList.remove('modal-open');
    const mod = await loader();
    const node = await mod[fn]({});
    content.innerHTML = '';
    content.appendChild(node);
    const addBtn = node.querySelector('.ph-actions .btn-primary');
    if (!addBtn) throw new Error('دکمه افزودن پیدا نشد');
    addBtn.click();
    await new Promise(r => setTimeout(r, 60));
    const backs = document.querySelectorAll('.modal-backdrop');
    const modalBox = backs.length ? backs[backs.length - 1].querySelector('.modal') : null;
    if (!modalBox) throw new Error('مودال فرم باز نشد');
    const inputs = modalBox.querySelectorAll('input,select,textarea').length;
    if (inputs < 2) throw new Error('فرم خالی است (' + inputs + ' کنترل)');
    // بستن
    document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
    document.body.classList.remove('modal-open');
    if (errors.length > before) throw new Error('خطای کنسول: ' + errors.slice(before).join(' | ').slice(0, 200));
    pass++;
    console.log(`  ✓ فرم CRUD باز شد: ${name} (${inputs} کنترل)`);
  } catch (e) {
    fail++;
    console.log(`  ✗ فرم CRUD: ${name} — ${e.message}`);
    document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
    document.body.classList.remove('modal-open');
  }
}

// ---- آزمون تعامل با انتخابگر تاریخ (رگرسیون: بازگشت بی‌پایان و نماد تعریف‌نشده) ----
try {
  const before = errors.length;
  const docsView = await (await import('../assets/js/views/documents.js')).documentsView({}, 'sale');
  content.innerHTML = '';
  content.appendChild(docsView);
  const dpBtn = content.querySelector('.dp-btn');
  if (!dpBtn) throw new Error('دکمه تقویم پیدا نشد');
  dpBtn.click();
  await new Promise(r => setTimeout(r, 50));
  const pop = document.body.querySelector('.dp-pop');
  if (!pop) throw new Error('پاپ‌آپ تقویم باز نشد');
  const cells = pop.querySelectorAll('.dp-cell:not(.empty)');
  if (cells.length < 28 || cells.length > 31) throw new Error('تعداد روزهای ماه نامعتبر: ' + cells.length);
  if (!pop.querySelector('.dp-head select')) throw new Error('select ماه/سال وجود ندارد');
  // کلیک روی یک روز معتبر
  const target = [...cells].find(c => !c.disabled);
  target.click();
  await new Promise(r => setTimeout(r, 30));
  const input = content.querySelector('.dp-input');
  if (!/^\d{4}\/\d{2}\/\d{2}$/.test(input.value)) throw new Error('مقدار ورودی پس از انتخاب معتبر نیست: ' + input.value);
  if (document.body.querySelector('.dp-pop')) throw new Error('پاپ‌آپ پس از انتخاب بسته نشد');
  // بازکردن دوباره و بستن با Esc
  dpBtn.click();
  await new Promise(r => setTimeout(r, 30));
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  pop.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  if (errors.length > before) throw new Error('خطای کنسول هنگام کار با تقویم: ' + errors.slice(before).join(' | ').slice(0, 200));
  pass++;
  console.log('  ✓ انتخابگر تاریخ: باز شدن، رندر روزها، انتخاب و بسته‌شدن');
} catch (e) {
  fail++;
  console.log('  ✗ انتخابگر تاریخ — ' + e.message);
}
document.querySelectorAll('.dp-pop').forEach(p => p.remove());

// ---- آزمون نمایش جزئیات یک فاکتور ----
try {
  const anyDoc = db.query.all('documents').find(d => d.status === 'confirmed' && d.type === 'sale');
  const before = errors.length;
  const mod = await import('../assets/js/views/docForm.js');
  const node = await mod.default({ type: 'sale', view: anyDoc.id });
  content.innerHTML = '';
  content.appendChild(node);
  if (errors.length > before) throw new Error('خطای کنسول: ' + errors.slice(before).join(' | '));
  if (content.innerHTML.length < 2000) throw new Error('نمای جزئیات فاکتور خالی است');
  pass++; console.log(`  ✓ doc detail (نمایش فاکتور ${anyDoc.docNumber})`);
} catch (e) { fail++; console.log('  ✗ doc detail — ' + e.message); }

// ---- آزمون قالب چاپ فاکتور ----
try {
  const before = errors.length;
  const pr = await import('../assets/js/services/print.js');
  const anyDoc = db.query.all('documents').find(d => d.status === 'confirmed' && d.type === 'sale');
  const html = pr.invoiceHTML(db.query.find('documents', anyDoc.id));
  if (!html.includes('inv-items') || !html.includes('sheet')) throw new Error('قالب چاپ ناقص است');
  if (html.includes('undefined')) throw new Error('مقدار undefined در قالب چاپ وجود دارد');
  if (errors.length > before) throw new Error('خطای کنسول');
  pass++; console.log('  ✓ قالب چاپ فاکتور (' + (html.length / 1024).toFixed(1) + ' KB)');
} catch (e) { fail++; console.log('  ✗ قالب چاپ فاکتور — ' + e.message); }

// ---- آزمون قالب گزارش ----
try {
  const pr = await import('../assets/js/services/print.js');
  const html = pr.genericDocHTML('گزارش آزمایشی', { columns: [{ label: 'عنوان', key: 'a' }], rows: [{ a: 1 }, { a: 2 }], totals: ['جمع'] });
  if (!html.includes('گزارش آزمایشی') || html.includes('undefined')) throw new Error('قالب گزارش نامعتبر');
  pass++; console.log('  ✓ قالب چاپ گزارش');
} catch (e) { fail++; console.log('  ✗ قالب چاپ گزارش — ' + e.message); }

// ---- آزمون داشبوردهای اختصاصی نقش‌ها ----
try {
  const dashMod = await import('../assets/js/views/dashboard.js');
  const prevActive = db.settings().security.activeUserId || '';
  if (!db.query.find('users', 'u_sales_t')) db.cmd.add('users', { id: 'u_sales_t', username: 'sales_t', name: 'فروشنده تست', role: 'sales', active: true }, { silent: true });
  if (!db.query.find('users', 'u_viewer_t')) db.cmd.add('users', { id: 'u_viewer_t', username: 'viewer_t', name: 'ناظر تست', role: 'viewer', active: true }, { silent: true });
  const roleCases = [
    ['u_wh', 'داشبورد انبار'],
    ['u_sales_t', 'داشبورد فروش'],
    ['u_viewer_t', 'داشبورد کلی'],
  ];
  for (const [uid, marker] of roleCases) {
    const before = errors.length;
    db.setSettings({ security: { activeUserId: uid } });
    const node = await dashMod.default({});
    content.innerHTML = '';
    content.appendChild(node);
    if (!content.innerHTML.includes(marker)) throw new Error(`نشان «${marker}» برای کاربر ${uid} یافت نشد`);
    if (errors.length > before) throw new Error('خطای کنسول: ' + errors[before]);
    pass++; console.log('  ✓ داشبورد نقش — ' + marker);
  }
  db.setSettings({ security: { activeUserId: prevActive } });
  const adminNode = await dashMod.default({});
  if (!adminNode || !adminNode.appendChild) throw new Error('داشبورد مدیر نامعتبر');
  content.innerHTML = '';
  content.appendChild(adminNode);
  pass++; console.log('  ✓ داشبورد مدیر/حسابدار (حالت کامل)');
} catch (e) { fail++; console.log('  ✗ داشبورد نقش‌محور — ' + e.message); }

// ---- تولید پیش‌نمایش ایستا ----
if (PREVIEW) {
  const fs = await import('node:fs');
  const shots = [
    ['dashboard', () => import('../assets/js/views/dashboard.js'), 'default', {}],
    ['sale', () => import('../assets/js/views/documents.js'), 'documentsView', {}],
    ['doc-form', () => import('../assets/js/views/docForm.js'), 'default', { type: 'sale', new: '1' }],
    ['inventory', () => import('../assets/js/views/inventory.js'), 'inventoryView', {}],
    ['pnl', () => import('../assets/js/views/reports.js'), 'pnlView', {}],
    ['report-sales', () => import('../assets/js/views/reports.js'), 'salesReportView', {}],
    ['production', () => import('../assets/js/views/production.js'), 'productionView', {}],
    ['finance', () => import('../assets/js/views/finance.js'), 'financeView', {}],
    ['settings', () => import('../assets/js/views/settings.js'), 'default', {}],
    ['cheques', () => import('../assets/js/views/cheques.js'), 'default', {}],
    ['ledger', () => import('../assets/js/views/ledger.js'), 'default', {}],
    ['mouodian', () => import('../assets/js/views/mouodian.js'), 'default', {}],
    ['assets', () => import('../assets/js/views/assets.js'), 'default', {}],
    ['report-compare', () => import('../assets/js/views/reports.js'), 'compareView', {}],
  ];
  for (const [name, loader, fn, params] of shots) {
    try {
      const mod = await loader();
      const node = await mod[fn](params, name);
      content.innerHTML = '';
      content.appendChild(node);
      fs.writeFileSync(`${PREVIEW_DIR}/view-${name}.html`, shellHtml(name, content.innerHTML, 'light'));
      console.log(`  📄 پیش‌نمایش: view-${name}.html`);
    } catch (e) { console.log('  ✗ پیش‌نمایش ' + name + ': ' + e.message); }
  }
  // داشبوردهای نقش‌محور (پیش‌نمایش ایستا)
  try {
    const dashMod = await import('../assets/js/views/dashboard.js');
    const prevActive = db.settings().security.activeUserId || '';
    const roleShots = [['u_wh', 'warehouse'], ['u_sales_t', 'sales'], ['u_viewer_t', 'viewer']];
    for (const [uid, name] of roleShots) {
      if (!db.query.find('users', uid)) continue;
      db.setSettings({ security: { activeUserId: uid } });
      const node = await dashMod.default({});
      content.innerHTML = '';
      content.appendChild(node);
      fs.writeFileSync(`${PREVIEW_DIR}/view-dashboard-${name}.html`, shellHtml(`dashboard-${name}`, content.innerHTML, 'light'));
      console.log(`  📄 پیش‌نمایش: view-dashboard-${name}.html`);
    }
    db.setSettings({ security: { activeUserId: prevActive } });
  } catch (e) { console.log('  ✗ پیش‌نمایش داشبوردهای نقش: ' + e.message); }

  // قالب چاپ فاکتور
  try {
    const pr = await import('../assets/js/services/print.js');
    const doc = db.query.all('documents').find(d => d.type === 'sale' && d.status === 'confirmed');
    const html = pr.invoiceHTML(db.query.find('documents', doc.id));
    fs.writeFileSync(`${PREVIEW_DIR}/invoice-print.html`,
      `<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>پیش‌نمایش چاپ فاکتور</title>
<link rel="stylesheet" href="/vendor/vazirmatn.css"><link rel="stylesheet" href="/assets/css/print.css">
<style>body{background:#e9edf4;padding:24px;display:flex;justify-content:center}.sheet{box-shadow:0 12px 44px rgba(0,0,0,.25)}</style>
</head><body>${html}</body></html>`);
    console.log('  📄 پیش‌نمایش: invoice-print.html');
    fs.writeFileSync(`${PREVIEW_DIR}/invoice-print-dark.html`,
      shellHtml('invoice', html, 'dark'));
  } catch (e) { console.log('  ✗ پیش‌نمایش چاپ: ' + e.message); }
}

console.log('\n═══════════════════════════════════════════');
console.log(`  نتیجه: ${pass} موفق، ${fail} ناموفق از ${pass + fail}`);
console.log('═══════════════════════════════════════════\n');
process.exit(fail ? 1 : 0);
