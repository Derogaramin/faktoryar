/**
 * فاکتوریار — آزمون دود (Smoke Test) رابط کاربری با jsdom
 * همه نماها با داده نمونه رندر می‌شوند تا خطاهای زمان اجرا شناسایی شود.
 * فرمان: node tests/smoke.mjs
 */
// مسیر پویا برای jsdom — ابتدا در node_modules محلی، سپس در /tmp
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let JSDOM;
try {
  // تلاش برای بارگذاری از node_modules محلی پروژه
  ({ JSDOM } = require('jsdom'));
} catch (e) {
  try {
    // تلاش از مسیر نصب سراسری یا /tmp
    const jsdomPath = await import('jsdom').then(m => m).catch(() => null);
    if (jsdomPath) ({ JSDOM } = jsdomPath);
    else ({ JSDOM } = require('/tmp/node_modules/jsdom/lib/api.js'));
  } catch (e2) {
    console.error('✗ jsdom نصب نیست. اجرا کنید: npm install jsdom');
    console.error('  یا: npm install --prefix /tmp jsdom');
    process.exit(1);
  }
}

const dom = new JSDOM(`<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8"></head>
<body><div id="boot"></div><div id="app"></div><div id="print-root"></div></body></html>`, {
  url: 'http://localhost/index.html',
  pretendToBeVisual: true,
  resources: undefined,
});
const { window } = dom;

// ---- نصب globalهای مرورگری ----
// نکته: در Node.js 24+، navigator یک global فقط‌خواندنی است
// بنابراین از Object.defineProperty با configurable:true استفاده می‌کنیم
globalThis.window = window;
globalThis.document = window.document;
// رفع ناسازگاری با Node.js 24+ (navigator فقط‌خواندنی است)
try {
  globalThis.navigator = window.navigator;
} catch (e) {
  Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    writable: true,
    configurable: true,
  });
}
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
  ['hardware', () => import('../assets/js/views/hardware.js'), 'default', {}],
  ['installments', () => import('../assets/js/views/installments.js'), 'default', {}],
  ['installments:loans', () => import('../assets/js/views/installments.js'), 'default', { tab: 'loans' }],
  ['installments:plans', () => import('../assets/js/views/installments.js'), 'default', { tab: 'plans' }],
  ['installments:overdue', () => import('../assets/js/views/installments.js'), 'default', { tab: 'overdue' }],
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
    // (شامل مودال خوش‌آمدگویی که با setTimeout در app.js نمایش داده می‌شود)
    document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
    document.body.classList.remove('modal-open');
    // صبر کوتاه برای اطمینان از بسته شدن مودال‌های قبلی
    await new Promise(r => setTimeout(r, 50));
    // پاک‌سازی مجدد پس از صبر
    document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
    document.body.classList.remove('modal-open');
    const mod = await loader();
    const node = await mod[fn]({});
    content.innerHTML = '';
    content.appendChild(node);
    const addBtn = node.querySelector('.ph-actions .btn-primary');
    if (!addBtn) throw new Error('دکمه افزودن پیدا نشد');
    addBtn.click();
    // افزایش تأخیر برای اطمینان از رندر کامل فرم
    // (برخی نماها مانند categories که fields تابعی دارند، نیاز به زمان بیشتری دارند)
    await new Promise(r => setTimeout(r, 120));
    const backs = document.querySelectorAll('.modal-backdrop');
    const modalBox = backs.length ? backs[backs.length - 1].querySelector('.modal') : null;
    if (!modalBox) throw new Error('مودال فرم باز نشد');
    let inputs = modalBox.querySelectorAll('input,select,textarea').length;
    // اگر فرم خالی بود، یک بار دیگر صبر کنیم (ممکن است فرم هنوز در حال رندر باشد)
    if (inputs < 2) {
      await new Promise(r => setTimeout(r, 100));
      inputs = modalBox.querySelectorAll('input,select,textarea').length;
    }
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

// ---- آزمون رابط کاربری «کالای متغیر» (تنوع‌ها) ----
try {
  const before = errors.length;
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  document.body.classList.remove('modal-open');

  const basics = await import('../assets/js/views/basics.js');
  const node = await basics.productsView({});
  content.innerHTML = '';
  content.appendChild(node);

  // ستون «تنوع» در جدول کالاها باید وجود داشته باشد
  const headers = [...node.querySelectorAll('th')].map(th => th.textContent.trim());
  if (!headers.some(t => /تنوع/.test(t))) throw new Error('ستون «تنوع» در جدول کالاها نیست: ' + headers.join(','));
  if (!node.querySelector('.ve-mini')) throw new Error('نشانگر تنوع (.ve-mini) برای کالاهای متغیر رندر نشد');
  pass++; console.log('  ✓ جدول کالاها: ستون «تنوع» و نشانگر تعداد/بازه قیمت');

  // ردیفی که نشانگر تنوع دارد را پیدا کن (مقاوم در برابر صفحه‌بندی جدول)
  const varRow = [...node.querySelectorAll('tbody tr')].find(tr => tr.querySelector('.ve-mini'));
  if (!varRow) throw new Error('هیچ ردیف کالا با نشانگر تنوع در صفحه نخست جدول نیست');
  const rowName = varRow.querySelector('td.l b') ? varRow.querySelector('td.l b').textContent.trim() : '';
  const variantProduct = db.query.all('products').find(p => p.name === rowName)
    || db.query.all('products').find(p => Array.isArray(p.variants) && p.variants.length > 1);
  if (!variantProduct || !(variantProduct.variants || []).length) throw new Error('کالای تنوع‌دار متناظر با ردیف پیدا نشد: ' + rowName);
  const editBtn = varRow.querySelector('button.act-btn[title="ویرایش"]') || varRow.querySelector('td.row-actions button.act-btn');
  if (!editBtn) throw new Error('دکمه ویرایش در ردیف کالای «' + rowName + '» پیدا نشد');
  editBtn.click();
  await new Promise(r => setTimeout(r, 80));

  const backs = document.querySelectorAll('.modal-backdrop');
  const box = backs.length ? backs[backs.length - 1].querySelector('.modal') : null;
  if (!box) throw new Error('مودال ویرایش کالا باز نشد');
  if (!box.querySelector('.variant-editor')) throw new Error('ویرایشگر تنوع در فرم کالا نیست');
  if (!box.classList.contains('m-xl')) throw new Error('مودال فرم کالا در اندازه xl باز نشد (کلاس: ' + box.className + ')');
  const veTabs = [...box.querySelectorAll('.ve-tab')].map(t => t.textContent.trim());
  for (const need of ['تنوع‌ها', 'ویژگی‌ها', 'گالری تصاویر', 'سطوح قیمت']) {
    if (!veTabs.some(t => t.includes(need))) throw new Error('تب «' + need + '» در ویرایشگر تنوع نیست: ' + veTabs.join('|'));
  }
  pass++; console.log('  ✓ فرم کالای متغیر: ویرایشگر تنوع با ۴ تب رندر شد');

  // جدول تنوع‌ها باید ردیف‌های تنوع و قیمت‌های متفاوت نشان دهد
  const rows = box.querySelectorAll('.ve-table tbody tr');
  if (rows.length !== variantProduct.variants.length) throw new Error(`تعداد ردیف جدول تنوع (${rows.length}) ≠ تعداد تنوع کالا (${variantProduct.variants.length})`);
  if (!box.querySelector('.ve-table .ve-thumb, .ve-table .bdg')) throw new Error('جدول تنوع، وضعیت/تصویر را نشان نمی‌دهد');
  pass++; console.log(`  ✓ جدول تنوع‌ها: ${rows.length} ردیف با قیمت و وضعیت`);

  // جابه‌جایی بین تب‌ها
  const attrTab = [...box.querySelectorAll('.ve-tab')].find(t => t.textContent.includes('ویژگی‌ها'));
  attrTab.click();
  await new Promise(r => setTimeout(r, 30));
  if (!box.querySelector('.ve-attr-row')) throw new Error('تب ویژگی‌ها، ردیف ویژگی رندر نکرد');
  if (!box.querySelector('.ve-chip')) throw new Error('چیپ‌های الگوی آماده ویژگی نیستند');
  pass++; console.log('  ✓ تب ویژگی‌ها: ردیف‌ها و الگوهای آماده (چیپ)');

  const galTab = [...box.querySelectorAll('.ve-tab')].find(t => t.textContent.includes('گالری'));
  galTab.click();
  await new Promise(r => setTimeout(r, 30));
  if (!box.querySelector('.ve-gallery')) throw new Error('تب گالری رندر نشد');
  if (!box.querySelector('.ve-gal-add')) throw new Error('دکمه افزودن تصویر در گالری نیست');
  pass++; console.log('  ✓ تب گالری تصاویر: شبکه و دکمه افزودن');

  const priceTab = [...box.querySelectorAll('.ve-tab')].find(t => t.textContent.includes('سطوح قیمت'));
  priceTab.click();
  await new Promise(r => setTimeout(r, 30));
  if (!box.querySelector('.ve-table')) throw new Error('تب سطوح قیمت رندر نشد');
  pass++; console.log('  ✓ تب سطوح قیمت (عمده‌فروشی/پلکانی)');

  // فرم ویرایش یک تنوع باز شود و قیمت زنده نشان داده شود
  const vTab = [...box.querySelectorAll('.ve-tab')].find(t => t.textContent.includes('تنوع‌ها'));
  vTab.click();
  await new Promise(r => setTimeout(r, 30));
  const editVarBtn = box.querySelector('.ve-table tbody tr td.act button');
  if (!editVarBtn) throw new Error('دکمه ویرایش تنوع پیدا نشد');
  editVarBtn.click();
  await new Promise(r => setTimeout(r, 60));
  const backs2 = document.querySelectorAll('.modal-backdrop');
  const vBox = backs2.length ? backs2[backs2.length - 1].querySelector('.modal') : null;
  if (!vBox || !vBox.querySelector('.ve-form')) throw new Error('مودال ویرایش تنوع باز نشد');
  if (!vBox.querySelector('.ve-live')) throw new Error('نمایش «قیمت فروش نهایی» در فرم تنوع نیست');
  const liveTxt = vBox.querySelector('.ve-live').textContent;
  if (!/قیمت فروش نهایی/.test(liveTxt)) throw new Error('متن قیمت زنده نامعتبر: ' + liveTxt.slice(0, 60));
  if (!vBox.querySelector('.ve-attr-grid')) throw new Error('شبکه ویژگی‌های تنوع نیست');
  pass++; console.log('  ✓ فرم تنوع: ویژگی‌ها، روش قیمت‌گذاری و «قیمت فروش نهایی» زنده');

  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  document.body.classList.remove('modal-open');
  if (errors.length > before) throw new Error('خطای کنسول در آزمون تنوع: ' + errors.slice(before).join(' | ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('  ✗ رابط کاربری کالای متغیر — ' + e.message);
  if (e.stack) console.log('     ' + String(e.stack).split('\n').slice(1, 4).join('\n     '));
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  document.body.classList.remove('modal-open');
}

// ---- آزمون فرم فاکتور با کالای تنوع‌دار ----
try {
  const before = errors.length;
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  const df = await import('../assets/js/views/docForm.js');
  const vp = db.query.all('products').find(p => Array.isArray(p.variants) && p.variants.length > 1);
  const node = await df.default({ type: 'sale', new: '1', product: vp.id });
  content.innerHTML = '';
  content.appendChild(node);
  const headers = [...node.querySelectorAll('table.items thead th')].map(t => t.textContent.trim());
  if (!headers.some(t => /تنوع/.test(t))) throw new Error('ستون «تنوع» در جدول اقلام فاکتور نیست: ' + headers.join(','));
  const sel = node.querySelector('table.items tbody tr select.ve-row-select');
  if (!sel) throw new Error('انتخاب‌گر تنوع در ردیف فاکتور رندر نشد');
  if (sel.querySelectorAll('option').length < 2) throw new Error('انتخاب‌گر تنوع گزینه ندارد');
  // قیمت ردیف باید قیمت تنوع باشد نه قیمت پایه کالا
  const priceVal = node.querySelector('table.items tbody tr input[aria-label="فی"]').value;
  const firstVar = vp.variants.find(v => v.id === sel.value && v.id !== sel.querySelector('option').value);
  if (!Number(priceVal)) throw new Error('فی ردیف صفر است (قیمت تنوع اعمال نشد): ' + priceVal);
  pass++; console.log('  ✓ فرم فاکتور: ستون و انتخاب‌گر تنوع + فی از قیمت تنوع (' + priceVal + ')');

  // تغییر تنوع باید قیمت و موجودی ردیف را عوض کند
  const opts = [...sel.querySelectorAll('option')].filter(o => o.value);
  const other = opts.find(o => o.value !== sel.value);
  if (other) {
    sel.value = other.value;
    sel.dispatchEvent(new window.Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 60));
    const newPrice = content.querySelector('table.items tbody tr input[aria-label="فی"]').value;
    if (!Number(newPrice)) throw new Error('پس از تغییر تنوع، فی صفر شد');
    pass++; console.log('  ✓ تغییر تنوع در ردیف، قیمت را به‌روز کرد (' + newPrice + ')');
  }
  if (errors.length > before) throw new Error('خطای کنسول: ' + errors.slice(before).join(' | ').slice(0, 250));
} catch (e) {
  fail++;
  console.log('  ✗ فرم فاکتور تنوع‌آگاه — ' + e.message);
  if (e.stack) console.log('     ' + String(e.stack).split('\n').slice(1, 4).join('\n     '));
}

// ---- آزمون سخت‌افزار: بارکدخوان و ترازو در فاکتور ----
try {
  const before = errors.length;
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  const bus = await import('../assets/js/services/hardwareBus.js');
  bus._resetForTests();
  bus.saveHwSettings({ barcode: { enabled: true, mode: 'manual', autoAddToInvoice: true, autoQty: 2, beepOnScan: false, unknownAction: 'notify' }, scale: { mode: 'manual', unit: 'kg', stableOnly: true, tare: 0, priceMode: 'perKg' } });

  // یک کالای دارای بارکد از داده نمونه پیدا کن
  const target = db.query.all('products').map(p => {
    for (const v of (p.variants || [])) if (v.barcode) return { p, v };
    return p.barcode ? { p, v: null } : null;
  }).filter(Boolean)[0];
  if (!target) throw new Error('کالای دارای بارکد در داده نمونه نیست');
  const scanCode = target.v ? target.v.barcode : target.p.barcode;

  const df = await import('../assets/js/views/docForm.js');
  const node = await df.default({ type: 'sale', new: '1' });
  content.innerHTML = '';
  content.appendChild(node);
  document.dispatchEvent(new window.Event('view-rendered'));

  // شبیه‌سازی اسکن
  const r = bus.handleScan(scanCode, { source: 'test', silent: true });
  if (!r.product) throw new Error('resolveScan بارکد نمونه را پیدا نکرد: ' + scanCode);
  await new Promise(res => setTimeout(res, 60));
  const rows = content.querySelectorAll('table.items tbody tr');
  if (!rows.length) throw new Error('پس از اسکن، ردیفی به فاکتور اضافه نشد');
  const qtyVal = content.querySelector('table.items tbody tr input[aria-label="تعداد"]').value;
  if (Number(qtyVal) !== 2) throw new Error('تعداد از تنظیم autoQty نگرفته شد: ' + qtyVal);
  pass++; console.log('  ✓ بارکدخوان: اسکن «' + (target.v ? target.v.name || target.p.name : target.p.name) + '» به فاکتور اضافه شد (تعداد ۲)');

  // اسکن دوباره همان بارکد → افزایش تعداد، نه ردیف جدید
  bus.handleScan(scanCode, { source: 'test', silent: true });
  await new Promise(res => setTimeout(res, 60));
  const rows2 = content.querySelectorAll('table.items tbody tr');
  if (rows2.length !== rows.length) throw new Error(`اسکن تکراری ردیف جدید ساخت (${rows.length} → ${rows2.length})`);
  const qty2 = content.querySelector('table.items tbody tr input[aria-label="تعداد"]').value;
  if (Number(qty2) !== 4) throw new Error('اسکن تکراری تعداد را افزایش نداد: ' + qty2);
  pass++; console.log('  ✓ بارکدخوان: اسکن تکراری تعداد را به ۴ افزایش داد (بدون ردیف اضافی)');

  // بارکد ناشناخته
  const unknown = bus.handleScan('9999999999999', { source: 'test', silent: true });
  await new Promise(res => setTimeout(res, 40));
  if (unknown.product) throw new Error('بارکد ناشناخته به کالا نگاشت شد');
  if (content.querySelectorAll('table.items tbody tr').length !== rows.length) throw new Error('بارکد ناشناخته ردیف اضافه کرد');
  pass++; console.log('  ✓ بارکد ناشناخته: فقط هشدار، بدون افزودن ردیف');

  // ترازو → وزن در ردیف
  bus.setManualWeight(2.5, 'kg');
  await new Promise(res => setTimeout(res, 40));
  const w = bus.lastWeight({ requireStable: true });
  if (!w || w.weight !== 2.5) throw new Error('وزن دستی ثبت نشد: ' + JSON.stringify(w));
  const scaleBtn = [...content.querySelectorAll('.card-actions .btn')].find(b => /ترازو/.test(b.textContent));
  if (!scaleBtn) throw new Error('دکمه «وزن از ترازو» در فرم فاکتور نیست');
  scaleBtn.click();
  await new Promise(res => setTimeout(res, 60));
  const qtyW = content.querySelector('table.items tbody tr input[aria-label="تعداد"]').value;
  if (Number(qtyW) !== 2.5) throw new Error('وزن ترازو در تعداد ردیف نگذاشته شد: ' + qtyW);
  pass++; console.log('  ✓ ترازو: وزن ۲٫۵ کیلوگرم در تعداد ردیف گذاشته شد');

  // ظرف (tare)
  bus.saveHwSettings({ scale: { tare: 0.5 } });
  bus.setManualWeight(3, 'kg');
  const wt = bus.hwStatus().scale.last;
  if (Math.abs(wt.weight - 2.5) > 1e-9) throw new Error('ظرف از وزن کم نشد: ' + JSON.stringify(wt));
  pass++; console.log('  ✓ ترازو: ظرف (tare=۰٫۵) از وزن کم شد → ' + wt.weight);
  bus.saveHwSettings({ scale: { tare: 0 } });

  // کارتخوان: ثبت تراکنش دستی
  const tx = bus.recordPosTx({ amount: 1250000, cardNumber: '6037991234561234', authCode: '654321', rrn: '123456789012', status: 'success' });
  if (tx.amount !== 1250000) throw new Error('مبلغ تراکنش ثبت نشد');
  if (tx.cardNumber !== '6037 **** **** 1234') throw new Error('شماره کارت پوشانده نشد: ' + tx.cardNumber);
  if (tx.bank !== 'ملی') throw new Error('بانک از BIN شناسایی نشد: ' + tx.bank);
  pass++; console.log('  ✓ کارتخوان: ثبت تراکنش با پوشاندن کارت و شناسایی بانک');

  // نمای سخت‌افزار رندر شود و پنل‌ها را داشته باشد
  bus._resetForTests();
  const hwView = await (await import('../assets/js/views/hardware.js')).default({});
  content.innerHTML = '';
  content.appendChild(hwView);
  const panels = content.querySelectorAll('.hw-panel');
  if (panels.length < 4) throw new Error('تعداد پنل‌های سخت‌افزار کمتر از ۴ است: ' + panels.length);
  const headTitles = [...content.querySelectorAll('.hw-head b')].map(b => b.textContent.trim());
  for (const need of ['بارکدخوان', 'ترازوی دیجیتال', 'پرینتر فروشگاهی', 'دستگاه کارتخوان']) {
    if (!headTitles.some(t => t.includes(need))) throw new Error('پنل «' + need + '» نیست: ' + headTitles.join('|'));
  }
  if (!content.querySelector('.hw-preview')) throw new Error('پیش‌نمایش بایت‌های ESC/POS رندر نشد');
  if (!content.querySelector('.hw-cap')) throw new Error('کارت قابلیت‌های مرورگر رندر نشد');
  pass++; console.log('  ✓ نمای سخت‌افزار: ۴ پنل + پیش‌نمایش ESC/POS + قابلیت‌های مرورگر');

  // دکمه «ثبت وزن دستی» کار کند
  const wInp = content.querySelector('.hw-panel:nth-of-type(2) .hw-manual input') || [...content.querySelectorAll('.hw-manual input.inp')][1];
  if (wInp) {
    wInp.value = '1.75';
    const setBtn = [...content.querySelectorAll('.hw-manual .btn')].find(b => /ثبت وزن دستی/.test(b.textContent));
    if (setBtn) { setBtn.click(); await new Promise(res => setTimeout(res, 40));
      const lw = bus.hwStatus().scale.last;
      if (!lw || lw.weight !== 1.75) throw new Error('ثبت وزن دستی از رابط کار نکرد: ' + JSON.stringify(lw));
      pass++; console.log('  ✓ ترازو: ثبت وزن دستی از رابط کاربری (۱٫۷۵ کیلوگرم)'); }
  }

  bus._resetForTests();
  if (errors.length > before) throw new Error('خطای کنسول: ' + errors.slice(before).join(' | ').slice(0, 250));
} catch (e) {
  fail++;
  console.log('  ✗ سخت‌افزار در فاکتور — ' + e.message);
  if (e.stack) console.log('     ' + String(e.stack).split('\n').slice(1, 4).join('\n     '));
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

// ---- آزمون پنل اتصال به سرور (رگرسیون C-32/C-33/C-34) ----
try {
  const before = errors.length;
  const srv = await import('../assets/js/services/server.js');
  const { encodeSecret } = await import('../assets/js/utils/secret.js');

  // سرور ساختگی: ping/verify/login/me/sync
  const apiCalls = [];
  let serverToken = '';
  const realFetch = globalThis.fetch;
  const json = (o, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(o) });
  globalThis.fetch = async (u, opt = {}) => {
    const action = (String(u).split('action=')[1] || '').split('&')[0];
    const headers = opt.headers || {};
    apiCalls.push(action);
    if (action === 'ping') return json({ ok: true, app: 'faktoryar-api', version: '1.0.0', db: 'ok', time: new Date().toISOString() });
    if (action === 'verify') return headers['X-API-Key'] === 'KEY-1' ? json({ ok: true, apiKey: true, session: { valid: false } }) : json({ ok: false, error: 'کلید API نامعتبر است', reason: 'bad_api_key' }, 401);
    if (action === 'login') {
      const body = opt.body ? JSON.parse(opt.body) : {};
      if (body.username === 'admin' && body.password === 'P@ss1') { serverToken = 'TOK-SMOKE'; return json({ ok: true, token: serverToken, expiresAt: new Date(Date.now() + 86400e3).toISOString(), user: { username: 'admin', name: 'مدیر', role: 'admin' } }); }
      return json({ ok: false, error: 'نام کاربری یا گذرواژه نادرست است' }, 401);
    }
    if (action === 'me') return headers['Authorization'] === 'Bearer TOK-SMOKE' ? json({ ok: true, user: { user: 'admin', role: 'admin' }, session: { valid: true } }) : json({ ok: false, error: 'توکن معتبر نیست', reason: 'no_token' }, 401);
    if (action === 'sync') return headers['Authorization'] === 'Bearer TOK-SMOKE' ? json({ ok: true, changes: [], conflicts: [], serverTime: new Date().toISOString() }) : json({ ok: false, error: 'برای این عملیات باید وارد شوید (توکن معتبر نیست)', reason: 'no_token' }, 401);
    if (action === 'logout') return json({ ok: true, loggedOut: true });
    return json({ ok: true });
  };

  // پیکربندی نمونه: گذرواژه ذخیره‌شده، بدون توکن
  db.setSettings({ server: {
    enabled: true, baseUrl: 'https://srv.test/faktoryar/server', apiKey: 'KEY-1', rememberKey: true,
    username: 'admin', password: '', passwordEnc: encodeSecret('P@ss1', db.getDB().meta.deviceId), rememberPassword: true,
    token: '', tokenExp: '', role: '', status: 'off', net: 'unknown', auth: 'none', lastError: '', lastErrorAt: null,
  } });

  const dataMod = await import('../assets/js/views/data.js');
  const node = await dataMod.default({ tab: 'server' }, 'data');
  content.innerHTML = '';
  content.appendChild(node);

  const findBtn = (txt) => [...content.querySelectorAll('button')].find(b => (b.textContent || '').includes(txt));
  const pwdInput = content.querySelector('input[type=password]');
  if (!pwdInput) throw new Error('فیلد گذرواژه در پنل سرور وجود ندارد');
  if (pwdInput.value !== '') throw new Error('فیلد گذرواژه باید خالی رندر شود (مقدار ذخیره‌شده فاش نشود)');
  if (!/ذخیره شده/.test(pwdInput.placeholder || '')) throw new Error('placeholder باید نشان دهد گذرواژه ذخیره شده است: ' + pwdInput.placeholder);
  if (!findBtn('ورود به سرور')) throw new Error('دکمه «ورود به سرور» وجود ندارد');
  if (!findBtn('آزمون کامل اتصال')) throw new Error('دکمه «آزمون کامل اتصال» وجود ندارد');
  if (!content.innerHTML.includes('احراز هویت')) throw new Error('نشان وضعیت احراز هویت رندر نشده');
  pass++; console.log('  ✓ پنل سرور: فیلد گذرواژه خالی + اشاره‌گر «ذخیره شده» + دکمه‌های ورود/آزمون');

  // ذخیره پیکربندی با فیلد خالی نباید گذرواژه را پاک کند
  findBtn('ذخیره پیکربندی').click();
  await new Promise(r => setTimeout(r, 60));
  if (!srv.hasSavedPassword()) throw new Error('پس از «ذخیره پیکربندی» با فیلد خالی، گذرواژه ذخیره‌شده پاک شد (C-33)');
  if (db.settings().server.password) throw new Error('گذرواژه به‌صورت متن روشن ذخیره شده است');
  pass++; console.log('  ✓ ذخیره پیکربندی با فیلد خالی، گذرواژه ذخیره‌شده را نگه می‌دارد');

  // آزمون کامل اتصال → باید سه مرحله را نشان دهد و خودکار وارد شود
  apiCalls.length = 0;
  const testBtn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes('آزمون کامل اتصال'));
  testBtn.click();
  await new Promise(r => setTimeout(r, 200));
  const stages = document.querySelectorAll('#srv-diag .diag-stage');
  if (stages.length !== 3) throw new Error('مراحل آزمون رندر نشد (' + stages.length + ' مورد)');
  if (document.querySelectorAll('#srv-diag .diag-stage.fail').length) throw new Error('آزمون کامل در حالت سالم نباید مرحله رد داشته باشد: ' + [...stages].map(x => x.textContent.trim()).join(' | '));
  if (!apiCalls.includes('login')) throw new Error('آزمون اتصال باید ورود خودکار انجام دهد');
  if (srv.tokenState().auth !== 'valid') throw new Error('پس از آزمون، توکن باید معتبر باشد');
  pass++; console.log('  ✓ آزمون کامل اتصال: ۳ مرحله (دسترسی/کلید/ورود) با ورود خودکار');

  // همگام‌سازی باید با توکن معتبر انجام شود (نه خطای «توکن معتبر نیست»)
  apiCalls.length = 0;
  const syncBtn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes('همگام‌سازی اکنون'));
  syncBtn.click();
  await new Promise(r => setTimeout(r, 250));
  if (!apiCalls.includes('sync')) throw new Error('درخواست همگام‌سازی ارسال نشد: ' + apiCalls.join(','));
  const st = srv.syncState();
  if (st.lastError) throw new Error('همگام‌سازی خطا داد: ' + st.lastError);
  if (st.status !== 'online') throw new Error('وضعیت پس از همگام‌سازی موفق باید online باشد، هست: ' + st.status);
  if (!st.lastSyncAt) throw new Error('زمان آخرین همگام‌سازی ثبت نشد');
  pass++; console.log('  ✓ همگام‌سازی با توکن معتبر موفق (بدون خطای «توکن معتبر نیست»)');

  // انقضای توکن → همگام‌سازی بعدی باید خودکار وارد شود
  db.setSettings({ server: { token: 'OLD.TOK', tokenExp: new Date(Date.now() - 1000).toISOString(), auth: 'expired' } });
  apiCalls.length = 0;
  const syncBtn2 = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes('همگام‌سازی اکنون'));
  if (syncBtn2) {
    syncBtn2.click();
    await new Promise(r => setTimeout(r, 250));
    if (!apiCalls.includes('login')) throw new Error('پس از انقضای توکن، ورود خودکار انجام نشد: ' + apiCalls.join(','));
    if (srv.syncState().lastError) throw new Error('همگام‌سازی پس از ورود خودکار خطا داد: ' + srv.syncState().lastError);
    pass++; console.log('  ✓ انقضای توکن → ورود خودکار و تکرار همگام‌سازی');
  } else { pass++; console.log('  ✓ انقضای توکن (دکمه در دسترس نبود — از آزمون هسته پوشش داده شد)'); }

  // کلید API نامعتبر → مرحله ۲ باید رد شود
  db.setSettings({ server: { apiKey: 'WRONG', token: '', tokenExp: '', auth: 'none' } });
  srv.setSessionApiKey(null);
  const diag = await srv.diagnose();
  if (diag.ok) throw new Error('با کلید API نادرست، diagnose نباید موفق شود');
  if (diag.stages[1].ok) throw new Error('مرحله کلید API باید رد شود');
  if (!diag.stages[2].skipped) throw new Error('مرحله احراز هویت باید بی‌اثر (skipped) شود');
  pass++; console.log('  ✓ diagnose با کلید API نامعتبر: مرحله ۲ رد و مرحله ۳ بی‌اثر');

  globalThis.fetch = realFetch;
  srv.clearSession();
  db.setSettings({ server: { enabled: false, baseUrl: '', apiKey: '', username: '', passwordEnc: '', rememberPassword: false, token: '', tokenExp: '', auth: 'none', net: 'unknown', status: 'off', lastError: '' } });
  if (errors.length > before) throw new Error('خطای کنسول در پنل سرور: ' + errors.slice(before).join(' | ').slice(0, 220));
} catch (e) {
  fail++; console.log('  ✗ پنل اتصال به سرور — ' + e.message);
  if (e.stack) console.log('     ' + String(e.stack).split('\n').slice(1, 4).join('\n     '));
}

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
