/**
 * فاکتوریار — سرویس چاپ و PDF
 * دو مسیر: ۱) چاپ مرورگر (کیفیت متنی بالا، Save as PDF)
 *           ۲) دانلود مستقیم PDF با html2canvas + jsPDF
 */
import { settings, repo, query } from '../data/db.js';
import { money, num, qty as qtyFmt, toFa, numberToWords, toNumber } from '../utils/numbers.js';
import { jFormat, jalaliToDate } from '../utils/jalaali.js';
import { escapeHtml, taxUid } from '../utils/helpers.js';
import { DOC_TYPES, PAYMENT_METHODS, MOVEMENT_TYPES } from '../data/defaults.js';
import { docPayments } from '../domain/documents.js';
import { barcodeSVG } from '../utils/barcode.js';
import { variantSuffix, variantPrice, activeVariants, normalizeGallery } from '../domain/variants.js';
import { loadPdfStack } from '../utils/vendor-loader.js';

const E = escapeHtml;

/** نرمال‌سازی نام کاغذ برای کلید data-paper (مطابق print.css) */
export function paperKey(p) {
  const s = String(p || 'A4').trim().toLowerCase();
  return s === '80mm' ? '80mm' : s.charAt(0).toUpperCase() + s.slice(1);
}

function faDigitsSetting() { return settings().locale.faDigits; }
const L = (v) => (faDigitsSetting() ? toFa(v) : String(v));
const M = (v, noSym = false) => money(v, { noSymbol: noSym });
const N = (v) => num(v);
const Q = (v) => qtyFmt(v);

/** تبدیل تاریخ شمسی به میلادی برای چاپ دوگانه */
function gregorianOf(jalaliStr) {
  const d = jalaliToDate(jalaliStr);
  if (!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ================= قالب فاکتور ================= */

export function invoiceHTML(doc, opts = {}) {
  const st = settings();
  const p = st.print;
  const company = st.company;
  const party = (opts && opts.party) || repo.party(doc.partyId) || {};
  const typeMeta = DOC_TYPES[doc.type] || { label: doc.type };
  const c = doc.calc || {};
  const isSale = doc.type === 'sale' || doc.type === 'sale_return' || doc.type === 'proforma';
  const payments = docPayments(doc.id);
  const paperClass = opts.paper || p.paper || 'A4';
  const thermal = paperClass === '80mm';
  const title = opts.title || typeMeta.label;

  const rows = (doc.items || []).map((it, i) => `
    <tr>
      <td class="c">${L(i + 1)}</td>
      <td class="c">${E(it.code || '—')}</td>
      <td>${E(it.name)}${it.variantName ? ` <span class="row-variant">${E(it.variantName)}</span>` : ''}${it.note ? `<div class="row-note">${E(it.note)}</div>` : ''}</td>
      <td class="c">${E(it.unit || '')}</td>
      <td class="n">${Q(it.qty)}</td>
      <td class="n">${M(it.price, true)}</td>
      <td class="n">${M(it.discountTotal, true)}</td>
      <td class="n">${M(it.net, true)}</td>
      ${thermal ? '' : `<td class="n c">${L(toNumber(it.taxRate))}٪</td>`}
      <td class="n">${M(it.vat, true)}</td>
      <td class="n b">${M(it.total, true)}</td>
    </tr>`).join('');

  const header = `
  <div class="inv-head">
    <div class="inv-brand">
      ${p.showLogo && company.logo ? `<img class="inv-logo" src="${company.logo}" alt="لوگو"/>` : `<div class="inv-logo-ph">لوگو</div>`}
      <div class="inv-company">
        <h1>${E(company.name)}</h1>
        ${company.legalName && company.legalName !== company.name ? `<div class="mut">${E(company.legalName)}</div>` : ''}
        <div class="mut small">${E([company.phone && 'تلفن: ' + company.phone, company.mobile && 'همراه: ' + company.mobile].filter(Boolean).join(' — '))}</div>
        <div class="mut small">${E(company.address || '')}</div>
        <div class="mut small">${E([
          p.showTaxId && company.nationalId && 'شناسه ملی: ' + company.nationalId,
          p.showTaxId && company.economicCode && 'کد اقتصادی: ' + company.economicCode,
          company.postalCode && 'کد پستی: ' + company.postalCode,
        ].filter(Boolean).join(' — '))}</div>
      </div>
    </div>
    <div class="inv-title">
      <div class="inv-type ${doc.status === 'cancelled' ? 'cancelled' : ''}">${E(title)}</div>
      <table class="kv">
        <tr><th>شماره</th><td>${L(E(doc.docNumber || '—'))}</td></tr>
        <tr><th>تاریخ</th><td>${L(E(doc.date || ''))}</td></tr>
        ${doc.dueDate ? `<tr><th>سررسید</th><td>${L(E(doc.dueDate))}</td></tr>` : ''}
        <tr><th>تاریخ میلادی</th><td>${E(gregorianOf(doc.date))}</td></tr>
        ${doc.taxUid ? `<tr><th>شناسه یکتا</th><td class="mono small" dir="ltr">${E(doc.taxUid)}</td></tr>` : ''}
      </table>
      ${p.showBarcode && doc.taxUid ? `<div class="inv-barcode">${barcodeSVG(doc.taxUid, { module: 1.15, height: 34 })}</div>` : ''}
    </div>
  </div>`;

  const parties = `
  <div class="inv-parties">
    <div class="party">
      <div class="party-t">${isSale ? 'خریدار' : 'فروشنده'}</div>
      <table class="kv2">
        <tr><th>نام</th><td>${E(party.name || '—')}</td></tr>
        ${party.nationalId ? `<tr><th>شناسه ملی/کد ملی</th><td>${L(E(party.nationalId))}</td></tr>` : ''}
        ${party.economicCode ? `<tr><th>کد اقتصادی</th><td>${L(E(party.economicCode))}</td></tr>` : ''}
        ${party.phone || party.mobile ? `<tr><th>تلفن</th><td>${L(E(party.mobile || party.phone))}</td></tr>` : ''}
        ${party.address ? `<tr><th>نشانی</th><td>${E(party.address)}</td></tr>` : ''}
        ${party.postalCode ? `<tr><th>کد پستی</th><td>${L(E(party.postalCode))}</td></tr>` : ''}
      </table>
    </div>
    <div class="party">
      <div class="party-t">${isSale ? 'فروشنده' : 'خریدار'}</div>
      <table class="kv2">
        <tr><th>نام</th><td>${E(company.name)}</td></tr>
        ${company.nationalId ? `<tr><th>شناسه ملی</th><td>${L(E(company.nationalId))}</td></tr>` : ''}
        ${company.economicCode ? `<tr><th>کد اقتصادی</th><td>${L(E(company.economicCode))}</td></tr>` : ''}
        <tr><th>تلفن</th><td>${L(E(company.phone || company.mobile || ''))}</td></tr>
        <tr><th>نشانی</th><td>${E(company.address || '')}</td></tr>
        <tr><th>انبار</th><td>${E((opts && opts.warehouse) || repo.warehouseName(doc.warehouseId))}</td></tr>
      </table>
    </div>
  </div>`;

  const table = `
  <table class="inv-items ${thermal ? 'thermal' : ''}">
    <thead><tr>
      <th class="c">#</th><th class="c">کد</th><th>شرح کالا / خدمت</th><th class="c">واحد</th>
      <th class="n">تعداد</th><th class="n">فی (${E(st.locale.currency)})</th><th class="n">تخفیف</th>
      <th class="n">مبلغ خالص</th>${thermal ? '' : '<th class="n">نرخ مالیات</th>'}<th class="n">مالیات</th><th class="n">جمع کل</th>
    </tr></thead>
    <tbody>${rows || '<tr><td colspan="11" class="c mut">بدون ردیف</td></tr>'}</tbody>
  </table>`;

  const totals = `
  <div class="inv-foot">
    <div class="inv-notes">
      ${doc.description ? `<div class="note-box"><b>شرح:</b> ${E(doc.description)}</div>` : ''}
      ${doc.note ? `<div class="note-box"><b>توضیحات:</b> ${E(doc.note)}</div>` : ''}
      ${p.showFooterText && p.footerText ? `<div class="note-box legal">${E(p.footerText)}</div>` : ''}
      ${p.showTaxId && p.legalText ? `<div class="note-box legal small">${E(p.legalText)}</div>` : ''}
      ${p.showAmountInWords ? `<div class="words">مبلغ قابل پرداخت به حروف: <b>${E(numberToWords(c.total, st.locale.currency))}</b></div>` : ''}
    </div>
    <div class="inv-sums">
      <table class="sums">
        <tr><td>جمع ناخالص</td><td class="n">${M(c.sumGross, true)}</td></tr>
        <tr><td>تخفیفات${toNumber(c.discountPercent) ? ` (${L(toNumber(c.discountPercent))}٪)` : ''}</td><td class="n">− ${M(c.totalDiscount, true)}</td></tr>
        <tr><td>جمع خالص</td><td class="n">${M(c.totalNet, true)}</td></tr>
        ${toNumber(c.totalVat) ? `<tr><td>${E(st.tax.vatName || 'مالیات بر ارزش افزوده')}</td><td class="n">${M(c.totalVat, true)}</td></tr>` : ''}
        ${toNumber(c.extraCost) ? `<tr><td>${E(c.extraCostLabel || 'هزینه جانبی')}</td><td class="n">${M(c.extraCost, true)}</td></tr>` : ''}
        <tr class="grand"><td>مبلغ قابل پرداخت</td><td class="n">${M(c.total, true)}</td></tr>
        <tr><td>پرداخت‌شده</td><td class="n">${M(c.paid, true)}</td></tr>
        <tr class="${toNumber(c.balance) > 0 ? 'due' : ''}"><td>مانده</td><td class="n">${M(c.balance, true)}</td></tr>
      </table>
      <div class="pay-meta">
        <span>روش تسویه: <b>${E((PAYMENT_METHODS.find(m => m.id === doc.paymentMethod) || {}).label || doc.paymentMethod || '—')}</b></span>
        ${doc.accountId ? `<span>حساب: <b>${E(repo.accountName(doc.accountId))}</b></span>` : ''}
      </div>
    </div>
  </div>`;

  const paymentsBlock = payments.length ? `
  <div class="pay-list">
    <div class="pl-title">جزئیات تسویه</div>
    <table class="inv-items">
      <thead><tr><th class="c">ردیف</th><th>تاریخ</th><th>روش</th><th>مرجع</th><th class="n">مبلغ</th></tr></thead>
      <tbody>${payments.map((f, i) => `<tr>
        <td class="c">${L(i + 1)}</td><td>${L(E(f.date))}</td>
        <td>${E((PAYMENT_METHODS.find(m => m.id === f.method) || {}).label || f.method)}</td>
        <td>${E(f.reference || '—')}</td><td class="n">${M(f.amount, true)}</td></tr>`).join('')}</tbody>
    </table>
  </div>` : '';

  const signatures = `
  <div class="inv-sign">
    <div class="sign-box"><span>مهر و امضای فروشنده</span>${p.showStamp && company.stamp ? `<img src="${company.stamp}" class="stamp" alt="مهر"/>` : ''}</div>
    <div class="sign-box"><span>مهر و امضای خریدار</span></div>
    <div class="sign-box"><span>تحویل‌گیرنده</span></div>
  </div>`;

  const meta = `
  <div class="inv-meta">
    <span>وضعیت: <b>${E({ draft: 'پیش‌نویس', confirmed: 'تأییدشده', cancelled: 'باطل‌شده' }[doc.status] || doc.status)}</b></span>
    <span>زمان چاپ: <b>${L(jFormat(new Date(), true))}</b></span>
    <span>نرم‌افزار: <b>فاکتوریار</b></span>
  </div>`;

  const copies = Math.max(1, Number(opts.copies || p.copies || 1));
  const copyTitles = opts.copyTitles && opts.copyTitles.length ? opts.copyTitles : ['نسخه فروشنده', 'نسخه خریدار', 'نسخه انبار', 'نسخه بایگانی'];

  /** ساخت یک برگه کامل */
  function buildSheet(copyIndex) {
    const badge = copies > 1
      ? `<div class="copy-badge">${E(copyTitles[copyIndex] || ('نسخه ' + (copyIndex + 1)))}</div>`
      : '';
    return `<div class="sheet rtl-doc" data-paper="${E(paperKey(paperClass))}" dir="rtl">
    ${doc.status === 'cancelled' ? '<div class="watermark">باطل‌شده</div>' : ''}
    ${doc.status === 'draft' ? '<div class="watermark light">پیش‌نویس</div>' : ''}
    ${badge}
    ${header}
    ${parties}
    ${table}
    ${totals}
    ${paymentsBlock}
    ${p.showSignature ? signatures : ''}
    ${meta}
  </div>`;
  }

  if (copies === 1) return buildSheet(0);
  const all = [];
  for (let i = 0; i < copies; i++) all.push(buildSheet(i));
  return `<div class="copies">${all.join('')}</div>`;
}

/* ================= قالب‌های عمومی ================= */

export function genericDocHTML(title, { subtitle = '', info = [], columns = [], rows = [], footer = '', totals = null, sign = false, paper = '' } = {}) {
  const st = settings();
  const company = st.company;
  const infoHtml = info.filter(Boolean).map(([k, v]) => `<tr><th>${E(k)}</th><td>${v}</td></tr>`).join('');
  const head = columns.map(c => `<th class="${c.align === 'left' ? 'l' : c.align === 'center' ? 'c' : 'n'}">${E(c.label)}</th>`).join('');
  const body = rows.map((r, i) => `<tr>${columns.map(c => {
    const v = typeof c.value === 'function' ? c.value(r, i) : r[c.key];
    return `<td class="${c.align === 'left' ? 'l' : c.align === 'center' ? 'c' : 'n'}">${v ?? ''}</td>`;
  }).join('')}</tr>`).join('');
  const totalRow = totals ? `<tfoot><tr>${columns.map((c, i) => `<td class="${c.align === 'left' ? 'l' : c.align === 'center' ? 'c' : 'n'} ${i === 0 ? 'b' : ''}">${totals[i] ?? ''}</td>`).join('')}</tr></tfoot>` : '';

  return `<div class="sheet rtl-doc report-sheet" data-paper="${E(paperKey(paper || settings().print.paper || 'A4'))}" dir="rtl">
    <div class="rep-head">
      ${st.print.showLogo && company.logo ? `<img class="inv-logo" src="${company.logo}" alt="لوگو"/>` : ''}
      <div>
        <h1>${E(company.name)}</h1>
        <div class="rep-title">${E(title)}</div>
        ${subtitle ? `<div class="mut small">${E(subtitle)}</div>` : ''}
      </div>
      <div class="rep-date small mut">تاریخ چاپ: ${L(jFormat(new Date(), true))}</div>
    </div>
    ${infoHtml ? `<table class="kv2 rep-info">${infoHtml}</table>` : ''}
    <table class="inv-items rep-table">
      <thead><tr>${head}</tr></thead>
      <tbody>${body || `<tr><td colspan="${columns.length || 1}" class="c mut">داده‌ای یافت نشد</td></tr>`}</tbody>
      ${totalRow}
    </table>
    ${footer ? `<div class="note-box legal">${footer}</div>` : ''}
    ${sign ? `<div class="inv-sign"><div class="sign-box"><span>تهیه‌کننده</span></div><div class="sign-box"><span>تأییدکننده</span></div></div>` : ''}
  </div>`;
}

export function receiptHTML(record, kind = 'receipt') {
  const st = settings();
  const isReceipt = kind === 'receipt';
  const party = repo.party(record.partyId) || {};
  const account = repo.account(record.accountId) || {};
  return `<div class="sheet rtl-doc" data-paper="A5" dir="rtl">
    <div class="inv-head">
      <div class="inv-brand">
        ${st.print.showLogo && st.company.logo ? `<img class="inv-logo" src="${st.company.logo}" alt="لوگو"/>` : ''}
        <div class="inv-company"><h1>${E(st.company.name)}</h1>
        <div class="mut small">${E(st.company.phone || '')} — ${E(st.company.address || '')}</div></div>
      </div>
      <div class="inv-title">
        <div class="inv-type">${isReceipt ? 'رسید دریافت وجه' : 'رسید پرداخت وجه'}</div>
        <table class="kv">
          <tr><th>شماره</th><td>${L(E(record.docNumber))}</td></tr>
          <tr><th>تاریخ</th><td>${L(E(record.date))}</td></tr>
        </table>
      </div>
    </div>
    <div class="receipt-body">
      <table class="kv2">
        <tr><th>${isReceipt ? 'دریافت از' : 'پرداخت به'}</th><td>${E(party.name || '—')}</td></tr>
        ${party.nationalId ? `<tr><th>شناسه ملی</th><td>${L(E(party.nationalId))}</td></tr>` : ''}
        <tr><th>مبلغ</th><td class="b">${M(record.amount)}</td></tr>
        <tr><th>به حروف</th><td>${E(numberToWords(record.amount, st.locale.currency))}</td></tr>
        <tr><th>بابت</th><td>${E(record.note || (record.docId ? 'تسویه فاکتور' : '—'))}</td></tr>
        <tr><th>روش تسویه</th><td>${E((PAYMENT_METHODS.find(m => m.id === record.method) || {}).label || record.method || '—')}</td></tr>
        ${account.name ? `<tr><th>حساب</th><td>${E(account.name)}</td></tr>` : ''}
        ${record.reference ? `<tr><th>مرجع/شماره پیگیری</th><td>${L(E(record.reference))}</td></tr>` : ''}
        ${record.chequeDate ? `<tr><th>تاریخ چک</th><td>${L(E(record.chequeDate))}</td></tr>` : ''}
      </table>
    </div>
    <div class="inv-sign"><div class="sign-box"><span>امضای دریافت‌کننده</span></div><div class="sign-box"><span>امضای پرداخت‌کننده</span></div></div>
    <div class="inv-meta"><span>زمان چاپ: <b>${L(jFormat(new Date(), true))}</b></span><span>نرم‌افزار: <b>فاکتوریار</b></span></div>
  </div>`;
}

export function productionHTML(order) {
  const st = settings();
  const cols = [
    { label: '#', align: 'center', value: (r, i) => L(i + 1) },
    { label: 'کد', align: 'center', key: 'code' },
    { label: 'شرح مواد', align: 'left', key: 'name' },
    { label: 'واحد', align: 'center', key: 'unit' },
    { label: 'مقدار', align: 'right', value: r => Q(r.qty) },
    { label: 'بهای واحد', align: 'right', value: r => M(r.unitCost, true) },
    { label: 'مبلغ', align: 'right', value: r => M(r.amount, true) },
  ];
  const rows = (order.materials || []).map(m => ({ ...m, code: (repo.product(m.productId) || {}).code || '' }));
  return genericDocHTML(`برگه تولید ${order.orderNumber}`, {
    subtitle: order.productName,
    info: [
      ['شماره برگه', L(E(order.orderNumber))], ['تاریخ', L(E(order.date))],
      ['محصول خروجی', E(order.productName)], ['تعداد تولید', Q(order.qty)],
      ['ضایعات', Q(order.scrapQty)], ['تحویل به انبار', E(repo.warehouseName(order.warehouseId))],
      ['انبار مصرف', E(repo.warehouseName(order.sourceWarehouseId))], ['سری ساخت', L(E(order.batchNo || '—'))],
      ['بهای مواد', M(order.materialCost, true)], ['دستمزد مستقیم', M(order.labor, true)],
      ['سربار', M(toNumber(order.overhead) + toNumber(order.otherCost), true)], ['بهای تمام‌شده', M(order.totalCost, true)],
      ['بهای هر واحد', M(order.unitCost, true)], ['وضعیت', E({ draft: 'پیش‌نویس', confirmed: 'تأییدشده', cancelled: 'باطل‌شده' }[order.status])],
    ],
    columns: cols, rows,
    footer: order.note ? E(order.note) : '',
    sign: true,
  });
}

export function stockMovementHTML(movement, product) {
  const st = settings();
  const isIn = toNumber(movement.qty) > 0;
  const before = toNumber(movement.balanceQty) - toNumber(movement.qty);
  return genericDocHTML(isIn ? 'رسید انبار' : 'حواله انبار', {
    subtitle: `${product ? product.name : '—'} • ${repo.warehouseName(movement.warehouseId)}`,
    info: [
      ['تاریخ', L(E(movement.date))],
      ['نوع گردش', E((MOVEMENT_TYPES[movement.type] || {}).label || movement.type)],
      ['انبار', E(repo.warehouseName(movement.warehouseId))],
      ['کد کالا', L(E(product ? product.code || '—' : '—'))],
      ['واحد', E(product ? product.unit || '—' : '—')],
      ['بهای واحد', M(movement.unitCost, true)],
      ['شماره مرجع', L(E(movement.refNumber || '—'))],
      ['زمان ثبت', E(movement.ts ? jFormat(new Date(movement.ts), true) : '—')],
    ],
    columns: [
      { label: 'شرح', align: 'left', value: () => E(product ? product.name : '—') },
      { label: 'موجودی پیش از عملیات', align: 'right', value: () => Q(before) },
      { label: isIn ? 'مقدار ورود' : 'مقدار خروج', align: 'right', value: () => Q(Math.abs(toNumber(movement.qty))) },
      { label: 'موجودی پس از عملیات', align: 'right', value: () => `<b>${Q(movement.balanceQty)}</b>` },
      { label: 'بهای واحد', align: 'right', value: () => M(movement.unitCost, true) },
      { label: 'ارزش کل', align: 'right', value: () => `<b>${M(movement.amount, true)}</b>` },
    ],
    rows: [{}],
    footer: movement.note ? `شرح: ${E(movement.note)}` : '',
    sign: true,
    paper: st.print.paper === '80mm' ? 'A5' : 'A5',
  });
}

/** برچسب کالا (برای چاپ روی بسته‌بندی/قفسه) با بارکد */
/**
 * برچسب کالا — تنوع‌آگاه.
 * برای کالای متغیر، یک برچسب به ازای هر تنوع فعال چاپ می‌شود
 * (با بارکد، SKU و قیمت فروش همان تنوع).
 * @param {Array} products
 * @param {Object} opts {copies, variantIds:فقط این تنوع‌ها}
 */
export function productLabelsHTML(products, { copies = 1, variantIds = null } = {}) {
  const st = settings();
  const boxes = [];
  const onlyVariants = Array.isArray(variantIds) && variantIds.length ? new Set(variantIds) : null;
  for (const p of products) {
    const vs = activeVariants(p).filter(v => !onlyVariants || onlyVariants.has(v.id));
    if (vs.length) {
      for (const v of vs) {
        const code = v.barcode || v.sku || p.barcode || p.code || '';
        const price = variantPrice(p, v, 'sale');
        const suffix = variantSuffix(v) || v.name || '';
        for (let i = 0; i < copies; i++) {
          boxes.push(`<div class="label-box${v.colorHex ? ' has-color' : ''}"${v.colorHex ? ` style="--lb-color:${E(v.colorHex)}"` : ''}>
            <div class="lb-name">${E(p.name || '')}</div>
            <div class="lb-variant">${E(suffix)}</div>
            <div class="lb-meta">${price ? M(price, true) : ''}${v.sku ? ` • <span dir="ltr">${E(v.sku)}</span>` : ''}</div>
            ${code ? barcodeSVG(code, { module: 1.1, height: 30 }) : ''}
          </div>`);
        }
      }
      continue;
    }
    const code = p.barcode || p.code || '';
    for (let i = 0; i < copies; i++) {
      boxes.push(`<div class="label-box">
        <div class="lb-name">${E(p.name || '')}</div>
        <div class="lb-meta">${E(st.company.name || '')}${p.salePrice ? ' • ' + M(p.salePrice, true) : ''}</div>
        ${code ? barcodeSVG(code, { module: 1.1, height: 30 }) : ''}
      </div>`);
    }
  }
  return `<div class="sheet rtl-doc label-sheet" data-paper="${E(paperKey(st.print.paper || 'A4'))}" dir="rtl">
    <div class="rep-head" style="grid-template-columns:1fr auto">
      <div><h1>${E(st.company.name)}</h1><div class="rep-title">برچسب کالا</div></div>
      <div class="rep-date small mut">تاریخ چاپ: ${L(jFormat(new Date(), true))}</div>
    </div>
    <div class="label-grid">${boxes.join('') || '<div class="mut">کالایی انتخاب نشده است</div>'}</div>
  </div>`;
}

export function printProductLabels(ids, copies = 1, variantIds = null) {
  const products = ids.map(id => repo.product(id)).filter(Boolean);
  if (!products.length) return;
  preview(productLabelsHTML(products, { copies, variantIds }), { title: 'برچسب کالا' });
}

/**
 * برگه معرفی کالا با گالری تصاویر و جدول تنوع‌ها (برای چاپ کاتالوگ/پیش‌فاکتور تصویری)
 */
export function productSheetHTML(productId) {
  const p = repo.product(productId);
  if (!p) return '<div class="mut">کالا یافت نشد</div>';
  const st = settings();
  const gallery = normalizeGallery(p.images);
  const vs = activeVariants(p);
  const imgs = gallery.length
    ? gallery.map((im, i) => `<img class="ps-img${i === 0 ? ' main' : ''}" src="${E(im.dataUrl)}" alt="${E(im.alt || p.name)}"/>`).join('')
    : `<div class="ps-noimg">${E(p.name)}</div>`;
  const rows = vs.length ? vs.map((v, i) => `
    <tr>
      <td class="c">${L(i + 1)}</td>
      <td>${E(variantSuffix(v) || v.name || '')}</td>
      <td class="c" dir="ltr">${E(v.sku || '—')}</td>
      <td class="c" dir="ltr">${E(v.barcode || '—')}</td>
      <td class="n">${M(variantPrice(p, v, 'sale'), true)}</td>
      <td class="c">${E(v.unit || p.unit || '')}</td>
      <td class="n">${toNumber(v.weight) ? L(num(v.weight, 3)) : '—'}</td>
    </tr>`).join('') : `
    <tr><td class="c">۱</td><td>${E(p.name)}</td><td class="c" dir="ltr">${E(p.code || '—')}</td>
        <td class="c" dir="ltr">${E(p.barcode || '—')}</td><td class="n">${M(p.salePrice, true)}</td>
        <td class="c">${E(p.unit || '')}</td><td class="n">${toNumber(p.weight) ? L(num(p.weight, 3)) : '—'}</td></tr>`;
  return `<div class="sheet rtl-doc" data-paper="${E(paperKey(st.print.paper || 'A4'))}" dir="rtl">
    <div class="rep-head" style="grid-template-columns:1fr auto">
      <div><h1>${E(st.company.name)}</h1><div class="rep-title">برگه معرفی کالا</div></div>
      <div class="rep-date small mut">تاریخ چاپ: ${L(jFormat(new Date(), true))}</div>
    </div>
    <div class="ps-body">
      <div class="ps-gallery">${imgs}</div>
      <div class="ps-info">
        <h2>${E(p.name)}</h2>
        <div class="ps-code">کد کالا: <b dir="ltr">${E(p.code || '—')}</b>${p.barcode ? ` • بارکد: <b dir="ltr">${E(p.barcode)}</b>` : ''}</div>
        ${p.note ? `<p class="ps-note">${E(p.note)}</p>` : ''}
        <table class="ps-table"><thead><tr>
          <th class="c">#</th><th>تنوع / مشخصه</th><th class="c">SKU</th><th class="c">بارکد</th>
          <th class="n">قیمت فروش</th><th class="c">واحد</th><th class="n">وزن هر ${E(p.unit || 'واحد')} (کگ)</th>
        </tr></thead><tbody>${rows}</tbody></table>
        ${vs.length ? `<div class="ps-sum small mut">این کالا ${L(vs.length)} تنوع دارد.</div>` : ''}
      </div>
    </div>
    ${st.print.showBarcode && p.barcode ? `<div class="ps-barcode">${barcodeSVG(p.barcode, { module: 1.4, height: 44 })}</div>` : ''}
  </div>`;
}

/** چاپ برگه معرفی کالا */
export function printProductSheet(productId) {
  preview(productSheetHTML(productId), { title: 'برگه معرفی کالا' });
}

/* ================= چاپ و PDF ================= */

let printRoot = null;
function ensureRoot() {
  if (!printRoot) {
    printRoot = document.getElementById('print-root');
    if (!printRoot) {
      printRoot = document.createElement('div');
      printRoot.id = 'print-root';
      document.body.appendChild(printRoot);
    }
  }
  return printRoot;
}

/** نمایش پیش‌نمایش چاپ در مودال */
export function preview(html, { title = 'پیش‌نمایش چاپ', onPrint, onPdf } = {}) {
  const root = ensureRoot();
  root.innerHTML = html;
  root.classList.add('is-preview');
  document.body.classList.add('print-preview-on');

  const overlay = document.createElement('div');
  overlay.className = 'print-overlay';
  overlay.innerHTML = `
    <div class="po-bar no-print">
      <div class="po-title">${E(title)}</div>
      <div class="po-actions">
        <button class="btn btn-soft" data-act="pdf">دانلود PDF</button>
        <button class="btn btn-primary" data-act="print">چاپ</button>
        <button class="btn btn-ghost po-close" data-act="close">بستن</button>
      </div>
    </div>
    <div class="po-body">${html}</div>`;
  overlay.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close' || e.target === overlay) closePreview(overlay);
    if (act === 'print') { doPrint(html); }
    if (act === 'pdf') { (onPdf || (() => exportPDF(html, title)))(html); }
  });
  document.body.appendChild(overlay);
  return overlay;
}

function closePreview(overlay) {
  if (overlay) overlay.remove();
  document.body.classList.remove('print-preview-on');
  const root = document.getElementById('print-root');
  if (root) { root.innerHTML = ''; root.classList.remove('is-preview'); }
}

/** چاپ مستقیم (پنجره چاپ مرورگر → Save as PDF) */
export function doPrint(html, opts = {}) {
  const root = ensureRoot();
  root.innerHTML = html;
  root.dataset.paper = opts.paper || settings().print.paper || 'A4';
  document.body.classList.add('printing');
  const done = () => {
    document.body.classList.remove('printing');
    setTimeout(() => { if (!document.body.classList.contains('print-preview-on')) root.innerHTML = ''; }, 400);
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  setTimeout(() => { window.print(); }, 80);
  setTimeout(done, 1200);
}

/** دانلود PDF با html2canvas + jsPDF (بارگذاری تنبل کتابخانه‌ها) */
export async function exportPDF(html, filename = 'report', opts = {}) {
  try {
    await loadPdfStack();
  } catch (e) {
    alert('بارگذاری کتابخانه PDF ناموفق بود. از گزینه «چاپ» و «Save as PDF» استفاده کنید.');
    return false;
  }
  if (typeof window.jspdf === 'undefined' || typeof html2canvas === 'undefined') {
    alert('کتابخانه PDF بارگذاری نشده است. از گزینه «چاپ» و «Save as PDF» استفاده کنید.');
    return false;
  }
  // ابعاد A4 به میلی‌متر
  const pw = 210, ph = 297;
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const holder = document.createElement('div');
  holder.className = 'pdf-holder';
  holder.innerHTML = html;
  document.body.appendChild(holder);
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await new Promise(r => setTimeout(r, 120));
    const node = holder.querySelector('.sheet') || holder.firstElementChild;
    const canvas = await html2canvas(node, { scale: opts.scale || 2, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: node.scrollWidth });
    const pageHpx = Math.max(1, Math.floor(canvas.width * (ph / pw)));
    const ctxSrc = canvas;
    let y = 0;
    let first = true;
    while (y < ctxSrc.height) {
      const chunkH = Math.min(pageHpx, ctxSrc.height - y);
      const slice = document.createElement('canvas');
      slice.width = ctxSrc.width;
      slice.height = chunkH;
      slice.getContext('2d').drawImage(ctxSrc, 0, y, ctxSrc.width, chunkH, 0, 0, ctxSrc.width, chunkH);
      const sliceImg = slice.toDataURL('image/jpeg', 0.94);
      if (!first) pdf.addPage([pw, ph]);
      const hMm = chunkH * (pw / ctxSrc.width);
      pdf.addImage(sliceImg, 'JPEG', 0, 0, pw, hMm);
      first = false;
      y += chunkH;
    }
    pdf.save(`${filename}-${stampName()}.pdf`);
    return true;
  } catch (e) {
    console.error(e);
    alert('خطا در ساخت PDF: ' + (e.message || e) + '\nاز گزینه چاپ مرورگر استفاده کنید.');
    return false;
  } finally {
    holder.remove();
  }
}

function stampName() { return jFormat(new Date()).replace(/\//g, '-') + '-' + new Date().toTimeString().slice(0, 5).replace(':', ''); }

/* ================= رابط‌های سطح بالا ================= */

export function printInvoice(docId, opts = {}) {
  const doc = repo.document(docId);
  if (!doc) { alert('سند یافت نشد'); return; }
  const html = invoiceHTML(doc, opts);
  if (opts.direct) doPrint(html, opts);
  else preview(html, { title: `${DOC_TYPES[doc.type]?.label || ''} ${doc.docNumber}` });
}

export function downloadInvoicePDF(docId, opts = {}) {
  const doc = repo.document(docId);
  if (!doc) return;
  return exportPDF(invoiceHTML(doc, opts), `invoice-${doc.docNumber}`);
}

export function printReport(config) {
  const html = genericDocHTML(config.title, config);
  if (config.direct) doPrint(html, { paper: 'A4' });
  else preview(html, { title: config.title });
}

export function printReceipt(record, kind = 'receipt') {
  preview(receiptHTML(record, kind), { title: kind === 'receipt' ? 'رسید دریافت' : 'رسید پرداخت' });
}

export function printProduction(order) {
  preview(productionHTML(order), { title: 'برگه تولید ' + order.orderNumber });
}

export function printStockMovement(movementId) {
  const m = query.find('movements', movementId);
  if (!m) return;
  preview(stockMovementHTML(m, repo.product(m.productId)), { title: 'رسید/حواله انبار' });
}

/**
 * چاپ برنامه اقساط (قرارداد فروش اقساطی یا وام)
 * @param {string} id شناسه قرارداد یا وام
 * @param {'contract'|'loan'} kind
 */
export function scheduleSheetHTML(id, kind = 'contract') {
  const st = settings();
  const isLoan = kind === 'loan';
  const rec = isLoan ? query.find('loans', id) : query.find('installmentContracts', id);
  if (!rec) return '<div class="mut">رکورد یافت نشد</div>';
  const list = rec.installments || [];
  const paidSum = list.reduce((a, i) => a + toNumber(i.paid), 0);
  const totalSum = list.reduce((a, i) => a + toNumber(i.amount), 0);
  const remaining = Math.max(0, totalSum - paidSum);
  const who = isLoan ? (rec.lender || ((query.find('parties', rec.partyId) || {}).name || '—')) : ((query.find('parties', rec.partyId) || {}).name || '—');
  const rows = list.map(i => {
    const rem = Math.max(0, toNumber(i.amount) - toNumber(i.paid));
    const status = i.status === 'paid' ? 'پرداخت شده' : i.status === 'waived' ? 'بخشیده شده'
      : i.status === 'partial' ? 'پرداخت جزئی' : i.status === 'overdue' ? 'سررسید گذشته' : 'در انتظار';
    return `<tr>
      <td class="c">${L(i.no)}</td>
      <td class="c">${L(E(i.dueDate))}</td>
      <td class="n">${M(i.principal, true)}</td>
      <td class="n">${M(i.interest, true)}</td>
      <td class="n">${M(i.amount, true)}</td>
      <td class="n">${toNumber(i.paid) ? M(i.paid, true) : '—'}</td>
      <td class="n">${rem ? M(rem, true) : '—'}</td>
      <td class="c">${E(status)}</td>
    </tr>`;
  }).join('');
  return `<div class="sheet rtl-doc" data-paper="${E(paperKey(st.print.paper || 'A4'))}" dir="rtl">
    <div class="rep-head">
      <div><h1>${E(st.company.name)}</h1><div class="rep-title">${isLoan ? 'برنامه بازپرداخت وام' : 'برنامه اقساط فروش'}</div></div>
      <div class="rep-date small">شماره: <b class="num">${E(rec.docNumber || '')}</b><br>تاریخ چاپ: ${L(jFormat(new Date(), true))}</div>
    </div>
    <div class="kv-list" style="margin:10px 0">
      <div class="kv-item"><span>${isLoan ? (rec.kind === 'received' ? 'وام‌دهنده' : 'گیرنده وام') : 'مشتری'}</span><b>${E(who)}</b></div>
      <div class="kv-item"><span>تاریخ شروع</span><b class="num">${L(E(rec.startDate))}</b></div>
      <div class="kv-item"><span>${isLoan ? 'اصل وام' : 'مبلغ قرارداد'}</span><b>${M(isLoan ? rec.principal : rec.amount)}</b></div>
      ${!isLoan && toNumber(rec.downPayment) ? `<div class="kv-item"><span>پیش‌پرداخت</span><b>${M(rec.downPayment)}</b></div>` : ''}
      <div class="kv-item"><span>نرخ سود سالانه</span><b>${L(num(rec.annualRate, 1))}٪</b></div>
      <div class="kv-item"><span>تعداد اقساط</span><b>${L(list.length)}</b></div>
      <div class="kv-item"><span>پرداخت‌شده</span><b>${M(paidSum)}</b></div>
      <div class="kv-item"><span>مانده</span><b>${M(remaining)}</b></div>
    </div>
    <table class="rep-table"><thead><tr>
      <th class="c">قسط</th><th class="c">سررسید</th><th class="n">اصل</th><th class="n">سود</th>
      <th class="n">مبلغ قسط</th><th class="n">پرداخت‌شده</th><th class="n">مانده</th><th class="c">وضعیت</th>
    </tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td colspan="4" class="c b">جمع</td><td class="n b">${M(totalSum, true)}</td>
      <td class="n b">${M(paidSum, true)}</td><td class="n b">${M(remaining, true)}</td><td></td></tr></tfoot></table>
    ${rec.collateral ? `<div class="small" style="margin-top:8px">وثیقه: <b>${E(rec.collateral)}</b></div>` : ''}
    ${rec.guarantor ? `<div class="small">ضامن: <b>${E(rec.guarantor)}</b>${rec.guarantorNationalId ? ' — ' + E(rec.guarantorNationalId) : ''}</div>` : ''}
    ${rec.note ? `<div class="small" style="margin-top:6px">توضیحات: ${E(rec.note)}</div>` : ''}
    ${st.print.showSignature ? `<div class="sign-row"><div>امضای مشتری</div><div>امضای فروشنده/مدیر</div></div>` : ''}
  </div>`;
}

/** چاپ برنامه اقساط/بازپرداخت وام */
export function printScheduleSheet(id, kind = 'contract') {
  preview(scheduleSheetHTML(id, kind), { title: kind === 'loan' ? 'برنامه بازپرداخت وام' : 'برنامه اقساط' });
}

export { closePreview };
