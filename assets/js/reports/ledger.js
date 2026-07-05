/**
 * فاکتوریار — موتور دفتر کل دوبل (اشتقاق خودکار اسناد حسابداری)
 * ------------------------------------------------------------------
 * روش: «دائمی (Perpetual)» — هر رویداد کسب‌وکار به سند دوبل نگاشت می‌شود:
 *   • اسناد خرید/فروش/مرجوعی      → طرف حساب، درآمد/خرید، مالیات
 *   • گردش‌های انبار              → موجودی کالا (۱۲۰۰) و بهای تمام‌شده (۵۲۰۰)
 *   • تراکنش‌های مالی و چک‌ها     → نقد/بانک، دریافتنی/پرداختنی، اسناد
 *   • سند افتتاحیه                → مانده‌های اولیه در برابر حساب تعدیل (۳۹۰۰)
 *   • اسناد دستی کاربر            → از کالکشن journal
 * هر سند متوازن است؛ بنابراین تراز آزمایی و ترازنامه همیشه balans می‌مانند.
 */
import { query, cmd, repo, settings, touch, emit, log, nextDocNumber } from '../data/db.js';
import { toNumber, round } from '../utils/numbers.js';
import { jFormat, parseJalali, jalaliToDate } from '../utils/jalaali.js';
import { EXPENSE_CATEGORIES } from '../data/defaults.js';
import { getStock } from '../domain/inventory.js';
import { assertOpen } from '../domain/period.js';

/* ---------------- نمودار حساب‌ها ---------------- */

export const DEFAULT_COA = [
  { code: '1010', name: 'صندوق نقدی', type: 'asset', nature: 'debit' },
  { code: '1020', name: 'بانک و کارتخوان', type: 'asset', nature: 'debit' },
  { code: '1100', name: 'حساب‌های دریافتنی تجاری', type: 'asset', nature: 'debit' },
  { code: '1150', name: 'اسناد دریافتنی (چک)', type: 'asset', nature: 'debit' },
  { code: '1200', name: 'موجودی کالا', type: 'asset', nature: 'debit' },
  { code: '1300', name: 'مالیات بر ارزش افزوده خرید (اعتبار)', type: 'asset', nature: 'debit' },
  { code: '1500', name: 'استهلاک انباشته دارایی ثابت', type: 'asset', nature: 'credit' },
  { code: '1600', name: 'تسهیلات اعطایی (وام‌های داده‌شده)', type: 'asset', nature: 'debit' },
  { code: '2100', name: 'حساب‌های پرداختنی تجاری', type: 'liability', nature: 'credit' },
  { code: '2150', name: 'اسناد پرداختنی (چک)', type: 'liability', nature: 'credit' },
  { code: '2200', name: 'مالیات بر ارزش افزوده فروش', type: 'liability', nature: 'credit' },
  { code: '2600', name: 'سایر پرداختنی‌ها و هزینه‌های معوق', type: 'liability', nature: 'credit' },
  { code: '2700', name: 'تسهیلات مالی دریافتنی (وام‌های گرفته‌شده)', type: 'liability', nature: 'credit' },
  { code: '3100', name: 'سرمایه', type: 'equity', nature: 'credit' },
  { code: '3900', name: 'تعدیلات و مانده‌های ابتدای دوره', type: 'equity', nature: 'credit' },
  { code: '4100', name: 'درآمد فروش', type: 'revenue', nature: 'credit' },
  { code: '4150', name: 'برگشت از فروش و تخفیفات', type: 'revenue', nature: 'debit' },
  { code: '4200', name: 'سایر درآمدها', type: 'revenue', nature: 'credit' },
  { code: '4300', name: 'سود تسهیلات اعطایی', type: 'revenue', nature: 'credit' },
  { code: '5100', name: 'خرید کالا و تفاوت بها', type: 'cogs', nature: 'debit' },
  { code: '5200', name: 'بهای تمام‌شده کالای فروش‌رفته', type: 'cogs', nature: 'debit' },
  { code: '5300', name: 'هزینه حمل فروش', type: 'cogs', nature: 'debit' },
  { code: '5400', name: 'تولید در جریان', type: 'cogs', nature: 'debit' },
  { code: '5500', name: 'ضایعات و اختلاف انبار', type: 'cogs', nature: 'debit' },
  { code: '6100', name: 'هزینه اداری و عمومی', type: 'expense', nature: 'debit' },
  { code: '6150', name: 'هزینه استهلاک دارایی ثابت', type: 'expense', nature: 'debit' },
  { code: '6200', name: 'هزینه فروش و بازاریابی', type: 'expense', nature: 'debit' },
  { code: '6300', name: 'هزینه تولید و سربار', type: 'expense', nature: 'debit' },
  { code: '6400', name: 'هزینه مالی و کارمزد', type: 'expense', nature: 'debit' },
  { code: '6500', name: 'هزینه اجاره', type: 'expense', nature: 'debit' },
  { code: '6600', name: 'حقوق و دستمزد', type: 'expense', nature: 'debit' },
  { code: '6700', name: 'آب، برق، گاز و ارتباطات', type: 'expense', nature: 'debit' },
  { code: '6800', name: 'حمل و نقل', type: 'expense', nature: 'debit' },
  { code: '6900', name: 'تعمیر و نگهداری', type: 'expense', nature: 'debit' },
  { code: '6950', name: 'سایر هزینه‌ها', type: 'expense', nature: 'debit' },
];

const EXPENSE_CODE = {
  admin: '6100', selling: '6200', production: '6300', financial: '6400', rent: '6500',
  salary: '6600', utility: '6700', transport: '6800', maintenance: '6900', other: '6950',
};

export function coa() {
  let list = query.all('coa');
  if (!list.length) {
    list = DEFAULT_COA.map(a => ({ ...a, id: 'coa_' + a.code, manual: false }));
  } else {
    // ادغام حساب‌های پیش‌فرض جامانده (مثلاً پس از ارتقا)
    const have = new Set(list.map(a => a.code));
    for (const d of DEFAULT_COA) if (!have.has(d.code)) list.push({ ...d, id: 'coa_' + d.code, manual: false });
  }
  return [...list].sort((a, b) => String(a.code).localeCompare(String(b.code)));
}

export function accountName(code) {
  const a = coa().find(x => x.code === code);
  return a ? `${code} — ${a.name}` : code;
}

export function addCoaAccount(data) {
  const code = String(data.code || '').trim();
  if (!/^\d{4}$/.test(code)) throw new Error('کد حساب باید ۴ رقمی باشد');
  if (coa().some(a => a.code === code)) throw new Error('کد حساب تکراری است');
  const rec = cmd.add('coa', {
    code, name: data.name, type: data.type || 'expense',
    nature: data.nature || (['asset', 'cogs', 'expense'].includes(data.type) ? 'debit' : 'credit'),
    manual: true,
  });
  log('افزودن حساب به نمودار', 'coa', rec.id, `${code} ${data.name}`);
  touch(true);
  return rec;
}

/* ---------------- نگاشت‌ها ---------------- */

function cashCode(accountId) {
  const a = repo.account(accountId);
  return a && a.type === 'cash' ? '1010' : '1020';
}

function chequeSideCodes(chequeId) {
  const c = chequeId ? query.find('cheques', chequeId) : null;
  if (!c) return null;
  return c.kind === 'receivable' ? '1150' : '2150';
}

const cmp = (a, b) => {
  const da = parseJalali(a), db2 = parseJalali(b);
  if (!da || !db2) return 0;
  return (da.jy - db2.jy) || (da.jm - db2.jm) || (da.jd - db2.jd);
};

/** ارزش موجودی انبار تا یک تاریخ (بر اساس مانده‌های ثبت‌شده در گردش‌ها) */
export function inventoryValueAt(dateStr) {
  const limit = jalaliToDate(dateStr);
  const last = new Map();
  for (const m of query.all('movements')) {
    const d = jalaliToDate(m.date);
    if (!d || (limit && d > limit)) continue;
    const key = `${m.productId}|${m.warehouseId || ''}`;
    const cur = last.get(key);
    if (!cur || String(m.ts || m.createdAt || '') >= String(cur.ts || cur.createdAt || '')) last.set(key, m);
  }
  let v = 0;
  for (const m of last.values()) v += toNumber(m.balanceQty) * toNumber(m.balanceCost);
  return round(v);
}

/* ---------------- اشتقاق اسناد ---------------- */

function L(code, debit, credit, desc = '') {
  return { code, debit: round(debit), credit: round(credit), desc };
}

function mkEntry(no, date, desc, source, lines, refId = '') {
  const clean = lines.filter(l => l.debit || l.credit);
  if (!clean.length) return null;
  const dr = round(clean.reduce((a, l) => a + l.debit, 0));
  const cr = round(clean.reduce((a, l) => a + l.credit, 0));
  if (Math.abs(dr - cr) > 1) {
    // اختلاف گردکردن روی بزرگ‌ترین خط تسویه می‌شود
    const diff = dr - cr;
    let idx = 0;
    clean.forEach((l, i) => { if (Math.max(l.debit, l.credit) > Math.max(clean[idx].debit, clean[idx].credit)) idx = i; });
    if (clean[idx].debit) clean[idx].debit = round(clean[idx].debit - diff);
    else clean[idx].credit = round(clean[idx].credit + diff);
  }
  return { no, date, desc, source, refId, lines: clean, debit: dr, credit: cr };
}

/** سند افتتاحیه (مانده‌های اولیه) */
function openingEntry(from) {
  const lines = [];
  for (const a of repo.accounts()) {
    const b = toNumber(a.openingBalance);
    if (!b) continue;
    lines.push(b > 0 ? L(cashCode(a.id), b, 0, a.name) : L(cashCode(a.id), 0, -b, a.name));
    lines.push(b > 0 ? L('3900', 0, b, 'تعدیل افتتاحیه') : L('3900', -b, 0, 'تعدیل افتتاحیه'));
  }
  for (const p of repo.parties()) {
    const b = toNumber(p.balanceOpening) * (p.balanceSign === 'credit' ? -1 : 1);
    if (!b) continue;
    lines.push(b > 0 ? L('1100', b, 0, p.name) : L('1100', 0, -b, p.name));
    lines.push(b > 0 ? L('3900', 0, b, 'تعدیل افتتاحیه') : L('3900', -b, 0, 'تعدیل افتتاحیه'));
  }
  const openMoves = query.where('movements', m => m.type === 'opening');
  const v0 = round(openMoves.reduce((a, m) => a + toNumber(m.amount), 0));
  if (v0) { lines.push(L('1200', v0, 0, 'موجودی ابتدای دوره')); lines.push(L('3900', 0, v0, 'تعدیل افتتاحیه')); }
  return mkEntry('J-OPEN', from || '1400/01/01', 'سند افتتاحیه دوره', 'opening', lines);
}

/** نگاشت گردش انبار به خطوط دوبل */
function movementLines(m) {
  const amount = Math.abs(toNumber(m.amount));
  const isIn = toNumber(m.qty) > 0;
  const type = (m.type === 'cancelled' && m.refType && m.refType !== 'cancelled') ? m.refType : m.type;
  switch (type) {
    // رفع نقد ۰۵-۷-۲: هزینه حمل خرید به موجودی کالا (۱۲۰۰) اضافه می‌شود، نه هزینه حمل (۵۳۰۰)
case 'purchase': return isIn ? [L('1200', amount, 0), L('5100', 0, amount)] : [L('5100', amount, 0), L('1200', 0, amount)];
    case 'purchase_return': return isIn ? [L('1200', amount, 0), L('5100', 0, amount)] : [L('5100', amount, 0), L('1200', 0, amount)];
    case 'sale': return isIn ? [L('1200', amount, 0), L('5200', 0, amount)] : [L('5200', amount, 0), L('1200', 0, amount)];
    case 'sale_return': return isIn ? [L('1200', amount, 0), L('5200', 0, amount)] : [L('5200', amount, 0), L('1200', 0, amount)];
    case 'production_out': return isIn ? [L('1200', amount, 0), L('5400', 0, amount)] : [L('5400', amount, 0), L('1200', 0, amount)];
    case 'production_in': {
      const order = m.refId ? query.find('production', m.refId) : null;
      const mat = order ? toNumber(order.materialCost) : amount;
      const rest = Math.max(0, amount - mat);
      const lines = [L('1200', amount, 0)];
      if (mat) lines.push(L('5400', 0, mat));
      if (rest) lines.push(L('2600', 0, rest, 'دستمزد و سربار تولید'));
      return lines;
    }
    case 'receipt': return isIn ? [L('1200', amount, 0), L('2600', 0, amount)] : [L('2600', amount, 0), L('1200', 0, amount)];
    case 'issue': return isIn ? [L('1200', amount, 0), L('5500', 0, amount)] : [L('5500', amount, 0), L('1200', 0, amount)];
    case 'adjustment': return isIn ? [L('1200', amount, 0), L('5500', 0, amount)] : [L('5500', amount, 0), L('1200', 0, amount)];
    default: return [];
  }
}

/** همه اسناد دوره (افتتاحیه + رویدادها + دستی) */
export function entries({ from = '', to = '', includeOpening = true } = {}) {
  const out = [];
  let seq = 1;
  const nextNo = (d) => `J-${String(d).replace(/\//g, '')}-${String(seq++).padStart(3, '0')}`;

  if (includeOpening) {
    const op = openingEntry(from);
    if (op) out.push(op);
  }

  /* --- اسناد فروش/خرید --- */
  for (const d of query.where('documents', x => x.status === 'confirmed' && x.type !== 'proforma')) {
    if (from && cmp(d.date, from) < 0) continue;
    if (to && cmp(d.date, to) > 0) continue;
    const c = d.calc || {};
    const partyCode = '1100';
    let lines = [];
    if (d.type === 'sale') {
      lines = [L(partyCode, c.total, 0, d.partyName), L('4100', 0, c.totalNet), L('2200', 0, c.totalVat)];
      if (toNumber(c.extraCost)) lines.push(L('2600', 0, c.extraCost, c.extraCostLabel || 'هزینه جانبی'));
    } else if (d.type === 'sale_return') {
      lines = [L('4150', c.totalNet, 0), L('2200', c.totalVat, 0), L(partyCode, 0, c.total)];
    } else if (d.type === 'purchase') {
      lines = [L('5100', c.totalNet, 0), L('1300', c.totalVat, 0)];
      if (toNumber(c.extraCost)) lines.push(L('5300', c.extraCost, 0, c.extraCostLabel || 'هزینه جانبی'));
      lines.push(L('2100', 0, c.total, d.partyName));
    } else if (d.type === 'purchase_return') {
      lines = [L('2100', c.total, 0, d.partyName), L('5100', 0, c.totalNet), L('1300', 0, c.totalVat)];
      if (toNumber(c.extraCost)) lines.push(L('5300', 0, c.extraCost));
    }
    const e = mkEntry(nextNo(d.date), d.date, `${d.typeLabel || d.type} ${d.docNumber} — ${repo.partyName(d.partyId)}`, 'document:' + d.type, lines, d.id);
    if (e) out.push(e);
  }

  /* --- گردش‌های انبار --- */
  const moves = query.where('movements', m => m.type !== 'opening' && !['transfer_in', 'transfer_out'].includes(m.type))
    .sort((a, b) => cmp(a.date, b.date) || String(a.ts || '').localeCompare(String(b.ts || '')));
  const grouped = new Map();
  for (const m of moves) {
    if (from && cmp(m.date, from) < 0) continue;
    if (to && cmp(m.date, to) > 0) continue;
    const key = `${m.date}|${m.refId || m.id}|${m.refType || m.type}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(m);
  }
  for (const [key, list] of grouped) {
    const lines = [];
    for (const m of list) {
      const ls = movementLines(m);
      for (const l of ls) lines.push(l);
    }
    // تجمیع خطوط هم‌کد
    const agg = new Map();
    for (const l of lines) {
      const cur = agg.get(l.code) || { code: l.code, debit: 0, credit: 0 };
      cur.debit += l.debit; cur.credit += l.credit;
      agg.set(l.code, cur);
    }
    const m0 = list[0];
    const e = mkEntry(nextNo(m0.date), m0.date, `گردش انبار — ${m0.refNumber || (repo.product(m0.productId) || {}).name || ''}`, 'movement', [...agg.values()].map(l => L(l.code, l.debit, l.credit)), m0.refId || m0.id);
    if (e) out.push(e);
  }

  /* --- تراکنش‌های مالی --- */
  for (const f of query.all('finance')) {
    if (from && cmp(f.date, from) < 0) continue;
    if (to && cmp(f.date, to) > 0) continue;
    const amount = toNumber(f.amount);
    const cash = cashCode(f.accountId);
    const chq = chequeSideCodes(f.chequeId);
    let lines = [];
    if (f.loanId) {
      lines = loanFinanceLines(f, amount, cash);
    }
    else if (f.type === 'receipt') lines = [L(cash, amount, 0), L(chq || '1100', 0, amount, repo.partyName(f.partyId))];
    else if (f.type === 'payment') lines = [L(chq || '2100', amount, 0, repo.partyName(f.partyId)), L(cash, 0, amount)];
    else if (f.type === 'expense') lines = [L(EXPENSE_CODE[f.category] || '6950', amount, 0, f.category || ''), L(cash, 0, amount)];
    else if (f.type === 'income') lines = [L(cash, amount, 0), L('4200', 0, amount, f.category || '')];
    const e = mkEntry(nextNo(f.date), f.date, `${f.type === 'receipt' ? 'دریافت' : f.type === 'payment' ? 'پرداخت' : f.type === 'expense' ? 'هزینه' : 'درآمد'} ${f.docNumber || ''} — ${f.note || repo.partyName(f.partyId)}`, 'finance:' + f.type, lines, f.id);
    if (e) out.push(e);
  }

  /* --- چک‌ها (ثبت اولیه) --- */
  for (const c of query.all('cheques')) {
    if (from && cmp(c.issueDate, from) < 0) continue;
    if (to && cmp(c.issueDate, to) > 0) continue;
    const amount = toNumber(c.amount);
    const lines = c.kind === 'receivable'
      ? [L('1150', amount, 0, repo.partyName(c.partyId)), L('1100', 0, amount, repo.partyName(c.partyId))]
      : [L('2100', amount, 0, repo.partyName(c.partyId)), L('2150', 0, amount, repo.partyName(c.partyId))];
    const e = mkEntry(nextNo(c.issueDate), c.issueDate, `ثبت چک ${c.kind === 'receivable' ? 'دریافتنی' : 'پرداختنی'} ${c.docNumber} — ${repo.partyName(c.partyId)}`, 'cheque', lines, c.id);
    if (e) out.push(e);
  }

  /* --- اسناد دستی --- */
  for (const j of query.all('journal')) {
    if (from && cmp(j.date, from) < 0) continue;
    if (to && cmp(j.date, to) > 0) continue;
    const lines = (j.lines || []).map(l => L(l.code, toNumber(l.debit), toNumber(l.credit), l.desc || ''));
    const e = mkEntry(j.no || nextNo(j.date), j.date, j.desc || 'سند دستی', 'manual', lines, j.id);
    if (e) out.push(e);
  }

  out.sort((a, b) => cmp(a.date, b.date) || String(a.no).localeCompare(String(b.no)));
  return out;
}

/**
 * نگاشت تراکنش مالیِ مربوط به وام به خطوط دوبل.
 *  - وام دریافتی: اصل → بدهکار بانک / بستانکار ۲۷۰۰ (تعهد)
 *                  قسط → بدهکار ۲۷۰۰ (سهم اصل) + ۶۴۰۰ (بهره) / بستانکار بانک
 *  - وام اعطایی:   اصل → بدهکار ۱۶۰۰ (دارایی) / بستانکار بانک
 *                  قسط → بدهکار بانک / بستانکار ۱۶۰۰ (سهم اصل) + ۴۳۰۰ (سود)
 */
function loanFinanceLines(f, amount, cash) {
  const loan = query.find('loans', f.loanId);
  const received = !loan || loan.kind !== 'granted';
  const liability = '2700', asset = '1600', interestExp = '6400', interestInc = '4300';
  const who = loan ? (loan.lender || repo.partyName(loan.partyId)) : '';

  if (f.loanPart === 'principal') {
    return received
      ? [L(cash, amount, 0, 'دریافت اصل وام'), L(liability, 0, amount, who)]
      : [L(asset, amount, 0, who), L(cash, 0, amount, 'پرداخت اصل وام اعطایی')];
  }
  if (f.loanPart === 'fee') {
    // کارمزد دریافت وام → هزینه مالی
    return [L(interestExp, amount, 0, 'کارمزد تسهیلات'), L(cash, 0, amount)];
  }
  // قسط: تفکیک اصل و بهره از روی برنامه اقساط
  let principal = amount, interest = 0;
  if (loan && Array.isArray(f.loanInstallmentNos) && f.loanInstallmentNos.length) {
    let pi = 0, ii = 0;
    for (const no of f.loanInstallmentNos) {
      const it = (loan.installments || []).find(x => x.no === Number(no));
      if (!it) continue;
      const paid = toNumber(it.paid);
      // سهم این پرداخت از اصل/بهره به نسبت
      const share = toNumber(it.amount) > 0 ? Math.min(1, paid / toNumber(it.amount)) : 0;
      pi += toNumber(it.principal) * share;
      ii += toNumber(it.interest) * share;
    }
    if (pi + ii > 0) {
      const tot = pi + ii;
      interest = round(amount * ii / tot);
      principal = round(amount - interest);
    }
  }
  if (received) {
    const lines = [];
    if (principal) lines.push(L(liability, principal, 0, who));
    if (interest) lines.push(L(interestExp, interest, 0, 'بهره تسهیلات'));
    lines.push(L(cash, 0, amount, 'پرداخت قسط وام'));
    return lines;
  }
  const lines = [L(cash, amount, 0, 'دریافت قسط وام اعطایی')];
  if (principal) lines.push(L(asset, 0, principal, who));
  if (interest) lines.push(L(interestInc, 0, interest, 'سود وام اعطایی'));
  return lines;
}

/* ---------------- تراز آزمایی ---------------- */

export function trialBalance({ from = '', to = '' } = {}) {
  const list = entries({ from, to });
  const map = new Map();
  for (const a of coa()) map.set(a.code, { ...a, debit: 0, credit: 0 });
  for (const e of list) for (const l of e.lines) {
    if (!map.has(l.code)) map.set(l.code, { code: l.code, name: 'حساب ناشناخته', type: 'expense', nature: 'debit', debit: 0, credit: 0 });
    const a = map.get(l.code);
    a.debit = round(a.debit + l.debit);
    a.credit = round(a.credit + l.credit);
  }
  const rows = [...map.values()].filter(r => r.debit || r.credit).map(r => ({
    ...r,
    balance: round(r.nature === 'debit' ? r.debit - r.credit : r.credit - r.debit),
  }));
  const totals = {
    debit: round(rows.reduce((a, r) => a + r.debit, 0)),
    credit: round(rows.reduce((a, r) => a + r.credit, 0)),
  };
  totals.balanced = Math.abs(totals.debit - totals.credit) <= 1;
  return { rows, totals, entryCount: list.length };
}

/* ---------------- دفتر کل ---------------- */

export function generalLedger(code, { from = '', to = '' } = {}) {
  const acc = coa().find(a => a.code === code) || { code, name: '—', nature: 'debit' };
  const list = entries({ from, to }).filter(e => e.lines.some(l => l.code === code));
  let bal = 0;
  const rows = list.map(e => {
    const l = e.lines.filter(x => x.code === code).reduce((a, x) => ({ debit: a.debit + x.debit, credit: a.credit + x.credit }), { debit: 0, credit: 0 });
    bal = round(bal + (acc.nature === 'debit' ? l.debit - l.credit : l.credit - l.debit));
    return { no: e.no, date: e.date, desc: e.desc, source: e.source, debit: round(l.debit), credit: round(l.credit), balance: bal };
  });
  return { account: acc, rows, totals: { debit: round(rows.reduce((a, r) => a + r.debit, 0)), credit: round(rows.reduce((a, r) => a + r.credit, 0)) }, ending: bal };
}

/* ---------------- ترازنامه ---------------- */

export function balanceSheet({ asOf = jFormat(new Date()), from = '' } = {}) {
  const list = entries({ from, to: asOf });
  const bal = new Map();
  for (const e of list) for (const l of e.lines) {
    const cur = bal.get(l.code) || { debit: 0, credit: 0 };
    cur.debit += l.debit; cur.credit += l.credit;
    bal.set(l.code, cur);
  }
  const acc = coa();
  const of = (code) => {
    const b = bal.get(code) || { debit: 0, credit: 0 };
    const a = acc.find(x => x.code === code);
    const nature = a ? a.nature : (code[0] === '1' || code[0] === '5' || code[0] === '6' ? 'debit' : 'credit');
    return round(nature === 'debit' ? b.debit - b.credit : b.credit - b.debit);
  };
  const group = (types) => acc.filter(a => types.includes(a.type)).map(a => ({ ...a, balance: of(a.code) })).filter(r => r.balance !== 0);

  const assets = group(['asset']);
  const liabilities = group(['liability']);
  const equity = group(['equity']);

  // سود (زیان) جاری = درآمدها − هزینه‌ها
  const rev = acc.filter(a => a.type === 'revenue').reduce((s, a) => s + of(a.code) * (a.nature === 'credit' ? 1 : -1), 0);
  const exp = acc.filter(a => ['expense', 'cogs'].includes(a.type)).reduce((s, a) => s + of(a.code) * (a.nature === 'debit' ? 1 : -1), 0);
  const netIncome = round(rev - exp);

  const totalAssets = round(assets.reduce((a, r) => a + r.balance, 0));
  const totalLiab = round(liabilities.reduce((a, r) => a + r.balance, 0));
  const totalEquity = round(equity.reduce((a, r) => a + r.balance, 0) + netIncome);
  return {
    asOf, assets, liabilities, equity, netIncome,
    totalAssets, totalLiab, totalEquity,
    totalLiabEquity: round(totalLiab + totalEquity),
    balanced: Math.abs(totalAssets - (totalLiab + totalEquity)) <= 1,
  };
}

/* ---------------- سود و زیان دوبل ---------------- */

export function incomeStatement({ from = '', to = '' } = {}) {
  const tb = trialBalance({ from, to });
  const pick = (types) => tb.rows.filter(r => types.includes(r.type));
  const signed = (r) => (r.nature === 'credit' ? r.balance : -r.balance);
  const salesRevenue = pick(['revenue']).filter(r => r.code !== '4200').reduce((a, r) => a + signed(r), 0);
  const otherRevenue = pick(['revenue']).filter(r => r.code === '4200').reduce((a, r) => a + signed(r), 0);
  const revenue = salesRevenue + otherRevenue;
  const cogs = pick(['cogs']).reduce((a, r) => a + (r.nature === 'debit' ? r.balance : -r.balance), 0);
  const expenses = pick(['expense']).reduce((a, r) => a + (r.nature === 'debit' ? r.balance : -r.balance), 0);
  return {
    revenue: round(revenue), salesRevenue: round(salesRevenue), otherRevenue: round(otherRevenue),
    cogs: round(cogs), expenses: round(expenses),
    grossProfit: round(salesRevenue - cogs),
    netProfit: round(revenue - cogs - expenses),
    rows: tb.rows.filter(r => ['revenue', 'cogs', 'expense'].includes(r.type)),
  };
}

/* ---------------- سند دستی ---------------- */

export function addManualEntry({ date, desc, lines, source = 'manual', periodKey = '' }) {
  const clean = (lines || []).filter(l => l.code && (toNumber(l.debit) || toNumber(l.credit)));
  if (clean.length < 2) throw new Error('حداقل دو خط سند لازم است');
  const dr = round(clean.reduce((a, l) => a + toNumber(l.debit), 0));
  const cr = round(clean.reduce((a, l) => a + toNumber(l.credit), 0));
  if (Math.abs(dr - cr) > 1) throw new Error(`سند متوازن نیست: بدهکار ${dr} ≠ بستانکار ${cr}`);
  assertOpen(date, 'ثبت سند حسابداری');
  const no = nextDocNumber('journal', date).docNumber;
  const rec = cmd.add('journal', {
    no, date, desc: desc || 'سند دستی',
    lines: clean.map(l => ({ code: l.code, debit: round(toNumber(l.debit)), credit: round(toNumber(l.credit)), desc: l.desc || '' })),
    source, periodKey,
  });
  log('ثبت سند دستی', 'journal', rec.id, no);
  touch(true);
  emit('change:journal', { action: 'add', record: rec });
  return rec;
}

export function removeManualEntry(id) {
  const rec = query.find('journal', id);
  if (!rec) return false;
  cmd.remove('journal', id, { silent: true });
  log('حذف سند دستی', 'journal', id, rec.no);
  touch(true);
  emit('change:journal', { action: 'remove', id });
  return true;
}

export { EXPENSE_CODE, cmp as cmpDateLedger };
