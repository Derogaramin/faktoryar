/**
 * فاکتوریار — موتور مالی (دریافت، پرداخت، هزینه، درآمد، مانده اشخاص و حساب‌ها)
 */
import { query, cmd, touch, emit, repo, settings, log, nextDocNumber } from '../data/db.js';
import { uid } from '../utils/helpers.js';
import { toNumber, round, safeDiv } from '../utils/numbers.js';
import { jFormat, daysBetween, parseJalali, cmpJalali } from '../utils/jalaali.js';
import { FINANCE_TYPES, EXPENSE_CATEGORIES } from '../data/defaults.js';
import { assertOpen } from './period.js';

/* ---------------- ثبت تراکنش مالی ---------------- */

export function addFinance(data) {
  const type = data.type;
  if (!FINANCE_TYPES[type]) throw new Error('نوع تراکنش نامعتبر');
  if (toNumber(data.amount) <= 0) throw new Error('مبلغ باید بزرگ‌تر از صفر باشد');
  // استثنا: تراکنش‌های مربوط به وام، طرف حسابشان خودِ وام (بانک/گیرنده) است
  if ((type === 'receipt' || type === 'payment') && !data.partyId && !data.loanId) throw new Error('انتخاب طرف حساب الزامی است');
  assertOpen(data.date || jFormat(new Date()), 'ثبت تراکنش مالی');

  const docNumber = data.docNumber || nextDocNumber(type, data.date).docNumber;
  const rec = {
    id: data.id || uid('fin_'),
    docNumber,
    type,
    date: data.date || jFormat(new Date()),
    partyId: data.partyId || '',
    accountId: data.accountId || '',
    amount: round(toNumber(data.amount)),
    method: data.method || 'cash',
    reference: data.reference || '',
    chequeDate: data.chequeDate || '',
    docId: data.docId || '',
    category: data.category || '',
    note: data.note || '',
    chequeId: data.chequeId || '',
    bounce: !!data.bounce,
    // ارجاع به وام (برای نگاشت درست در دفتر کل)
    loanId: data.loanId || '',
    loanPart: data.loanPart || '',           // principal | installment | fee
    loanInstallmentNos: Array.isArray(data.loanInstallmentNos) ? data.loanInstallmentNos : [],
    installmentId: data.installmentId || '',  // ارجاع به قرارداد فروش اقساطی
    auto: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (data.id && query.find('finance', data.id)) cmd.update('finance', data.id, rec, { silent: true });
  else cmd.add('finance', rec, { silent: true });
  log(data.id ? 'ویرایش تراکنش مالی' : 'ثبت تراکنش مالی', 'finance', rec.id, `${FINANCE_TYPES[type].label} ${rec.docNumber}`);
  touch(true);
  emit('change:finance', { action: data.id ? 'update' : 'add', record: rec });
  return rec;
}

export function updateFinance(id, patch) {
  const cur = query.find('finance', id);
  assertOpen((patch && patch.date) || (cur && cur.date) || '', 'ویرایش تراکنش مالی');
  const rec = cmd.update('finance', id, patch);
  touch(true);
  emit('change:finance', { action: 'update', record: rec });
  return rec;
}

export function removeFinance(id) {
  const rec = query.find('finance', id);
  if (rec) assertOpen(rec.date, 'حذف تراکنش مالی');
  cmd.remove('finance', id, { silent: true });
  log('حذف تراکنش مالی', 'finance', id, rec ? `${FINANCE_TYPES[rec.type].label} ${rec.amount}` : '');
  touch(true);
  emit('change:finance', { action: 'remove', id });
  return true;
}

export function listFinance({ type = '', partyId = '', accountId = '', from = '', to = '', q = '', page = 1, limit = 20 } = {}) {
  let items = query.all('finance');
  if (type) items = items.filter(f => Array.isArray(type) ? type.includes(f.type) : f.type === type);
  if (partyId) items = items.filter(f => f.partyId === partyId);
  if (accountId) items = items.filter(f => f.accountId === accountId);
  if (from) items = items.filter(f => cmp(f.date, from) >= 0);
  if (to) items = items.filter(f => cmp(f.date, to) <= 0);
  if (q) {
    const s = String(q).toLowerCase();
    items = items.filter(f => (f.docNumber || '').toLowerCase().includes(s) || (f.reference || '').toLowerCase().includes(s) ||
      (f.note || '').toLowerCase().includes(s) || (repo.party(f.partyId)?.name || '').toLowerCase().includes(s));
  }
  items.sort((a, b) => cmp(b.date, a.date) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const p = Math.min(Math.max(1, page), pages);
  return {
    items: items.slice((p - 1) * limit, p * limit).map(enrich),
    all: items.map(enrich), total, pages, page: p,
  };
}

export function enrich(f) {
  return {
    ...f,
    typeLabel: (FINANCE_TYPES[f.type] || {}).label || f.type,
    partyName: f.partyId ? repo.partyName(f.partyId) : '—',
    accountName: f.accountId ? repo.accountName(f.accountId) : '—',
    categoryLabel: (EXPENSE_CATEGORIES.find(c => c.id === f.category) || {}).label || f.category || '',
    signed: round(toNumber(f.amount) * (FINANCE_TYPES[f.type]?.sign || 1)),
  };
}

// رفع نقد ۰۱-۵-۴: cmp محلی حذف و با cmpJalali مشترک از utils/jalaali.js جایگزین شد.
// این الگو در domain/documents.js (cmpDate)، reports/index.js و reports/ledger.js
// نیز تکرار شده بود. اکنون همه از منبع واحد cmpJalali استفاده می‌کنند.
const cmp = cmpJalali;

/* ---------------- مانده اشخاص ---------------- */

/**
 * مانده حساب یک طرف حساب
 * مثبت = بدهکار به ما (مطالبات) / منفی = بستانکار (بدهی ما)
 */
export function partyBalance(partyId, { until = '' } = {}) {
  const p = repo.party(partyId);
  if (!p) return 0;
  let bal = toNumber(p.balanceOpening, 0) * (p.balanceSign === 'credit' ? -1 : 1);
  for (const d of query.where('documents', d => d.partyId === partyId && d.status === 'confirmed' && d.type !== 'proforma')) {
    if (until && cmp(d.date, until) > 0) continue;
    const t = toNumber(d.calc.total);
    if (d.type === 'sale') bal += t;
    else if (d.type === 'sale_return') bal -= t;
    else if (d.type === 'purchase') bal -= t;
    else if (d.type === 'purchase_return') bal += t;
  }
  for (const f of query.where('finance', f => f.partyId === partyId)) {
    if (until && cmp(f.date, until) > 0) continue;
    if (f.type === 'receipt') bal -= toNumber(f.amount);
    else if (f.type === 'payment') bal += toNumber(f.amount);
  }
  return round(bal);
}

export function partyStatement(partyId, { from = '', to = '' } = {}) {
  const p = repo.party(partyId);
  if (!p) return [];
  const rows = [];
  const opening = round(toNumber(p.balanceOpening, 0) * (p.balanceSign === 'credit' ? -1 : 1));
  let bal = opening;
  rows.push({ date: from || '—', title: 'مانده ابتدای دوره', debit: opening > 0 ? opening : 0, credit: opening < 0 ? -opening : 0, balance: bal, kind: 'opening' });

  const docs = query.where('documents', d => d.partyId === partyId && d.status === 'confirmed' && d.type !== 'proforma')
    .filter(d => (!from || cmp(d.date, from) >= 0) && (!to || cmp(d.date, to) <= 0));
  const fins = query.where('finance', f => f.partyId === partyId)
    .filter(f => (!from || cmp(f.date, from) >= 0) && (!to || cmp(f.date, to) <= 0));

  const events = [
    ...docs.map(d => ({ date: d.date, kind: 'doc', ref: d })),
    ...fins.map(f => ({ date: f.date, kind: 'fin', ref: f })),
  ].sort((a, b) => cmp(a.date, b.date));

  for (const e of events) {
    let debit = 0, credit = 0, title = '';
    if (e.kind === 'doc') {
      const d = e.ref, t = toNumber(d.calc.total);
      title = d.docNumber + ' — ' + ({ sale: 'فاکتور فروش', sale_return: 'مرجوعی فروش', purchase: 'فاکتور خرید', purchase_return: 'مرجوعی خرید' }[d.type] || d.type);
      if (d.type === 'sale' || d.type === 'purchase_return') debit = t; else credit = t;
    } else {
      const f = e.ref, t = toNumber(f.amount);
      title = f.docNumber + ' — ' + (FINANCE_TYPES[f.type]?.label || f.type);
      if (f.type === 'receipt') credit = t; else debit = t;
    }
    bal = round(bal + debit - credit);
    rows.push({ date: e.date, title, debit, credit, balance: bal, kind: e.kind });
  }
  return rows;
}

/** فهرست طرف‌حساب‌ها با مانده */
export function partiesWithBalance({ type = '', q = '' } = {}) {
  let list = repo.parties(type);
  if (q) {
    const s = String(q).toLowerCase();
    list = list.filter(p => (p.name || '').toLowerCase().includes(s) || (p.code || '').toLowerCase().includes(s) || (p.mobile || '').includes(s) || (p.phone || '').includes(s));
  }
  return list.map(p => {
    const bal = partyBalance(p.id);
    return {
      ...p,
      balance: bal,
      isDebtor: bal > 0,
      lastDoc: lastDocOf(p.id),
      creditUsed: toNumber(p.creditLimit) ? round((bal / toNumber(p.creditLimit)) * 100) : 0,
      overLimit: toNumber(p.creditLimit) > 0 && bal > toNumber(p.creditLimit),
    };
  }).sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
}

function lastDocOf(partyId) {
  const docs = query.where('documents', d => d.partyId === partyId && d.status === 'confirmed')
    .sort((a, b) => cmp(b.date, a.date));
  return docs[0] ? { date: docs[0].date, number: docs[0].docNumber, total: toNumber(docs[0].calc.total) } : null;
}

/** سن مطالبات */
export function agingReport({ type = 'customer', refDate = jFormat(new Date()) } = {}) {
  const buckets = [
    { key: 'current', label: 'جاری (سررسید نشده)', min: -99999, max: 0 },
    { key: 'd30', label: '۱ تا ۳۰ روز', min: 1, max: 30 },
    { key: 'd60', label: '۳۱ تا ۶۰ روز', min: 31, max: 60 },
    { key: 'd90', label: '۶۱ تا ۹۰ روز', min: 61, max: 90 },
    { key: 'over', label: 'بیش از ۹۰ روز', min: 91, max: 99999 },
  ];
  const rows = [];
  for (const p of repo.parties(type)) {
    const docs = query.where('documents', d => d.partyId === p.id && d.status === 'confirmed' && (type === 'customer' ? d.type === 'sale' || d.type === 'sale_return' : d.type === 'purchase' || d.type === 'purchase_return'));
    if (!docs.length) continue;
    const paid = query.where('finance', f => f.partyId === p.id && (type === 'customer' ? f.type === 'receipt' : f.type === 'payment'))
      .reduce((a, f) => a + toNumber(f.amount), 0);
    const total = docs.reduce((a, d) => a + (d.type === 'sale' || d.type === 'purchase_return' ? 1 : -1) * toNumber(d.calc.total), 0);
    let remaining = round(total - paid);
    if (Math.abs(remaining) < 1) continue;
    const sign = Math.sign(remaining);
    let rest = Math.abs(remaining);
    // تخصیص پرداخت‌ها به قدیمی‌ترین اسناد (FIFO)
    const sorted = [...docs].sort((a, b) => cmp(a.date, b.date));
    let alloc = Math.abs(paid);
    const b = { current: 0, d30: 0, d60: 0, d90: 0, over: 0 };
    for (const d of sorted) {
      let amt = toNumber(d.calc.total) * (d.type === 'sale' || d.type === 'purchase_return' ? 1 : -1);
      if (amt <= 0) continue;
      const use = Math.min(alloc, amt);
      amt -= use; alloc -= use;
      if (amt <= 0) continue;
      const due = d.dueDate || d.date;
      const age = daysBetween(due, refDate);
      const bucket = buckets.find(x => age >= x.min && age <= x.max) || buckets[0];
      b[bucket.key] = round(b[bucket.key] + amt * sign);
      rest -= amt;
      if (rest <= 0) break;
    }
    rows.push({
      party: p, partyId: p.id, name: p.name, total: round(total), paid: round(paid), balance: remaining, buckets: b,
      oldest: sorted.length ? sorted[0].date : '',
    });
  }
  return rows.sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
}

/* ---------------- حساب‌های نقدی ---------------- */

/** حساب پیش‌فرض برای تراکنش‌هایی که حساب آن‌ها مشخص نشده است */
export function defaultAccountId() {
  const list = repo.accounts();
  const st = settings();
  return (st.locale && st.locale.defaultAccountId)
    || (list.find(a => a.isDefault) || {}).id
    || (list.find(a => a.type === 'cash') || {}).id
    || (list[0] || {}).id
    || '';
}

export function accountBalance(accountId) {
  const a = repo.account(accountId);
  if (!a) return 0;
  let bal = toNumber(a.openingBalance, 0);
  const isDefault = accountId === defaultAccountId();
  for (const f of query.all('finance')) {
    const target = f.accountId || (isDefault ? defaultAccountId() : '__none__');
    if (target !== accountId) continue;
    bal += toNumber(f.amount) * (FINANCE_TYPES[f.type]?.sign || 1);
  }
  return round(bal);
}

export function accountsSummary() {
  return repo.accounts().map(a => ({ ...a, balance: accountBalance(a.id) }));
}

export function cashFlow({ from = '', to = '' } = {}) {
  const fins = query.all('finance').filter(f => (!from || cmp(f.date, from) >= 0) && (!to || cmp(f.date, to) <= 0));
  const inflow = fins.filter(f => f.type === 'receipt' || f.type === 'income').reduce((a, f) => a + toNumber(f.amount), 0);
  const outflow = fins.filter(f => f.type === 'payment' || f.type === 'expense').reduce((a, f) => a + toNumber(f.amount), 0);
  const byCat = {};
  for (const f of fins.filter(x => x.type === 'expense')) {
    const k = f.category || 'other';
    byCat[k] = round(toNumber(byCat[k] || 0) + toNumber(f.amount));
  }
  return {
    inflow: round(inflow), outflow: round(outflow), net: round(inflow - outflow),
    count: fins.length,
    byCategory: Object.entries(byCat).map(([k, v]) => ({
      key: k, label: (EXPENSE_CATEGORIES.find(c => c.id === k) || {}).label || k, value: v,
    })).sort((a, b) => b.value - a.value),
  };
}

/** جمع مالیات (فروش − خرید) */
export function vatSummary({ from = '', to = '' } = {}) {
  const docs = query.where('documents', d => d.status === 'confirmed' && (!from || cmp(d.date, from) >= 0) && (!to || cmp(d.date, to) <= 0));
  const sales = docs.filter(d => d.type === 'sale' || d.type === 'sale_return');
  const purchases = docs.filter(d => d.type === 'purchase' || d.type === 'purchase_return');
  const salesVat = sales.reduce((a, d) => a + (d.type === 'sale' ? 1 : -1) * toNumber(d.calc.totalVat), 0);
  const purchaseVat = purchases.reduce((a, d) => a + (d.type === 'purchase' ? 1 : -1) * toNumber(d.calc.totalVat), 0);
  return {
    salesVat: round(salesVat),
    purchaseVat: round(purchaseVat),
    payable: round(salesVat - purchaseVat),
    salesBase: round(sales.reduce((a, d) => a + (d.type === 'sale' ? 1 : -1) * toNumber(d.calc.totalNet), 0)),
    purchaseBase: round(purchases.reduce((a, d) => a + (d.type === 'purchase' ? 1 : -1) * toNumber(d.calc.totalNet), 0)),
  };
}

/** مطالبات و بدهی‌های کل */
export function totalsSummary() {
  let receivable = 0, payable = 0;
  for (const p of repo.parties()) {
    const bal = partyBalance(p.id);
    if (bal > 0) receivable += bal; else payable += -bal;
  }
  return { receivable: round(receivable), payable: round(payable), net: round(receivable - payable) };
}

export { FINANCE_TYPES, EXPENSE_CATEGORIES, safeDiv };
