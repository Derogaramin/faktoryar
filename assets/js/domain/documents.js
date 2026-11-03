/**
 * فاکتوریار — موتور اسناد (فاکتور فروش/خرید، مرجوعی، پیش‌فاکتور)
 * چرخه حیات: پیش‌نویس → تأیید (ثبت گردش انبار و مالی) → ویرایش/ابطال (برگشت گردش)
 */
import { query, cmd, touch, emit, repo, settings, nextDocNumber, log } from '../data/db.js';
import { uid, clone, compact } from '../utils/helpers.js';
import { toNumber, round } from '../utils/numbers.js';
import { jFormat, parseJalali, cmpJalali } from '../utils/jalaali.js';
import { computeDoc, normalizeItem } from './costing.js';
import { postMovements, unpostByRef, getStock, unitCost, ensureIndex } from './inventory.js';
import { DOC_TYPES } from '../data/defaults.js';
import { assertOpen } from './period.js';
import { taxUid } from '../utils/helpers.js';

/* ---------------- ساخت سند ---------------- */

export function buildDoc(type, data = {}) {
  const st = settings();
  const meta = DOC_TYPES[type];
  if (!meta) throw new Error('نوع سند نامعتبر: ' + type);
  const date = data.date || jFormat(new Date());
  const items = (data.items || []).map((raw, i) => {
    const p = raw.productId ? repo.product(raw.productId) : null;
    const it = normalizeItem(raw, p);
    it.rowId = it.rowId || uid('r');
    if (!p) it.isFreeText = true;
    return it;
  }).filter(it => it.name || it.productId);

  const calc = computeDoc(items, {
    discountPercent: data.discountPercent,
    discountAmount: data.discountAmount,
    extraCost: data.extraCost,
    extraCostLabel: data.extraCostLabel,
    paid: data.paid,
    vatEnabled: data.vatEnabled !== undefined ? data.vatEnabled : st.tax.vatEnabled,
  });

  const doc = {
    id: data.id || uid('doc_'),
    type,
    typeLabel: meta.label,
    docNumber: data.docNumber || '',
    taxUid: data.taxUid || taxUid(),
    status: data.status || 'draft',
    date,
    dueDate: data.dueDate || '',
    partyId: data.partyId || '',
    warehouseId: data.warehouseId || repo.defaultWarehouseId(),
    items: calc.rows.map(r => ({
      rowId: r.rowId, productId: r.productId, variantId: r.variantId || '', variantName: r.variantName || '',
      code: r.code, name: r.name, displayName: r.displayName || r.name, unit: r.unit,
      qty: r.qty, price: r.price, cost: r.cost, weight: r.weight || 0,
      discountPercent: r.discountPercent, discountAmount: r.discountAmount,
      discountTotal: r.discountTotal, taxRate: r.taxRate,
      gross: r.gross, net: r.net, vat: r.vat, total: r.total, note: r.note || '',
    })),
    calc: {
      sumGross: calc.sumGross, totalDiscount: calc.totalDiscount, docDiscount: calc.docDiscount,
      discountPercent: toNumber(data.discountPercent, 0), discountAmount: toNumber(data.discountAmount, 0),
      totalNet: calc.totalNet, totalVat: calc.totalVat, vatRate: calc.effectiveVatRate,
      extraCost: calc.extraCost, extraCostLabel: calc.extraCostLabel,
      total: calc.total, paid: calc.paid, balance: calc.balance, totalQty: calc.totalQty,
    },
    paymentMethod: data.paymentMethod || st.invoice.defaultPaymentMethod || 'cash',
    accountId: data.accountId || '',
    note: data.note || '',
    description: data.description || '',
    sellerNote: data.sellerNote || '',
    createdBy: data.createdBy || (st.security.activeUserId || 'local'),
    linkedDocId: data.linkedDocId || '',
    confirmedAt: data.confirmedAt || '',
    tags: data.tags || [],
  };
  return compact(doc);
}

/** محاسبه زنده برای پیش‌نمایش فرم */
export function previewCalc(type, data) {
  return computeDoc((data.items || []).map(i => normalizeItem(i, i.productId ? repo.product(i.productId) : null)), data);
}

/* ---------------- ذخیره / ویرایش ---------------- */

export function saveDoc(type, data, { confirm = false } = {}) {
  const existing = data.id ? repo.document(data.id) : null;
  assertOpen(data.date || (existing && existing.date) || '', 'ثبت یا ویرایش سند');
  const doc = buildDoc(type, { ...data, id: existing ? existing.id : undefined, docNumber: existing ? existing.docNumber : undefined });

  // کنترل موجودی
  const stockIssues = checkStock(type, doc);
  const st = settings();
  if (stockIssues.length && st.inventory.blockOversell && (confirm || doc.status === 'confirmed')) {
    throw new Error('موجودی ناکافی: ' + stockIssues.map(s => `${s.name} (موجودی ${s.stock}، درخواست ${s.need})`).join('، '));
  }

  if (existing) {
    if (existing.status === 'confirmed') {
      unpostByRef(existing.id, 'edit');
      removeDocPayments(existing.id);
    }
    doc.docNumber = existing.docNumber || doc.docNumber;
    doc.taxUid = existing.taxUid || doc.taxUid;
    doc.createdAt = existing.createdAt;
    doc.status = confirm ? 'confirmed' : (data.status || existing.status);
    cmd.update('documents', existing.id, doc, { silent: true });
    log('ویرایش سند', 'documents', existing.id, `${DOC_TYPES[type].label} ${doc.docNumber}`);
  } else {
    if (!doc.docNumber) {
      const n = nextDocNumber(type, doc.date);
      doc.docNumber = n.docNumber;
    }
    doc.status = confirm ? 'confirmed' : 'draft';
    cmd.add('documents', doc, { silent: true });
    log('ایجاد سند', 'documents', doc.id, `${DOC_TYPES[type].label} ${doc.docNumber}`);
  }

  if (doc.status === 'confirmed') {
    doc.confirmedAt = new Date().toISOString();
    postDoc(doc);
    cmd.update('documents', doc.id, { confirmedAt: doc.confirmedAt }, { silent: true });
  }
  touch(true);
  emit('change:documents', { action: existing ? 'update' : 'add', record: doc });
  emit('docs-changed', { type });
  return { doc, stockIssues };
}

/** ثبت اثرات انباری و مالی سند تأییدشده */
export function postDoc(doc) {
  ensureIndex();
  const meta = DOC_TYPES[doc.type];
  if (!meta || !meta.stockSign) return;
  const moves = [];
  for (const it of doc.items || []) {
    if (!it.productId) continue;
    const p = repo.product(it.productId);
    if (p && p.type === 'service') continue;
    const q = Math.abs(toNumber(it.qty));
    if (!q) continue;
    // بهای ورودی خرید = قیمت مؤثر خط پس از تخفیف (net ÷ qty) تا میانگین موزون صحیح باشد
    let cost = unitCost(it.productId, doc.warehouseId, it.variantId || '');
    if (doc.type === 'purchase') cost = toNumber(it.qty) ? round(toNumber(it.net) / toNumber(it.qty), 4) : toNumber(it.price);
    if (!cost) cost = toNumber(it.cost || 0);
    moves.push({
      date: doc.date,
      type: doc.type,
      productId: it.productId,
      variantId: it.variantId || '',
      warehouseId: doc.warehouseId,
      signed: true,
      qty: meta.stockSign * q,
      unitCost: cost,
      refId: doc.id,
      refNumber: doc.docNumber,
      refType: doc.type,
      partyId: doc.partyId,
      note: `${meta.label} ${doc.docNumber}`,
    });
  }
  postMovements(moves);
  // ثبت مبلغ پرداختی سند
  if (toNumber(doc.calc.paid) !== 0) addDocPayment(doc);
}

export function unpostDoc(doc) {
  unpostByRef(doc.id, 'cancelled');
  removeDocPayments(doc.id);
}

/* ---------------- پرداخت‌های چسبیده به سند ---------------- */

export function addDocPayment(doc) {
  const amount = toNumber(doc.calc.paid);
  if (!amount) return null;
  const isSale = doc.type === 'sale' || doc.type === 'proforma';
  const isReturn = doc.type.includes('return');
  let type;
  if (isSale) type = isReturn ? 'payment' : 'receipt';
  else type = isReturn ? 'receipt' : 'payment';
  const rec = {
    id: uid('fin_'),
    docNumber: '',
    type,
    date: doc.date,
    partyId: doc.partyId,
    accountId: doc.accountId || '',
    amount: Math.abs(amount),
    method: doc.paymentMethod || 'cash',
    reference: '',
    docId: doc.id,
    category: '',
    note: `تسویه ${DOC_TYPES[doc.type].label} ${doc.docNumber}`,
    auto: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  cmd.add('finance', rec, { silent: true });
  return rec;
}

export function removeDocPayments(docId) {
  const list = query.where('finance', f => f.docId === docId && f.auto);
  for (const f of list) cmd.remove('finance', f.id, { silent: true });
  return list.length;
}

export function docPayments(docId) { return query.where('finance', f => f.docId === docId); }

/* ---------------- تغییر وضعیت ---------------- */

export function confirmDoc(id) {
  const doc = repo.document(id);
  if (!doc) throw new Error('سند یافت نشد');
  if (doc.status === 'confirmed') return doc;
  assertOpen(doc.date, 'تأیید سند');
  const st = settings();
  const issues = checkStock(doc.type, doc);
  if (issues.length && st.inventory.blockOversell) {
    throw new Error('موجودی ناکافی: ' + issues.map(s => s.name).join('، '));
  }
  postDoc(doc);
  cmd.update('documents', id, { status: 'confirmed', confirmedAt: new Date().toISOString() }, { silent: true });
  log('تأیید سند', 'documents', id, `${DOC_TYPES[doc.type].label} ${doc.docNumber}`);
  touch(true);
  emit('change:documents', { action: 'confirm', record: repo.document(id) });
  emit('docs-changed', { type: doc.type });
  return repo.document(id);
}

export function cancelDoc(id, reason = '') {
  const doc = repo.document(id);
  if (!doc) throw new Error('سند یافت نشد');
  assertOpen(doc.date, 'ابطال سند');
  if (doc.status !== 'confirmed') {
    cmd.update('documents', id, { status: 'cancelled', cancelReason: reason }, { silent: true });
  } else {
    unpostDoc(doc);
    cmd.update('documents', id, { status: 'cancelled', cancelReason: reason, cancelledAt: new Date().toISOString() }, { silent: true });
  }
  log('ابطال سند', 'documents', id, `${DOC_TYPES[doc.type].label} ${doc.docNumber} ${reason ? '— ' + reason : ''}`);
  touch(true);
  emit('change:documents', { action: 'cancel', record: repo.document(id) });
  emit('docs-changed', { type: doc.type });
  return repo.document(id);
}

export function restoreDoc(id) {
  const doc = repo.document(id);
  if (!doc || doc.status !== 'cancelled') throw new Error('فقط سند باطل‌شده قابل بازگردانی است');
  cmd.update('documents', id, { status: 'draft', cancelReason: '', cancelledAt: '' }, { silent: true });
  touch(true);
  emit('change:documents', { action: 'restore', record: repo.document(id) });
  return repo.document(id);
}

export function duplicateDoc(id, { date = jFormat(new Date()), status = 'draft' } = {}) {
  const src = repo.document(id);
  if (!src) throw new Error('سند یافت نشد');
  const copy = buildDoc(src.type, { ...clone(src), id: undefined, docNumber: '', date, status, paid: 0, confirmedAt: '' });
  const n = nextDocNumber(src.type, copy.date);
  copy.docNumber = n.docNumber;
  copy.linkedDocId = src.id;
  cmd.add('documents', copy, { silent: true });
  if (status === 'confirmed') { postDoc(copy); cmd.update('documents', copy.id, { status: 'confirmed', confirmedAt: new Date().toISOString() }, { silent: true }); }
  log('کپی سند', 'documents', copy.id, `از ${src.docNumber} → ${copy.docNumber}`);
  touch(true);
  emit('change:documents', { action: 'add', record: copy });
  return copy;
}

export function convertProforma(id, date = jFormat(new Date())) {
  const src = repo.document(id);
  if (!src || src.type !== 'proforma') throw new Error('فقط پیش‌فاکتور قابل تبدیل است');
  const doc = buildDoc('sale', { ...clone(src), id: undefined, docNumber: '', date, status: 'draft', linkedDocId: src.id });
  const n = nextDocNumber('sale', date);
  doc.docNumber = n.docNumber;
  cmd.add('documents', doc, { silent: true });
  cmd.update('documents', src.id, { convertedTo: doc.id, status: 'cancelled', cancelReason: 'تبدیل به فاکتور فروش' }, { silent: true });
  log('تبدیل پیش‌فاکتور', 'documents', doc.id, `${src.docNumber} → ${doc.docNumber}`);
  touch(true);
  emit('change:documents', { action: 'add', record: doc });
  return doc;
}

export function deleteDoc(id, hard = false) {
  const doc = repo.document(id);
  if (!doc) return false;
  assertOpen(doc.date, 'حذف سند');
  if (doc.status === 'confirmed') {
    if (!hard) throw new Error('سند تأییدشده را ابتدا باطل کنید');
    unpostDoc(doc);
  } else {
    unpostByRef(doc.id, 'delete');
    removeDocPayments(doc.id);
  }
  cmd.remove('documents', id, { silent: true });
  log('حذف سند', 'documents', id, `${DOC_TYPES[doc.type].label} ${doc.docNumber}`);
  touch(true);
  emit('change:documents', { action: 'remove', id });
  emit('docs-changed', { type: doc.type });
  return true;
}

/* ---------------- کنترل موجودی ---------------- */

export function checkStock(type, doc) {
  if (type !== 'sale') return [];
  const st = settings();
  if (!st.inventory.warnOversell && !st.inventory.blockOversell) return [];
  const issues = [];
  for (const it of doc.items || []) {
    if (!it.productId) continue;
    const p = repo.product(it.productId);
    if (p && p.type === 'service') continue;
    const stock = getStock(it.productId, doc.warehouseId, it.variantId || '').qty;
    const need = Math.abs(toNumber(it.qty));
    if (need > stock + 1e-6) issues.push({ productId: it.productId, variantId: it.variantId || '', name: it.displayName || it.name, stock, need });
  }
  return issues;
}

/* ---------------- پرس‌وجوها ---------------- */

export function listDocs({ type = '', status = '', from = '', to = '', partyId = '', q = '', sort = 'date', dir = -1, page = 1, limit = 15 } = {}) {
  let items = query.all('documents');
  if (type) items = items.filter(d => Array.isArray(type) ? type.includes(d.type) : d.type === type);
  if (status) items = items.filter(d => d.status === status);
  if (partyId) items = items.filter(d => d.partyId === partyId);
  if (from) items = items.filter(d => parseJalali(d.date) && cmpDate(d.date, from) >= 0);
  if (to) items = items.filter(d => parseJalali(d.date) && cmpDate(d.date, to) <= 0);
  if (q) {
    const s = String(q).toLowerCase();
    items = items.filter(d => {
      if ((d.docNumber || '').toLowerCase().includes(s)) return true;
      const p = repo.party(d.partyId);
      if (p && p.name.toLowerCase().includes(s)) return true;
      return (d.items || []).some(i => (i.name || '').toLowerCase().includes(s) || (i.code || '').toLowerCase().includes(s));
    });
  }
  items.sort((a, b) => dir * (cmpDate(a.date, b.date) || String(a.docNumber).localeCompare(String(b.docNumber))));
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const p = Math.min(Math.max(1, page), pages);
  const slice = items.slice((p - 1) * limit, p * limit).map(enrichDoc);
  return { items: slice, total, pages, page: p, sum: { total: items.reduce((a, d) => a + toNumber(d.calc && d.calc.total), 0) } };
}

export function enrichDoc(doc) {
  if (!doc) return doc;
  return {
    ...doc,
    partyName: repo.partyName(doc.partyId),
    warehouseName: repo.warehouseName(doc.warehouseId),
    typeName: (DOC_TYPES[doc.type] || {}).label || doc.type,
    statusLabel: { draft: 'پیش‌نویس', confirmed: 'تأییدشده', cancelled: 'باطل‌شده' }[doc.status] || doc.status,
    paymentsSum: docPayments(doc.id).reduce((a, f) => a + toNumber(f.amount), 0),
  };
}

export function getDoc(id) { return enrichDoc(repo.document(id)); }

export function docByNumber(num) { return enrichDoc(query.first('documents', d => d.docNumber === String(num).trim())); }

// رفع نقد ۰۱-۵-۴: cmpDate محلی حذف و با cmpJalali مشترک از utils/jalaali.js جایگزین شد.
// این تابع اکنون در domain/finance.js، reports/index.js و reports/ledger.js نیز به‌کار می‌رود.
// استفاده: const cmpDate = cmpJalali;

/** آمار سریع اسناد */
export function docStats({ from, to, type } = {}) {
  let items = query.all('documents').filter(d => d.status === 'confirmed');
  if (type) items = items.filter(d => d.type === type);
  if (from) items = items.filter(d => cmpDate(d.date, from) >= 0);
  if (to) items = items.filter(d => cmpDate(d.date, to) <= 0);
  return {
    count: items.length,
    total: items.reduce((a, d) => a + toNumber(d.calc.total), 0),
    net: items.reduce((a, d) => a + toNumber(d.calc.totalNet), 0),
    vat: items.reduce((a, d) => a + toNumber(d.calc.totalVat), 0),
    discount: items.reduce((a, d) => a + toNumber(d.calc.totalDiscount), 0),
  };
}

// رفع نقد ۰۱-۵-۴: برای حفظ سازگاری با کدهایی که cmpDate را از این ماژول
// import می‌کنند، آن را به‌عنوان نام مستعار cmpJalali صادر می‌کنیم.
const cmpDate = cmpJalali;
export { cmpDate, DOC_TYPES };
