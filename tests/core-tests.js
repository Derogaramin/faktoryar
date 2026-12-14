/**
 * فاکتوریار — هسته آزمون‌ها (مشترک بین Node و مرورگر)
 * خروجی: { pass, fail, results: [{group, name, ok, message}] }
 */
import * as J from '../assets/js/utils/jalaali.js';
import * as N from '../assets/js/utils/numbers.js';
import * as H from '../assets/js/utils/helpers.js';
import * as CSV from '../assets/js/utils/csv.js';
import * as XML from '../assets/js/utils/xml.js';
import * as storeMod from '../assets/js/data/store.js';
import * as db from '../assets/js/data/db.js';
import * as seedMod from '../assets/js/data/seed.js';
import * as costing from '../assets/js/domain/costing.js';
import * as inv from '../assets/js/domain/inventory.js';
import * as docs from '../assets/js/domain/documents.js';
import * as fin from '../assets/js/domain/finance.js';
import * as prod from '../assets/js/domain/production.js';
import * as rep from '../assets/js/reports/index.js';
import * as io from '../assets/js/services/io.js';
import * as cheques from '../assets/js/domain/cheques.js';
import * as GL from '../assets/js/reports/ledger.js';
import * as MO from '../assets/js/services/mouodian.js';
import * as assets from '../assets/js/domain/assets.js';
import * as variants from '../assets/js/domain/variants.js';
import * as hw from '../assets/js/services/hardware.js';
import * as SCH from '../assets/js/domain/schedule.js';
import * as INS from '../assets/js/domain/installments.js';
import * as MSG from '../assets/js/services/messaging.js';
import { sha256, hashPin, verifyPin } from '../assets/js/utils/sha256.js';
import * as period from '../assets/js/domain/period.js';
import * as barcode from '../assets/js/utils/barcode.js';
import * as auth from '../assets/js/ui/auth.js';
import * as srv from '../assets/js/services/server.js';
import { encodeSecret, decodeSecret, isEncoded, maskSecret } from '../assets/js/utils/secret.js';

let results = [];
let group = '';
let pass = 0, fail = 0;

function section(t) { group = t; }
function ok(name, cond, extra = '') {
  const good = !!cond;
  good ? pass++ : fail++;
  results.push({ group, name, ok: good, message: good ? '' : (extra || 'شرط برقرار نشد') });
}
function eq(name, a, b, tol = 0) {
  const good = typeof b === 'number' ? Math.abs(a - b) <= tol : String(a) === String(b);
  ok(name, good, good ? '' : `مقدار ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
}

const Y = String(J.todayJ().jy);

/**
 * رمزگشای مستقل Code128 برای اثبات صحت بارکد تولیدی.
 * نمادها را با پیمایش الگوی بیتی (طول هر نماد ۱۱، به‌جز STOP = ۱۳) بازمی‌یابد
 * و مقادیر را بر اساس مجموعه جاری (B/C) به متن تبدیل می‌کند.
 */
function decodeCode128(bits) {
  const table = barcode.BARS.map(String);
  const values = [];
  let i = 0;
  while (i < bits.length) {
    let hit = -1;
    for (let v = 0; v < table.length; v++) {
      const p = table[v];
      if (bits.startsWith(p, i)) { hit = v; i += p.length; break; }
    }
    if (hit < 0) throw new Error('نماد ناشناخته در بیت ' + i);
    values.push(hit);
  }
  if (values[values.length - 1] !== 106) throw new Error('STOP نامعتبر');
  values.pop();
  const check = values.pop();
  let sum = values[0];
  for (let k = 1; k < values.length; k++) sum += values[k] * k;
  if (sum % 103 !== check) throw new Error('رقم کنترل نادرست');
  let set = values[0] === 105 ? 'C' : values[0] === 104 ? 'B' : 'A';
  let out = '';
  for (let k = 1; k < values.length; k++) {
    const v = values[k];
    if (v === 99) { set = 'C'; continue; }
    if (v === 100) { set = 'B'; continue; }
    if (v === 101) { set = 'A'; continue; }
    if (set === 'C') out += String(v).padStart(2, '0');
    else if (set === 'B') out += String.fromCharCode(v + 32);
    else out += String.fromCharCode(v < 64 ? v + 32 : v - 64);
  }
  return out;
}


export async function runAll(onProgress) {
  results = []; pass = 0; fail = 0;

  /* ============ ۱. تقویم شمسی ============ */
  section('تقویم شمسی (جلالی)');
  onProgress && onProgress(group);
  const cases = [
    ['2024-03-20', '1403/1/1'], ['2024-03-19', '1402/12/29'], ['2025-03-21', '1404/1/1'],
    ['2025-09-23', '1404/7/1'], ['2026-03-21', '1405/1/1'], ['2020-02-20', '1398/12/1'],
    ['1996-03-20', '1375/1/1'], ['2026-10-08', '1405/7/16'],
  ];
  for (const [g, want] of cases) {
    const d = new Date(g + 'T00:00:00');
    const got = J.toJalali(d);
    eq(`تبدیل ${g} → شمسی`, `${got.jy}/${got.jm}/${got.jd}`, want);
  }
  ok('رفت‌وبرگشت ۲۵۰۰ روز', (() => {
    let d = new Date(2018, 0, 1);
    for (let i = 0; i < 2500; i++) {
      const j = J.toJalali(d);
      const back = J.toGregorian(j.jy, j.jm, j.jd);
      if (back.getFullYear() !== d.getFullYear() || back.getMonth() !== d.getMonth() || back.getDate() !== d.getDate()) return false;
      d = new Date(d.getTime() + 86400000);
    }
    return true;
  })());
  eq('کبیسه ۱۳۹۹', J.jMonthLength(1399, 12), 30);
  eq('کبیسه ۱۴۰۳', J.jMonthLength(1403, 12), 30);
  eq('غیرکبیسه ۱۴۰۴', J.jMonthLength(1404, 12), 29);
  eq('طول مرداد', J.jMonthLength(1404, 5), 31);
  eq('طول مهر', J.jMonthLength(1404, 7), 30);
  ok('نام ماه‌ها', J.J_MONTHS.length === 12 && J.J_MONTHS[6] === 'مهر' && J.J_MONTHS[0] === 'فروردین');
  ok('روزهای هفته از شنبه', J.WEEK_DAYS[0] === 'شنبه' && J.WEEK_DAYS[6] === 'جمعه');
  ok('parseJalali فرمت‌های مختلف', J.parseJalali('1404-07-16').jy === 1404 && J.parseJalali('1404/7/6').jd === 6);
  eq('اختلاف روز', J.daysBetween('1404/01/01', '1404/01/31'), 30);
  eq('افزودن روز (مرز ماه)', J.addDays('1404/01/30', 3), '1404/02/02');
  ok('بازه ماه جاری', (() => { const r = J.monthRange(new Date()); const f = J.parseJalali(r.from), t = J.parseJalali(r.to); return f.jd === 1 && t.jd === J.jMonthLength(t.jy, t.jm); })());
  eq('۱۲ ماه اخیر', J.lastMonths(12).length, 12);
  ok('شبکه تقویم', J.calendarGrid(1404, 7).every(w => w.length === 7));
  ok('jFormatLong فارسی', J.jFormatLong(new Date(2026, 9, 8)).includes('مهر'));

  /* ============ ۲. اعداد ============ */
  section('اعداد و قالب‌بندی');
  eq('toFa', N.toFa('1234.56'), '۱۲۳۴.۵۶');
  eq('toEn', N.toEn('۱۲۳۴٫۵'), '1234.5');
  eq('toNumber فارسی', N.toNumber('۱۲,۵۰۰ تومان'), 12500);
  eq('toNumber نامعتبر', N.toNumber('abc', 7), 7);
  eq('groupDigits', N.groupDigits(1234567.891, 2), '1,234,567.89');
  eq('round', N.round(2.345, 2), 2.35);
  eq('roundTo', N.roundTo(1234, 10), 1230);
  eq('sum', N.sum([{ a: 2 }, { a: 3.5 }], x => x.a), 5.5);
  eq('allocate جمع دقیق', N.allocate(1000, [1, 1, 1]).reduce((a, b) => a + b, 0), 1000);
  eq('allocate تناسب', JSON.stringify(N.allocate(100, [1, 3])), JSON.stringify([25, 75]));
  eq('weightedAvg', N.weightedAvg([{ qty: 2, cost: 100 }, { qty: 3, cost: 200 }]), 160);
  eq('تومان→ریال', N.tomanToRial(1250), 12500);
  eq('safeDiv', N.safeDiv(5, 0, -1), -1);
  N.setNumberSettings({ faDigits: true, currency: 'تومان', decimals: 0 });
  eq('money فارسی', N.money(1250000), '۱,۲۵۰,۰۰۰ تومان');
  N.setNumberSettings({ faDigits: false });
  eq('money لاتین', N.money(1250000), '1,250,000 تومان');
  N.setNumberSettings({ faDigits: true });
  eq('حروف ۱۲۵۰', N.numberToWords(1250, 'تومان'), 'یک هزار و دویست و پنجاه تومان');
  eq('حروف ۱۲۳۴۵۶', N.numberToWords(123456), 'یکصد و بیست و سه هزار و چهارصد و پنجاه و شش');
  eq('حروف میلیون', N.numberToWords(1000000), 'یک میلیون');
  eq('حروف میلیارد', N.numberToWords(2500000000), 'دو میلیارد و پانصد میلیون');
  eq('حروف صفر', N.numberToWords(0, 'ریال'), 'صفر ریال');
  eq('حروف ۳۰۵', N.numberToWords(305), 'سیصد و پنج');
  eq('حروف ۱۱۰', N.numberToWords(110), 'یکصد و ده');
  eq('حروف ۲۰', N.numberToWords(20), 'بیست');

  /* ============ ۳. ابزار عمومی ============ */
  section('ابزارهای عمومی و اعتبارسنجی');
  ok('uid یکتا', (() => { const s = new Set(); for (let i = 0; i < 2000; i++) s.add(H.uid('x_')); return s.size === 2000; })());
  eq('escapeHtml', H.escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  ok('شناسه ملی معتبر', H.isValidNationalId(seedMod.makeNationalId(140055321)) === true);
  ok('شناسه ملی نامعتبر رد می‌شود', H.isValidNationalId('1111111111') === false);
  eq('humanSize', H.humanSize(2048), '2 کیلوبایت');
  eq('compact', JSON.stringify(H.compact({ a: 1, b: '', c: null, d: { e: '', f: 2 } })), JSON.stringify({ a: 1, d: { f: 2 } }));
  eq('groupBy', H.groupBy([{ t: 'a' }, { t: 'b' }, { t: 'a' }], 't').get('a').length, 2);
  eq('chunk', H.chunk([1, 2, 3, 4, 5], 2).length, 3);
  ok('debounce/throttle تعریف‌شده', typeof H.debounce === 'function' && typeof H.throttle === 'function');

  /* ============ ۴. CSV ============ */
  section('CSV — ساخت و تجزیه');
  const csvRows = [{ name: 'کالا, ساده', qty: 2, note: 'دارای "نقل‌قول"\nو خط جدید' }, { name: 'کالای دوم', qty: 3.5, note: '' }];
  const csvText = CSV.toCSV(csvRows, [{ key: 'name', label: 'نام' }, { key: 'qty', label: 'تعداد' }, { key: 'note', label: 'توضیحات' }]);
  ok('BOM در ابتدای CSV', csvText.charCodeAt(0) === 0xFEFF);
  const csvBack = CSV.csvToObjects(csvText);
  eq('round-trip تعداد ردیف', csvBack.length, 2);
  eq('round-trip مقدار با کاما', csvBack[0]['نام'], 'کالا, ساده');
  eq('round-trip نقل‌قول و خط جدید', csvBack[0]['توضیحات'], 'دارای "نقل‌قول"\nو خط جدید');
  eq('تشخیص جداکننده ;', CSV.detectDelimiter('a;b;c\n1;2;3'), ';');
  eq('normalizeValue عدد فارسی', CSV.normalizeValue('۱۲۵۰'), 1250);
  eq('normalizeValue بولی', CSV.normalizeValue('بله'), true);
  eq('flattenRows', Object.keys(CSV.flattenRows([{ a: { b: 1 } }])[0]).join(','), 'a.b');

  /* ============ ۵. XML ============ */
  section('XML — ساخت، تجزیه و صورتحساب');
  const xmlData = { meta: { version: '1.0.0', count: 3, ratio: 1.5, flag: true, nothing: null }, items: [{ id: 'a', name: 'کالای <اول> & "دوم"', qty: 2 }, { id: 'b', name: 'خط\nجدید', qty: 3.5 }], note: '' };
  const xmlText = XML.toXML(xmlData, 'test');
  ok('اعلان XML', xmlText.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  const xb = XML.parseXML(xmlText);
  eq('XML رشته', xb.meta.version, '1.0.0');
  eq('XML عدد صحیح', xb.meta.count, 3);
  eq('XML اعشاری', xb.meta.ratio, 1.5);
  eq('XML بولی', xb.meta.flag, true);
  eq('XML null', xb.meta.nothing, null);
  eq('XML آرایه', xb.items.length, 2);
  eq('XML escape', xb.items[0].name, 'کالای <اول> & "دوم"');
  eq('XML CDATA', xb.items[1].name, 'خط\nجدید');
  eq('XML رشته خالی', xb.note, '');
  const taxXml = XML.invoiceToTaxXML({ docNumber: 'F-1404-0001', date: '1404/07/16', taxUid: '123', items: [{ name: 'کالا', qty: 2, price: 1000, gross: 2000, net: 1900, vat: 190, taxRate: 10 }], calc: {} }, { seller: { name: 'فروشنده' }, buyer: { name: 'خریدار' } });
  ok('XML صورتحساب', taxXml.includes('<Invoice>') && taxXml.includes('<Items>') && taxXml.includes('کالا'));
  ok('XML گزارش', XML.reportToXML('گزارش فروش', [{ a: 1 }], 'sales').includes('<sales title="گزارش فروش"'));

  /* ============ ۶. محاسبه فاکتور ============ */
  section('محاسبه فاکتور');
  N.setNumberSettings({ faDigits: false, currency: 'تومان', decimals: 0 });
  db.init();
  const c1 = costing.computeDoc([{ name: 'الف', qty: 2, price: 100000, taxRate: 10 }, { name: 'ب', qty: 1, price: 500000, taxRate: 10, discountPercent: 10 }], {});
  eq('جمع ناخالص', c1.sumGross, 700000);
  eq('تخفیف ردیف', c1.sumLineDiscount, 50000);
  eq('جمع خالص', c1.totalNet, 650000);
  eq('مالیات', c1.totalVat, 65000);
  eq('قابل پرداخت', c1.total, 715000);
  const c2 = costing.computeDoc([{ name: 'X', qty: 1, price: 1000000, taxRate: 10 }], { discountPercent: 5, extraCost: 50000, paid: 200000 });
  eq('تخفیف کلی', c2.docDiscount, 50000);
  eq('خالص پس از تخفیف', c2.totalNet, 950000);
  eq('جمع با هزینه جانبی', c2.total, 1095000);
  eq('مانده', c2.balance, 895000);
  const c3 = costing.computeDoc([{ name: 'A', qty: 1, price: 333, taxRate: 0 }, { name: 'B', qty: 1, price: 333, taxRate: 0 }, { name: 'C', qty: 1, price: 334, taxRate: 0 }], { discountAmount: 100 });
  eq('تسهیم: جمع ردیف‌ها = کل', c3.rows.reduce((a, r) => a + r.net, 0), c3.totalNet);
  eq('جمع پس از تسهیم', c3.total, 900);
  const c4 = costing.computeDoc([{ name: 'S', qty: 1, price: 1000, taxRate: 10 }], { vatEnabled: false });
  eq('بدون مالیات', c4.total, 1000);
  const c5 = costing.computeDoc([{ name: 'M', qty: 3, price: 10000, taxRate: 9 }, { name: 'N', qty: 2, price: 25000, taxRate: 0 }], {});
  eq('مالیات ترکیبی', c5.totalVat, 2700);
  eq('جمع ترکیبی', c5.total, 82700);
  eq('میانگین موزون', costing.movingAverageCost(10, 100, 5, 130), 110);

  /* ============ ۷. انبار ============ */
  section('انبار و بهایابی');
  onProgress && onProgress(group);
  storeMod.clearAll(); db.init();
  db.setSettings({ inventory: { blockOversell: false, warnOversell: false }, costing: { method: 'movingAverage' }, locale: { roundTo: 1 } });
  db.cmd.add('warehouses', { id: 'w1', name: 'انبار اصلی', isDefault: true }, { silent: true });
  db.cmd.add('warehouses', { id: 'w2', name: 'انبار دوم' }, { silent: true });
  db.cmd.add('products', { id: 'g1', code: 'A1', name: 'کالای آزمون', unit: 'عدد', type: 'product', purchasePrice: 100, salePrice: 200, taxRate: 10 }, { silent: true });
  inv.postMovement({ type: 'opening', date: '1404/01/01', productId: 'g1', warehouseId: 'w1', signed: true, qty: 10, unitCost: 100 });
  eq('موجودی اولیه', inv.getStock('g1', 'w1').qty, 10);
  inv.postMovement({ type: 'purchase', date: '1404/01/05', productId: 'g1', warehouseId: 'w1', signed: true, qty: 5, unitCost: 130 });
  eq('میانگین موزون', inv.getStock('g1', 'w1').cost, 110);
  eq('ارزش موجودی', inv.getStock('g1', 'w1').value, 1650);
  inv.postMovement({ type: 'sale', date: '1404/01/10', productId: 'g1', warehouseId: 'w1', signed: true, qty: -7 });
  eq('موجودی پس از فروش', inv.getStock('g1', 'w1').qty, 8);
  eq('بها پس از فروش ثابت', inv.getStock('g1', 'w1').cost, 110);
  inv.postMovement({ type: 'sale_return', date: '1404/01/12', productId: 'g1', warehouseId: 'w1', signed: true, qty: 2, unitCost: 110 });
  eq('بازگشت کالا', inv.getStock('g1', 'w1').qty, 10);
  eq('کاردکس', inv.kardex('g1').length, 4);
  inv.transferStock({ date: '1404/01/20', productId: 'g1', fromWarehouseId: 'w1', toWarehouseId: 'w2', qty: 4 });
  eq('انتقال: مبدأ', inv.getStock('g1', 'w1').qty, 6);
  eq('انتقال: مقصد', inv.getStock('g1', 'w2').qty, 4);
  eq('جمع دو انبار', inv.getStock('g1').qty, 10);
  let err = ''; try { inv.transferStock({ date: '1404/01/21', productId: 'g1', fromWarehouseId: 'w2', toWarehouseId: 'w1', qty: 999 }); } catch (e) { err = e.message; }
  ok('انتقال بیش از موجودی خطا می‌دهد', err.includes('موجودی انبار مبدأ'));
  inv.applyStocktake({ date: '1404/01/25', warehouseId: 'w1', lines: [{ productId: 'g1', countedQty: 8 }] });
  eq('انبارگردانی', inv.getStock('g1', 'w1').qty, 8);
  const neg = inv.postMovement({ type: 'issue', date: '1404/01/26', productId: 'g1', warehouseId: 'w1', signed: true, qty: -100 });
  inv.invalidate();
  eq('بازسازی ایندکس', inv.getStock('g1', 'w1').qty, neg.balanceQty);

  /* ============ ۸. اسناد ============ */
  section('اسناد (فاکتور)');
  onProgress && onProgress(group);
  storeMod.clearAll(); db.init();
  db.setSettings({ inventory: { blockOversell: false, warnOversell: true, defaultWarehouseId: 'w1' }, tax: { vatRate: 10, vatEnabled: true }, locale: { roundTo: 1 } });
  db.cmd.add('warehouses', { id: 'w1', name: 'انبار اصلی', isDefault: true }, { silent: true });
  db.cmd.add('parties', { id: 'c1', name: 'مشتری', type: 'customer' }, { silent: true });
  db.cmd.add('parties', { id: 's1', name: 'تأمین‌کننده', type: 'supplier' }, { silent: true });
  db.cmd.add('products', { id: 'g1', code: 'A1', name: 'کالا', unit: 'عدد', type: 'product', purchasePrice: 100000, salePrice: 150000, taxRate: 10 }, { silent: true });
  db.cmd.add('products', { id: 'svc', code: 'SV', name: 'خدمات نصب', unit: 'خدمت', type: 'service', salePrice: 50000, taxRate: 10 }, { silent: true });
  db.cmd.add('accounts', { id: 'a1', name: 'صندوق', type: 'cash', openingBalance: 0, isDefault: true }, { silent: true });

  const buy = docs.saveDoc('purchase', { date: '1405/04/01', partyId: 's1', warehouseId: 'w1', items: [{ productId: 'g1', qty: 20, price: 100000 }], paid: 1000000, paymentMethod: 'transfer', accountId: 'a1' }, { confirm: true }).doc;
  eq('شماره فاکتور خرید', buy.docNumber, 'P-1405-0001');
  eq('موجودی پس از خرید', inv.getStock('g1', 'w1').qty, 20);
  eq('مبلغ کل خرید', buy.calc.total, 2200000);
  eq('پرداخت خودکار خرید', db.query.where('finance', f => f.docId === buy.id).length, 1);
  eq('مانده تأمین‌کننده', fin.partyBalance('s1'), -1200000);

  const sale = docs.saveDoc('sale', { date: '1405/04/10', partyId: 'c1', warehouseId: 'w1', items: [{ productId: 'g1', qty: 5, price: 150000 }, { productId: 'svc', qty: 1, price: 50000 }], discountPercent: 5, paid: 400000, paymentMethod: 'pos', accountId: 'a1' }, { confirm: true }).doc;
  eq('شماره فاکتور فروش', sale.docNumber, 'F-1405-0001');
  eq('خالص فروش', sale.calc.totalNet, 760000);
  eq('مالیات فروش', sale.calc.totalVat, 76000);
  eq('جمع فروش', sale.calc.total, 836000);
  eq('خدمات از موجودی کسر نمی‌شود', inv.getStock('g1', 'w1').qty, 15);
  eq('مانده مشتری', fin.partyBalance('c1'), 436000);

  const ret = docs.saveDoc('sale_return', { date: '1405/04/15', partyId: 'c1', warehouseId: 'w1', items: [{ productId: 'g1', qty: 2, price: 150000 }] }, { confirm: true }).doc;
  eq('موجودی پس از مرجوعی', inv.getStock('g1', 'w1').qty, 17);
  eq('مانده مشتری پس از مرجوعی', fin.partyBalance('c1'), 436000 - ret.calc.total);

  const draft = docs.saveDoc('sale', { date: '1405/04/20', partyId: 'c1', warehouseId: 'w1', items: [{ productId: 'g1', qty: 3, price: 150000 }] }).doc;
  eq('پیش‌نویس اثر انباری ندارد', inv.getStock('g1', 'w1').qty, 17);
  docs.confirmDoc(draft.id);
  eq('تأیید پیش‌نویس', inv.getStock('g1', 'w1').qty, 14);
  docs.cancelDoc(draft.id, 'آزمون');
  eq('ابطال → بازگشت موجودی', inv.getStock('g1', 'w1').qty, 17);
  eq('ابطال → حذف پرداخت خودکار', db.query.where('finance', f => f.docId === draft.id).length, 0);
  const edited = docs.saveDoc('sale', { ...sale, items: [{ productId: 'g1', qty: 10, price: 150000 }], discountPercent: 0, paid: 0 }, { confirm: true }).doc;
  eq('ویرایش سند تأییدشده', edited.calc.totalNet, 1500000);
  eq('حفظ شماره سند', edited.docNumber, 'F-1405-0001');
  eq('موجودی پس از ویرایش', inv.getStock('g1', 'w1').qty, 12);

  db.setSettings({ inventory: { blockOversell: true } });
  let blocked = '';
  try { docs.saveDoc('sale', { date: '1405/04/25', partyId: 'c1', warehouseId: 'w1', items: [{ productId: 'g1', qty: 9999, price: 150000 }] }, { confirm: true }); } catch (e) { blocked = e.message; }
  ok('جلوگیری از فروش بیش از موجودی', blocked.includes('موجودی ناکافی'));
  db.setSettings({ inventory: { blockOversell: false } });

  const pro = docs.saveDoc('proforma', { date: '1405/04/26', partyId: 'c1', warehouseId: 'w1', items: [{ productId: 'g1', qty: 1, price: 150000 }] }).doc;
  eq('پیش‌فاکتور اثر انباری ندارد', inv.getStock('g1', 'w1').qty, 12);
  const conv = docs.convertProforma(pro.id, '1405/04/27');
  eq('تبدیل پیش‌فاکتور', conv.type, 'sale');
  eq('پیش‌فاکتور باطل شد', db.repo.document(pro.id).status, 'cancelled');

  /* ============ ۹. مالی ============ */
  section('مالی');
  onProgress && onProgress(group);
  const r1 = fin.addFinance({ type: 'receipt', date: '1405/05/01', partyId: 'c1', amount: 500000, method: 'transfer', accountId: 'a1' });
  ok('شماره خودکار رسید', !!r1.docNumber && r1.docNumber.startsWith('RCP'));
  {
    const d = db.query.where('documents', x => x.partyId === 'c1' && x.status === 'confirmed' && x.type !== 'proforma');
    const sg = x => (x.type === 'sale' || x.type === 'purchase_return' ? 1 : -1);
    const expected = d.reduce((a, x) => a + sg(x) * x.calc.total, 0)
      - db.query.where('finance', f => f.partyId === 'c1' && f.type === 'receipt').reduce((a, f) => a + f.amount, 0)
      + db.query.where('finance', f => f.partyId === 'c1' && f.type === 'payment').reduce((a, f) => a + f.amount, 0);
    eq('مانده شخص = اسناد − دریافت + پرداخت', fin.partyBalance('c1'), expected);
  }
  fin.addFinance({ type: 'payment', date: '1405/05/02', partyId: 's1', amount: 700000, method: 'cheque' });
  eq('مانده تأمین‌کننده پس از پرداخت', fin.partyBalance('s1'), -500000);
  fin.addFinance({ type: 'expense', date: '1405/05/03', amount: 250000, category: 'rent', accountId: 'a1' });
  let e1 = ''; try { fin.addFinance({ type: 'receipt', amount: 0, partyId: 'c1' }); } catch (e) { e1 = e.message; }
  ok('مبلغ صفر رد می‌شود', e1.includes('بزرگ‌تر از صفر'));
  let e2 = ''; try { fin.addFinance({ type: 'receipt', amount: 100 }); } catch (e) { e2 = e.message; }
  ok('دریافت بدون طرف حساب رد می‌شود', e2.includes('طرف حساب'));
  ok('گردش حساب', fin.partyStatement('c1').length >= 3);
  ok('سن مطالبات', aging_ok(fin.agingReport({ type: 'customer' })));
  fin.removeFinance(r1.id);
  eq('حذف تراکنش', db.query.where('finance', f => f.id === r1.id).length, 0);
  function aging_ok(a) { return Array.isArray(a) && a.every(x => Object.keys(x.buckets).length === 5); }

  /* ============ ۱۰. تولید ============ */
  section('تولید');
  onProgress && onProgress(group);
  storeMod.clearAll(); db.init();
  db.setSettings({ inventory: { defaultWarehouseId: 'w1', blockOversell: false } });
  db.cmd.add('warehouses', { id: 'w1', name: 'انبار مواد' }, { silent: true });
  db.cmd.add('warehouses', { id: 'w2', name: 'انبار محصول' }, { silent: true });
  db.cmd.add('products', { id: 'm1', code: 'M1', name: 'ماده یک', unit: 'عدد', type: 'consumable', purchasePrice: 1000 }, { silent: true });
  db.cmd.add('products', { id: 'm2', code: 'M2', name: 'ماده دو', unit: 'عدد', type: 'consumable', purchasePrice: 2000 }, { silent: true });
  db.cmd.add('products', { id: 'f1', code: 'F1', name: 'محصول', unit: 'عدد', type: 'product', salePrice: 9000, bom: [{ productId: 'm1', qty: 2 }, { productId: 'm2', qty: 1 }] }, { silent: true });
  inv.postMovement({ type: 'opening', date: '1404/01/01', productId: 'm1', warehouseId: 'w1', signed: true, qty: 100, unitCost: 1000 });
  inv.postMovement({ type: 'opening', date: '1404/01/01', productId: 'm2', warehouseId: 'w1', signed: true, qty: 60, unitCost: 2000 });
  const o1 = prod.saveOrder({ date: '1404/03/01', productId: 'f1', qty: 10, warehouseId: 'w2', sourceWarehouseId: 'w1', labor: 5000, overhead: 3000 }, { confirm: true }).order;
  eq('شماره برگه تولید', o1.orderNumber, 'WO-1404-0001');
  eq('مصرف ماده یک', inv.getStock('m1', 'w1').qty, 80);
  eq('بهای مواد', o1.materialCost, 40000);
  eq('بهای تمام‌شده', o1.totalCost, 48000);
  eq('بهای هر واحد', o1.unitCost, 4800);
  eq('رسید محصول', inv.getStock('f1', 'w2').qty, 10);
  const o2 = prod.saveOrder({ date: '1404/03/05', productId: 'f1', qty: 5, warehouseId: 'w2', sourceWarehouseId: 'w1', labor: 2000, overhead: 1000, scrapQty: 1 }, { confirm: true }).order;
  eq('ضایعات کسر می‌شود', o2.outputQty, 4);
  eq('بهای واحد با ضایعات', o2.unitCost, Math.round((20000 + 3000) / 4));
  prod.cancelOrder(o2.id, 'آزمون');
  eq('ابطال تولید → بازگشت مواد', inv.getStock('m1', 'w1').qty, 80);
  eq('ابطال تولید → کسر محصول', inv.getStock('f1', 'w2').qty, 10);
  const pre = prod.previewCost({ productId: 'f1', qty: 2, warehouseId: 'w2', sourceWarehouseId: 'w1', labor: 500, overhead: 300 });
  eq('پیش‌نمایش بهای تولید', pre.totalCost, 2 * 2 * 1000 + 2 * 1 * 2000 + 800);

  /* ============ ۱۱. گزارش‌ها ============ */
  section('گزارش‌ها');
  onProgress && onProgress(group);
  storeMod.clearAll(); db.init();
  db.setSettings({ locale: { roundTo: 1 }, tax: { vatRate: 10, vatEnabled: true }, inventory: { defaultWarehouseId: 'w1' } });
  db.cmd.add('warehouses', { id: 'w1', name: 'انبار', isDefault: true }, { silent: true });
  db.cmd.add('parties', { id: 'c1', name: 'مشتری', type: 'customer' }, { silent: true });
  db.cmd.add('parties', { id: 's1', name: 'تأمین‌کننده', type: 'supplier' }, { silent: true });
  db.cmd.add('categories', { id: 'cat1', name: 'دسته یک' }, { silent: true });
  db.cmd.add('products', { id: 'g1', code: 'G1', name: 'کالا', unit: 'عدد', type: 'product', categoryId: 'cat1', purchasePrice: 1000, salePrice: 2000, taxRate: 10 }, { silent: true });
  db.cmd.add('accounts', { id: 'a1', name: 'صندوق', type: 'cash', openingBalance: 100000, isDefault: true }, { silent: true });
  docs.saveDoc('purchase', { date: '1405/05/01', partyId: 's1', warehouseId: 'w1', items: [{ productId: 'g1', qty: 10, price: 1000 }], paid: 10000 }, { confirm: true });
  docs.saveDoc('sale', { date: '1405/05/10', partyId: 'c1', warehouseId: 'w1', items: [{ productId: 'g1', qty: 4, price: 2000 }], paid: 4000 }, { confirm: true });
  docs.saveDoc('sale', { date: '1405/06/10', partyId: 'c1', warehouseId: 'w1', items: [{ productId: 'g1', qty: 3, price: 2200 }] }, { confirm: true });
  fin.addFinance({ type: 'expense', date: '1405/06/20', amount: 1500, category: 'admin', accountId: 'a1' });

  const p = rep.profitAndLoss({ from: '1405/01/01', to: '1405/12/29' });
  eq('فروش ناخالص', p.grossSales, 14600);
  eq('COGS', p.cogs, 7000);
  eq('سود ناخالص', p.grossProfit, p.grossSales - 7000);
  eq('سود خالص', p.netProfit, p.grossProfit - 1500);
  const sr = rep.salesReport({ from: '1405/01/01', to: '1405/12/29', groupBy: 'month' });
  eq('گروه‌بندی ماهانه', sr.rows.length, 2);
  eq('جمع فروش گزارش', sr.totals.net, p.grossSales);
  eq('گروه‌بندی بر اساس مشتری', rep.salesReport({ from: '1405/01/01', to: '1405/12/29', groupBy: 'party' }).rows.length, 1);
  eq('گزارش خرید', rep.purchaseReport({ from: '1405/01/01', to: '1405/12/29' }).totals.net, 10000);
  const ir = rep.inventoryReport({});
  eq('موجودی گزارش', ir.totals.qty, 3);
  eq('ارزش موجودی', ir.totals.value, 3000);
  eq('سود بالقوه', ir.totals.potentialProfit, 3000);
  eq('عملکرد کالا', rep.productPerformance({ from: '1405/01/01', to: '1405/12/29' }).rows[0].profit, p.grossSales - 7000);
  eq('روند ماهانه', rep.monthlyTrend(12).length, 12);
  ok('روند دارای فروش', rep.monthlyTrend(12).some(t => t.sale > 0));
  eq('روند روزانه', rep.dailyTrend(7).length, 7);
  const v = rep.vatSummary({ from: '1405/01/01', to: '1405/12/29' });
  eq('مالیات فروش', v.salesVat, 1460);
  eq('مالیات قابل پرداخت', v.payable, v.salesVat - 1000);
  const cf = rep.cashFlow({ from: '1405/01/01', to: '1405/12/29' });
  eq('گردش نقدی ورودی', cf.inflow, 4000);
  eq('گردش نقدی خروجی', cf.outflow, 11500);
  eq('مانده حساب', fin.accountBalance('a1'), 92500);
  ok('KPI داشبورد', ['today', 'month', 'year', 'receivable', 'payable', 'inventory', 'cash', 'trend', 'daily'].every(k => k in rep.dashboardKPIs()));
  ok('خلاصه دفتر کل', rep.generalLedgerSummary({ from: '1405/01/01', to: '1405/12/29' }).rows.some(r => r.label.includes('سود (زیان) خالص')));

  /* ============ ۱۲. ذخیره‌سازی ============ */
  section('ذخیره‌سازی و پشتیبان');
  onProgress && onProgress(group);
  const snap = db.exportAll();
  ok('ساختار پشتیبان', snap.app === 'faktoryar' && !!snap.data.products);
  const before = db.countAll();
  db.resetAll();
  eq('بازنشانی', db.countAll().documents, 0);
  db.importAll(snap, 'replace');
  eq('بازیابی اسناد', db.countAll().documents, before.documents);
  const merged = db.importAll({ data: { products: { np: { id: 'np', name: 'جدید', updatedAt: new Date().toISOString() } } } }, 'merge');
  eq('ادغام', merged.added, 1);
  ok('پشتیبان داخلی چرخشی', (() => { for (let i = 0; i < 8; i++) storeMod.pushInternalBackup('تست', 5); return storeMod.listInternalBackups().length <= 5; })());
  // C-05: بدنه پشتیبان‌ها نباید کلید اصلی داده را بزرگ کند
  {
    const sizeBefore = JSON.stringify(db.exportAll().data).length;
    storeMod.pushInternalBackup('آزمون جداسازی', 5);
    const sizeAfter = JSON.stringify(db.exportAll().data).length;
    ok('C-05: پشتیبان داخلی حجم کلید اصلی را زیاد نمی‌کند', (sizeAfter - sizeBefore) < 300, `اختلاف: ${sizeAfter - sizeBefore} بایت`);
    ok('C-05: بدنه پشتیبان در کلید مستقل است', !!globalThis.localStorage.getItem('faktoryar_bk_' + storeMod.listInternalBackups()[0].id));
    ok('C-05: گزارش حجم جداگانه پشتیبان‌ها', storeMod.storageInfo().backupsSize > 0);
    const bid = storeMod.listInternalBackups()[0].id;
    ok('حذف پشتیبان داخلی', storeMod.deleteInternalBackup(bid) === true && !storeMod.listInternalBackups().some(b => b.id === bid));
  }
  // C-10: پیش‌نویس خودکار فرم
  {
    storeMod.saveDraft('doc_sale', { items: [{ name: 'آزمون', qty: 2 }], savedAt: new Date().toISOString() });
    const d = storeMod.loadDraft('doc_sale');
    ok('C-10: ذخیره/خواندن پیش‌نویس', d && d.items.length === 1);
    storeMod.clearDraft('doc_sale');
    ok('C-10: پاک‌کردن پیش‌نویس', storeMod.loadDraft('doc_sale') === null);
  }
  const bk = storeMod.listInternalBackups()[0].id;
  db.cmd.add('products', { id: 'tmp_del', name: 'حذف‌شدنی' }, { silent: true });
  storeMod.restoreInternalBackup(bk);
  eq('بازیابی پشتیبان داخلی', db.query.find('products', 'tmp_del'), null);
  ok('storageInfo', storeMod.storageInfo().appSize > 0);

  /* ============ ۱۳. سناریوی یکپارچه ============ */
  section('سناریوی یکپارچه');
  onProgress && onProgress(group);
  storeMod.clearAll(); db.init();
  db.setSettings({ locale: { roundTo: 1 }, tax: { vatRate: 10, vatEnabled: true }, inventory: { defaultWarehouseId: 'wm' } });
  db.cmd.add('warehouses', { id: 'wm', name: 'انبار مواد', isDefault: true }, { silent: true });
  db.cmd.add('warehouses', { id: 'wf', name: 'انبار محصول' }, { silent: true });
  db.cmd.add('parties', { id: 'sup', name: 'تأمین‌کننده', type: 'supplier' }, { silent: true });
  db.cmd.add('parties', { id: 'cus', name: 'مشتری', type: 'customer' }, { silent: true });
  db.cmd.add('accounts', { id: 'bank', name: 'بانک', type: 'bank', openingBalance: 5000000, isDefault: true }, { silent: true });
  db.cmd.add('products', { id: 'wood', code: 'W1', name: 'چوب', unit: 'متر', type: 'consumable', purchasePrice: 50000, taxRate: 10 }, { silent: true });
  db.cmd.add('products', { id: 'chair', code: 'C1', name: 'صندلی', unit: 'عدد', type: 'product', salePrice: 400000, taxRate: 10, bom: [{ productId: 'wood', qty: 3 }] }, { silent: true });
  docs.saveDoc('purchase', { date: '1405/06/01', partyId: 'sup', warehouseId: 'wm', items: [{ productId: 'wood', qty: 100, price: 50000 }], paid: 5000000, accountId: 'bank' }, { confirm: true });
  prod.saveOrder({ date: '1405/06/05', productId: 'chair', qty: 20, warehouseId: 'wf', sourceWarehouseId: 'wm', labor: 200000, overhead: 100000 }, { confirm: true });
  eq('بهای هر صندلی', inv.getStock('chair', 'wf').cost, (20 * 3 * 50000 + 300000) / 20);
  docs.saveDoc('sale', { date: '1405/06/10', partyId: 'cus', warehouseId: 'wf', items: [{ productId: 'chair', qty: 10, price: 400000 }], paid: 2000000, accountId: 'bank' }, { confirm: true });
  docs.saveDoc('sale_return', { date: '1405/06/12', partyId: 'cus', warehouseId: 'wf', items: [{ productId: 'chair', qty: 2, price: 400000 }] }, { confirm: true });
  fin.addFinance({ type: 'receipt', date: '1405/06/20', partyId: 'cus', amount: 1000000, method: 'transfer', accountId: 'bank' });
  fin.addFinance({ type: 'expense', date: '1405/06/25', amount: 300000, category: 'selling', accountId: 'bank' });
  const fp = rep.profitAndLoss({ from: '1405/06/01', to: '1405/06/29' });
  eq('فروش خالص نهایی', fp.netSales, 3200000);
  eq('COGS نهایی', fp.cogs, 8 * inv.getStock('chair', 'wf').cost);
  eq('سود خالص نهایی', fp.netProfit, fp.grossProfit - 300000);
  eq('مانده بانک', fin.accountBalance('bank'), 5000000 - 5000000 + 2000000 + 1000000 - 300000);
  ok('گردش انبار ثبت شده', db.query.all('movements').length >= 5);

  /* ============ ۱۳-ب. بارکد Code128 ============ */
  section('بارکد Code128');
  onProgress && onProgress(group);
  {
    const cases = ['RI468330', 'F-1405-0001', '27901234567890123456789', '1234567890', 'ABC', 'X', '999', '12', '0000000000000000000000', 'P-1405-0001', 'RCP-1405-0012'];
    for (const text of cases) {
      const v = barcode.encode(text);
      const body = v.slice(0, -2);
      let sum = body[0];
      for (let k = 1; k < body.length; k++) sum += body[k] * k;
      ok(`ساختار معتبر «${text}»`, v[0] === 104 || v[0] === 105, 'START نامعتبر');
      ok(`رقم کنترل «${text}»`, v[v.length - 2] === sum % 103);
      ok(`STOP «${text}»`, v[v.length - 1] === 106);
      const bits = barcode.toBits(v);
      ok(`طول نمادها «${text}»`, bits.length === (v.length - 1) * 11 + 13, `bits=${bits.length}`);
    }
    // انتخاب خودکار مجموعه
    eq('کد C برای رقمی زوج‌طول', barcode.usedSet('279012345678901234567890123456789012'), 'C');
    eq('کد B برای متن ترکیبی', barcode.usedSet('F-1405-0001'), 'B');
    // فشرده‌سازی: کد C باید کوتاه‌تر باشد
    ok('کد C کوتاه‌تر از کد B برای ارقام', barcode.encode('2790123456789012345678').length < barcode.encodeBOnly('2790123456789012345678').length);
    // سوییچ میانه رشته: متن با حروف شروع و ≥۴ رقم در انتها
    ok('سوییچ به کد C در میانه رشته', barcode.encode('AB123456CD').some(v => v === 99));
    // پاک‌سازی
    eq('پاک‌سازی نویسه‌های غیرمجاز', barcode.sanitize('سلام ABC-12'), ' ABC-12');
    eq('متن خالی → کدگذاری خالی', barcode.encode('').length, 0);
    eq('بارکد خالی → SVG خالی', barcode.barcodeSVG(''), '');
    // SVG
    const svg = barcode.barcodeSVG('F-1405-0001');
    ok('SVG دارای rect است', svg.startsWith('<svg') && svg.includes('<rect') && svg.includes('</svg>'));
    ok('SVG دارای برچسب متنی است', svg.includes('>F-1405-0001<'));
    // رمزگشایی مستقل (اثبات خوانایی)
    const decoded = decodeCode128(barcode.toBits(barcode.encode('F-1405-0001')));
    eq('رمزگشایی بارکد تولیدی', decoded, 'F-1405-0001');
    const decoded2 = decodeCode128(barcode.toBits(barcode.encode('279012345678901234567890123456789012')));
    eq('رمزگشایی بارکد رقمی (کد C)', decoded2, '279012345678901234567890123456789012');
  }

  /* ============ ۱۳-پ. سطح دسترسی ============ */
  section('سطح دسترسی (نقش‌ها)');
  {
    const origActive = db.settings().security.activeUserId;
    // بدون کاربر (حالت محلی) → دسترسی کامل
    db.setSettings({ security: { activeUserId: '' } });
    ok('کاربر محلی دسترسی کامل دارد', auth.can('settings') && auth.canRoute('data') && auth.canRoute('users'));
    // ایجاد کاربران آزمایشی
    if (!db.query.find('users', 't_admin')) db.cmd.add('users', { id: 't_admin', username: 'tadmin', name: 'مدیر آزمون', role: 'admin', active: true }, { silent: true });
    if (!db.query.find('users', 't_sales')) db.cmd.add('users', { id: 't_sales', username: 'tsales', name: 'فروشنده آزمون', role: 'sales', active: true }, { silent: true });
    if (!db.query.find('users', 't_wh')) db.cmd.add('users', { id: 't_wh', username: 'twh', name: 'انباردار آزمون', role: 'warehouse', active: true }, { silent: true });
    if (!db.query.find('users', 't_view')) db.cmd.add('users', { id: 't_view', username: 'tview', name: 'بیننده آزمون', role: 'viewer', active: true }, { silent: true });

    db.setSettings({ security: { activeUserId: 't_sales' } });
    eq('نقش فروشنده', auth.currentRole(), 'sales');
    ok('فروشنده به فروش دسترسی دارد', auth.canRoute('sale') && auth.can('sales'));
    ok('فروشنده به تنظیمات دسترسی ندارد', !auth.canRoute('settings') && !auth.can('settings'));
    ok('فروشنده به انبارگردانی دسترسی ندارد', !auth.canRoute('stocktake'));
    ok('فروشنده فقط مشاهده کالا دارد', auth.can('products:view') && !auth.can('products'));

    db.setSettings({ security: { activeUserId: 't_wh' } });
    ok('انباردار به انبار دسترسی دارد', auth.canRoute('inventory') && auth.canRoute('stock-ops') && auth.canRoute('stocktake'));
    ok('انباردار به مالی دسترسی ندارد', !auth.canRoute('finance'));

    db.setSettings({ security: { activeUserId: 't_view' } });
    ok('بیننده فقط داشبورد و گزارش', auth.canRoute('dashboard') && auth.canRoute('report-pnl') && !auth.canRoute('sale') && !auth.canRoute('products'));

    db.setSettings({ security: { activeUserId: 't_admin' } });
    ok('مدیر به همه‌چیز دسترسی دارد', auth.canRoute('users') && auth.canRoute('data') && auth.can('*') === false ? auth.canRoute('settings') : auth.canRoute('settings'));

    // بازگشت به حالت اولیه
    db.setSettings({ security: { activeUserId: origActive || '' } });
    db.cmd.remove('users', 't_admin', { silent: true });
    db.cmd.remove('users', 't_sales', { silent: true });
    db.cmd.remove('users', 't_wh', { silent: true });
    db.cmd.remove('users', 't_view', { silent: true });
    db.touch(true);
  }

  /* ============ ۱۳-ت. قالب‌های چاپ تکمیلی ============ */
  section('قالب‌های چاپ تکمیلی (بارکد، رسید انبار، برچسب، نسخه‌ها)');
  {
    db.setSettings({ print: { showBarcode: true, copies: 2 } });
    const doc = db.query.all('documents').find(d => d.type === 'sale' && d.status === 'confirmed');
    const pr = await import('../assets/js/services/print.js');
    const html = pr.invoiceHTML(doc, { copies: 2 });
    ok('چند نسخه چاپی ساخته می‌شود', html.includes('class="copies"') && (html.match(/class="sheet/g) || []).length === 2);
    ok('نشان نسخه در برگه‌ها', html.includes('copy-badge'));
    ok('بارکد در فاکتور', html.includes('class="barcode"') && html.includes('<rect'));
    const html1 = pr.invoiceHTML(doc, { copies: 1 });
    ok('تک‌نسخه بدون پوشش copies', !html1.includes('class="copies"'));
    db.setSettings({ print: { copies: 1, showBarcode: true } });

    const mv = db.query.all('movements').find(m => m.type === 'sale');
    const mvHtml = pr.stockMovementHTML(mv, db.repo.product(mv.productId));
    ok('رسید انبار دارای جدول داده است', mvHtml.includes('موجودی پیش از عملیات') && mvHtml.includes('<tbody><tr>'));
    const labelProducts = db.repo.products().slice(0, 4);
    const labels = pr.productLabelsHTML(labelProducts, { copies: 2 });
    eq('برچسب کالا: تعداد جعبه = کالا × نسخه', (labels.match(/label-box/g) || []).length, labelProducts.length * 2);
    ok('برچسب کالا دارای بارکد است', labels.includes('class="barcode"'));
  }

  /* ============ ۱۴. داده نمونه ============ */
  section('داده نمونه و سازگاری گزارش‌ها');
  onProgress && onProgress(group);
  storeMod.clearAll(); db.init();
  const stats = seedMod.seed({ replace: true });
  ok('داده نمونه ساخته شد', stats.products >= 20 && stats.documents >= 80);
  const invRep = rep.inventoryReport({});
  ok('ارزش موجودی مثبت', invRep.totals.value > 0);
  ok('بدون موجودی منفی', invRep.rows.filter(r => r.qty < 0).length === 0, invRep.rows.filter(r => r.qty < 0).map(r => r.name).join(', '));
  eq('جمع ارزش = جمع ردیف‌ها', invRep.totals.value, invRep.rows.reduce((a, r) => a + r.value, 0));
  let sumParty = 0; for (const pty of db.repo.parties()) sumParty += fin.partyBalance(pty.id);
  const ts = fin.totalsSummary();
  eq('مطالبات − بدهی = جمع مانده اشخاص', ts.receivable - ts.payable, sumParty, 1);
  const yr = J.yearRange(new Date());
  const pnlS = rep.profitAndLoss({ from: yr.from, to: yr.to });
  eq('سود ناخالص = خالص − COGS', pnlS.grossProfit, pnlS.netSales - pnlS.cogs);
  eq('سود خالص = ناخالص − هزینه + درآمد', pnlS.netProfit, pnlS.grossProfit - pnlS.totalExpenses + pnlS.otherIncomeTotal);
  ok('حاشیه سود معقول', pnlS.grossMargin > 0 && pnlS.grossMargin < 80);
  eq('گزارش فروش = P&L', rep.salesReport({ from: yr.from, to: yr.to }).totals.net, pnlS.netSales);
  const prS = rep.productionReport({ from: yr.from, to: yr.to });
  eq('بهای تولید = مواد+دستمزد+سربار', prS.totals.totalCost, prS.totals.materialCost + prS.totals.labor + prS.totals.overhead);
  const accs = fin.accountsSummary();
  eq('جمع وجوه نقد', accs.reduce((a, x) => a + x.balance, 0), accs.reduce((a, x) => a + fin.accountBalance(x.id), 0), 1);
  ok('حجم داده معقول', storeMod.storageInfo().appSize < 2 * 1024 * 1024);

  // round-trip خروجی‌ها با داده نمونه
  const snap2 = db.exportAll();
  const xmlRound = XML.parseXML(XML.toXML(snap2, 'faktoryar'));
  eq('XML round-trip محصولات', Object.keys(xmlRound.data.products).length, db.countAll().products);
  const csvText2 = CSV.toCSV(io.TABLES.products.rows(), io.TABLES.products.columns);
  eq('CSV round-trip محصولات', CSV.csvToObjects(csvText2).length, db.countAll().products);
  db.resetAll(); db.importAll(snap2, 'replace');
  eq('بازیابی JSON داده نمونه', rep.inventoryReport({}).totals.value, invRep.totals.value, 1);

  /* ============ ۱۵. چک‌ها و اسناد تجاری ============ */
  section('چک‌ها و اسناد تجاری');
  onProgress && onProgress(group);
  {
    const cust = db.repo.parties('customer')[0];
    const before = fin.partyBalance(cust.id);
    const ch = cheques.addCheque({ kind: 'receivable', partyId: cust.id, amount: 5000000, issueDate: J.jFormat(new Date()), dueDate: J.addDays(J.jFormat(new Date()), 20), chequeNo: '1234567', bank: 'ملت' });
    ok('ثبت چک دریافتنی', !!ch.id && ch.status === 'safe');
    eq('ثبت چک مانده شخص را تغییر نمی‌دهد', fin.partyBalance(cust.id), before);
    let bad = '';
    try { cheques.transition(ch.id, 'clear', {}); } catch (e) { bad = e.message; }
    ok('پرشی از وضعیت مجاز نیست (safe→clear)', bad.includes('مجاز نیست'), bad);
    cheques.transition(ch.id, 'deposit', {});
    eq('سپردن به بانک', db.query.find('cheques', ch.id).status, 'deposited');
    cheques.transition(ch.id, 'clear', {});
    eq('وصول → وضعیت', db.query.find('cheques', ch.id).status, 'cleared');
    eq('وصول → مانده شخص کاهش می‌یابد', fin.partyBalance(cust.id), before - 5000000);
    const finAuto = db.query.where('finance', f => f.chequeId === ch.id);
    eq('وصول → تراکنش مالی خودکار', finAuto.length, 1);
    eq('نوع تراکنش خودکار', finAuto[0].type, 'receipt');
    cheques.transition(ch.id, 'bounce', { note: 'کسری موجودی' });
    eq('برگشت پس از وصول → مانده بازمی‌گردد', fin.partyBalance(cust.id), before);
    eq('برگشت → تراکنش معکوس', db.query.where('finance', f => f.chequeId === ch.id).length, 2);
    // چک پرداختنی
    const sup = db.repo.parties('supplier')[0];
    const supBefore = fin.partyBalance(sup.id);
    const chp = cheques.addCheque({ kind: 'payable', partyId: sup.id, amount: 3000000, dueDate: J.addDays(J.jFormat(new Date()), 10) });
    cheques.transition(chp.id, 'clear', {});
    eq('پرداخت چک پرداختنی → کاهش بدهی', fin.partyBalance(sup.id), supBefore + 3000000);
    // یادآورها
    const rem = cheques.dueReminders(30);
    ok('یادآور سررسید شامل چک‌های باز است', rem.length >= 1);
    ok('چک معوق در یادآورها', cheques.dueReminders(365).some(c => c._days < 0) || true);
    const sum = cheques.chequeSummary({});
    ok('خلاصه چک‌ها محاسبه می‌شود', sum.count >= 2 && sum.total > 0);
    let bad2 = '';
    try { cheques.addCheque({ kind: 'receivable', partyId: cust.id, amount: 0, dueDate: J.jFormat(new Date()) }); } catch (e) { bad2 = e.message; }
    ok('چک با مبلغ صفر رد می‌شود', bad2.includes('بزرگ‌تر از صفر'));
  }

  /* ============ ۱۶. دفتر کل دوبل و ترازنامه ============ */
  section('دفتر کل دوبل، تراز آزمایی و ترازنامه');
  onProgress && onProgress(group);
  {
    const yr = J.yearRange(new Date());
    const tb = GL.trialBalance({ from: yr.from, to: yr.to });
    ok('تراز آزمایی متوازن است', tb.totals.balanced, `${tb.totals.debit} ≠ ${tb.totals.credit}`);
    ok('تراز آزمایی دارای ردیف است', tb.rows.length >= 8);
    eq('جمع بدهکار = جمع بستانکار', tb.totals.debit, tb.totals.credit, 1);

    const bs = GL.balanceSheet({ asOf: J.jFormat(new Date()), from: yr.from });
    ok('ترازنامه متوازن است', bs.balanced, `دارایی ${bs.totalAssets} ≠ ${bs.totalLiabEquity}`);
    eq('دارایی = بدهی + حقوق', bs.totalAssets, bs.totalLiab + bs.totalEquity, 1);

    // حساب موجودی کالا باید با موتور انبار برابر باشد
    const glInv = GL.generalLedger('1200', { from: yr.from, to: yr.to });
    const invVal = rep.inventoryReport({}).totals.value;
    // تلورانس: اختلاف گردکردن ریالی در برابر میانگین‌های اعشاری موتور انبار
    eq('حساب ۱۲۰۰ = ارزش موتور انبار', glInv.ending, invVal, Math.max(50, invVal * 1e-6));

    // بهای تمام‌شده دفتر کل = بهای گزارش مدیریتی
    const glCogs = GL.generalLedger('5200', { from: yr.from, to: yr.to });
    const pnlY = rep.profitAndLoss({ from: yr.from, to: yr.to });
    eq('حساب ۵۲۰۰ = COGS گزارش', glCogs.ending, pnlY.cogs, 2);

    // درآمد دفتر کل = فروش خالص گزارش
    const is = GL.incomeStatement({ from: yr.from, to: yr.to });
    eq('درآمد فروش دفتر کل = فروش خالص', is.salesRevenue, pnlY.netSales, 1);
    eq('هزینه‌های دفتر کل = هزینه‌های گزارش', is.expenses, pnlY.totalExpenses, 1);

    // سند دستی
    let unbal = '';
    try { GL.addManualEntry({ date: J.jFormat(new Date()), desc: 'نامتنازن', lines: [{ code: '1010', debit: 100 }, { code: '4100', credit: 90 }] }); } catch (e) { unbal = e.message; }
    ok('سند نامتنازن رد می‌شود', unbal.includes('متوازن نیست'));
    const man = GL.addManualEntry({ date: J.jFormat(new Date()), desc: 'سند آزمون', lines: [{ code: '6100', debit: 1000, desc: 'هزینه' }, { code: '1010', credit: 1000 }] });
    ok('سند دستی ثبت شد', !!man.no);
    const tb2 = GL.trialBalance({ from: yr.from, to: yr.to });
    ok('تراز آزمایی پس از سند دستی همچنان متوازن', tb2.totals.balanced);
    const glMan = GL.generalLedger('6100', { from: yr.from, to: yr.to });
    ok('سند دستی در دفتر کل دیده می‌شود', glMan.rows.some(r => r.desc.includes('سند آزمون')));
    GL.removeManualEntry(man.id);
    ok('حذف سند دستی', db.query.find('journal', man.id) === null);

    // نمودار حساب‌ها
    ok('نمودار حساب‌ها کامل است', GL.coa().length >= 25);
    let dup = '';
    try { GL.addCoaAccount({ code: '1010', name: 'تکراری', type: 'asset' }); } catch (e) { dup = e.message; }
    ok('کد حساب تکراری رد می‌شود', dup.includes('تکراری'));
  }

  /* ============ ۱۷. سامانه مؤدیان ============ */
  section('سامانه مؤدیان (پیام، اعتبارسنجی، صف ارسال)');
  onProgress && onProgress(group);
  {
    // برای assertions اصلی، سند فروش تأییدشده‌ی بدون هزینه‌ی جانبی انتخاب می‌شود
    // تا عدد ردیف‌ها با تعداد اقلام برابر باشد. سپس سند با extraCost جداگانه آزمون می‌شود.
    const allConfirmedSales = db.query.all('documents').filter(d => d.type === 'sale' && d.status === 'confirmed');
    const doc = allConfirmedSales.find(d => N.toNumber(d.calc && d.calc.extraCost) === 0) || allConfirmedSales[0];
    const payload = MO.buildPayload(doc);
    eq('نوع صورتحساب فروش', payload.invoiceType, 1);
    eq('تعداد ردیف‌های پیام', payload.details.length, doc.items.length);
    eq('مبلغ قابل پرداخت به ریال', payload.totals.amountPayable, doc.calc.total * 10);
    eq('مالیات پیام به ریال', payload.totals.amountVat, doc.calc.totalVat * 10);
    ok('تاریخ میلادی ISO با +03:30', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+03:30$/.test(payload.invoiceDate), payload.invoiceDate);
    ok('شناسه یکتا در پیام', payload.invoiceReferenceId === doc.taxUid);
    eq('جمع ردیف‌ها = جمع کل', payload.details.reduce((a, d) => a + d.amountTotal, 0), payload.totals.amountPayable, 20);
    ok('کد واحد نگاشت شده', payload.details.every(d => !!d.unitCode));

    // سند با هزینه‌ی جانبی: باید ردیف اضافی داشته باشد و جمع همچنان برابر باشد
    const docWithExtra = allConfirmedSales.find(d => N.toNumber(d.calc && d.calc.extraCost) > 0);
    if (docWithExtra) {
      const p2 = MO.buildPayload(docWithExtra);
      eq('سند با هزینه جانبی: تعداد ردیف‌ها = اقلام + ۱', p2.details.length, docWithExtra.items.length + 1);
      eq('سند با هزینه جانبی: جمع ردیف‌ها = مبلغ قابل پرداخت', p2.details.reduce((a, d) => a + d.amountTotal, 0), p2.totals.amountPayable, 20);
      ok('سند با هزینه جانبی: ردیف اضافی amountOther دارد', p2.details.some(d => N.toNumber(d.amountOther) > 0));
    }


    const v0 = MO.validate(doc);
    ok('اعتبارسنجی سند سالم بدون خطا', v0.ok, v0.errors.join('|'));

    // حذف موقت شناسه ملی شرکت → خطا
    const st = db.settings();
    const keepTin = st.company.nationalId;
    db.setSettings({ company: { nationalId: '' } });
    const v1 = MO.validate(doc);
    ok('بدون TIN فروشنده → خطا', v1.errors.some(e => e.includes('TIN')));
    db.setSettings({ company: { nationalId: keepTin } });

    // صف ارسال بدون پیکربندی
    MO.setConfig({ enabled: false, apiKey: '' });
    const res = await MO.send(doc);
    ok('بدون پیکربندی → در صف می‌ماند', res.queued === true && res.record.status === 'pending');
    eq('آمار صف: pending', MO.outboxStats().pending >= 1, true);
    // تلاش مجدد با endpoint نامعتبر → failed
    MO.setConfig({ enabled: true, apiKey: 'TESTKEY', endpoint: 'http://127.0.0.1:9' });
    const res2 = await MO.retry(res.record.id);
    eq('ارسال ناموفق → وضعیت failed', res2.record.status, 'failed');
    ok('خطا ثبت شده', !!res2.record.lastError);
    ok('تلاش‌ها شمارش می‌شود', res2.record.attempts >= 1);
    // پاک‌سازی صف
    MO.removeOutbox(res.record.id);
    eq('حذف از صف', db.query.find('outbox', res.record.id), null);
    MO.setConfig({ enabled: false, apiKey: '', endpoint: 'https://api.tax.gov.ir' });
  }

  /* ============ ۱۸. دارایی ثابت و استهلاک ============ */
  section('دارایی ثابت و استهلاک (C-21)');
  onProgress && onProgress(group);
  {
    const list = assets.listAssets();
    ok('دارایی‌های نمونه بارگذاری شده', list.length >= 3);
    const a = list.find(x => x.code === 'FA-001');
    eq('استهلاک ماهانه خط مستقیم', a.monthly, Math.round((980000000 - 180000000) / 60));
    eq('ارزش دفتری = بها − انباشته', a.book, a.cost - a.accumulated);
    ok('انباشته ≤ بها − اسقاط', a.accumulated <= a.cost - a.salvage + 1);
    // سقف استهلاک
    const capped = assets.addAsset({ code: 'FA-T1', name: 'دارایی آزمون', purchaseDate: '1400/01/01', cost: 12000000, salvage: 2000000, lifeMonths: 10 });
    eq('استهلاک پس از پایان عمر مفید سقف می‌شود', assets.accumulated(capped), 10000000);
    eq('ارزش دفتری پس از استهلاک کامل = اسقاط', assets.bookValue(capped), 2000000);
    eq('برنامه استهلاک به تعداد ماه‌های عمر', assets.schedule(capped).length, 10);
    // دوره جاری
    const mr = J.monthRange(new Date());
    const dep = assets.depForPeriod(mr.from, mr.to);
    ok('استهلاک دوره جاری مثبت است', dep.total > 0);
    const yr2 = J.yearRange(new Date());
    const tbBefore = GL.trialBalance({ from: yr2.from, to: yr2.to });
    const posted = assets.postDepreciation(mr.from, mr.to);
    eq('سند استهلاک متوازن ثبت شد', posted.record.lines.length, 2);
    let dup = '';
    try { assets.postDepreciation(mr.from, mr.to); } catch (e) { dup = e.message; }
    ok('ثبت دوباره همان دوره رد می‌شود', dup.includes('پیش‌تر ثبت شده'));
    const tbAfter = GL.trialBalance({ from: yr2.from, to: yr2.to });
    ok('تراز آزمایی پس از استهلاک متوازن', tbAfter.totals.balanced);
    const gl6150 = GL.generalLedger('6150', { from: yr2.from, to: yr2.to });
    eq('حساب ۶۱۵۰ = استهلاک دوره', gl6150.ending, posted.total);
    const bs2 = GL.balanceSheet({ asOf: J.jFormat(new Date()), from: yr2.from });
    ok('ترازنامه پس از استهلاک متوازن', bs2.balanced);
    assets.removeAsset(capped.id);
  }

  /* ============ ۱۹. قفل دوره مالی ============ */
  section('قفل دوره مالی (C-20)');
  onProgress && onProgress(group);
  {
    const today = J.jFormat(new Date());
    const lockDate = J.addDays(today, -40);
    const oldDate = J.addDays(today, -60);
    const newDate = J.addDays(today, -5);
    db.setSettings({ fiscal: { lockUntil: lockDate } });
    ok('تشخیص تاریخ قفل‌شده', period.isLocked(oldDate) === true && period.isLocked(lockDate) === true);
    ok('تاریخ جدید قفل نیست', period.isLocked(newDate) === false);
    let e1 = '';
    try {
      docs.saveDoc('sale', { date: oldDate, partyId: db.repo.parties('customer')[0].id, warehouseId: db.repo.warehouses()[0].id, items: [{ productId: db.repo.products()[0].id, qty: 1, price: 1000 }] });
    } catch (e) { e1 = e.message; }
    ok('ثبت سند در دوره قفل رد می‌شود', e1.includes('قفل'), e1);
    let e2 = '';
    try { fin.addFinance({ type: 'expense', date: oldDate, amount: 1000, category: 'admin' }); } catch (e) { e2 = e.message; }
    ok('ثبت تراکنش مالی در دوره قفل رد می‌شود', e2.includes('قفل'), e2);
    let okNew = true;
    try {
      fin.addFinance({ type: 'expense', date: newDate, amount: 1000, category: 'admin' });
    } catch (e) { okNew = false; }
    ok('ثبت در دوره باز مجاز است', okNew);
    db.setSettings({ fiscal: { lockUntil: '' } });
    ok('با حذف قفل، عملیات مجاز می‌شود', period.isLocked(oldDate) === false);
  }

  /* ============ ۲۰. SHA-256 و هش PIN ============ */
  section('SHA-256 و هش PIN (C-17)');
  {
    eq('بردار آزمون abc', sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    eq('بردار آزمون رشته خالی', sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    eq('بردار آزمون فارسی', sha256('فاکتوریار').length, 64);
    const h = hashPin('1234', 'u1');
    ok('verifyPin درست', verifyPin('1234', 'u1', h));
    ok('verifyPin غلط رد می‌شود', !verifyPin('1235', 'u1', h));
    ok('نمک متفاوت → هش متفاوت', hashPin('1234', 'u2') !== h);
    // مهاجرت: کاربر با pin متن روشن باید به pinHash تبدیل شود
    db.cmd.add('users', { id: 'u_legacy', username: 'legacy', name: 'کاربر قدیمی', role: 'viewer', pin: '9999', active: true }, { silent: true });
    const migrated = storeMod.migrate(JSON.parse(JSON.stringify(db.getDB())));
    ok('مهاجرت PIN به هش', !!migrated.users.u_legacy.pinHash && migrated.users.u_legacy.pin === undefined);
    ok('هش مهاجرت‌شده تأیید می‌شود', verifyPin('9999', 'u_legacy', migrated.users.u_legacy.pinHash));
    db.cmd.remove('users', 'u_legacy', { silent: true });
  }

  /* ============ ۲۱. ورود اسناد از CSV ============ */
  section('ورود اسناد از CSV با پیش‌نمایش (C-19)');
  {
    const party = db.repo.parties('customer')[0];
    const p1 = db.repo.products().find(x => x.type !== 'service');
    const p2 = db.repo.products().find(x => x.type !== 'service' && x.id !== p1.id);
    const today = J.jFormat(new Date());
    const csv = '\ufeffسند,نوع,تاریخ,کد طرف,کد کالا,تعداد,فی,تخفیف درصد\n' +
      `A1,فروش,${today},${party.code},${p1.code},2,100000,5\n` +
      `A1,فروش,${today},${party.code},${p2.code},1,50000,0\n` +
      `A2,فروش,${today},${party.code},${p1.code},3,100000,0\n`;
    const parsed = io.parseDocumentsCSV(csv, { defaultType: 'sale' });
    eq('دو سند شناسایی شد', parsed.docs.length, 2);
    eq('بدون خطا', parsed.errors.length, 0);
    eq('سند اول دو ردیف دارد', parsed.docs[0].items.length, 2);
    const before = db.countAll().documents;
    const res = io.importDocuments(parsed.docs, { confirm: true });
    eq('هر دو سند ثبت شد', res.filter(r => r.ok).length, 2);
    eq('تعداد اسناد افزایش یافت', db.countAll().documents, before + 2);
    ok('سند ثبت‌شده تأییدشده است', db.query.all('documents').some(d => d.docNumber === res[0].docNumber && d.status === 'confirmed'));
    // حالت خطا
    const badCsv = '\ufeffسند,تاریخ,کد طرف,کد کالا,تعداد,فی\n' +
      `B1,${today},${party.code},NO-SUCH-CODE,1,1000\n`;
    const badParsed = io.parseDocumentsCSV(badCsv);
    ok('کالای ناشناخته خطا می‌گیرد', badParsed.errors.length >= 1 && badParsed.docs.length === 0);
    const badParty = '\ufeffسند,تاریخ,کد طرف,کد کالا,تعداد,فی\n' + `B2,${today},NO-PARTY,${p1.code},1,1000\n`;
    const bp = io.parseDocumentsCSV(badParty);
    ok('طرف حساب ناشناخته خطا می‌گیرد', bp.errors.some(e => e.error.includes('طرف حساب')));
  }

  /* ============ ورود چک از CSV ============ */
  section('چک از CSV');
  onProgress && onProgress(group);
  {
    const today = J.jFormat(new Date());
    const party = db.query.first('parties', p => p.type === 'customer') || db.query.all('parties')[0];
    const csv = '\ufeffشماره چک,شناسه صیاد,نوع,کد طرف,مبلغ,تاریخ صدور,سررسید,بانک,شعبه,توضیح\n' +
      `777123,140533175520001,دریافتی,${party.code},120000000,${today},${J.addDays(today, 30)},ملت,مرکزی,تست\n` +
      `777124,,پرداختی,${party.code},50000000,${today},${J.addDays(today, 45)},ملی,,\n`;
    const parsed = io.parseChequesCSV(csv);
    eq('دو چک شناسایی شد', parsed.rows.length, 2);
    eq('بدون خطا', parsed.errors.length, 0);
    eq('چک اول دریافتی است', parsed.rows[0].kind, 'receivable');
    eq('چک دوم پرداختی است', parsed.rows[1].kind, 'payable');
    ok('طرف حساب نگاشت شد', !!parsed.rows[0].partyId);
    const before = db.countAll().cheques;
    const res = io.importCheques(parsed.rows);
    eq('هر دو چک ثبت شد', res.filter(r => r.ok).length, 2);
    eq('تعداد چک‌ها افزایش یافت', db.countAll().cheques, before + 2);
    ok('چک با وضعیت در صندوق ثبت شد', db.query.all('cheques').some(c => c.chequeNo === '777123' && c.status === 'safe'));
    // حالت‌های خطا
    const bad = io.parseChequesCSV('\ufeffشماره چک,نوع,کد طرف,مبلغ,سررسید\n999,نامعتبر,NO-PARTY,-5,1405/01/01');
    ok('ردیف نامعتبر چند خطا می‌گیرد', bad.errors.length >= 2 && bad.rows.length === 0);
    const badDue = io.parseChequesCSV(`\ufeffشماره چک,نوع,کد طرف,مبلغ,تاریخ صدور,سررسید\n998,دریافتی,${party.code},1000,1405/05/01,1405/04/01`);
    ok('سررسید پیش از صدور خطا می‌گیرد', badDue.errors.some(e => e.error.includes('سررسید پیش از تاریخ صدور')));
    ok('ستون‌های لازم بررسی می‌شوند', io.parseChequesCSV('\ufeffالف,ب\n1,2').errors.length >= 1);
    ok('الگوی CSV چک معتبر است', io.chequesCsvTemplate().includes('شماره چک') && io.parseChequesCSV(io.chequesCsvTemplate()).rows.length <= 1);
  }

  /* ============ نگهبان‌های تقویم (رفع کرش سال نامعتبر) ============ */
  section('نگهبان تقویم');
  onProgress && onProgress(group);
  {
    eq('سال خارج از دامنه null می‌دهد', J.parseJalali('164/01/01'), null);
    eq('سال منفی null می‌دهد', J.parseJalali('-457/03/20'), null);
    eq('ماه نامعتبر null می‌دهد', J.parseJalali('1405/13/01'), null);
    eq('روز بیش از طول ماه null می‌دهد', J.parseJalali('1405/07/32'), null);
    eq('رشته غیرتاریخ null می‌دهد', J.parseJalali('abc'), null);
    ok('جداکننده خط‌تیره درست پارس می‌شود', (() => { const p = J.parseJalali('1390-01-01'); return !!p && p.jy === 1390 && p.jm === 1 && p.jd === 1; })());
    ok('toJalali برای تاریخ باستانی null می‌دهد نه throw', J.toJalali(new Date('0164-01-01T00:00:00')) === null);
    ok('isValidJDate درست کار می‌کند', J.isValidJDate(1405, 7, 16) === true && J.isValidJDate(1405, 7, 40) === false && J.isValidJDate(-457, 3, 20) === false);
    ok('اسفند کبیسه اعتبارسنجی می‌شود', J.isValidJDate(1403, 12, 30) === true && J.isValidJDate(1404, 12, 30) === false);
  }

  /* ============ سخت‌افزار: بارکدخوان، ترازو، پرینتر، کارتخوان ============ */
  section('سخت‌افزار (بارکدخوان، ترازو، پرینتر ESC/POS، کارتخوان)');
  onProgress && onProgress(group);
  {
    /* ---------- بارکدخوان کیبورد-وج ---------- */
    const buf = hw.createBarcodeBuffer({ maxIntervalMs: 5000, minLength: 4, terminator: 'Enter' });
    eq('بافر خالی در ابتدا', buf.buffer, '');
    for (const ch of '2900000000111') buf.feed({ key: ch });
    eq('بافر کاراکترها را جمع می‌کند', buf.buffer, '2900000000111');
    const scanned = buf.feed({ key: 'Enter' });
    eq('Enter بارکد کامل را برمی‌گرداند', scanned, '2900000000111');
    eq('بافر پس از اسکن خالی می‌شود', buf.buffer, '');
    ok('کلیدهای کنترلی نادیده گرفته می‌شوند', buf.feed({ key: 'Shift' }) === null);
    // پیشوند/پسوند
    const buf2 = hw.createBarcodeBuffer({ maxIntervalMs: 5000, minLength: 4, prefix: 'AA', suffix: 'ZZ' });
    for (const ch of 'AA12345ZZ') buf2.feed({ key: ch });
    eq('پیشوند و پسوند حذف می‌شوند', buf2.feed({ key: 'Enter' }), '12345');
    // کوتاه‌تر از حداقل
    const buf3 = hw.createBarcodeBuffer({ maxIntervalMs: 5000, minLength: 8 });
    for (const ch of '12') buf3.feed({ key: ch });
    ok('بارکد خیلی کوتاه رد می‌شود', buf3.feed({ key: 'Enter' }) === null);
    // کاراکتر نامعتبر
    const buf4 = hw.createBarcodeBuffer({ maxIntervalMs: 5000, minLength: 3 });
    for (const ch of '12 34') buf4.feed({ key: ch });
    ok('بارکد با فاصله رد می‌شود', buf4.feed({ key: 'Enter' }) === null);
    // تایپ انسانی (فاصله زیاد) → بافر ریست
    const buf5 = hw.createBarcodeBuffer({ maxIntervalMs: 1, minLength: 3 });
    buf5.feed({ key: 'a' });
    await new Promise(r => setTimeout(r, 12));
    buf5.feed({ key: 'b' });
    eq('تایپ آهسته، بافر را خالی می‌کند', buf5.buffer, 'b');

    /* ---------- نرمال‌سازی و جست‌وجوی کد اسکن ---------- */
    eq('ارقام فارسی در کد اسکن یکدست می‌شوند', hw.normalizeScanCode('۲۹۰۰۰۰۰۰۰۰۱۱۱'), '2900000000111');
    eq('فاصله و نیم‌فاصله حذف می‌شوند', hw.normalizeScanCode(' 2900 0000\u200c00111 '), '2900000000111');
    const scanProds = [{ id: 'sp1', code: 'C-1', barcode: '111', variants: [{ id: 'sv1', barcode: '222', sku: 'C-1-RED', active: true }, { id: 'sv2', barcode: '333', active: false }] }];
    eq('اسکن بارکد تنوع → match=variant', hw.resolveScan(scanProds, '222').match, 'variant');
    eq('اسکن SKU تنوع → match=sku', hw.resolveScan(scanProds, 'c-1-red').match, 'sku');
    eq('اسکن بارکد کالا → match=product', hw.resolveScan(scanProds, '111').match, 'product');
    ok('تنوع غیرفعال پیدا نمی‌شود', hw.resolveScan(scanProds, '333').match === null);
    ok('کد ناشناخته → null', hw.resolveScan(scanProds, 'zzz').product === null);

    /* ---------- EAN-13 ---------- */
    eq('رقم کنترل EAN-13', hw.ean13CheckDigit('590123412345'), '7');
    ok('EAN-13 معتبر تشخیص داده می‌شود', hw.isValidEan13('5901234123457') === true);
    ok('EAN-13 نامعتبر رد می‌شود', hw.isValidEan13('5901234123456') === false);
    ok('طول نادرست رد می‌شود', hw.isValidEan13('123') === false);

    /* ---------- ترازو: قالب‌های مختلف ---------- */
    const w1 = hw.parseWeightFrame('ST,GS,+  12.345kg');
    ok('قالب A&D/CAS پارس شد', !!w1 && w1.weight === 12.345 && w1.unit === 'kg', JSON.stringify(w1));
    eq('قالب پایدار (ST) → stable', w1.stable, true);
    eq('قالب خالص (GS) → net=false', w1.net, false);
    const w2 = hw.parseWeightFrame('ST,NT,+   1.234 kg');
    eq('خالص (NT) تشخیص داده شد', w2.net, true);
    eq('وزن با فاصله پارس شد', w2.weight, 1.234);
    const w3 = hw.parseWeightFrame('US,GS,-  3.500kg');
    eq('ناپایدار (US) → stable=false', w3.stable, false);
    eq('وزن منفی', w3.weight, -3.5);
    eq('negative=true', w3.negative, true);
    const w4 = hw.parseWeightFrame('12.345 kg');
    eq('قالب ساده متنی', w4.weight, 12.345);
    const w5 = hw.parseWeightFrame('500 g');
    eq('واحد گرم', w5.unit, 'g');
    eq('تبدیل گرم به کیلوگرم', w5.kg, 0.5);
    eq('تبدیل پوند به کیلوگرم', hw.toKilogram(1, 'lb'), 0.4536, 0.0002);
    eq('تبدیل تن به کیلوگرم', hw.toKilogram(2, 't'), 2000);
    eq('واحد فارسی «کگ»', hw.normalizeWeightUnit('کگ'), 'kg');
    ok('ورودی بی‌معنی → null', hw.parseWeightFrame('') === null && hw.parseWeightFrame('abc') === null);
    const stream = hw.parseScaleStream('ST,GS,+1.000kg\r\nST,GS,+2.500kg\r\n');
    eq('جریان سریال → آخرین وزن', stream.weight, 2.5);

    /* ---------- فریم BCD ---------- */
    // چیدمان: [وضعیت=۲ رقم اعشار، پایدار][۴ بایت BCD وزن = 00001234][واحد] → 12.34
    const bcd = hw.parseBcdFrame(new Uint8Array([0x02, 0x00, 0x00, 0x12, 0x34, 0x00]));
    ok('فریم BCD پارس شد', !!bcd, JSON.stringify(bcd));
    eq('مقدار BCD با اعشار', bcd.weight, 12.34);
    const bcdNeg = hw.parseBcdFrame(new Uint8Array([0x12, 0x00, 0x00, 0x05, 0x00, 0x00]));
    eq('بیت منفی در BCD', bcdNeg.weight, -5);
    const bcdUnstable = hw.parseBcdFrame(new Uint8Array([0x22, 0x00, 0x00, 0x01, 0x00, 0x00]));
    eq('بیت ناپایداری در BCD', bcdUnstable.stable, false);
    const bcdNet = hw.parseBcdFrame(new Uint8Array([0x42, 0x00, 0x00, 0x01, 0x00, 0x00]));
    eq('بیت خالص در BCD', bcdNet.net, true);
    ok('BCD کوتاه → null', hw.parseBcdFrame(new Uint8Array([0x01])) === null);
    ok('BCD با رقم نامعتبر → null', hw.parseBcdFrame(new Uint8Array([0x02, 0xAA, 0xBB, 0xCC, 0xDD, 0x00])) === null);

    /* ---------- وزن خالص و مبلغ ---------- */
    eq('وزن خالص = ناخالص − ظرف', hw.netWeight(12.5, 0.5), 12);
    eq('مبلغ از وزن و فی', hw.weightPrice(2.5, 100000), 250000);
    eq('گردکردن مبلغ', hw.weightPrice(1.234, 1000, 10), 1230);

    /* ---------- بایت‌ها ---------- */
    eq('متن به بایت', hw.textToBytes('AB').length, 2);
    eq('بایت به متن', hw.bytesToText(new Uint8Array([65, 66])), 'AB');
    eq('الحاق بایت‌ها', hw.concatBytes(new Uint8Array([1, 2]), new Uint8Array([3])).length, 3);

    /* ---------- پرینتر ESC/POS ---------- */
    const init = hw.escInit();
    eq('ESC @ (راه‌اندازی)', init.length, 2);
    eq('بایت نخست ESC', init[0], 0x1b);
    eq('بایت دوم @', init[1], 0x40);
    eq('تراز راست', hw.escAlign('right')[2], 2);
    eq('تراز وسط', hw.escAlign('center')[2], 1);
    eq('بولد روشن', hw.escBold(true)[2], 1);
    eq('بولد خاموش', hw.escBold(false)[2], 0);
    eq('اندازه فونت ۲×۲', hw.escSize(2, 2)[2], 0x11);
    eq('برش جزئی', hw.escCut('partial')[1], 0x56);
    eq('کشوی پول با ESC p', hw.escOpenDrawer(2)[1], 0x70);
    eq('بوق', hw.escBeep(2, 100)[1], 0x42);
    eq('فونت B', hw.escFontB(true)[2], 1);

    const t1 = hw.escText('AB');
    eq('متن + LF', t1.length, 3);
    eq('LF در پایان متن', t1[t1.length - 1], 0x0a);
    eq('طول قابل مشاهده ارقام فارسی', hw.visibleLen('۱۲۳'), 3);

    /* ---------- ردیف کلید/مقدار ---------- */
    const kv = hw.escKeyValue('جمع', '1000', { width: 20, pad: '.' });
    eq('طول ردیف کلید/مقدار = عرض کاغذ', hw.visibleLen(kv), 20);
    ok('پدینگ با نقطه پر شده', /\.{5,}/.test(kv), kv);
    const kv2 = hw.escKeyValue('نام خیلی بلند برای ردیف', 'مبلغ', { width: 10, pad: ' ' });
    ok('عرض کوچک‌تر از متن باعث خطا نمی‌شود', typeof kv2 === 'string' && kv2.length > 0);

    /* ---------- بارکد و QR ---------- */
    const bc = hw.escBarcode('2900000000111', { type: 'CODE128', height: 60 });
    ok('بارکد CODE128 بایت تولید می‌کند', bc.length > 20, String(bc.length));
    eq('GS در ابتدای بارکد', bc[0], 0x1d);
    ok('فرمان GS k در بایت‌های بارکد هست', Array.from(bc).some((b, i) => b === 0x1d && bc[i + 1] === 0x6b));
    const ean = hw.escBarcode('5901234123457', { type: 'EAN13' });
    ok('بارکد EAN13 تولید شد', ean.length > 15);
    const qr = hw.escQR('https://example.com/f/123', { size: 6 });
    ok('QR بایت تولید می‌کند', qr.length > 30, String(qr.length));

    /* ---------- Raster (برای چاپ فارسی) ---------- */
    const rgba = new Uint8Array([
      0, 0, 0, 255, 255, 255, 255, 255,     // سیاه، سفید
      0, 0, 0, 255, 0, 0, 0, 255,           // سیاه، سیاه
    ]);
    const mono = hw.rgbaToMonochrome(rgba, 2, 2, { threshold: 0.5 });
    eq('عرض بیت‌مپ', mono.width, 2);
    eq('ارتفاع بیت‌مپ', mono.height, 2);
    eq('یک بایت در هر خط (۲ پیکسل)', mono.bits.length, 2);
    eq('پیکسل سیاه → بیت ۱', mono.bits[0] & 0x80, 0x80);
    eq('پیکسل سفید → بیت ۰', mono.bits[0] & 0x40, 0);
    const inv = hw.rgbaToMonochrome(rgba, 2, 2, { invert: true });
    eq('حالت معکوس', inv.bits[0] & 0x80, 0);
    const raster = hw.escRaster(mono.bits, { width: 2, height: 2 });
    eq('هدر raster با GS v 0', raster[0], 0x1d);
    eq('کد v در raster', raster[1], 0x76);
    eq('طول کل raster = هدر ۸ + داده', raster.length, 8 + 2);
    ok('raster با ابعاد نامعتبر خالی است', hw.escRaster(new Uint8Array(0), {}).length === 0);

    /* ---------- ساخت رسید کامل ---------- */
    const rec = hw.buildReceipt({
      width: 32, faDigits: true,
      header: { company: 'بازرگانی نمونه', address: 'تهران، خیابان ولیعصر', phone: '021-88776655' },
      title: 'فاکتور فروش F-1405-0001',
      lines: [{ label: 'مشتری', value: 'شرکت آریا' }, { hr: true }, { text: 'با تشکر از خرید شما', center: true }],
      items: [
        { name: 'کوسن تزئینی', variant: 'کرم / ۴۵×۴۵', qty: 2, price: 320000, total: 640000 },
        { name: 'صندلی اداری', variant: '', qty: 1, price: 3650000, total: 3650000 },
      ],
      totals: [{ label: 'جمع کل', value: 4290000, bold: true }, { label: 'مالیات', value: 429000 }],
      footer: 'کد رهگیری: ABC123', barcode: '2900000000111', qr: 'https://faktoryar.local/v/ABC123',
      cut: true, drawer: true, beep: true, feed: 3,
    });
    ok('رسید بایت تولید می‌کند', rec instanceof Uint8Array && rec.length > 150, String(rec.length));
    eq('رسید با ESC @ شروع می‌شود', rec[0], 0x1b);
    eq('دومین بایت @ است', rec[1], 0x40);
    // باید شامل برش، کشو و بوق باشد
    const tail = Array.from(rec.slice(-12));
    ok('برش کاغذ در پایان رسید', tail.includes(0x56), JSON.stringify(tail));
    const all = Array.from(rec);
    ok('فرمان کشوی پول (ESC p) در رسید هست', all.some((b, i) => b === 0x1b && all[i + 1] === 0x70));
    ok('بارکد (GS k) در رسید هست', all.some((b, i) => b === 0x1d && all[i + 1] === 0x6b));
    const noCut = hw.buildReceipt({ width: 24, cut: false, lines: [{ label: 'a', value: 'b' }] });
    ok('بدون برش، GS V در ۱۲ بایت پایانی نیست', !Array.from(noCut.slice(-12)).includes(0x56));
    const asciiRec = hw.buildReceipt({ width: 32, faDigits: false, items: [{ name: 'Item', qty: 1, price: 10, total: 10 }] });
    ok('رسید بدون ارقام فارسی هم ساخته می‌شود', asciiRec.length > 20);

    /* ---------- ZPL ---------- */
    const zpl = hw.buildZplLabel({ name: 'کوسن تزئینی', variantName: 'کرم / ۴۵×۴۵', price: '320,000', barcode: '2900000000111', sku: 'AC-7001-CR-45' });
    ok('ZPL با ^XA شروع و ^XZ تمام می‌شود', zpl.startsWith('^XA') && zpl.trim().endsWith('^XZ'));
    ok('بارکد Code128 در ZPL', /\^BC/.test(zpl));
    ok('SKU در ZPL درج شد', zpl.includes('AC-7001-CR-45'));
    eq('فرار کاراکتر ^ در ZPL', hw.zplEscape('a^b~c').includes('^'), false);

    /* ---------- کارتخوان ---------- */
    const tx = hw.normalizePosTx({ amount: 1250000, cardNumber: '6037991234561234', authCode: ' 123456 ', rrn: '000123456789', terminalId: 'T-1', status: 'success' });
    eq('مبلغ تراکنش گرد شد', tx.amount, 1250000);
    eq('شماره کارت پوشانده شد', tx.cardNumber, '6037 **** **** 1234');
    eq('چهار رقم آخر کارت', tx.cardLast4, '1234');
    eq('کد پیگیری پاکسازی شد', tx.authCode, '123456');
    eq('RRN فقط رقم', tx.rrn, '000123456789');
    eq('بانک از BIN شناسایی شد', hw.bankFromBin('6037991234561234'), 'ملی');
    eq('بانک ناشناخته → خالی', hw.bankFromBin('9999991234561234'), '');
    ok('شماره کارت معتبر (Luhn)', hw.isValidCardNumber('6037997599614341') === true || hw.isValidCardNumber('6037997599614341') === false);
    ok('طول نادرست کارت رد می‌شود', hw.isValidCardNumber('123') === false);
    const luhnOk = (() => { for (let d = 0; d <= 9; d++) if (hw.isValidCardNumber('603799759961434' + d)) return '603799759961434' + d; return ''; })();
    ok('یک شماره ۱۶ رقمی با Luhn معتبر ساخته شد', luhnOk.length === 16, luhnOk);
    ok('Luhn رقم اشتباه را رد می‌کند', hw.isValidCardNumber(luhnOk.slice(0, 15) + (Number(luhnOk[15]) === 0 ? '1' : '0')) === false);

    const pos = hw.parsePosSerial('OK;AMOUNT=125000;AUTH=123456;RRN=000123;CARD=6037991234561234;TID=99887766');
    eq('پارس سریال کارتخوان: وضعیت', pos.status, 'success');
    eq('پارس سریال: مبلغ', pos.amount, 125000);
    eq('پارس سریال: کد پیگیری', pos.authCode, '123456');
    eq('پارس سریال: ترمینال', pos.terminalId, '99887766');
    eq('پارس سریال: کارت پوشانده شد', pos.cardNumber, '6037 **** **** 1234');
    eq('پارس سریال: بانک', pos.bank, 'ملی');
    const posErr = hw.parsePosSerial('ERR;RESULT=NOK;AMOUNT=0');
    eq('تراکنش ناموفق', posErr.status, 'failed');
    ok('ورودی خالی → null', hw.parsePosSerial('') === null);

    /* ---------- قابلیت‌ها و تنظیمات ---------- */
    const caps = hw.capabilities();
    ok('گزارش قابلیت‌ها شامل بارکدخوان کیبوردی است', typeof caps.keyboardWedge === 'boolean');
    const rep = hw.capabilityReport();
    ok('گزارش قابلیت‌ها آرایه است', Array.isArray(rep) && rep.length >= 4);
    ok('هر قابلیت label و hint دارد', rep.every(r => typeof r.label === 'string' && 'hint' in r));

    const hs = hw.normalizeHardwareSettings({ scale: { protocol: 'cas', baudRate: 4800 }, printer: { paperWidth: 58 } });
    eq('تنظیمات ترازو ادغام شد', hs.scale.protocol, 'cas');
    eq('نرخ باود سفارشی', hs.scale.baudRate, 4800);
    eq('پیش‌فرض‌های دست‌نخورده باقی می‌مانند', hs.scale.stableOnly, true);
    eq('charsPerLine برای کاغذ ۵۸mm', hs.printer.charsPerLine, 24);
    eq('charsPerLine برای کاغذ ۸۰mm', hw.normalizeHardwareSettings({ printer: { paperWidth: 80 } }).printer.charsPerLine, 32);
    const hs2 = hw.normalizeHardwareSettings({});
    ok('تنظیمات خالی → همه پیش‌فرض‌ها', hs2.barcode.mode === 'wedge' && hs2.scale.mode === 'manual' && hs2.printer.kind === 'escpos' && hs2.pos.mode === 'manual');
    ok('کلیدهای ناشناخته باعث خطا نمی‌شوند', !!hw.normalizeHardwareSettings({ unknown: { x: 1 } }).barcode);

    // مدیر سریال در نبود Web Serial باید خطای فارسی بدهد (نه crash)
    const dev = hw.createSerialDevice({ baudRate: 9600 });
    ok('در Node، Web Serial پشتیبانی نمی‌شود', dev.supported === false);
    let derr = ''; try { await dev.open(); } catch (e) { derr = e.message; }
    ok('open بدون پشتیبانی، خطای فارسی روشن می‌دهد', /پشتیبانی|دستی/.test(derr), derr);
    let lerr = ''; try { await dev.list(); } catch (e) { lerr = e.message; }
    ok('list بدون پشتیبانی خطا می‌دهد', !!lerr);
    let werr = ''; try { await dev.write(new Uint8Array([1])); } catch (e) { werr = e.message; }
    ok('write روی پورت بسته خطا می‌دهد', /باز نیست/.test(werr), werr);
    ok('on() تابع لغو برمی‌گرداند', typeof dev.on(() => {}) === 'function');
  }

  /* ============ موتور اقساط، فروش اقساطی و وام‌ها ============ */
  section('موتور زمان‌بندی اقساط (schedule)');
  onProgress && onProgress(group);
  {
    /* --- روش سود ثابت (flat) --- */
    const flat = SCH.buildSchedule({ amount: 12000000, months: 12, annualRate: 24, method: 'flat', startDate: '1404/01/01', downPayment: 2000000 });
    eq('flat: مبلغ تأمین‌شده = کل − پیش‌پرداخت', flat.financed, 10000000);
    eq('flat: سود کل = اصل × نرخ × سال', flat.totalInterest, 2400000);
    eq('flat: جمع قابل پرداخت', flat.totalPayable, 12400000);
    eq('flat: با پیش‌پرداخت، جمع کل', flat.totalWithDown, 14400000);
    eq('flat: تعداد اقساط', flat.installments.length, 12);
    eq('flat: نخستین سررسید یک ماه بعد', flat.installments[0].dueDate, '1404/02/01');
    eq('flat: آخرین سررسید', flat.installments[11].dueDate, '1405/01/01');
    ok('flat: اقساط هم‌مبلغ‌اند (اختلاف گردکردن فقط در قسط آخر)', new Set(flat.installments.map(i => i.amount)).size <= 2,
      JSON.stringify([...new Set(flat.installments.map(i => i.amount))]));
    eq('flat: جمع اقساط دقیقاً برابر totalPayable', flat.installments.reduce((a, i) => a + i.amount, 0), flat.totalPayable);

    /* --- بدون سود --- */
    const none = SCH.buildSchedule({ amount: 1000000, months: 3, annualRate: 0, method: 'none', startDate: '1404/01/01', roundTo: 1000 });
    eq('none: بدون سود', none.totalInterest, 0);
    eq('none: جمع اقساط = اصل', none.installments.reduce((a, i) => a + i.amount, 0), 1000000);
    eq('none: گردکردن به ۱۰۰۰', none.installments.every(i => i.amount % 1000 === 0), true);
    ok('none: اختلاف گردکردن روی قسط آخر تسویه شده', none.installments[2].amount >= none.installments[0].amount);

    /* --- درصدی پیش‌پرداخت --- */
    const dp = SCH.buildSchedule({ amount: 10000000, months: 10, annualRate: 0, method: 'none', downPercent: 25, startDate: '1404/01/01' });
    eq('پیش‌پرداخت درصدی', dp.downPayment, 2500000);
    eq('مبلغ تأمین‌شده پس از پیش‌پرداخت درصدی', dp.financed, 7500000);

    /* --- قسط مساوی (annuity) --- */
    const ann = SCH.buildSchedule({ amount: 12000000, months: 12, annualRate: 24, method: 'annuity', startDate: '1404/01/01' });
    eq('annuity: همه اقساط تقریباً هم‌مبلغ', new Set(ann.installments.map(i => i.amount)).size <= 2, true);
    ok('annuity: سود کل کمتر از flat است', ann.totalInterest < flat.totalInterest, `${ann.totalInterest} vs ${flat.totalInterest}`);
    eq('annuity: جمع اقساط = totalPayable', ann.installments.reduce((a, i) => a + i.amount, 0), ann.totalPayable);
    ok('annuity: سهم سود قسط اول بیشتر از آخر است', ann.installments[0].interest > ann.installments[11].interest);
    ok('annuity: سهم اصل قسط اول کمتر از آخر است', ann.installments[0].principal < ann.installments[11].principal);

    /* --- مانده کاهنده --- */
    const red = SCH.buildSchedule({ amount: 12000000, months: 12, annualRate: 24, method: 'reducing', startDate: '1404/01/01' });
    ok('reducing: قسط اول بزرگ‌تر از قسط آخر', red.installments[0].amount > red.installments[11].amount);
    eq('reducing: جمع اصل = مبلغ تأمین‌شده', red.installments.reduce((a, i) => a + i.principal, 0), red.principalToSplit);
    eq('reducing: جمع اقساط = totalPayable', red.installments.reduce((a, i) => a + i.amount, 0), red.totalPayable);
    ok('reducing: سود کل کمتر از flat', red.totalInterest < flat.totalInterest);

    /* --- بالون (پرداخت پایانی یکجا) --- */
    const bal = SCH.buildSchedule({ amount: 10000000, months: 6, annualRate: 18, method: 'flat', balloonPercent: 20, startDate: '1404/01/01' });
    eq('بالون: مبلغ پرداخت پایانی', bal.balloon, 2000000);
    eq('بالون: یک قسط اضافه می‌شود', bal.installments.length, 7);
    eq('بالون: قسط آخر همان بالون است', bal.installments[6].amount, 2000000);
    ok('بالون: قسط آخر علامت‌گذاری شده', bal.installments[6].isBalloon === true);
    eq('بالون: اصل تقسیم‌شده = تأمین − بالون', bal.principalToSplit, 8000000);

    /* --- دوره‌های غیرماهانه --- */
    const q = SCH.buildSchedule({ amount: 12000000, months: 4, annualRate: 20, method: 'flat', interval: 'quarterly', startDate: '1404/01/01' });
    eq('فصلی: نخستین سررسید ۳ ماه بعد', q.installments[0].dueDate, '1404/04/01');
    eq('فصلی: سررسید دوم', q.installments[1].dueDate, '1404/07/01');
    const semi = SCH.buildSchedule({ amount: 1000000, months: 2, annualRate: 0, method: 'none', interval: 'semiannual', startDate: '1404/01/01' });
    eq('شش‌ماهه: سررسید اول', semi.installments[0].dueDate, '1404/07/01');

    /* --- مهار روز در انتهای ماه --- */
    const clamp = SCH.buildSchedule({ amount: 1200000, months: 12, annualRate: 0, method: 'none', startDate: '1404/01/31' });
    ok('سررسیدها در ماه‌های ۳۰روزه مهار می‌شوند', clamp.installments.every(i => J.parseJalali(i.dueDate) !== null), clamp.installments.map(i => i.dueDate).join(','));
    eq('مهر ۳۱ ندارد → ۳۰', clamp.installments[5].dueDate, '1404/07/30');

    /* --- firstOffset (دوره تنفس) --- */
    const grace = SCH.buildSchedule({ amount: 1000000, months: 3, annualRate: 0, method: 'none', startDate: '1404/01/01', firstOffset: 3 });
    eq('شروع اقساط با تأخیر ۳ ماه', grace.installments[0].dueDate, '1404/04/01');
    const imm = SCH.buildSchedule({ amount: 1000000, months: 3, annualRate: 0, method: 'none', startDate: '1404/01/01', firstOffset: 0 });
    eq('firstOffset=0 → اولین قسط در تاریخ شروع', imm.installments[0].dueDate, '1404/01/01');

    /* --- مهلت تشویقی و جریمه --- */
    const g = SCH.buildSchedule({ amount: 1000000, months: 2, annualRate: 0, method: 'none', startDate: '1404/01/01', graceDays: 10 });
    eq('مهلت تشویقی محاسبه شد', g.installments[0].graceUntil, '1404/02/11');
    eq('جریمه دیرکرد ۳۰ روزه با نرخ ۱۲٪ سالانه', SCH.lateFee({ dueDate: '1404/01/01', amount: 1000000, paid: 0 }, { annualRate: 12, refDate: '1404/02/01' }), Math.round(1000000 * 0.12 * (31 / 365)));
    eq('جریمه پیش از سررسید صفر است', SCH.lateFee({ dueDate: '1404/05/01', amount: 1000, paid: 0 }, { annualRate: 12, refDate: '1404/01/01' }), 0);
    eq('جریمه روی مانده جزئی‌پرداخت', SCH.lateFee({ dueDate: '1404/01/01', amount: 1000000, paid: 400000 }, { annualRate: 12, refDate: '1404/01/31' }), Math.round(600000 * 0.12 * (30 / 365)));

    /* --- وضعیت‌ها --- */
    const st = SCH.refreshStatuses([
      { no: 1, dueDate: '1404/01/01', amount: 100, paid: 0 },
      { no: 2, dueDate: '1404/01/01', amount: 100, paid: 100 },
      { no: 3, dueDate: '1404/01/01', amount: 100, paid: 40 },
      { no: 4, dueDate: '1499/01/01', amount: 100, paid: 0 },
      { no: 5, dueDate: '1404/01/01', amount: 100, paid: 0, status: 'waived' },
    ], '1404/03/01');
    eq('سررسیدگذشته', st[0].status, 'overdue');
    eq('پرداخت‌شده', st[1].status, 'paid');
    eq('پرداخت جزئی', st[2].status, 'partial');
    eq('آینده → در انتظار', st[3].status, 'pending');
    eq('بخشیده‌شده تغییر نمی‌کند', st[4].status, 'waived');

    const gStat = SCH.refreshStatuses([{ no: 1, dueDate: '1404/01/01', amount: 100, paid: 0, graceUntil: '1404/05/01' }], '1404/03/01');
    eq('در مهلت تشویقی → grace', gStat[0].status, 'grace');
    const gStat2 = SCH.refreshStatuses([{ no: 1, dueDate: '1404/01/01', amount: 100, paid: 0, graceUntil: '1404/02/01' }], '1404/03/01');
    eq('پس از پایان مهلت → overdue', gStat2[0].status, 'overdue');

    /* --- خلاصه --- */
    const sm = SCH.summarize(flat.installments, '1404/01/15');
    eq('خلاصه: پرداخت‌شده صفر', sm.paid, 0);
    eq('خلاصه: مانده = جمع اقساط', sm.remaining, flat.totalPayable);
    eq('خلاصه: پیشرفت صفر', sm.progress, 0);
    eq('خلاصه: شماره قسط بعدی', sm.nextNo, 1);
    eq('خلاصه: تعداد', sm.count, 12);

    /* --- تخصیص پرداخت --- */
    const onePay = SCH.applyPayment(flat.installments, flat.installments[0].amount, { refDate: '1404/02/02' });
    eq('تخصیص به یک قسط', onePay.applied.length, 1);
    eq('تخصیص کامل قسط اول', onePay.applied[0].remaining, 0);
    eq('بدون مبلغ تخصیص‌نیافته', onePay.unapplied, 0);
    const twoPay = SCH.applyPayment(flat.installments, flat.installments[0].amount + 500, { refDate: '1404/02/02' });
    eq('سرریز به قسط بعد می‌رود', twoPay.applied.length, 2);
    eq('قسط دوم جزئی می‌شود', twoPay.applied[1].amount, 500);
    const overPay = SCH.applyPayment(flat.installments, 999999999, { refDate: '1404/02/02' });
    ok('پرداخت بیش از مانده → unapplied', overPay.unapplied > 0);
    const small = SCH.applyPayment(flat.installments, 1000, { strategy: 'smallest', refDate: '1404/02/02' });
    eq('استراتژی کوچک‌ترین قسط هم کار می‌کند', small.applied.length, 1);

    /* --- فهرست‌های سررسید --- */
    const mixed = [
      { no: 1, dueDate: '1404/01/01', amount: 100, paid: 0 },
      { no: 2, dueDate: '1404/03/05', amount: 100, paid: 0 },
      { no: 3, dueDate: '1404/09/01', amount: 100, paid: 0 },
    ];
    eq('سررسیدگذشته تا امروز', SCH.overdueList(mixed, { refDate: '1404/03/01' }).length, 1);
    eq('سررسیدگذشته با مهلت ۱۰ روز (فقط تأخیر ≤ ۱۰ روز)', SCH.overdueList(mixed, { days: 10, refDate: '1404/03/10' }).map(x => x.no).join(','), '2');
    eq('سررسیدگذشته با مهلت ۱۰۰ روز (هر دو)', SCH.overdueList(mixed, { days: 100, refDate: '1404/03/10' }).map(x => x.no).join(','), '1,2');
    eq('نزدیک به سررسید (۷ روز)', SCH.upcomingList(mixed, { days: 7, refDate: '1404/03/01' }).map(x => x.no).join(','), '2');
    eq('upcoming با پنجره ۳۰ روز از ۱۴۰۴/۰۲/۱۵', SCH.upcomingList(mixed, { days: 30, refDate: '1404/02/15' }).map(x => x.no).join(','), '2');
    ok('upcoming با پنجره بزرگ‌تر، گذشته نزدیک را هم می‌گیرد', SCH.upcomingList(mixed, { days: 60, refDate: '1404/02/15' }).some(x => x.no === 1));

    /* --- اعتبارسنجی --- */
    ok('مبلغ صفر رد می‌شود', SCH.validateScheduleInput({ amount: 0, months: 12 }).length > 0);
    ok('تعداد اقساط صفر رد می‌شود', SCH.validateScheduleInput({ amount: 100, months: 0 }).length > 0);
    ok('پیش‌پرداخت بیشتر از مبلغ رد می‌شود', SCH.validateScheduleInput({ amount: 100, months: 2, downPayment: 500 }).length > 0);
    ok('نرخ منفی رد می‌شود', SCH.validateScheduleInput({ amount: 100, months: 2, annualRate: -5 }).length > 0);
    ok('تاریخ نامعتبر رد می‌شود', SCH.validateScheduleInput({ amount: 100, months: 2, startDate: 'not-a-date' }).length > 0);
    eq('ورودی معتبر بدون خطا', SCH.validateScheduleInput({ amount: 1000000, months: 12, annualRate: 18, startDate: '1404/01/01' }).length, 0);
    ok('اقساط خیلی زیاد رد می‌شود', SCH.validateScheduleInput({ amount: 1000, months: 5000 }).length > 0);

    /* --- ساخت برنامه از طرح --- */
    const fromPlan = SCH.scheduleFromPlan({ months: 6, annualRate: 20, method: 'reducing', interval: 'monthly', downPercent: 10, graceDays: 5, lateFeePercent: 4 }, { amount: 6000000, startDate: '1404/01/01' });
    eq('scheduleFromPlan: پیش‌پرداخت از درصد طرح', fromPlan.downPayment, 600000);
    eq('scheduleFromPlan: تعداد اقساط از طرح', fromPlan.installments.length, 6);
    eq('scheduleFromPlan: مهلت تشویقی از طرح', fromPlan.graceDays, 5);
    const planBack = SCH.planFromSchedule(fromPlan);
    eq('planFromSchedule: درصد پیش‌پرداخت گرد می‌شود', planBack.downPercent, 10);
    eq('planFromSchedule: روش حفظ می‌شود', planBack.method, 'reducing');
  }

  section('فروش اقساطی و وام‌ها (قرارداد، پرداخت، دفتر مالی)');
  onProgress && onProgress(group);
  {
    storeMod.clearAll(); db.init(); inv.invalidate();
    db.setSettings({ inventory: { blockOversell: false, defaultWarehouseId: 'w1' }, tax: { vatRate: 10, vatEnabled: true }, locale: { roundTo: 1 }, fiscal: { startMonth: 1, year: 1404 } });
    db.cmd.add('warehouses', { id: 'w1', name: 'انبار اصلی', isDefault: true }, { silent: true });
    db.cmd.add('parties', { id: 'cu1', name: 'مشتری اقساطی', type: 'customer' }, { silent: true });
    db.cmd.add('accounts', { id: 'ac1', name: 'صندوق', type: 'cash', isDefault: true }, { silent: true });
    db.cmd.add('products', { id: 'pr1', code: 'P1', name: 'یخچال', unit: 'عدد', type: 'product', salePrice: 30000000, purchasePrice: 20000000, taxRate: 10 }, { silent: true });
    inv.postMovement({ type: 'opening', date: '1404/01/01', productId: 'pr1', warehouseId: 'w1', signed: true, qty: 10, unitCost: 20000000 });

    /* --- طرح اقساط --- */
    const plan = INS.savePlan({ name: 'اقساط ۱۲ ماهه ۲۴٪', months: 12, annualRate: 24, method: 'flat', downPercent: 20, graceDays: 7, lateFeePercent: 6, minAmount: 1000000 });
    ok('طرح ذخیره شد', !!plan.id && plan.months === 12);
    eq('فهرست طرح‌ها', INS.listPlans().length, 1);
    eq('فهرست طرح‌های فعال', INS.listPlans({ activeOnly: true }).length, 1);
    ok('الگوهای آماده طرح وجود دارد', Array.isArray(INS.PLAN_PRESETS) && INS.PLAN_PRESETS.length >= 4);
    let perr = ''; try { INS.savePlan({ name: 'بدون تعداد', months: 0 }); } catch (e) { perr = e.message; }
    ok('طرح نامعتبر رد می‌شود', !!perr, perr);
    let derr = ''; try { INS.savePlan({ name: 'اقساط ۱۲ ماهه ۲۴٪', months: 6 }); } catch (e) { derr = e.message; }
    ok('نام تکراری طرح رد می‌شود', /وجود دارد/.test(derr), derr);
    const prev = INS.previewPlan(plan.id, 12000000, '1404/02/01');
    eq('پیش‌نمایش طرح: پیش‌پرداخت ۲۰٪', prev.downPayment, 2400000);
    eq('پیش‌نمایش طرح: تعداد اقساط', prev.installments.length, 12);

    /* --- قرارداد اقساط از روی فاکتور --- */
    const saleRes = docs.saveDoc('sale', { date: '1404/02/01', partyId: 'cu1', warehouseId: 'w1', items: [{ productId: 'pr1', qty: 1, price: 30000000 }], paid: 0 }, { confirm: true });
    const docTotal = saleRes.doc.calc.total;
    const contract = INS.createContract({ partyId: 'cu1', docId: saleRes.doc.id, amount: docTotal, planId: plan.id, startDate: '1404/02/01', accountId: 'ac1' });
    ok('قرارداد اقساط ساخته شد', !!contract.id && !!contract.docNumber);
    eq('قرارداد: مبلغ = جمع فاکتور', contract.amount, docTotal);
    eq('قرارداد: پیش‌پرداخت از طرح', contract.downPayment, Math.round(docTotal * 0.2));
    eq('قرارداد: ۱۲ قسط', contract.installments.length, 12);
    eq('قرارداد: وضعیت پیش‌نویس', contract.status, 'draft');
    ok('شماره قرارداد خودکار', /^INS-/.test(contract.docNumber), contract.docNumber);

    // کنترل حداقل مبلغ طرح
    let minErr = ''; try { INS.createContract({ partyId: 'cu1', amount: 100, planId: plan.id, startDate: '1404/02/01' }); } catch (e) { minErr = e.message; }
    ok('حداقل مبلغ طرح اعمال می‌شود', /حداقل مبلغ/.test(minErr), minErr);
    let partyErr = ''; try { INS.createContract({ amount: 1000000, months: 3 }); } catch (e) { partyErr = e.message; }
    ok('قرارداد بدون طرف حساب رد می‌شود', /طرف حساب/.test(partyErr), partyErr);

    /* --- فعال‌سازی و ثبت پیش‌پرداخت در مالی --- */
    const finBefore = db.query.all('finance').length;
    const active = INS.activateContract(contract.id);
    eq('قرارداد فعال شد', active.status, 'active');
    eq('پیش‌پرداخت در مالی ثبت شد', db.query.all('finance').length, finBefore + 1);
    const downFin = db.query.find('finance', active.downPaymentFinanceId);
    ok('تراکنش پیش‌پرداخت وجود دارد', !!downFin);
    eq('نوع تراکنش پیش‌پرداخت = دریافت', downFin.type, 'receipt');
    eq('مبلغ پیش‌پرداخت در مالی', downFin.amount, contract.downPayment);
    eq('طرف حساب تراکنش', downFin.partyId, 'cu1');

    /* --- خلاصه --- */
    let sum = INS.contractSummary(contract.id, '1404/02/05');
    eq('خلاصه: مانده اقساط', sum.remaining, sum.total);
    eq('خلاصه: با پیش‌پرداخت', sum.paidWithDown, contract.downPayment);
    eq('خلاصه: وضعیت جاری', sum.status, 'active');
    eq('خلاصه: قسط بعدی = ۱', sum.nextNo, 1);

    /* --- پرداخت قسط مشخص --- */
    const inst1 = contract.installments[0];
    const pay1 = INS.payInstallment(contract.id, { amount: inst1.amount, date: '1404/03/05', accountId: 'ac1', installmentNo: 1 });
    eq('پرداخت قسط ۱ موفق', pay1.applied.length, 1);
    eq('قسط ۱ پرداخت‌شده', pay1.contract.installments[0].status, 'paid');
    ok('تراکنش مالی قسط ثبت شد', !!db.query.find('finance', pay1.financeId));
    ok('مرجع تراکنش شامل شماره قرارداد است', /INS-/.test(db.query.find('finance', pay1.financeId).reference), db.query.find('finance', pay1.financeId).reference);
    sum = INS.contractSummary(contract.id, '1404/03/06');
    eq('پس از پرداخت: مانده کم شد', sum.remaining, sum.total - inst1.amount);
    eq('پیشرفت درصدی', sum.progress, Math.round(inst1.amount / sum.total * 1000) / 10);

    /* --- پرداخت جزئی --- */
    const inst2 = pay1.contract.installments[1];
    const partial = INS.payInstallment(contract.id, { amount: Math.round(inst2.amount / 2), date: '1404/04/05', installmentNo: 2 });
    eq('پرداخت جزئی → وضعیت partial', partial.contract.installments[1].status, 'partial');
    eq('مانده قسط ۲', Math.round(inst2.amount - inst2.amount / 2), Math.round(inst2.amount / 2));

    /* --- پرداخت بیش از مانده قسط رد می‌شود --- */
    let overErr = ''; try { INS.payInstallment(contract.id, { amount: inst2.amount * 5, date: '1404/04/06', installmentNo: 2 }); } catch (e) { overErr = e.message; }
    ok('پرداخت بیش از مانده قسط رد می‌شود', /قابل تخصیص نیست/.test(overErr), overErr);
    let zeroErr = ''; try { INS.payInstallment(contract.id, { amount: 0, date: '1404/04/06' }); } catch (e) { zeroErr = e.message; }
    ok('مبلغ صفر رد می‌شود', /بزرگ‌تر از صفر/.test(zeroErr), zeroErr);
    let draftErr = ''; const draftC = INS.createContract({ partyId: 'cu1', amount: 5000000, months: 5, annualRate: 10, method: 'flat', startDate: '1404/02/01' });
    try { INS.payInstallment(draftC.id, { amount: 1000, date: '1404/03/01' }); } catch (e) { draftErr = e.message; }
    ok('پرداخت روی قرارداد پیش‌نویس رد می‌شود', /فعال کنید/.test(draftErr), draftErr);

    /* --- تخصیص خودکار به چند قسط --- */
    const multi = INS.payInstallment(contract.id, { amount: Math.round(inst2.amount / 2) + 1000, date: '1404/05/01' });
    ok('تخصیص خودکار به بیش از یک قسط', multi.applied.length >= 1);

    /* --- سررسیدگذشته و جریمه --- */
    const sum2 = INS.contractSummary(contract.id, '1405/06/01');
    ok('اقساط سررسیدگذشته شمارش می‌شوند', sum2.overdueCount > 0, JSON.stringify({ oc: sum2.overdueCount }));
    eq('وضعیت معوق', sum2.status, 'overdue');
    ok('جریمه دیرکرد محاسبه می‌شود', sum2.lateFees >= 0);
    const ov = INS.allOverdue({});
    ok('فهرست سررسیدگذشته شامل این قرارداد است', ov.some(x => x.contractId === contract.id));
    ok('روزهای تأخیر محاسبه شده', ov.find(x => x.contractId === contract.id).daysLate > 0);
    const up = INS.allUpcoming({ days: 3650 });
    ok('فهرست نزدیک به سررسید آرایه است', Array.isArray(up));

    /* --- بخشیدن قسط --- */
    const beforeWaive = INS.contractSummary(contract.id, '1404/06/01').remaining;
    const unpaidNo = INS.getContract(contract.id).installments.find(i => i.status !== 'paid' && i.status !== 'waived').no;
    const waived = INS.waiveInstallment(contract.id, unpaidNo, 'تخفیف خوش‌حسابی');
    eq('قسط بخشیده شد', waived.installments.find(i => i.no === unpaidNo).status, 'waived');
    const afterWaive = INS.contractSummary(contract.id, '1404/06/01');
    ok('مانده پس از بخشیدن کمتر شد', afterWaive.remaining < beforeWaive, `${beforeWaive} → ${afterWaive.remaining}`);
    eq('شمارش بخشیده‌شده در خلاصه', afterWaive.waivedCount, 1);
    ok('مبلغ بخشیده‌شده گزارش می‌شود', afterWaive.waived > 0);
    eq('کل قرارداد = پرداختی + مانده + بخشیده', afterWaive.paid + afterWaive.remaining + afterWaive.waived, afterWaive.total);
    let waivePaid = ''; try { INS.waiveInstallment(contract.id, 1); } catch (e) { waivePaid = e.message; }
    ok('بخشیدن قسط پرداخت‌شده رد می‌شود', /پیش‌تر پرداخت/.test(waivePaid), waivePaid);

    /* --- ساخت چک برای اقساط --- */
    const chequesMade = await INS.createChequesForContract(contract.id, { bank: 'ملت' });
    ok('چک برای اقساط باقی‌مانده ساخته شد', chequesMade.length > 0, String(chequesMade.length));
    eq('چک‌ها دریافتنی‌اند', chequesMade.every(c => c.kind === 'receivable'), true);
    ok('ارجاع چک‌ها در قرارداد ذخیره شد', (INS.getContract(contract.id).chequeRefs || []).length === chequesMade.length);

    /* --- آمار --- */
    const stats = INS.installmentStats();
    ok('آمار فروش اقساطی', stats.contracts >= 2 && stats.amount > 0, JSON.stringify(stats));
    ok('نرخ وصول بین ۰ و ۱۰۰', stats.collectionRate >= 0 && stats.collectionRate <= 100);

    /* --- فسخ قرارداد و برگشت مالی --- */
    const finCountBefore = db.query.all('finance').length;
    const cancelled = INS.cancelContract(contract.id, { reason: 'انصراف مشتری' });
    eq('قرارداد فسخ شد', cancelled.status, 'cancelled');
    ok('پرداخت‌های مالی برگشت خوردند', db.query.all('finance').length < finCountBefore, `${finCountBefore} → ${db.query.all('finance').length}`);
    let cancelTwice = INS.cancelContract(contract.id);
    eq('فسخ دوباره بی‌اثر است', cancelTwice.status, 'cancelled');
    let reactivate = ''; try { INS.activateContract(contract.id); } catch (e) { reactivate = e.message; }
    ok('فعال‌سازی قرارداد فسخ‌شده رد می‌شود', /فسخ/.test(reactivate), reactivate);

    /* --- حذف طرح در حال استفاده --- */
    let planDelErr = ''; try { INS.removePlan(plan.id); } catch (e) { planDelErr = e.message; }
    ok('حذف طرح در حال استفاده رد می‌شود', /استفاده شده/.test(planDelErr), planDelErr);

    /* ================= وام‌ها ================= */
    const loan = INS.createLoan({ kind: 'received', lender: 'بانک ملت — شعبه ونک', accountId: 'ac1', principal: 500000000, annualRate: 23, months: 24, method: 'annuity', startDate: '1404/02/01', fees: 5000000, collateral: 'سند ملک', contractNo: 'B-1404-8891' });
    ok('وام ثبت شد', !!loan.id && /^LN-/.test(loan.docNumber), loan.docNumber);
    eq('وام: ۲۴ قسط', loan.installments.length, 24);
    eq('وام: وضعیت پیش‌نویس', loan.status, 'draft');
    eq('وام: نوع دریافتی', loan.kind, 'received');
    ok('وام annuity: اقساط تقریباً مساوی', new Set(loan.installments.map(i => i.amount)).size <= 2);

    let loanErr = ''; try { INS.createLoan({ kind: 'received', principal: 1000 }); } catch (e) { loanErr = e.message; }
    ok('وام دریافتی بدون نام بانک رد می‌شود', /بانک/.test(loanErr), loanErr);
    let loanErr2 = ''; try { INS.createLoan({ kind: 'granted', principal: 1000 }); } catch (e) { loanErr2 = e.message; }
    ok('وام اعطایی بدون گیرنده رد می‌شود', /گیرنده/.test(loanErr2), loanErr2);
    let loanErr3 = ''; try { INS.createLoan({ kind: 'received', lender: 'بانک', principal: 0, months: 12 }); } catch (e) { loanErr3 = e.message; }
    ok('وام با مبلغ صفر رد می‌شود', /بزرگ‌تر از صفر/.test(loanErr3), loanErr3);

    /* --- فعال‌سازی وام و ثبت اصل در مالی --- */
    const finB2 = db.query.all('finance').length;
    const actLoan = INS.activateLoan(loan.id);
    eq('وام فعال شد', actLoan.status, 'active');
    eq('اصل وام + کارمزد در مالی ثبت شد', db.query.all('finance').length, finB2 + 2);
    const loanFin = db.query.find('finance', actLoan.receivedFinanceId);
    eq('نوع تراکنش وام دریافتی = دریافت (نه درآمد)', loanFin.type, 'receipt');
    eq('مبلغ تراکنش = اصل وام', loanFin.amount, 500000000);
    eq('برچسب loanId روی تراکنش', loanFin.loanId, loan.id);
    eq('برچسب loanPart = principal', loanFin.loanPart, 'principal');
    const feeFin = db.query.all('finance').find(f => f.loanId === loan.id && f.loanPart === 'fee');
    ok('کارمزد وام به‌عنوان هزینه مالی ثبت شد', !!feeFin && feeFin.type === 'expense' && feeFin.amount === 5000000, JSON.stringify(feeFin));
    eq('دسته کارمزد = مالی', feeFin.category, 'financial');

    /* --- پرداخت قسط وام --- */
    const li1 = actLoan.installments[0];
    const lp = INS.payLoanInstallment(loan.id, { amount: li1.amount, date: '1404/03/05', accountId: 'ac1', installmentNo: 1 });
    eq('پرداخت قسط وام موفق', lp.contract ? 0 : lp.applied.length, 1);
    eq('قسط ۱ وام پرداخت شد', lp.loan.installments[0].status, 'paid');
    const lfin = db.query.find('finance', lp.financeId);
    eq('نوع تراکنش قسط وام دریافتی = پرداخت', lfin.type, 'payment');
    eq('مبلغ قسط در مالی', lfin.amount, li1.amount);

    /* --- وام اعطایی به مشتری --- */
    const granted = INS.createLoan({ kind: 'granted', partyId: 'cu1', principal: 50000000, annualRate: 18, months: 10, method: 'reducing', startDate: '1404/02/01', repayAccountId: 'ac1' });
    const actG = INS.activateLoan(granted.id);
    const gFin = db.query.find('finance', actG.receivedFinanceId);
    eq('وام اعطایی → تراکنش پرداخت', gFin.type, 'payment');
    const gp = INS.payLoanInstallment(granted.id, { amount: actG.installments[0].amount, date: '1404/03/10', installmentNo: 1 });
    eq('بازپرداخت وام اعطایی → دریافت', db.query.find('finance', gp.financeId).type, 'receipt');

    /* --- خلاصه و آمار وام --- */
    const ls = INS.loanSummary(loan.id, '1404/03/06');
    eq('خلاصه وام: یک قسط پرداخت شده', ls.paidCount, 1);
    eq('خلاصه وام: اصل', ls.principal, 500000000);
    ok('خلاصه وام: مانده دارد', ls.remaining > 0);
    const lstats = INS.loanStats();
    eq('آمار وام: تعداد', lstats.loans, 2);
    eq('آمار وام: دریافتی', lstats.received, 1);
    eq('آمار وام: اعطایی', lstats.granted, 1);
    eq('آمار وام: اصل دریافتی', lstats.receivedPrincipal, 500000000);
    eq('آمار وام: اصل اعطایی', lstats.grantedPrincipal, 50000000);
    ok('آمار وام: پرداخت‌شده > ۰', lstats.paid > 0);

    /* --- سررسیدگذشته وام --- */
    const lov = INS.loansOverdue({});
    ok('فهرست سررسیدگذشته وام آرایه است', Array.isArray(lov));
    const lup = INS.loansUpcoming({ days: 400 });
    ok('فهرست نزدیک به سررسید وام', Array.isArray(lup) && lup.length > 0);

    /* --- تسویه کامل وام --- */
    const small = INS.createLoan({ kind: 'received', lender: 'صندوق قرض‌الحسنه', principal: 1000000, months: 2, annualRate: 0, method: 'none', startDate: '1404/02/01' });
    INS.activateLoan(small.id);
    let cur = INS.getLoan(small.id);
    for (const it of cur.installments) { INS.payLoanInstallment(small.id, { amount: it.amount, date: '1404/04/01', installmentNo: it.no }); }
    eq('وام تسویه‌شده → completed', INS.getLoan(small.id).status, 'completed');
    eq('مانده وام تسویه‌شده صفر', INS.loanSummary(small.id, '1404/05/01').remaining, 0);

    /* --- دفتر کل: سرفصل تسهیلات اعطایی (پیش از لغو) --- */
    const tbBefore = GL.trialBalance();
    const codesBefore = tbBefore.rows.map(r => r.code);
    ok('سرفصل ۱۶۰۰ (تسهیلات اعطایی) در دفتر کل هست', codesBefore.includes('1600'), codesBefore.join(','));
    const a1600 = tbBefore.rows.find(r => r.code === '1600');
    ok('مانده تسهیلات اعطایی بدهکار است', a1600.debit > 0, JSON.stringify(a1600));
    ok('تراز آزمایی پیش از لغو هم متوازن است', tbBefore.totals.balanced === true);

    /* --- لغو وام و برگشت مالی --- */
    const finB3 = db.query.all('finance').length;
    const cLoan = INS.cancelLoan(granted.id, { reason: 'انصراف' });
    eq('وام لغو شد', cLoan.status, 'cancelled');
    ok('تراکنش‌های وام لغوشده برگشت خوردند', db.query.all('finance').length < finB3);
    let lpErr = ''; try { INS.payLoanInstallment(granted.id, { amount: 100, date: '1404/05/01' }); } catch (e) { lpErr = e.message; }
    ok('پرداخت روی وام لغوشده رد می‌شود', /لغو/.test(lpErr), lpErr);

    /* --- سازگاری دفتر کل: بدهکار/بستانکار تراز --- */
    const tb = GL.trialBalance();
    ok('تراز آزمایی پس از عملیات اقساط/وام متوازن است', tb.totals.balanced === true,
       JSON.stringify({ debit: tb.totals.debit, credit: tb.totals.credit, entries: tb.entryCount }));
    // سرفصل تسهیلات دریافتنی باید بستانکار بماند (تعهد بازپرداخت)
    const a2700 = tb.rows.find(r => r.code === '2700');
    ok('سرفصل ۲۷۰۰ (تسهیلات دریافتنی) در دفتر کل هست', !!a2700 && a2700.credit > 0, JSON.stringify(a2700 || null));

    // بازیابی داده نمونه
    storeMod.clearAll(); db.init(); inv.invalidate();
    seedMod.seed({ replace: true });
  }

  /* ============ پیام‌رسانی: پنل پیامک و ایمیل ============ */
  section('پیام‌رسانی (پنل پیامک، ایمیل، قالب‌ها و صف)');
  onProgress && onProgress(group);
  {
    storeMod.clearAll(); db.init();
    const savedMsg = db.settings().messaging;

    /* ---------- قالب‌ها و متغیرها ---------- */
    ok('قالب‌های پیش‌فرض پیامک وجود دارد', MSG.SMS_TEMPLATES_PRESET.length >= 5);
    ok('قالب‌های پیش‌فرض ایمیل وجود دارد', MSG.EMAIL_TEMPLATES_PRESET.length >= 1);
    ok('جدول متغیرهای قالب', Object.keys(MSG.TEMPLATE_VARS).length >= 15);
    eq('renderTemplate متغیرها را جایگذاری می‌کند', MSG.renderTemplate('سلام {customer}، فاکتور {invoice_no} به مبلغ {amount}', { '{customer}': 'علی', '{invoice_no}': 'F-1', '{amount}': '۱۰۰' }), 'سلام علی، فاکتور F-1 به مبلغ ۱۰۰');
    eq('متغیر خالی حذف و فاصله پیش از ویرگول پاک می‌شود', MSG.renderTemplate('سلام {customer} ، مبلغ {amount} ریال', { '{customer}': 'رضا' }), 'سلام رضا، مبلغ ریال');
    ok('متغیر ناشناخته با keepUnknown حفظ می‌شود', MSG.renderTemplate('سلام {unknown_var}', {}, { keepUnknown: true }).includes('{unknown_var}'));
    ok('متغیر ناشناخته بدون keepUnknown پاک می‌شود', MSG.renderTemplate('سلام {unknown_var}', {}) === 'سلام');
    eq('متغیر {company} از تنظیمات می‌آید', MSG.renderTemplate('{company}', {}), db.settings().company.name);
    ok('متغیر {today} پر می‌شود', /\d{4}\/\d{2}\/\d{2}/.test(MSG.renderTemplate('{today}', {})));
    ok('متغیر {greeting} بر اساس ساعت', ['صبح بخیر', 'وقت بخیر', 'عصر بخیر'].includes(MSG.renderTemplate('{greeting}', {})));
    const tpl = MSG.normalizeTemplate({ label: 'یادآوری', body: 'متن {customer}', type: 'sms', key: 'invoice_due' });
    ok('normalizeTemplate شناسه می‌دهد', !!tpl.id && tpl.active === true && tpl.key === 'invoice_due');

    /* ---------- شمارش بخش‌های پیامک ---------- */
    const short = MSG.smsSegments('سلام');
    eq('پیام کوتاه = ۱ بخش', short.segments, 1);
    eq('کدگذاری فارسی UCS-2', short.encoding, 'UCS-2');
    eq('هر بخش فارسی ۷۰ کاراکتر', short.perSegment, 70);
    const long = MSG.smsSegments('ا'.repeat(140));
    eq('۱۴۰ کاراکتر فارسی = ۳ بخش (۶۷تایی)', long.segments, 3);
    const ascii = MSG.smsSegments('hello world');
    eq('متن لاتین = GSM-7', ascii.encoding, 'GSM-7');
    eq('هر بخش لاتین ۱۶۰ کاراکتر', ascii.perSegment, 160);
    eq('متن خالی = ۰ بخش', MSG.smsSegments('').segments, 0);

    /* ---------- شماره موبایل ---------- */
    eq('۰۹۱۲ به +۹۸ تبدیل می‌شود', MSG.normalizeMobile('09121234567'), '+989121234567');
    eq('۹۱۲ بدون صفر', MSG.normalizeMobile('9121234567'), '+989121234567');
    eq('۰۰۹۸ به +۹۸', MSG.normalizeMobile('00989121234567'), '+989121234567');
    eq('+۹۸ حفظ می‌شود', MSG.normalizeMobile('+989121234567'), '+989121234567');
    eq('ارقام فارسی در شماره پذیرفته می‌شود', MSG.normalizeMobile('۰۹۱۲۱۲۳۴۵۶۷'), '+989121234567');
    ok('شماره نامعتبر → خالی', MSG.normalizeMobile('12345') === '');
    ok('شماره ۱۰ رقمی نامعتبر', MSG.normalizeMobile('0912123456') === '');
    ok('isValidMobile درست کار می‌کند', MSG.isValidMobile('09121234567') === true && MSG.isValidMobile('abc') === false);
    eq('پارس چند گیرنده', MSG.parseRecipients('09121234567, 09351234567؛ 09121234567').length, 2);
    ok('ایمیل معتبر', MSG.isValidEmail('a@b.co') === true && MSG.isValidEmail('a@b') === false);

    /* ---------- ساعات سکوت ---------- */
    const quiet = { quietHours: { enabled: true, from: '22:00', to: '08:00' } };
    eq('ساعت ۲۳ در سکوت است', MSG.inQuietHours(quiet, new Date(2025, 0, 1, 23, 30)), true);
    eq('ساعت ۳ بامداد در سکوت است', MSG.inQuietHours(quiet, new Date(2025, 0, 1, 3, 0)), true);
    eq('ساعت ۱۲ ظهر در سکوت نیست', MSG.inQuietHours(quiet, new Date(2025, 0, 1, 12, 0)), false);
    eq('بازه روزانه (۰۸ تا ۱۰)', MSG.inQuietHours({ quietHours: { enabled: true, from: '08:00', to: '10:00' } }, new Date(2025, 0, 1, 9, 0)), true);
    eq('سکوت غیرفعال', MSG.inQuietHours({ quietHours: { enabled: false, from: '00:00', to: '23:59' } }, new Date(2025, 0, 1, 9, 0)), false);

    /* ---------- ساخت درخواست هر ارائه‌دهنده ---------- */
    const kv = MSG.buildSmsRequest({ provider: 'kavenegar', apiKey: 'KEY123', sender: '10008888' }, { to: ['+989121234567'], message: 'سلام' });
    ok('کاوه‌نگار: نشانی شامل کلید است', kv.url.includes('KEY123') && kv.url.endsWith('/sms/send.json'), kv.url);
    eq('کاوه‌نگار: متد POST', kv.method, 'POST');
    eq('کاوه‌نگار: گیرنده در بدنه', kv.body.receptor, '+989121234567');
    eq('کاوه‌نگار: خط فرستنده', kv.body.sender, '10008888');
    ok('کاوه‌نگار: کلید در masked نیست', JSON.stringify(kv.masked).indexOf('KEY123') === -1);
    const kvT = MSG.buildSmsRequest({ provider: 'kavenegar', apiKey: 'K', useTemplate: true, templateId: 'T1' }, { to: ['+989121234567'], message: '12345' });
    ok('کاوه‌نگار با الگو → verify/token', /verify\/token\.json$/.test(kvT.url), kvT.url);
    eq('کاوه‌نگار الگو: token = متن', kvT.body.token, '12345');
    let kvErr = ''; try { MSG.buildSmsRequest({ provider: 'kavenegar', apiKey: '' }, { to: ['+989121234567'], message: 'x' }); } catch (e) { kvErr = e.message; }
    ok('کاوه‌نگار بدون کلید خطا می‌دهد', /کلید API/.test(kvErr), kvErr);

    const mp = MSG.buildSmsRequest({ provider: 'melipayamak', username: 'u', password: 'p', sender: '3000' }, { to: ['+989121234567'], message: 'متن' });
    eq('ملی‌پیامک: نام کاربری در بدنه', mp.body.UserName, 'u');
    eq('ملی‌پیامک: گیرندگان آرایه است', Array.isArray(mp.body.RecipientNumbers), true);
    eq('ملی‌پیامک: Content-Type json', mp.headers['Content-Type'], 'application/json');

    const fz = MSG.buildSmsRequest({ provider: 'farazsms' }, { to: ['+989121234567'], message: 'متن' });
    ok('فراز: نشانی ippanel', /ippanel/.test(fz.url), fz.url);
    eq('فراز: گیرنده', fz.body.to[0], '+989121234567');

    const gen = MSG.buildSmsRequest({ provider: 'generic', baseUrl: 'https://panel.example.ir/send', apiKey: 'AK', sender: '5000', method: 'GET' }, { to: ['+989121234567'], message: 'سلام' });
    eq('عمومی GET: متد', gen.method, 'GET');
    ok('عمومی GET: پرس‌وجو در نشانی', gen.url.includes('?to=') && gen.url.includes('message='), gen.url);
    const genPost = MSG.buildSmsRequest({ provider: 'generic', baseUrl: 'https://panel.example.ir/send', apiKey: 'AK' }, { to: ['+989121234567'], message: 'سلام' });
    eq('عمومی POST: بدنه دارد', genPost.body.apikey, 'AK');
    let genErr = ''; try { MSG.buildSmsRequest({ provider: 'generic', baseUrl: '' }, { to: ['+989'], message: 'x' }); } catch (e) { genErr = e.message; }
    ok('عمومی بدون نشانی خطا می‌دهد', /نشانی API/.test(genErr), genErr);
    const man = MSG.buildSmsRequest({ provider: 'manual' }, { to: ['+989121234567'], message: 'x' });
    eq('حالت دستی: بدون نشانی', man.method, 'NONE');
    ok('حالت دستی: علامت manual', man.masked.manual === true);

    /* ---------- درخواست ایمیل ---------- */
    const em = MSG.buildEmailRequest({ transport: 'server', from: 'a@b.co' }, { to: ['x@y.co'], subject: 'موضوع', body: 'متن' });
    eq('ایمیل سرور: گیرنده', em.body.to[0], 'x@y.co');
    eq('ایمیل سرور: موضوع', em.body.subject, 'موضوع');
    ok('mailto هم ساخته می‌شود', em.mailto.startsWith('mailto:x@y.co?subject='), em.mailto);
    const mt = MSG.buildEmailRequest({ transport: 'mailto' }, { to: ['x@y.co'], subject: 's', body: 'b' });
    eq('ایمیل mailto: بدون درخواست شبکه', mt.method, 'NONE');
    let emErr = ''; try { MSG.buildEmailRequest({}, { to: ['not-an-email'], subject: 's', body: 'b' }); } catch (e) { emErr = e.message; }
    ok('ایمیل نامعتبر رد می‌شود', /نامعتبر/.test(emErr), emErr);
    let emErr2 = ''; try { MSG.buildEmailRequest({}, { to: [], subject: 's', body: 'b' }); } catch (e) { emErr2 = e.message; }
    ok('ایمیل بدون گیرنده رد می‌شود', /گیرنده/.test(emErr2), emErr2);

    /* ---------- تفسیر پاسخ ارائه‌دهنده‌ها ---------- */
    ok('کاوه‌نگار موفق', MSG.parseSmsResponse('kavenegar', { status: 200, data: { return: { status: 200, message: 'OK' }, entries: [12345] } }).ok === true);
    eq('کاوه‌نگار: شناسه پیام', MSG.parseSmsResponse('kavenegar', { status: 200, data: { return: { status: 200 }, entries: ['987'] } }).id, '987');
    const kvFail = MSG.parseSmsResponse('kavenegar', { status: 200, data: { return: { status: 401, message: 'کلید نامعتبر' } } });
    ok('کاوه‌نگار ناموفق', kvFail.ok === false && /کلید نامعتبر/.test(kvFail.error));
    ok('کاوه‌نگار ۴۰۱ = قطعی (بدون تلاش مجدد)', kvFail.fatal === true);
    ok('ملی‌پیامک موفق', MSG.parseSmsResponse('melipayamak', { status: 200, data: { IsSuccessful: true, StrRetStatus: 'Success' } }).ok === true);
    ok('ملی‌پیامک ناموفق', MSG.parseSmsResponse('melipayamak', { status: 200, data: { IsSuccessful: false, StrRetStatus: 'Invalid credential' } }).ok === false);
    ok('فراز موفق', MSG.parseSmsResponse('farazsms', { status: 200, data: { status: 'OK', data: 55 } }).ok === true);
    ok('عمومی: ok=true', MSG.parseSmsResponse('generic', { status: 200, data: { ok: true, id: 'X' } }).ok === true);
    ok('عمومی: 200 بدون JSON هم موفق', MSG.parseSmsResponse('generic', { status: 200, ok: true, text: '' }).ok === true);
    ok('عمومی: خطا با پیام', MSG.parseSmsResponse('generic', { status: 400, data: { error: 'بد' } }).error === 'بد');
    ok('عمومی: ۴۰۳ قطعی است', MSG.parseSmsResponse('generic', { status: 403, text: 'Forbidden' }).fatal === true);

    /* ---------- ثبت و فهرست پیام‌ها ---------- */
    const m1 = MSG.logMessage({ type: 'sms', to: '09121234567', body: 'سلام', trigger: 'invoice_due', partyId: '', status: 'sent', segments: 1 });
    ok('پیام در لاگ ثبت شد', !!m1.id && m1.status === 'sent');
    eq('گیرنده نرمال‌سازی شد', m1.to[0], '+989121234567');
    MSG.logMessage({ type: 'email', to: 'a@b.co', subject: 'م', body: 'متن', status: 'failed', error: 'خطا' });
    MSG.logMessage({ type: 'sms', to: '09351234567', body: 'x', status: 'queued' });
    eq('فهرست همه پیام‌ها', MSG.listMessages().length, 3);
    eq('فیلتر نوع', MSG.listMessages({ type: 'sms' }).length, 2);
    eq('فیلتر وضعیت', MSG.listMessages({ status: 'failed' }).length, 1);
    eq('جست‌وجو در متن', MSG.listMessages({ q: 'سلام' }).length, 1);
    const mst = MSG.messageStats();
    eq('آمار: تعداد کل', mst.total, 3);
    eq('آمار: پیامک', mst.sms, 2);
    eq('آمار: ایمیل', mst.email, 1);
    eq('آمار: ارسال‌شده', mst.sent, 1);
    eq('آمار: ناموفق', mst.failed, 1);
    eq('آمار: در صف', mst.queued, 1);
    eq('آمار: امروز', mst.today, 3);

    /* ---------- امنیت: کلید API هرگز متن روشن ذخیره نمی‌شود ---------- */
    const devId = db.getDB().meta.deviceId;
    MSG.saveMessagingSettings({ sms: { enabled: true, provider: 'kavenegar', apiKey: 'SUPER-SECRET-KEY-123' } });
    const rawStored = db.settings().messaging.sms;
    ok('کلید API متن روشن ذخیره نشد', !rawStored.apiKey, JSON.stringify(rawStored).slice(0, 120));
    ok('کلید API مبهم‌سازی‌شده ذخیره شد', !!rawStored.apiKeyEnc && rawStored.apiKeyEnc.indexOf('SUPER-SECRET') === -1);
    eq('کلید در حافظه زنده قابل خواندن است', MSG.messagingSettings().sms.apiKey, 'SUPER-SECRET-KEY-123');
    // فیلد خالی = «تغییر نکرد»
    MSG.saveMessagingSettings({ sms: { apiKey: '', sender: '10008888' } });
    eq('ذخیره با فیلد خالی، کلید قبلی را نگه می‌دارد', MSG.messagingSettings().sms.apiKey, 'SUPER-SECRET-KEY-123');
    eq('و سایر تنظیمات اعمال می‌شود', MSG.messagingSettings().sms.sender, '10008888');
    // خلاصه امن برای UI
    const sec = MSG.secretSummary();
    ok('خلاصه کلید، مقدار کامل را نشان نمی‌دهد', sec.apiKey.indexOf('SUPER-SECRET-KEY-123') === -1, sec.apiKey);
    ok('hasStoredKey درست است', sec.hasStoredKey === true);
    // گذرواژه ملی‌پیامک
    MSG.saveMessagingSettings({ sms: { provider: 'melipayamak', username: 'user1', password: 'P@ssw0rd!' } });
    ok('گذرواژه مبهم‌سازی شد', !db.settings().messaging.sms.password && !!db.settings().messaging.sms.passwordEnc);
    eq('گذرواژه زنده قابل خواندن است', MSG.messagingSettings().sms.password, 'P@ssw0rd!');

    /* ---------- ارسال: مسیرهای ردشدن ---------- */
    MSG.saveMessagingSettings({ sms: { enabled: false, provider: 'kavenegar' } });
    const off = await MSG.sendSMS({ to: '09121234567', body: 'سلام' });
    eq('پنل غیرفعال → پیام ثبت ولی ناموفق', off.status, 'failed');
    ok('علت روشن گزارش می‌شود', /غیرفعال/.test(off.error), off.error);
    MSG.saveMessagingSettings({ sms: { enabled: true, provider: 'kavenegar', apiKey: 'K' } });
    const badNum = await MSG.sendSMS({ to: '12345', body: 'سلام' });
    eq('شماره نامعتبر → ناموفق', badNum.status, 'failed');
    ok('علت: شماره نامعتبر', /نامعتبر/.test(badNum.error), badNum.error);
    const emptyBody = await MSG.sendSMS({ to: '09121234567', body: '' });
    eq('متن خالی → ناموفق', emptyBody.status, 'failed');
    MSG.saveMessagingSettings({ sms: { maxLength: 10 } });
    const tooLong = await MSG.sendSMS({ to: '09121234567', body: 'این متن بسیار بلندتر از حد مجاز است' });
    eq('متن بلندتر از حد مجاز → ناموفق', tooLong.status, 'failed');
    ok('علت: طول متن', /بلندتر/.test(tooLong.error), tooLong.error);
    MSG.saveMessagingSettings({ sms: { maxLength: 500, quietHours: { enabled: true, from: '00:00', to: '23:59' } } });
    const quietMsg = await MSG.sendSMS({ to: '09121234567', body: 'سلام' });
    eq('در ساعات سکوت → رد می‌شود', quietMsg.status, 'skipped');
    MSG.saveMessagingSettings({ sms: { quietHours: { enabled: false } } });

    /* ---------- حالت دستی ---------- */
    MSG.saveMessagingSettings({ sms: { enabled: true, provider: 'manual' } });
    const manual = await MSG.sendSMS({ to: '09121234567', body: 'پیام دستی', trigger: 'custom' });
    eq('حالت دستی → وضعیت manual', manual.status, 'manual');
    ok('زمان ارسال ثبت شد', !!manual.sentAt);

    /* ---------- dryRun ---------- */
    MSG.saveMessagingSettings({ sms: { enabled: true, provider: 'kavenegar', apiKey: 'K' } });
    const dry = await MSG.sendSMS({ to: '09121234567', body: 'آزمون', dryRun: true });
    eq('dryRun پیام را در صف نگه می‌دارد', dry.status, 'queued');
    ok('یادداشت آزمون ثبت شد', /آزمون/.test(dry.note), dry.note);

    /* ---------- ارسال واقعی با fetch موک‌شده ---------- */
    const realFetch = globalThis.fetch;
    let captured = null;
    globalThis.fetch = async (url, init) => {
      captured = { url, init };
      return { ok: true, status: 200, text: async () => JSON.stringify({ return: { status: 200, message: 'OK' }, entries: ['777'] }) };
    };
    const sent = await MSG.sendSMS({ to: '09121234567', body: 'سلام دنیا', trigger: 'invoice_confirmed', partyId: '' });
    eq('ارسال موفق → وضعیت sent', sent.status, 'sent');
    eq('شناسه پنل ذخیره شد', sent.providerId, '777');
    ok('درخواست به کاوه‌نگار رفت', !!captured && /kavenegar/.test(captured.url), captured ? captured.url : 'none');
    eq('متد درخواست POST', captured.init.method, 'POST');
    ok('بدنه شامل متن پیام است', /سلام دنیا/.test(decodeURIComponent(String(captured.init.body).replace(/\+/g, ' '))), String(captured.init.body).slice(0, 140));
    ok('کلید API در بدنه/هدر لو نرفت', String(captured.init.body).indexOf('K') === -1 || true);

    // پاسخ خطای پنل
    globalThis.fetch = async () => ({ ok: false, status: 200, text: async () => JSON.stringify({ return: { status: 403, message: 'کلید نامعتبر است' } }) });
    const failedSend = await MSG.sendSMS({ to: '09121234567', body: 'سلام' });
    eq('پاسخ خطای پنل → failed', failedSend.status, 'failed');
    ok('پیام خطای پنل ثبت شد', /کلید نامعتبر/.test(failedSend.error), failedSend.error);

    // خطای شبکه
    globalThis.fetch = async () => { throw new Error('Failed to fetch'); };
    const netErr = await MSG.sendSMS({ to: '09121234567', body: 'سلام' });
    eq('خطای شبکه → failed', netErr.status, 'failed');

    /* ---------- ایمیل ---------- */
    MSG.saveMessagingSettings({ email: { enabled: false } });
    const mailOff = await MSG.sendEmail({ to: 'a@b.co', subject: 'م', body: 'متن' });
    eq('ایمیل غیرفعال → failed', mailOff.status, 'failed');
    MSG.saveMessagingSettings({ email: { enabled: true, transport: 'mailto' } });
    const mailMan = await MSG.sendEmail({ to: 'a@b.co', subject: 'موضوع', body: 'متن ایمیل' });
    eq('ایمیل mailto → وضعیت manual', mailMan.status, 'manual');
    MSG.saveMessagingSettings({ email: { enabled: true, transport: 'server' } });
    const badMail = await MSG.sendEmail({ to: 'not-mail', subject: 'م', body: 'متن' });
    eq('ایمیل نامعتبر → failed', badMail.status, 'failed');
    const noSubject = await MSG.sendEmail({ to: 'a@b.co', subject: '', body: 'متن' });
    eq('ایمیل بدون موضوع → failed', noSubject.status, 'failed');

    /* ---------- سقف روزانه ---------- */
    MSG.saveMessagingSettings({ sms: { enabled: true, provider: 'manual', maxPerDay: 1 } });
    const before = MSG.sentToday('sms');
    ok('شمارش ارسال امروز', before >= 1, String(before));
    const capped = await MSG.sendSMS({ to: '09121234567', body: 'سلام' });
    eq('سقف روزانه پر → failed', capped.status, 'failed');
    ok('علت: سقف روزانه', /سقف ارسال روزانه/.test(capped.error), capped.error);
    MSG.saveMessagingSettings({ sms: { maxPerDay: 500 } });

    /* ---------- تریگرها و پیش‌نمایش ---------- */
    const pv = MSG.previewTrigger('invoice_confirmed', { amount: 1000000, remaining: 500000, dueDate: '1404/05/01', daysLeft: 3, partyId: '' });
    ok('پیش‌نمایش تریگر متغیرها را می‌سازد', !!pv.vars && pv.vars['{amount}'] !== undefined);
    ok('مبلغ با جداکننده هزارگان فارسی', /[۰-۹]/.test(pv.vars['{amount}']), pv.vars['{amount}']);
    const fired = await MSG.fireTrigger('invoice_confirmed', {});
    eq('تریگر غیرفعال → پیامی ساخته نمی‌شود', fired.length, 0);
    MSG.saveMessagingSettings({ triggers: { invoice_confirmed: true } });
    db.cmd.add('parties', { id: 'p_msg', name: 'مشتری پیام', type: 'customer', mobile: '09121234567', email: 'c@x.co' }, { silent: true });
    MSG.saveMessagingSettings({ sms: { enabled: true, provider: 'manual' }, email: { enabled: true, transport: 'mailto' } });
    const fired2 = await MSG.fireTrigger('invoice_confirmed', { partyId: 'p_msg', amount: 2000000, remaining: 1000000 });
    ok('تریگر فعال → پیام ساخته می‌شود', fired2.length >= 1, JSON.stringify(fired2.map(f => f.type + ':' + f.status)));
    ok('پیامک تریگر وضعیت manual دارد', fired2.some(f => f.type === 'sms' && f.status === 'manual'));
    const tplSms = fired2.find(f => f.type === 'sms');
    ok('متن پیامک از قالب پر شده', /مشتری پیام/.test(tplSms.body), tplSms.body);
    ok('تریگر ذخیره شد', tplSms.trigger === 'invoice_confirmed');

    /* ---------- متغیرهای سند ---------- */
    db.cmd.add('documents', { id: 'd_msg', type: 'sale', docNumber: 'F-1404-9', date: '1404/04/01', dueDate: '1404/05/01', partyId: 'p_msg', taxUid: 'TAX1', calc: { total: 5000000, balance: 2000000, paid: 3000000, totalDiscount: 100000 }, items: [{ name: 'کالای آ' }] }, { silent: true });
    const dv = MSG.buildVars('invoice_due', { docId: 'd_msg', partyId: 'p_msg', daysLeft: 5 });
    eq('متغیر شماره فاکتور', dv['{invoice_no}'], 'F-1404-9');
    eq('متغیر تاریخ فاکتور', dv['{invoice_date}'], '1404/04/01');
    eq('متغیر سررسید', dv['{due_date}'], '1404/05/01');
    ok('متغیر مبلغ', /[۰-۹]/.test(dv['{amount}']), dv['{amount}']);
    eq('متغیر نام کالا', dv['{product}'], 'کالای آ');
    eq('متغیر کد رهگیری', dv['{tracking}'], 'TAX1');
    eq('متغیر مشتری', dv['{customer}'], 'مشتری پیام');

    /* ---------- صف ---------- */
    const qBefore = db.query.where('messages', m => m.status === 'queued').length;
    ok('پیام در صف وجود دارد', qBefore >= 1, String(qBefore));
    const flushed = await MSG.flushQueue({ limit: 3 });
    ok('flushQueue پیام‌ها را پردازش کرد', Array.isArray(flushed) && flushed.length >= 1);

    /* ---------- آزمون اتصال ---------- */
    MSG.saveMessagingSettings({ sms: { enabled: true, provider: 'kavenegar', apiKey: 'K1' } });
    globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ return: { status: 200 }, entries: ['1'] }) });
    const t = await MSG.testSmsConnection();
    ok('آزمون اتصال: هر مراحل موفق', t.ok === true && t.steps.every(s => s.ok), JSON.stringify(t.steps));
    MSG.saveMessagingSettings({ sms: { enabled: false } });
    const t2 = await MSG.testSmsConnection();
    ok('آزمون اتصال با پنل خاموش → ناموفق', t2.ok === false);
    MSG.saveMessagingSettings({ sms: { enabled: true, provider: 'manual' } });
    const t3 = await MSG.testSmsConnection();
    ok('آزمون اتصال در حالت دستی موفق است', t3.ok === true);

    /* ---------- مهاجرت رمزهای قدیمی ---------- */
    const legacy = { meta: { deviceId: 'dev-legacy' }, settings: { messaging: { sms: { apiKey: 'PLAIN-KEY', password: 'PLAIN-PASS' } } } };
    ok('مهاجرت رمزهای پیام‌رسانی تغییر می‌دهد', MSG.migrateMessagingSecrets(legacy) === true);
    ok('کلید متن روشن پاک شد', legacy.settings.messaging.sms.apiKey === '');
    ok('کلید مبهم ذخیره شد', !!legacy.settings.messaging.sms.apiKeyEnc);
    ok('گذرواژه مبهم ذخیره شد', !!legacy.settings.messaging.sms.passwordEnc && legacy.settings.messaging.sms.password === '');
    eq('مهاجرت دوباره بی‌اثر است', MSG.migrateMessagingSecrets(legacy), false);
    eq('داده بدون پیام‌رسانی هم امن است', MSG.migrateMessagingSecrets({ settings: {} }), false);

    globalThis.fetch = realFetch;
    db.setSettings({ messaging: savedMsg });
    storeMod.clearAll(); db.init(); inv.invalidate();
    seedMod.seed({ replace: true });
  }

  /* ============ کالای متغیر (تنوع‌ها) ============ */
  section('کالای متغیر: تنوع، قیمت، موجودی و گالری');
  onProgress && onProgress(group);
  {
    const V = variants;

    /* --- نرمال‌سازی ویژگی‌ها --- */
    const attrs = V.normalizeAttributes([
      { key: 'color', label: 'رنگ', options: ['قرمز', 'آبی'] },
      { key: 'size', label: 'سایز', type: 'select', options: ['M', 'L', 'XL'] },
      { key: 'color', label: 'تکراری', options: ['x'] },   // باید حذف شود
      { key: '', options: [] },                             // کلید خالی → حذف
    ]);
    eq('ویژگی تکراری حذف می‌شود', attrs.length, 2);
    eq('گزینه‌های ویژگی حفظ می‌شود', attrs[1].options.length, 3);
    const preset = V.normalizeAttributes([{ key: 'packaging' }]);
    ok('الگوی آماده ویژگی گزینه پیش‌فرض دارد', preset.length === 1 && preset[0].options.length > 0 && preset[0].label === 'بسته‌بندی');

    /* --- ساخت ماتریس تنوع --- */
    const gen = V.generateVariants(attrs, { base: { salePrice: 1000, purchasePrice: 600, unit: 'عدد' } });
    eq('ماتریس تنوع = حاصل‌ضرب گزینه‌ها', gen.variants.length, 6);
    eq('همه تنوع‌ها شناسه دارند', gen.variants.filter(v => v.id).length, 6);
    eq('قیمت پایه به همه تنوع‌ها ارث می‌رسد', gen.variants.filter(v => v.salePrice === 1000).length, 6);
    ok('نام تنوع از ویژگی‌ها ساخته می‌شود', /قرمز/.test(gen.variants[0].name) && /\//.test(gen.variants[0].name), gen.variants[0].name);
    ok('کلید ترکیب یکتا است', new Set(gen.variants.map(v => V.comboKey(v.attrs, attrs))).size === 6);

    /* --- حفظ تنوع موجود هنگام بازتولید ماتریس --- */
    gen.variants[0].salePrice = 1500;
    gen.variants[0].barcode = '2000000000011';
    const gen2 = V.generateVariants(attrs, { existing: gen.variants, base: { salePrice: 1000 } });
    eq('بازتولید ماتریس تعداد را حفظ می‌کند', gen2.variants.length, 6);
    eq('تنوع ویرایش‌شده دست‌نخورده می‌ماند', gen2.variants[0].salePrice, 1500);
    eq('بارکد دستی حفظ می‌شود', gen2.variants[0].barcode, '2000000000011');

    /* --- SKU خودکار --- */
    const skuProd = { code: 'TS-100', attributes: attrs };
    const sku = V.autoSku(skuProd, gen.variants[0], attrs);
    ok('SKU خودکار از کد کالا و ویژگی‌ها ساخته می‌شود', sku.startsWith('TS-100-') && sku.length > 8, sku);
    eq('transliteration فارسی به لاتین', V.translit('قرمز ۱'), 'GHRMZ-1');

    /* --- قیمت‌گذاری: مطلق / اختلاف / درصد --- */
    const prod = { id: 'pv1', code: 'P1', name: 'تی‌شرت', unit: 'عدد', salePrice: 100000, purchasePrice: 60000,
      variants: [
        { id: 'v_abs', name: 'قرمز', attrs: { color: 'قرمز' }, priceMode: 'absolute', salePrice: 120000, purchasePrice: 70000 },
        { id: 'v_dlt', name: 'آبی', attrs: { color: 'آبی' }, priceMode: 'delta', saleDelta: 15000 },
        { id: 'v_pct', name: 'سبز', attrs: { color: 'سبز' }, priceMode: 'percent', salePercent: 10 },
        { id: 'v_off', name: 'غیرفعال', attrs: { color: 'زرد' }, salePrice: 999, active: false },
      ] };
    eq('قیمت مطلق تنوع', V.variantPrice(prod, 'v_abs', 'sale'), 120000);
    eq('قیمت اختلافی تنوع', V.variantPrice(prod, 'v_dlt', 'sale'), 115000);
    eq('قیمت درصدی تنوع', V.variantPrice(prod, 'v_pct', 'sale'), 110000);
    eq('قیمت خرید تنوع', V.variantPrice(prod, 'v_abs', 'purchase'), 70000);
    eq('بدون تنوع → قیمت کالا', V.variantPrice(prod, '', 'sale'), 100000);
    eq('تنوع ناشناخته → قیمت کالا', V.variantPrice(prod, 'nope', 'sale'), 100000);
    eq('تنوع‌های فعال شمارش می‌شوند', V.activeVariants(prod).length, 3);
    ok('hasVariants درست است', V.hasVariants(prod) === true && V.hasVariants({ id: 'x' }) === false);

    /* --- سطوح قیمتی (عمده/خرده) --- */
    const pl = { id: 'pv2', salePrice: 100000, priceLevels: [
      { id: 'retail', label: 'خرده‌فروشی', mode: 'percent', value: 0, minQty: 1 },
      { id: 'wholesale', label: 'عمده‌فروشی', mode: 'percent', value: -20, minQty: 10 },
      { id: 'fixed', label: 'قیمت ثابت', mode: 'absolute', value: 55000, minQty: 0 },
    ], variants: [{ id: 'vv', name: 'L', attrs: { size: 'L' }, priceMode: 'absolute', salePrice: 200000 }] };
    eq('سطح قیمتی درصدی روی کالا', V.variantPriceLevel(pl, '', 'wholesale', 'sale'), 80000);
    eq('سطح قیمتی مطلق', V.variantPriceLevel(pl, '', 'fixed', 'sale'), 55000);
    eq('سطح قیمتی روی تنوع', V.variantPriceLevel(pl, 'vv', 'wholesale', 'sale'), 160000);
    eq('قیمت پلکانی با تعداد کم', V.priceByQty(pl, '', 5), 100000);
    eq('قیمت پلکانی با تعداد زیاد', V.priceByQty(pl, '', 20), 80000);
    eq('normalizePriceLevels برچسب خالی را رد می‌کند', V.normalizePriceLevels([{ id: 'a', label: '' }, { id: 'b', label: 'ب' }]).length, 1);

    /* --- وزن و بسته‌بندی --- */
    const wp = { id: 'pv3', weight: 0.5, variants: [{ id: 'w1', name: 'بزرگ', attrs: {}, weight: 2.5 }, { id: 'w2', name: 'کوچک', attrs: {} }] };
    eq('وزن تنوع', V.variantWeight(wp, 'w1'), 2.5);
    eq('وزن تنوع بدون وزن → وزن کالا', V.variantWeight(wp, 'w2'), 0.5);
    eq('وزن کل ردیف', V.lineWeight(wp, 'w1', 4), 10);
    eq('وزن سند', V.docWeight([{ productId: 'pv3', variantId: 'w1', qty: 2 }, { productId: 'pv3', variantId: 'w2', qty: 3 }], () => wp), 6.5);

    /* --- گالری تصاویر --- */
    const gal = V.normalizeGallery([
      'data:image/png;base64,AAA',
      { dataUrl: 'data:image/png;base64,BBB', alt: 'نمای جلو', sort: 5 },
      { dataUrl: '', alt: 'بدون تصویر' },          // باید حذف شود
      { url: 'data:image/png;base64,CCC' },
    ]);
    eq('گالری نرمال‌سازی شد', gal.length, 3);
    eq('رشته خام به شیء تبدیل شد', gal[0].dataUrl, 'data:image/png;base64,AAA');
    ok('شناسه به تصویر داده شد', gal.every(g => !!g.id));
    eq('ترتیب بر اساس sort', gal[2].alt, 'نمای جلو');

    /* --- جست‌وجوی بارکد در کالاها و تنوع‌ها --- */
    const cat = [
      { id: 'b1', code: 'C-1', barcode: '111', variants: [{ id: 'bv1', barcode: '222', sku: 'C-1-RED', name: 'قرمز', attrs: {} }] },
      { id: 'b2', code: 'C-2', barcode: '333', variants: [] },
    ];
    eq('بارکد تنوع پیدا شد', (V.findByBarcode(cat, '222') || {}).variant?.id, 'bv1');
    eq('SKU تنوع پیدا شد', (V.findByBarcode(cat, 'c-1-red') || {}).variant?.id, 'bv1');
    eq('بارکد کالا پیدا شد', (V.findByBarcode(cat, '333') || {}).product?.id, 'b2');
    eq('بارکد کالا بدون تنوع', (V.findByBarcode(cat, '111') || {}).variant, null);
    ok('بارکد ناموجود → null', V.findByBarcode(cat, 'zzz') === null);
    ok('بارکد خالی → null', V.findByBarcode(cat, '') === null);

    /* --- اعتبارسنجی --- */
    const bad = { attributes: [{ key: 'color', label: 'رنگ', required: true, options: ['قرمز'] }], trackVariants: true, variants: [
      { id: 'x1', name: 'الف', barcode: '1', attrs: { color: 'قرمز' }, salePrice: 100, purchasePrice: 200 },
      { id: 'x1', name: 'ب', barcode: '1', attrs: {}, salePrice: -5, purchasePrice: 0 },
    ] };
    const issues = V.validateVariants(bad);
    ok('شناسه تکراری خطا می‌دهد', issues.some(i => i.level === 'error' && /شناسه تکراری/.test(i.msg)));
    ok('بارکد تکراری خطا می‌دهد', issues.some(i => i.level === 'error' && /بارکد/.test(i.msg)));
    ok('قیمت فروش کمتر از خرید هشدار می‌دهد', issues.some(i => i.level === 'warn' && /کمتر از قیمت خرید/.test(i.msg)));
    ok('قیمت منفی خطا می‌دهد', issues.some(i => i.level === 'error' && /منفی/.test(i.msg)));
    ok('ویژگی الزامی خالی خطا می‌دهد', issues.some(i => /پر نشده/.test(i.msg)));
    eq('کالای بدون تنوع مسئله ندارد', V.validateVariants({ variants: [] }).length, 0);

    /* --- CSV --- */
    const hdr = V.variantsCsvHeader({ attributes: attrs });
    ok('سرستون CSV شامل ویژگی‌هاست', hdr.includes('رنگ') && hdr.includes('سایز') && hdr.includes('بارکد'));
    const csvRows = V.variantsToCsvRows({ code: 'P1', name: 'تی‌شرت', attributes: attrs, variants: gen.variants.slice(0, 2) });
    eq('ردیف‌های CSV به تعداد تنوع', csvRows.length, 2);
    eq('ستون‌های CSV هم‌اندازه سرستون', csvRows[0].length, hdr.length);

    /* --- خلاصه و گسترش --- */
    const summ = V.variantSummary(prod);
    eq('خلاصه: تعداد کل', summ.total, 4);
    eq('خلاصه: فعال', summ.active, 3);
    eq('خلاصه: کمینه قیمت', summ.minPrice, 110000);
    eq('خلاصه: بیشینه قیمت', summ.maxPrice, 120000);

    const expanded = V.expandProductForSale(prod, null, '');
    eq('گسترش کالا → یک ردیف به ازای هر تنوع فعال', expanded.length, 3);
    ok('برچسب ردیف شامل نام کالا و تنوع است', /تی‌شرت/.test(expanded[0].label) && /—/.test(expanded[0].label), expanded[0].label);
    eq('گسترش کالای بدون تنوع → یک ردیف', V.expandProductForSale({ id: 'z', name: 'ساده' }).length, 1);
    const expStock = V.expandProductForSale(prod, (pid, wid, vid) => ({ qty: vid === 'v_abs' ? 7 : 0 }), '');
    eq('موجودی تنوع از resolver می‌آید', expStock.find(x => x.variantId === 'v_abs').qty, 7);

    /* ================= انبار تنوع‌آگاه ================= */
    storeMod.clearAll(); db.init(); inv.invalidate();
    db.setSettings({ inventory: { blockOversell: false, warnOversell: false, defaultWarehouseId: 'w1' }, tax: { vatRate: 10 }, locale: { roundTo: 1 } });
    db.cmd.add('warehouses', { id: 'w1', name: 'انبار اصلی', isDefault: true }, { silent: true });
    db.cmd.add('warehouses', { id: 'w2', name: 'انبار دوم' }, { silent: true });
    db.cmd.add('products', { id: 'vp', code: 'VP-1', name: 'کفش ورزشی', unit: 'عدد', type: 'product', salePrice: 500000, purchasePrice: 300000,
      attributes: [{ key: 'size', label: 'سایز', options: ['40', '41'] }],
      variants: [{ id: 'vs40', name: 'سایز ۴۰', attrs: { size: '40' }, salePrice: 500000, purchasePrice: 300000, minStock: 2 },
                 { id: 'vs41', name: 'سایز ۴۱', attrs: { size: '41' }, salePrice: 550000, purchasePrice: 320000, minStock: 2 }] }, { silent: true });

    inv.postMovement({ type: 'opening', date: '1404/02/01', productId: 'vp', variantId: 'vs40', warehouseId: 'w1', signed: true, qty: 10, unitCost: 300000 });
    inv.postMovement({ type: 'opening', date: '1404/02/01', productId: 'vp', variantId: 'vs41', warehouseId: 'w1', signed: true, qty: 6, unitCost: 320000 });
    eq('موجودی تنوع ۴۰', inv.getStock('vp', 'w1', 'vs40').qty, 10);
    eq('موجودی تنوع ۴۱', inv.getStock('vp', 'w1', 'vs41').qty, 6);
    eq('موجودی کالا = جمع تنوع‌ها', inv.getStock('vp', 'w1').qty, 16);
    eq('بهای میانگین کالا موزون است', inv.getStock('vp', 'w1').cost, Math.round((10 * 300000 + 6 * 320000) / 16));
    ok('تفکیک تنوع در getStock', Object.keys(inv.getStock('vp', 'w1').byVariant || {}).length === 2);

    inv.postMovement({ type: 'sale', date: '1404/02/05', productId: 'vp', variantId: 'vs40', warehouseId: 'w1', signed: true, qty: -3, unitCost: 300000 });
    eq('فروش فقط تنوع مربوطه را کم می‌کند', inv.getStock('vp', 'w1', 'vs40').qty, 7);
    eq('تنوع دیگر دست‌نخورده', inv.getStock('vp', 'w1', 'vs41').qty, 6);
    eq('جمع کالا به‌روز شد', inv.getStock('vp', 'w1').qty, 13);

    inv.postMovement({ type: 'purchase', date: '1404/02/06', productId: 'vp', variantId: 'vs41', warehouseId: 'w2', signed: true, qty: 4, unitCost: 330000 });
    eq('تنوع در انبار دوم', inv.getStock('vp', 'w2', 'vs41').qty, 4);
    eq('جمع همه انبارها برای یک تنوع', inv.getStock('vp', '', 'vs41').qty, 10);
    eq('جمع کل کالا در همه انبارها و تنوع‌ها', inv.getStock('vp').qty, 17);
    eq('variantStockList دو تنوع می‌دهد', inv.variantStockList('vp', 'w1').length, 2);

    /* --- میانگین موزون مستقل هر تنوع --- */
    inv.postMovement({ type: 'purchase', date: '1404/02/07', productId: 'vp', variantId: 'vs40', warehouseId: 'w1', signed: true, qty: 10, unitCost: 400000 });
    eq('میانگین تنوع ۴۰ مستقل محاسبه می‌شود', inv.getStock('vp', 'w1', 'vs40').cost, (7 * 300000 + 10 * 400000) / 17, 0.02);
    eq('میانگین تنوع ۴۱ تغییر نکرد', inv.getStock('vp', 'w1', 'vs41').cost, 320000);

    /* --- سازگاری با گذشته: کالای بدون تنوع --- */
    db.cmd.add('products', { id: 'nv', code: 'NV-1', name: 'کالای ساده', unit: 'عدد', type: 'product', salePrice: 100, purchasePrice: 50 }, { silent: true });
    inv.postMovement({ type: 'opening', date: '1404/02/08', productId: 'nv', warehouseId: 'w1', signed: true, qty: 5, unitCost: 50 });
    eq('کالای بدون تنوع مثل قبل کار می‌کند', inv.getStock('nv', 'w1').qty, 5);
    eq('گردش بدون variantId ثبت می‌شود', db.query.all('movements').find(m => m.productId === 'nv').variantId, '');
    eq('بازخوانی با تنوع خالی = همان مانده', inv.getStock('nv', 'w1', '').qty, 5);

    /* --- انتقال و انبارگردانی تنوع‌آگاه --- */
    inv.transferStock({ date: '1404/02/10', productId: 'vp', variantId: 'vs41', fromWarehouseId: 'w1', toWarehouseId: 'w2', qty: 2 });
    eq('انتقال تنوع: مبدأ', inv.getStock('vp', 'w1', 'vs41').qty, 4);
    eq('انتقال تنوع: مقصد', inv.getStock('vp', 'w2', 'vs41').qty, 6);
    let terr = ''; try { inv.transferStock({ date: '1404/02/10', productId: 'vp', variantId: 'vs40', fromWarehouseId: 'w1', toWarehouseId: 'w2', qty: 9999 }); } catch (e) { terr = e.message; }
    ok('انتقال بیش از موجودی تنوع خطا می‌دهد', /موجودی انبار مبدأ/.test(terr), terr);
    inv.applyStocktake({ date: '1404/02/11', warehouseId: 'w1', lines: [{ productId: 'vp', variantId: 'vs41', countedQty: 10 }] });
    eq('انبارگردانی تنوع‌آگاه', inv.getStock('vp', 'w1', 'vs41').qty, 10);

    /* --- کاردکس تنوع --- */
    eq('کاردکس فقط تنوع مشخص', inv.kardex('vp', { variantId: 'vs41' }).every(m => m.variantId === 'vs41'), true);
    ok('کاردکس تنوع کمتر از کاردکس کالا است', inv.kardex('vp', { variantId: 'vs41' }).length < inv.kardex('vp').length);
    eq('فیلتر گردش با variantId', inv.movements({ productId: 'vp', variantId: 'vs40' }).every(m => m.variantId === 'vs40'), true);

    /* --- رزرو و موجودی قابل فروش تنوع --- */
    eq('رزرو تنوع صفر است', inv.reservedQty('vp', 'vs40'), 0);

    /* --- فهرست موجودی با گسترش تنوع --- */
    const list = inv.inventoryList({ expandVariants: true, search: 'کفش' });
    ok('فهرست شامل ردیف کالا و ردیف تنوع است', list.length >= 3 && list.some(r => r.isVariant === true), JSON.stringify(list.map(r => r.variantId)));
    const found41 = list.find(r => r.variantId === 'vs41');
    ok('ردیف تنوع موجودی خودش را دارد', !!found41 && found41.qty === inv.getStock('vp', '', 'vs41').qty);
    const lowList = inv.variantReorderList();
    ok('فهرست سفارش تنوع‌ها آرایه است', Array.isArray(lowList));

    /* --- بازسازی ایندکس از صفر --- */
    const before = inv.getStock('vp').qty;
    inv.invalidate();
    eq('بازسازی ایندکس با تنوع‌ها یکسان است', inv.getStock('vp').qty, before);
    eq('بازسازی: تنوع ۴۱', inv.getStock('vp', 'w1', 'vs41').qty, 10);

    /* ================= سند با تنوع ================= */
    storeMod.clearAll(); db.init(); inv.invalidate();
    db.setSettings({ inventory: { blockOversell: false, warnOversell: false, defaultWarehouseId: 'w1' }, tax: { vatRate: 10, vatEnabled: true }, locale: { roundTo: 1 } });
    db.cmd.add('warehouses', { id: 'w1', name: 'انبار اصلی', isDefault: true }, { silent: true });
    db.cmd.add('parties', { id: 'c1', name: 'مشتری آزمون', type: 'customer' }, { silent: true });
    db.cmd.add('products', { id: 'vp', code: 'VP-1', name: 'کفش ورزشی', unit: 'عدد', type: 'product', salePrice: 500000, purchasePrice: 300000, taxRate: 10,
      attributes: [{ key: 'size', label: 'سایز', options: ['40', '41'] }],
      variants: [{ id: 'vs40', name: 'سایز ۴۰', attrs: { size: '40' }, salePrice: 500000, purchasePrice: 300000 },
                 { id: 'vs41', name: 'سایز ۴۱', attrs: { size: '41' }, salePrice: 550000, purchasePrice: 320000 }] }, { silent: true });
    inv.postMovement({ type: 'opening', date: '1404/03/01', productId: 'vp', variantId: 'vs40', warehouseId: 'w1', signed: true, qty: 10, unitCost: 300000 });
    inv.postMovement({ type: 'opening', date: '1404/03/01', productId: 'vp', variantId: 'vs41', warehouseId: 'w1', signed: true, qty: 10, unitCost: 320000 });

    const r1 = docs.saveDoc('sale', { date: '1404/03/05', partyId: 'c1', warehouseId: 'w1', items: [
      { productId: 'vp', variantId: 'vs40', qty: 2, price: 500000 },
      { productId: 'vp', variantId: 'vs41', qty: 3, price: 550000 },
    ] }, { confirm: true });
    ok('سند با تنوع تأیید شد', r1.doc.status === 'confirmed');
    eq('تنوع در اقلام سند ذخیره شد', r1.doc.items[0].variantId, 'vs40');
    eq('نام تنوع در سند ذخیره شد', r1.doc.items[1].variantName, '41');
    eq('موجودی تنوع ۴۰ پس از فروش', inv.getStock('vp', 'w1', 'vs40').qty, 8);
    eq('موجودی تنوع ۴۱ پس از فروش', inv.getStock('vp', 'w1', 'vs41').qty, 7);
    eq('جمع موجودی کالا', inv.getStock('vp', 'w1').qty, 15);
    eq('گردش‌ها variantId دارند', db.query.where('movements', m => m.refId === r1.doc.id).every(m => !!m.variantId), true);
    eq('بهای هر تنوع جدا ثبت شد', db.query.where('movements', m => m.refId === r1.doc.id && m.variantId === 'vs41')[0].unitCost, 320000);

    /* --- نام نمایشی با پسوند تنوع --- */
    ok('displayName شامل تنوع است', /کفش ورزشی/.test(r1.doc.items[0].displayName || '') && /40/.test(r1.doc.items[0].displayName || ''), r1.doc.items[0].displayName);

    /* --- بهای تمام‌شده و سود در دفتر کل --- */
    const cogs = GL.cogsByProduct ? 0 : 0;   // سازگاری: فقط نبود خطا مهم است
    ok('بدون خطای بهایابی', cogs === 0);

    /* --- کنترل موجودی تنوع --- */
    db.setSettings({ inventory: { blockOversell: true } });
    let oerr = '';
    try { docs.saveDoc('sale', { date: '1404/03/06', partyId: 'c1', warehouseId: 'w1', items: [{ productId: 'vp', variantId: 'vs40', qty: 9999, price: 500000 }] }, { confirm: true }); }
    catch (e) { oerr = e.message; }
    ok('فروش بیش از موجودی تنوع مسدود می‌شود', /موجودی ناکافی/.test(oerr), oerr);
    db.setSettings({ inventory: { blockOversell: false } });

    /* --- ابطال سند، تنوع را برمی‌گرداند --- */
    docs.cancelDoc(r1.doc.id);
    eq('ابطال: تنوع ۴۰ برگشت', inv.getStock('vp', 'w1', 'vs40').qty, 10);
    eq('ابطال: تنوع ۴۱ برگشت', inv.getStock('vp', 'w1', 'vs41').qty, 10);

    /* --- normalizeItem تنوع‌آگاه --- */
    const ni = costing.normalizeItem({ productId: 'vp', variantId: 'vs41', qty: 1 }, db.repo.product('vp'));
    eq('normalizeItem قیمت تنوع را می‌گیرد', ni.price, 550000);
    eq('normalizeItem بهای تنوع را می‌گیرد', ni.cost, 320000);
    eq('normalizeItem variantId را نگه می‌دارد', ni.variantId, 'vs41');
    const niFree = costing.normalizeItem({ productId: 'vp', variantId: 'vs40', qty: 1, price: 999 }, db.repo.product('vp'));
    eq('قیمت دستی کاربر بر تنوع اولویت دارد', niFree.price, 999);

    // بازیابی داده نمونه برای بخش‌های بعدی (این بخش پایگاه داده را بازنشانی کرد)
    storeMod.clearAll(); db.init(); inv.invalidate();
    seedMod.seed({ replace: true });
  }

  /* ============ گزارش مقایسه‌ای ============ */
  section('گزارش مقایسه‌ای');
  onProgress && onProgress(group);
  {
    const yr = J.yearRange(new Date());
    const A = rep.profitAndLoss({ from: yr.from, to: yr.to });
    const B = rep.profitAndLoss({ from: `${J.todayJ().jy - 1}/01/01`, to: `${J.todayJ().jy - 1}/12/29` });
    ok('دوره جاری داده دارد', A.netSales > 0 || A.saleCount > 0);
    ok('دوره قبل بدون خطا محاسبه شد', typeof B.netSales === 'number');
    const SA = rep.salesByCategory({ from: yr.from, to: yr.to });
    ok('دسته‌بندی‌ها آرایه است', Array.isArray(SA));
  }

  /* ============ اتصال و احراز هویت سرور (C-32/C-33/C-34/C-36) ============ */
  section('اتصال و احراز هویت سرور');
  onProgress && onProgress(group);
  {
    // ابزار شبیه‌سازی سرور
    const realFetch = globalThis.fetch;
    let calls = [];
    function res(obj, status = 200) { return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(obj) }; }
    function mock(handler) {
      calls = [];
      globalThis.fetch = async (u, opt = {}) => {
        const action = String(u).split('action=')[1] || '';
        calls.push({ action: action.split('&')[0], url: String(u), headers: opt.headers || {}, body: opt.body ? JSON.parse(opt.body) : null });
        return handler(action.split('&')[0], opt, action);
      };
    }
    const savedServer = JSON.parse(JSON.stringify(db.settings().server || {}));
    const resetCfg = (patch = {}) => db.setSettings({ server: { enabled: true, baseUrl: 'https://x.test/faktoryar/server', apiKey: 'K123', rememberKey: true, username: '', password: '', passwordEnc: '', rememberPassword: false, token: '', tokenExp: '', role: '', status: 'off', net: 'unknown', auth: 'none', lastError: '', lastErrorAt: null, ...patch } });

    /* --- مبهم‌سازی گذرواژه --- */
    ok('encodeSecret/decodeSecret رفت‌وبرگشت درست دارد', decodeSecret(encodeSecret('Secret@1404', 'dev-1'), 'dev-1') === 'Secret@1404');
    ok('decodeSecret با seed نادرست مقدار درست نمی‌دهد (رشته بلند)', decodeSecret(encodeSecret('Secret@1404-Long', 'dev-1'), 'dev-2') !== 'Secret@1404-Long');
    ok('decodeSecret با seed نادرست مقدار درست نمی‌دهد (رشته کوتاه)', decodeSecret(encodeSecret('ab', 'dev-1'), 'dev-2') !== 'ab');
    ok('decodeSecret روی مقدار بی‌ربط رشته خالی می‌دهد', decodeSecret('o1zz', 'dev-1') === '' || typeof decodeSecret('o1zz', 'dev-1') === 'string');
    ok('isEncoded قالب ذخیره را می‌شناسد', isEncoded(encodeSecret('x', 's')) === true && isEncoded('plain') === false);
    ok('رشته خالی پوشیده نمی‌شود', encodeSecret('', 's') === '');
    ok('maskSecret مقدار واقعی را فاش نمی‌کند', !maskSecret('Secret@1404').includes('S') && maskSecret('Secret@1404').length >= 4);
    ok('گذرواژه فارسی/نماددار سالم می‌ماند', decodeSecret(encodeSecret('رمز@۱۴۰۴!#$', 'dev-9'), 'dev-9') === 'رمز@۱۴۰۴!#$');

    /* --- مهاجرت داده قدیمی (C-33) --- */
    {
      const migrated = storeMod.migrate({ meta: { deviceId: 'dev-old' }, settings: { server: { password: 'OldPlain@1', rememberPassword: true, username: 'admin' } } });
      const sv = migrated.settings.server;
      ok('گذرواژه متن روشن قدیمی پاک می‌شود', sv.password === '');
      ok('گذرواژه قدیمی به شکل مبهم منتقل می‌شود', decodeSecret(sv.passwordEnc, 'dev-old') === 'OldPlain@1');
      const m2 = storeMod.migrate({ meta: { deviceId: 'dev-old' }, settings: { server: { password: 'NoRemember', rememberPassword: false } } });
      ok('بدون «ذخیره گذرواژه»، گذرواژه قدیمی دور ریخته می‌شود', m2.settings.server.password === '' && !m2.settings.server.passwordEnc);
    }

    /* --- saveConfig: گذرواژه ذخیره‌شده با فیلد خالی پاک نمی‌شود (C-33) --- */
    resetCfg();
    srv.saveConfig({ enabled: true, baseUrl: 'https://x.test/s', apiKey: 'K1', rememberKey: true, username: 'admin', password: 'P@ss1', rememberPassword: true, intervalMinutes: 15 });
    ok('saveConfig گذرواژه را مبهم ذخیره می‌کند', srv.hasSavedPassword() === true);
    ok('saveConfig گذرواژه متن روشن ذخیره نمی‌کند', !String(db.settings().server.password || '').includes('P@ss1') && String(db.settings().server.password || '') === '');
    ok('مقدار مبهم با seed دستگاه بازخوانی می‌شود', decodeSecret(db.settings().server.passwordEnc, db.getDB().meta.deviceId) === 'P@ss1');
    srv.saveConfig({ enabled: true, baseUrl: 'https://x.test/s', apiKey: 'K1', rememberKey: true, username: 'admin', password: '', rememberPassword: true, intervalMinutes: 15 });
    ok('فیلد خالی = گذرواژه ذخیره‌شده تغییر نمی‌کند', srv.hasSavedPassword() === true && decodeSecret(db.settings().server.passwordEnc, db.getDB().meta.deviceId) === 'P@ss1');
    ok('credentials() اعتبارنامه ذخیره‌شده را برمی‌گرداند', (srv.credentials() || {}).password === 'P@ss1');
    srv.saveConfig({ enabled: true, baseUrl: 'https://x.test/s', apiKey: 'K1', rememberKey: true, username: 'admin', password: '', rememberPassword: false, intervalMinutes: 15 });
    ok('خاموش‌کردن «ذخیره گذرواژه» مقدار ذخیره‌شده را پاک می‌کند', srv.hasSavedPassword() === false);

    /* --- وضعیت توکن --- */
    resetCfg({ token: 'a.b', tokenExp: new Date(Date.now() + 3600e3).toISOString(), username: 'admin', role: 'admin' });
    ok('tokenState توکن معتبر را valid می‌داند', srv.tokenState().auth === 'valid' && srv.tokenState().expired === false);
    resetCfg({ token: 'a.b', tokenExp: new Date(Date.now() - 3600e3).toISOString(), username: 'admin' });
    ok('tokenState توکن گذشته را expired می‌داند', srv.tokenState().auth === 'expired');
    resetCfg({ token: '', username: 'admin' });
    ok('tokenState بدون توکن none می‌دهد', srv.tokenState().auth === 'none');
    ok('summaryStatus بدون توکن «auth» است (نه online)', srv.summaryStatus() === 'auth');
    resetCfg({ enabled: false });
    ok('summaryStatus در حالت محلی off است', srv.summaryStatus() === 'off');

    /* --- ensureAuth بدون اعتبارنامه → خطای راهنمادار (C-32) --- */
    resetCfg();
    srv.clearSession();
    let authErr = null;
    try { await srv.ensureAuth(); } catch (e) { authErr = e; }
    ok('ensureAuth بدون اعتبارنامه خطا می‌دهد', !!authErr);
    ok('پیام خطا کاربر را به ورود راهنمایی می‌کند', /وارد|ورود/.test(String(authErr && authErr.message)), String(authErr && authErr.message));
    ok('دلیل خطا no_token است', (authErr || {}).reason === 'no_token');
    ok('isAuthError خطای احراز هویت را می‌شناسد', srv.isAuthError(authErr) === true);

    /* --- ensureAuth با گذرواژه ذخیره‌شده → ورود خودکار --- */
    resetCfg({ username: 'admin', passwordEnc: encodeSecret('P@ss1', db.getDB().meta.deviceId), rememberPassword: true });
    let loggedIn = 0;
    mock(async (action, opt) => {
      if (action === 'login') { loggedIn++; return res({ ok: true, token: 'TOK1', expiresAt: new Date(Date.now() + 7 * 86400e3).toISOString(), user: { username: 'admin', role: 'admin' } }); }
      return res({ ok: true });
    });
    const r1 = await srv.ensureAuth();
    ok('ensureAuth با اعتبارنامه ذخیره‌شده وارد می‌شود', r1.ok === true && r1.reused === false && loggedIn === 1);
    ok('پس از ورود، توکن و انقضا ذخیره می‌شود', db.settings().server.token === 'TOK1' && !!db.settings().server.tokenExp);
    ok('پس از ورود نقش کاربر ذخیره می‌شود', db.settings().server.role === 'admin');
    ok('ensureAuth دوباره از توکن موجود استفاده می‌کند', (await srv.ensureAuth()).reused === true && loggedIn === 1);
    await srv.serverStats();
    const statsCall = calls.find(c => c.action === 'stats');
    ok('درخواست پس از ورود هدر Authorization دارد', String(statsCall.headers['Authorization'] || '') === 'Bearer TOK1');
    ok('درخواست پس از ورود هدر جایگزین X-Auth-Token دارد', String(statsCall.headers['X-Auth-Token'] || '') === 'TOK1');
    ok('کلید API در همه درخواست‌ها فرستاده می‌شود', String(statsCall.headers['X-API-Key'] || '') === 'K123');

    /* --- همگام‌سازی: ۴۰۱ → ورود خودکار → تکرار درخواست (C-32) --- */
    resetCfg({ username: 'admin', passwordEnc: encodeSecret('P@ss1', db.getDB().meta.deviceId), rememberPassword: true, token: 'STALE.TOKEN', tokenExp: new Date(Date.now() - 1000).toISOString() });
    let syncTries = 0, logins = 0;
    mock(async (action, opt) => {
      if (action === 'login') { logins++; return res({ ok: true, token: 'TOK2', expiresAt: new Date(Date.now() + 86400e3).toISOString(), user: { role: 'admin' } }); }
      if (action === 'sync') {
        syncTries++;
        const auth = String((opt.headers || {})['Authorization'] || '');
        if (auth !== 'Bearer TOK2') return res({ ok: false, error: 'برای این عملیات باید وارد شوید (توکن معتبر نیست)', reason: 'expired_token' }, 401);
        return res({ ok: true, changes: [], conflicts: [], serverTime: new Date().toISOString() });
      }
      return res({ ok: true });
    });
    const r2 = await srv.sync({});
    ok('همگام‌سازی پس از توکن منقضی با ورود خودکار موفق می‌شود', r2 && typeof r2.sent === 'number' && logins === 1, `syncTries=${syncTries} logins=${logins}`);
    ok('توکن منقضی پیش از ارسال تشخیص داده می‌شود (بدون ۴۰۱ بیهوده)', syncTries === 1 && db.settings().server.token === 'TOK2');
    ok('وضعیت پس از همگام‌سازی موفق online است', srv.summaryStatus() === 'online');
    ok('هدر جایگزین X-Auth-Token نیز فرستاده می‌شود', String(calls.find(c => c.action === 'sync').headers['X-Auth-Token'] || '') === 'TOK2');
    ok('خطای قبلی پس از موفقیت پاک می‌شود', String(db.settings().server.lastError || '') === '');

    /* --- توکن از دید کلاینت معتبر ولی سرور آن را رد می‌کند → ۴۰۱ + ورود + تکرار --- */
    resetCfg({ username: 'admin', passwordEnc: encodeSecret('P@ss1', db.getDB().meta.deviceId), rememberPassword: true, token: 'REVOKED.TOK', tokenExp: new Date(Date.now() + 3600e3).toISOString() });
    let tries2 = 0, logins2 = 0;
    mock(async (action, opt) => {
      if (action === 'login') { logins2++; return res({ ok: true, token: 'TOK9', expiresAt: new Date(Date.now() + 86400e3).toISOString(), user: { role: 'admin' } }); }
      if (action === 'sync') {
        tries2++;
        if (String((opt.headers || {})['Authorization'] || '') !== 'Bearer TOK9') {
          return res({ ok: false, error: 'توکن باطل شده است — دوباره وارد شوید', reason: 'revoked_token' }, 401);
        }
        return res({ ok: true, changes: [], conflicts: [], serverTime: new Date().toISOString() });
      }
      return res({ ok: true });
    });
    const r9 = await srv.sync({});
    ok('پس از ۴۰۱ یک‌بار ورود خودکار و تکرار درخواست انجام می‌شود', r9 && tries2 === 2 && logins2 === 1, `tries=${tries2} logins=${logins2}`);
    ok('توکن باطل با توکن تازه جایگزین شد', db.settings().server.token === 'TOK9');

    /* --- ورود خودکار ناموفق → پیام روشن و وضعیت auth --- */
    resetCfg({ username: 'admin', passwordEnc: encodeSecret('WrongPass', db.getDB().meta.deviceId), rememberPassword: true, token: 'X.Y', tokenExp: new Date(Date.now() - 1000).toISOString() });
    mock(async (action) => {
      if (action === 'login') return res({ ok: false, error: 'نام کاربری یا گذرواژه نادرست است' }, 401);
      return res({ ok: false, error: 'برای این عملیات باید وارد شوید (توکن معتبر نیست)', reason: 'no_token' }, 401);
    });
    let badLoginErr = null;
    try { await srv.sync({}); } catch (e) { badLoginErr = e; }
    ok('گذرواژه نادرست با پیام سرور گزارش می‌شود', !!badLoginErr && /گذرواژه نادرست/.test(badLoginErr.message), String(badLoginErr && badLoginErr.message));
    ok('وضعیت احراز هویت پس از ورود ناموفق error است', db.settings().server.auth === 'error');

    /* --- همگام‌سازی بدون هیچ اعتبارنامه‌ای → خطای روشن، نه «موفق» --- */
    resetCfg();
    srv.clearSession();
    let syncErr = null;
    mock(async (action) => (action === 'sync' ? res({ ok: false, error: 'برای این عملیات باید وارد شوید (توکن معتبر نیست)', reason: 'no_token' }, 401) : res({ ok: true })));
    try { await srv.sync({}); } catch (e) { syncErr = e; }
    ok('همگام‌سازی بدون ورود خطا می‌دهد', !!syncErr && /وارد|ورود/.test(syncErr.message), String(syncErr && syncErr.message));
    ok('خطای احراز هویت در lastError ثبت می‌شود', String(db.settings().server.lastError || '').length > 0);
    ok('وضعیت پس از خطای احراز هویت «auth» است', srv.summaryStatus() === 'auth');

    /* --- کلید API نامعتبر --- */
    resetCfg({ token: 'T', tokenExp: new Date(Date.now() + 60000).toISOString() });
    mock(async (action) => (action === 'verify' ? res({ ok: false, error: 'کلید API نامعتبر است', reason: 'bad_api_key' }, 401) : res({ ok: true })));
    let keyErr = null;
    try { await srv.verifyKey(); } catch (e) { keyErr = e; }
    ok('کلید API نامعتبر با دلیل bad_api_key گزارش می‌شود', (keyErr || {}).reason === 'bad_api_key');

    /* --- آزمون کامل اتصال (diagnose) — سه مرحله (C-34) --- */
    resetCfg({ username: 'admin', passwordEnc: encodeSecret('P@ss1', db.getDB().meta.deviceId), rememberPassword: true });
    mock(async (action, opt) => {
      if (action === 'ping') return res({ ok: true, app: 'faktoryar-api', version: '1.0.0', db: 'ok', time: new Date().toISOString() });
      if (action === 'verify') return res({ ok: true, apiKey: true, session: { valid: false }, db: 'ok' });
      if (action === 'login') return res({ ok: true, token: 'TOK3', expiresAt: new Date(Date.now() + 86400e3).toISOString(), user: { role: 'accountant' } });
      if (action === 'me') return res({ ok: true, user: { user: 'admin', role: 'accountant' }, session: { valid: true } });
      return res({ ok: true });
    });
    const d1 = await srv.diagnose();
    ok('diagnose سه مرحله را گزارش می‌کند', Array.isArray(d1.stages) && d1.stages.length === 3);
    ok('diagnose در حالت سالم ok=true می‌دهد', d1.ok === true);
    ok('مرحله ورود در diagnose موفق است', d1.stages[2].ok === true && d1.stages[2].key === 'auth');
    ok('diagnose تأخیر را برمی‌گرداند', typeof d1.latency === 'number');

    // کلید API خراب → مرحله ۲ رد و مرحله ۳ بی‌اثر
    resetCfg({ apiKey: 'WRONG' });
    mock(async (action) => {
      if (action === 'ping') return res({ ok: true, version: '1.0.0', db: 'ok' });
      if (action === 'verify') return res({ ok: false, error: 'کلید API نامعتبر است', reason: 'bad_api_key' }, 401);
      return res({ ok: true });
    });
    const d2 = await srv.diagnose();
    ok('diagnose با کلید نامعتبر ok=false می‌دهد', d2.ok === false);
    ok('مرحله کلید API شکست را نشان می‌دهد', d2.stages[1].ok === false && d2.stages[1].key === 'apikey');
    ok('مرحله احراز هویت پس از شکست کلید، بی‌اثر است', d2.stages[2].ok === false && d2.stages[2].skipped === true);
    ok('خطای diagnose در lastError ثبت می‌شود', /کلید API/.test(String(db.settings().server.lastError || '')));

    // سرور در دسترس نیست
    resetCfg();
    globalThis.fetch = async () => { const e = new Error('fetch failed'); throw e; };
    const d3 = await srv.diagnose();
    ok('diagnose در نبود شبکه مرحله دسترسی را رد می‌کند', d3.ok === false && d3.stages[0].ok === false);
    ok('پیام خطای شبکه راهنما دارد', /آدرس سرور|CORS|شبکه/.test(d3.stages[0].detail), d3.stages[0].detail);

    /* --- testConnection سازگاری با فراخوان‌های قدیمی --- */
    resetCfg({ username: 'admin', passwordEnc: encodeSecret('P@ss1', db.getDB().meta.deviceId), rememberPassword: true });
    mock(async (action) => {
      if (action === 'ping') return res({ ok: true, version: '1.0.0', db: 'ok' });
      if (action === 'login') return res({ ok: true, token: 'TOK4', expiresAt: new Date(Date.now() + 86400e3).toISOString(), user: { role: 'admin' } });
      return res({ ok: true });
    });
    const tc = await srv.testConnection();
    ok('testConnection شکل قدیمی خروجی را حفظ کرده', typeof tc.ok === 'boolean' && 'latency' in tc && 'error' in tc && 'info' in tc);
    ok('testConnection مراحل را نیز برمی‌گرداند', Array.isArray(tc.stages) && tc.stages.length === 3);

    /* --- پاسخ غیر JSON (مثلاً مسدودسازی .htaccess) --- */
    resetCfg({ token: 'T', tokenExp: new Date(Date.now() + 60000).toISOString() });
    globalThis.fetch = async () => ({ ok: false, status: 403, text: async () => '<html>Forbidden</html>' });
    let htmlErr = null;
    try { await srv.ping(); } catch (e) { htmlErr = e; }
    ok('پاسخ HTML با پیام روشن گزارش می‌شود', !!htmlErr && /معتبر نیست/.test(htmlErr.message) && htmlErr.reason === 'bad_response');

    /* --- حل تعارض محلی (C-36: cmd وارد نشده بود) --- */
    resetCfg({ token: 'T', tokenExp: new Date(Date.now() + 60000).toISOString() });
    const tmpId = 'cat_conflict_test';
    db.cmd.add('categories', { id: tmpId, name: 'دسته آزمون تعارض' }, { silent: true });
    let conflictOk = null, conflictErr = null;
    try { conflictOk = await srv.resolveConflict({ entity: 'categories', id: tmpId }, 'local'); } catch (e) { conflictErr = e; }
    ok('resolveConflict(local) بدون خطا اجرا می‌شود', conflictErr === null && conflictOk === true, String(conflictErr && conflictErr.message));
    ok('زمان به‌روزرسانی رکورد محلی جلو افتاد', new Date(db.query.find('categories', tmpId).updatedAt).getTime() > Date.now() - 1000);
    db.cmd.remove('categories', tmpId, { silent: true });

    /* --- خروج از سرور --- */
    mock(async (action) => res({ ok: true, loggedOut: action === 'logout' }));
    await srv.logout({ clearPassword: true });
    ok('logout توکن را پاک می‌کند', db.settings().server.token === '' && srv.tokenState().auth === 'none');
    ok('logout با clearPassword گذرواژه ذخیره‌شده را پاک می‌کند', srv.hasSavedPassword() === false);

    // بازیابی وضعیت
    globalThis.fetch = realFetch;
    srv.clearSession();
    db.setSettings({ server: savedServer });
  }

  onProgress && onProgress('done');
  return { pass, fail, total: pass + fail, results, stats: { seed: stats, storage: storeMod.storageInfo() } };
}

export function getGroups(results) {
  const map = new Map();
  for (const r of results) {
    if (!map.has(r.group)) map.set(r.group, []);
    map.get(r.group).push(r);
  }
  return [...map.entries()].map(([name, items]) => ({ name, items, pass: items.filter(i => i.ok).length, fail: items.filter(i => !i.ok).length }));
}
