/**
 * فاکتوریار — فروش اقساطی، طرح‌های اقساط و وام‌ها
 * ------------------------------------------------------------------
 * سه موجودیت:
 *  ۱) installmentPlans  — «طرح فروش اقساطی»: الگوی آماده (تعداد اقساط، سود، پیش‌پرداخت…)
 *  ۲) installmentContracts — قرارداد اقساط (به یک فاکتور فروش یا مبلغ آزاد وصل می‌شود)
 *  ۳) loans — وام‌ها: دریافتی (از بانک/مؤسسه) یا اعطایی (به مشتری/کارمند)
 *
 * هر سه از موتور زمان‌بندی مشترک domain/schedule.js استفاده می‌کنند و
 * پرداخت اقساط، تراکنش واقعی در «مالی» (finance) ثبت می‌کند تا
 * دفتر کل، مانده اشخاص و گزارش‌ها خودکار درست بمانند.
 */
import { query, cmd, touch, emit, repo, settings, log, nextDocNumber } from '../data/db.js';
import { uid, compact } from '../utils/helpers.js';
import { toNumber, round } from '../utils/numbers.js';
import { jFormat, daysBetween, parseJalali, addMonths } from '../utils/jalaali.js';
import { addFinance, removeFinance } from './finance.js';
import { assertOpen } from './period.js';
import {
  buildSchedule, scheduleFromPlan, refreshStatuses, summarize, applyPayment,
  lateFee, overdueList, upcomingList, validateScheduleInput,
  INTEREST_METHODS, PAY_INTERVALS, INSTALLMENT_STATUS,
} from './schedule.js';

export { INTEREST_METHODS, PAY_INTERVALS, INSTALLMENT_STATUS, buildSchedule, scheduleFromPlan, summarize, validateScheduleInput };

/* ================================================================== */
/*                     ۱) طرح‌های فروش اقساطی                          */
/* ================================================================== */

/** الگوهای آماده طرح اقساط */
export const PLAN_PRESETS = [
  { name: 'نقد و اقساط ۳ ماهه', months: 3, downPercent: 40, annualRate: 0, method: 'none', interval: 'monthly', graceDays: 3 },
  { name: 'اقساط ۶ ماهه با سود ۱۸٪', months: 6, downPercent: 25, annualRate: 18, method: 'reducing', interval: 'monthly', graceDays: 5 },
  { name: 'اقساط ۱۲ ماهه با سود ۲۴٪', months: 12, downPercent: 20, annualRate: 24, method: 'flat', interval: 'monthly', graceDays: 7, lateFeePercent: 6 },
  { name: 'اقساط ۲۴ ماهه (قسط مساوی)', months: 24, downPercent: 15, annualRate: 23, method: 'annuity', interval: 'monthly', graceDays: 10, lateFeePercent: 8 },
  { name: 'اقساط فصلی ۱۲ ماهه', months: 4, downPercent: 30, annualRate: 21, method: 'reducing', interval: 'quarterly', graceDays: 10 },
  { name: 'با پرداخت پایانی (بالون) ۲۰٪', months: 6, downPercent: 20, annualRate: 22, method: 'reducing', interval: 'monthly', balloonPercent: 20, graceDays: 7 },
];

/** نرمال‌سازی یک طرح */
export function normalizePlan(p = {}) {
  return compact({
    id: String(p.id || uid('pln_')),
    name: String(p.name || '').trim(),
    months: Math.max(1, Math.round(toNumber(p.months, 12))),
    interval: PAY_INTERVALS[p.interval] ? p.interval : 'monthly',
    method: INTEREST_METHODS[p.method] ? p.method : 'flat',
    annualRate: Math.max(0, toNumber(p.annualRate, 0)),
    downPercent: Math.min(100, Math.max(0, toNumber(p.downPercent, 0))),
    balloonPercent: Math.min(90, Math.max(0, toNumber(p.balloonPercent, 0))),
    firstOffset: Math.max(0, Math.round(toNumber(p.firstOffset, 1))),
    graceDays: Math.max(0, Math.round(toNumber(p.graceDays, 0))),
    lateFeePercent: Math.max(0, toNumber(p.lateFeePercent, 0)),
    roundTo: Math.max(0, toNumber(p.roundTo, 1)),
    minAmount: Math.max(0, toNumber(p.minAmount, 0)),
    maxAmount: Math.max(0, toNumber(p.maxAmount, 0)),
    requireCheque: !!p.requireCheque,
    requireGuarantor: !!p.requireGuarantor,
    active: p.active === undefined ? true : !!p.active,
    note: String(p.note || '').trim(),
    createdAt: p.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

export function listPlans({ activeOnly = false, q = '' } = {}) {
  let items = query.all('installmentPlans');
  if (activeOnly) items = items.filter(p => p.active !== false);
  if (q) {
    const t = String(q).toLowerCase();
    items = items.filter(p => String(p.name || '').toLowerCase().includes(t));
  }
  return items.sort((a, b) => toNumber(a.months) - toNumber(b.months) || toNumber(a.annualRate) - toNumber(b.annualRate));
}

export function getPlan(id) { return query.find('installmentPlans', id); }

export function savePlan(data = {}) {
  const errs = validatePlan(data);
  if (errs.length) throw new Error(errs[0]);
  const rec = normalizePlan(data);
  const existing = data.id ? getPlan(data.id) : null;
  if (existing) {
    rec.id = existing.id; rec.createdAt = existing.createdAt;
    cmd.update('installmentPlans', existing.id, rec);
    log('ویرایش طرح اقساط', 'installmentPlans', rec.id, rec.name);
  } else {
    cmd.add('installmentPlans', rec);
    log('افزودن طرح اقساط', 'installmentPlans', rec.id, rec.name);
  }
  touch(true);
  emit('change:installmentPlans', { action: existing ? 'update' : 'add', record: rec });
  return rec;
}

export function removePlan(id) {
  const p = getPlan(id);
  if (!p) return false;
  const used = query.first('installmentContracts', c => c.planId === id);
  if (used) throw new Error(`این طرح در قرارداد «${used.docNumber || used.id}» استفاده شده است؛ به‌جای حذف، غیرفعالش کنید.`);
  cmd.remove('installmentPlans', id);
  log('حذف طرح اقساط', 'installmentPlans', id, p.name);
  touch(true);
  emit('change:installmentPlans', { action: 'remove', id });
  return true;
}

export function validatePlan(p = {}) {
  const errs = [];
  if (!String(p.name || '').trim()) errs.push('نام طرح الزامی است');
  if (String(p.name || '').trim() && query.first('installmentPlans', x => x.name === String(p.name).trim() && x.id !== (p.id || ''))) errs.push('طرحی با این نام وجود دارد');
  const m = Math.round(toNumber(p.months, 0));
  if (!m || m < 1) errs.push('تعداد اقساط باید حداقل ۱ باشد');
  if (m > 600) errs.push('تعداد اقساط بیش از حد زیاد است');
  if (toNumber(p.annualRate, 0) < 0) errs.push('نرخ سود نمی‌تواند منفی باشد');
  if (toNumber(p.downPercent, 0) > 100) errs.push('درصد پیش‌پرداخت نمی‌تواند بیش از ۱۰۰ باشد');
  if (toNumber(p.minAmount) && toNumber(p.maxAmount) && toNumber(p.minAmount) > toNumber(p.maxAmount)) errs.push('حداقل مبلغ از حداکثر بیشتر است');
  return errs;
}

/** پیش‌نمایش یک طرح برای مبلغ مشخص */
export function previewPlan(planId, amount, startDate) {
  const p = getPlan(planId) || normalizePlan(planId || {});
  return scheduleFromPlan(p, { amount: toNumber(amount), startDate });
}

/* ================================================================== */
/*                  ۲) قراردادهای فروش اقساطی                          */
/* ================================================================== */

/** وضعیت قرارداد */
export const CONTRACT_STATUS = {
  draft: { label: 'پیش‌نویس', color: 'muted' },
  active: { label: 'جاری', color: 'primary' },
  completed: { label: 'تسویه شده', color: 'success' },
  overdue: { label: 'معوق', color: 'danger' },
  cancelled: { label: 'فسخ شده', color: 'warning' },
};

export function normalizeContract(c = {}) {
  return compact({
    id: String(c.id || uid('ins_')),
    docNumber: String(c.docNumber || ''),
    kind: 'sale',                       // اقساط فروش
    partyId: String(c.partyId || ''),
    docId: String(c.docId || ''),       // فاکتور فروش مرتبط
    planId: String(c.planId || ''),
    amount: round(toNumber(c.amount)),
    downPayment: round(toNumber(c.downPayment)),
    downPaymentFinanceId: String(c.downPaymentFinanceId || ''),
    startDate: String(c.startDate || jFormat(new Date())),
    method: INTEREST_METHODS[c.method] ? c.method : 'flat',
    interval: PAY_INTERVALS[c.interval] ? c.interval : 'monthly',
    months: Math.max(1, Math.round(toNumber(c.months, 12))),
    annualRate: Math.max(0, toNumber(c.annualRate, 0)),
    balloon: round(toNumber(c.balloon)),
    graceDays: Math.max(0, Math.round(toNumber(c.graceDays, 0))),
    lateFeePercent: Math.max(0, toNumber(c.lateFeePercent, 0)),
    accountId: String(c.accountId || ''),
    guarantor: String(c.guarantor || ''),
    guarantorNationalId: String(c.guarantorNationalId || ''),
    chequeRefs: Array.isArray(c.chequeRefs) ? c.chequeRefs : [],
    status: CONTRACT_STATUS[c.status] ? c.status : 'draft',
    installments: Array.isArray(c.installments) ? c.installments : [],
    payments: Array.isArray(c.payments) ? c.payments : [],
    totalPaid: round(toNumber(c.totalPaid)),
    note: String(c.note || ''),
    createdAt: c.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

export function getContract(id) { return query.find('installmentContracts', id); }

export function listContracts({ partyId = '', status = '', q = '', overdueOnly = false } = {}) {
  let items = query.all('installmentContracts');
  if (partyId) items = items.filter(c => c.partyId === partyId);
  if (status) items = items.filter(c => c.status === status);
  if (q) {
    const t = String(q).toLowerCase();
    items = items.filter(c => String(c.docNumber || '').toLowerCase().includes(t) || String(repo.partyName(c.partyId) || '').toLowerCase().includes(t));
  }
  return items.map(c => ({ ...c, summary: contractSummary(c.id) }))
    .filter(c => !overdueOnly || c.summary.overdueCount > 0)
    .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));
}

/**
 * ساخت قرارداد اقساط
 * @param {Object} data {partyId, docId, amount, downPayment, planId یا فیلدهای مستقیم, startDate, accountId}
 */
export function createContract(data = {}) {
  if (!data.partyId) throw new Error('طرف حساب (مشتری) الزامی است');
  if (!repo.party(data.partyId)) throw new Error('طرف حساب یافت نشد');
  const amount = round(toNumber(data.amount));
  if (amount <= 0) throw new Error('مبلغ قرارداد باید بزرگ‌تر از صفر باشد');

  let sched;
  if (data.planId) {
    const plan = getPlan(data.planId);
    if (!plan) throw new Error('طرح اقساط یافت نشد');
    if (toNumber(plan.minAmount) && amount < toNumber(plan.minAmount)) throw new Error(`حداقل مبلغ این طرح ${plan.minAmount} است`);
    if (toNumber(plan.maxAmount) && amount > toNumber(plan.maxAmount)) throw new Error(`حداکثر مبلغ این طرح ${plan.maxAmount} است`);
    sched = scheduleFromPlan(plan, { amount, startDate: data.startDate, downPayment: data.downPayment });
  } else {
    const errs = validateScheduleInput(data);
    if (errs.length) throw new Error(errs[0]);
    sched = buildSchedule({ ...data, amount });
  }

  const startDate = sched.startDate;
  assertOpen(startDate, 'ثبت قرارداد اقساط');

  const rec = normalizeContract({
    ...data,
    amount,
    startDate,
    method: sched.method, interval: sched.interval, months: sched.months,
    annualRate: sched.annualRate, balloon: sched.balloon,
    graceDays: sched.graceDays, lateFeePercent: sched.lateFeePercent,
    downPayment: sched.downPayment,
    installments: sched.installments,
    status: 'draft',
  });
  if (!rec.docNumber) rec.docNumber = nextDocNumber('installment', startDate).docNumber;
  cmd.add('installmentContracts', rec);
  log('ثبت قرارداد اقساط', 'installmentContracts', rec.id, `${rec.docNumber} — ${rec.amount}`);

  // پیش‌پرداخت نقدی → ثبت در مالی
  if (toNumber(rec.downPayment) > 0 && rec.status !== 'draft') {
    const fin = addFinance({
      type: 'receipt', partyId: rec.partyId, accountId: rec.accountId,
      amount: rec.downPayment, date: startDate, method: data.method || 'cash',
      docId: rec.docId || '', reference: rec.docNumber,
      note: `پیش‌پرداخت قرارداد اقساط ${rec.docNumber}`,
    });
    cmd.update('installmentContracts', rec.id, { downPaymentFinanceId: fin.id }, { silent: true });
    rec.downPaymentFinanceId = fin.id;
  }

  touch(true);
  emit('change:installmentContracts', { action: 'add', record: rec });
  return rec;
}

/** فعال‌کردن قرارداد (از پیش‌نویس به جاری) */
export function activateContract(id, { registerDownPayment = true } = {}) {
  const c = getContract(id);
  if (!c) throw new Error('قرارداد یافت نشد');
  if (c.status === 'cancelled') throw new Error('قرارداد فسخ‌شده قابل فعال‌سازی نیست');
  if (c.status !== 'draft') return c;
  const patch = { status: 'active' };
  if (registerDownPayment && toNumber(c.downPayment) > 0 && !c.downPaymentFinanceId) {
    assertOpen(c.startDate, 'فعال‌سازی قرارداد اقساط');
    const fin = addFinance({
      type: 'receipt', partyId: c.partyId, accountId: c.accountId,
      amount: c.downPayment, date: c.startDate, method: 'cash',
      docId: c.docId || '', reference: c.docNumber,
      note: `پیش‌پرداخت قرارداد اقساط ${c.docNumber}`,
    });
    patch.downPaymentFinanceId = fin.id;
  }
  const rec = cmd.update('installmentContracts', id, patch);
  log('فعال‌سازی قرارداد اقساط', 'installmentContracts', id, rec.docNumber);
  touch(true);
  emit('change:installmentContracts', { action: 'update', record: rec });
  return rec;
}

/** خلاصه قرارداد (با وضعیت به‌روز اقساط) */
export function contractSummary(id, refDate = '') {
  const c = typeof id === 'object' ? id : getContract(id);
  if (!c) return null;
  const s = summarize(c.installments || [], refDate);
  const total = round(toNumber(c.amount));
  return {
    ...s,
    amount: total,
    downPayment: round(toNumber(c.downPayment)),
    paidWithDown: round(s.paid + toNumber(c.downPayment)),
    remainingWithDown: round(s.remaining),
    lateFees: round(lateFeesOf(c, refDate)),
    status: deriveStatus(c, s),
    statusLabel: (CONTRACT_STATUS[deriveStatus(c, s)] || {}).label || '',
  };
}

function deriveStatus(c, s) {
  if (c.status === 'cancelled') return 'cancelled';
  if (c.status === 'draft') return 'draft';
  if (s.overdueCount > 0) return 'overdue';
  if (s.remaining <= 0.0001 && s.count > 0) return 'completed';
  return 'active';
}

/** جمع جریمه دیرکرد تخمینی */
export function lateFeesOf(c, refDate = '') {
  const rate = toNumber(c && c.lateFeePercent, 0);
  if (!rate) return 0;
  const today = refDate || jFormat(new Date());
  let total = 0;
  for (const it of (c && c.installments) || []) {
    if (['paid', 'waived'].includes(it.status)) continue;
    const paid = toNumber(it.paid), amt = toNumber(it.amount);
    if (paid >= amt - 0.0001) continue;
    if (daysBetween(it.dueDate, today) <= 0) continue;
    total += lateFee({ ...it, paid, amount: amt }, { annualRate: rate, refDate: today });
  }
  return round(total);
}

/**
 * پرداخت یک قسط
 * @param {string} contractId
 * @param {Object} pay {amount, date, accountId, method, installmentNo, note, financeId}
 *   اگر installmentNo داده نشود، مبلغ به‌ترتیب سررسید تخصیص می‌یابد.
 */
export function payInstallment(contractId, pay = {}) {
  const c = getContract(contractId);
  if (!c) throw new Error('قرارداد یافت نشد');
  if (c.status === 'cancelled') throw new Error('قرارداد فسخ‌شده است');
  if (c.status === 'draft') throw new Error('ابتدا قرارداد را فعال کنید');
  const amount = round(toNumber(pay.amount));
  if (amount <= 0) throw new Error('مبلغ پرداخت باید بزرگ‌تر از صفر باشد');
  const date = pay.date || jFormat(new Date());
  assertOpen(date, 'ثبت پرداخت اقساط');

  let installments;
  let applied;
  if (pay.installmentNo) {
    installments = refreshStatuses(c.installments || [], date);
    const i = installments.findIndex(x => x.no === Number(pay.installmentNo));
    if (i < 0) throw new Error('قسط مورد نظر یافت نشد');
    const due = Math.max(0, round(toNumber(installments[i].amount) - toNumber(installments[i].paid)));
    if (amount > due + 0.0001) throw new Error(`مانده این قسط ${due} است؛ مبلغ بیشتر قابل تخصیص نیست`);
    const newPaidC = round(toNumber(installments[i].paid) + amount);
    installments[i] = { ...installments[i], paid: newPaidC, paidAt: date, status: newPaidC >= toNumber(installments[i].amount) - 0.0001 ? 'paid' : 'partial' };
    applied = [{ no: installments[i].no, amount, remaining: Math.max(0, due - amount) }];
  } else {
    const res = applyPayment(c.installments || [], amount, { strategy: pay.strategy || 'oldest', refDate: date });
    installments = res.installments;
    applied = res.applied;
    if (!applied.length) throw new Error('همه اقساط تسویه شده‌اند؛ مبلغ اضافی قابل تخصیص نیست');
    // به‌روزرسانی تاریخ پرداخت
    for (const a of applied) {
      const i = installments.findIndex(x => x.no === a.no);
      if (i >= 0) installments[i].paidAt = date;
    }
    if (res.unapplied > 0.0001) throw new Error(`فقط ${round(amount - res.unapplied)} قابل تخصیص بود (مانده اقساط کمتر از مبلغ پرداختی است)`);
  }

  // ثبت تراکنش مالی واقعی
  const fin = pay.financeId ? null : addFinance({
    type: 'receipt', partyId: c.partyId, accountId: pay.accountId || c.accountId,
    amount, date, method: pay.method || 'cash',
    docId: c.docId || '', reference: `${c.docNumber}/ق${applied.map(a => a.no).join('و')}`,
    note: pay.note || `پرداخت اقساط قرارداد ${c.docNumber}`,
    installmentId: c.id,
  });

  const summary = summarize(installments, date);
  const patch = {
    installments,
    payments: [...(c.payments || []), {
      id: uid('pay_'), at: new Date().toISOString(), date, amount,
      financeId: fin ? fin.id : (pay.financeId || ''),
      installments: applied.map(a => a.no),
      method: pay.method || 'cash', accountId: pay.accountId || c.accountId, note: pay.note || '',
    }],
    totalPaid: round(summary.paid),
    status: summary.remaining <= 0.0001 ? 'completed' : (summary.overdueCount > 0 ? 'overdue' : 'active'),
  };
  const rec = cmd.update('installmentContracts', contractId, patch, { silent: true });
  log('پرداخت قسط', 'installmentContracts', contractId, `${c.docNumber} — ${amount} (قسط ${applied.map(a => a.no).join('، ')})`);
  touch(true);
  emit('change:installmentContracts', { action: 'update', record: rec });
  return { contract: rec, applied, financeId: fin ? fin.id : (pay.financeId || ''), summary };
}

/** بخشیدن یک قسط (تخفیف/سوخت) */
export function waiveInstallment(contractId, installmentNo, note = '') {
  const c = getContract(contractId);
  if (!c) throw new Error('قرارداد یافت نشد');
  const list = refreshStatuses(c.installments || []);
  const i = list.findIndex(x => x.no === Number(installmentNo));
  if (i < 0) throw new Error('قسط یافت نشد');
  if (list[i].status === 'paid') throw new Error('این قسط پیش‌تر پرداخت شده است');
  list[i] = { ...list[i], status: 'waived', note: note || 'بخشیده شد' };
  const rec = cmd.update('installmentContracts', contractId, { installments: list }, { silent: true });
  log('بخشیدن قسط', 'installmentContracts', contractId, `${c.docNumber} — قسط ${installmentNo}`);
  touch(true);
  emit('change:installmentContracts', { action: 'update', record: rec });
  return rec;
}

/** فسخ قرارداد (برگشت پرداخت‌های ثبت‌شده) */
export function cancelContract(contractId, { reversePayments = true, reason = '' } = {}) {
  const c = getContract(contractId);
  if (!c) throw new Error('قرارداد یافت نشد');
  if (c.status === 'cancelled') return c;
  if (reversePayments) {
    for (const p of (c.payments || [])) {
      if (p.financeId && query.find('finance', p.financeId)) {
        try { removeFinance(p.financeId); } catch (e) { log('خطا در برگشت پرداخت اقساط', 'installmentContracts', contractId, e.message); }
      }
    }
    if (c.downPaymentFinanceId && query.find('finance', c.downPaymentFinanceId)) {
      try { removeFinance(c.downPaymentFinanceId); } catch (e) { log('خطا در برگشت پیش‌پرداخت', 'installmentContracts', contractId, e.message); }
    }
  }
  const rec = cmd.update('installmentContracts', contractId, { status: 'cancelled', note: reason ? `${c.note ? c.note + ' — ' : ''}فسخ: ${reason}` : c.note });
  log('فسخ قرارداد اقساط', 'installmentContracts', contractId, `${c.docNumber} ${reason ? '(' + reason + ')' : ''}`);
  touch(true);
  emit('change:installmentContracts', { action: 'update', record: rec });
  return rec;
}

/** ساخت خودکار چک برای اقساط باقی‌مانده */
export async function createChequesForContract(contractId, { bank = '', onlyUnpaid = true } = {}) {
  const c = getContract(contractId);
  if (!c) throw new Error('قرارداد یافت نشد');
  const { addCheque } = await import('./cheques.js');
  const made = [];
  for (const it of (c.installments || [])) {
    if (onlyUnpaid && ['paid', 'waived'].includes(it.status)) continue;
    const remaining = round(toNumber(it.amount) - toNumber(it.paid));
    if (remaining <= 0) continue;
    made.push(addCheque({
      kind: 'receivable', partyId: c.partyId, amount: remaining,
      dueDate: it.dueDate, issueDate: c.startDate, bank,
      relatedDocId: c.docId || '', note: `چک قسط ${it.no} قرارداد ${c.docNumber}`,
    }));
  }
  if (made.length) {
    cmd.update('installmentContracts', contractId, { chequeRefs: made.map(m => m.id) }, { silent: true });
    touch(true);
    emit('change:installmentContracts', { action: 'update', record: getContract(contractId) });
  }
  return made;
}

/** اقساط سررسیدگذشته همه قراردادها */
export function allOverdue({ days = 0 } = {}) {
  const today = jFormat(new Date());
  const out = [];
  for (const c of query.all('installmentContracts')) {
    if (c.status === 'cancelled' || c.status === 'draft') continue;
    for (const it of overdueList(c.installments || [], { days, refDate: today })) {
      const remaining = round(toNumber(it.amount) - toNumber(it.paid));
      if (remaining <= 0) continue;
      out.push({
        contractId: c.id, docNumber: c.docNumber, partyId: c.partyId,
        partyName: repo.partyName(c.partyId), no: it.no, dueDate: it.dueDate,
        amount: round(toNumber(it.amount)), remaining,
        daysLate: daysBetween(it.dueDate, today),
        lateFee: lateFee(it, { annualRate: toNumber(c.lateFeePercent), refDate: today }),
        status: it.status,
      });
    }
  }
  return out.sort((a, b) => b.daysLate - a.daysLate);
}

/** اقساط نزدیک به سررسید (برای یادآوری پیامکی/ایمیل) */
export function allUpcoming({ days = 7 } = {}) {
  const today = jFormat(new Date());
  const out = [];
  for (const c of query.all('installmentContracts')) {
    if (c.status === 'cancelled' || c.status === 'draft') continue;
    for (const it of upcomingList(c.installments || [], { days, refDate: today })) {
      const remaining = round(toNumber(it.amount) - toNumber(it.paid));
      if (remaining <= 0) continue;
      out.push({ contractId: c.id, docNumber: c.docNumber, partyId: c.partyId, partyName: repo.partyName(c.partyId), no: it.no, dueDate: it.dueDate, amount: remaining, daysLeft: daysBetween(today, it.dueDate) });
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

/** آمار کلی فروش اقساطی */
export function installmentStats() {
  const all = query.all('installmentContracts').filter(c => c.status !== 'cancelled');
  let amount = 0, down = 0, paid = 0, remaining = 0, overdue = 0, fees = 0;
  for (const c of all) {
    const s = contractSummary(c.id);
    if (!s) continue;
    amount += toNumber(c.amount);
    down += toNumber(c.downPayment);
    paid += s.paid;
    remaining += s.remaining;
    overdue += s.overdue;
    fees += s.lateFees;
  }
  return {
    contracts: all.length,
    active: all.filter(c => c.status === 'active').length,
    completed: all.filter(c => c.status === 'completed').length,
    overdueContracts: all.filter(c => c.status === 'overdue').length,
    amount: round(amount), downPayment: round(down),
    paid: round(paid), remaining: round(remaining),
    overdue: round(overdue), lateFees: round(fees),
    collectionRate: amount > 0 ? round((paid + down) / amount * 1000) / 10 : 0,
  };
}

/* ================================================================== */
/*                          ۳) وام‌ها                                  */
/* ================================================================== */

export const LOAN_KIND = {
  received: { label: 'وام دریافتی', hint: 'از بانک/مؤسسه گرفته‌ایم — اقساطش را پرداخت می‌کنیم', sign: -1, financeType: 'payment' },
  granted: { label: 'وام اعطایی', hint: 'به مشتری/کارمند داده‌ایم — اقساطش را دریافت می‌کنیم', sign: 1, financeType: 'receipt' },
};

export const LOAN_STATUS = {
  draft: { label: 'پیش‌نویس', color: 'muted' },
  active: { label: 'جاری', color: 'primary' },
  completed: { label: 'تسویه شده', color: 'success' },
  overdue: { label: 'معوق', color: 'danger' },
  cancelled: { label: 'لغو شده', color: 'warning' },
};

export function normalizeLoan(l = {}) {
  return compact({
    id: String(l.id || uid('lon_')),
    docNumber: String(l.docNumber || ''),
    kind: LOAN_KIND[l.kind] ? l.kind : 'received',
    lender: String(l.lender || '').trim(),          // نام بانک/مؤسسه یا شخص وام‌دهنده
    partyId: String(l.partyId || ''),               // برای وام اعطایی: گیرنده وام
    accountId: String(l.accountId || ''),           // حساب بانکی وام
    repayAccountId: String(l.repayAccountId || ''), // حسابی که اقساط از/به آن می‌رود
    principal: round(toNumber(l.principal)),
    annualRate: Math.max(0, toNumber(l.annualRate, 0)),
    months: Math.max(1, Math.round(toNumber(l.months, 12))),
    interval: PAY_INTERVALS[l.interval] ? l.interval : 'monthly',
    method: INTEREST_METHODS[l.method] ? l.method : 'annuity',
    startDate: String(l.startDate || jFormat(new Date())),
    firstOffset: Math.max(0, Math.round(toNumber(l.firstOffset, 1))),
    graceDays: Math.max(0, Math.round(toNumber(l.graceDays, 0))),
    lateFeePercent: Math.max(0, toNumber(l.lateFeePercent, 0)),
    fees: round(toNumber(l.fees)),                  // کارمزد/هزینه‌های جانبی دریافت وام
    collateral: String(l.collateral || '').trim(),   // وثیقه
    contractNo: String(l.contractNo || '').trim(),
    receivedFinanceId: String(l.receivedFinanceId || ''),
    status: LOAN_STATUS[l.status] ? l.status : 'draft',
    installments: Array.isArray(l.installments) ? l.installments : [],
    payments: Array.isArray(l.payments) ? l.payments : [],
    totalPaid: round(toNumber(l.totalPaid)),
    note: String(l.note || ''),
    createdAt: l.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

export function getLoan(id) { return query.find('loans', id); }

export function listLoans({ kind = '', status = '', q = '' } = {}) {
  let items = query.all('loans');
  if (kind) items = items.filter(l => l.kind === kind);
  if (status) items = items.filter(l => l.status === status);
  if (q) {
    const t = String(q).toLowerCase();
    items = items.filter(l => String(l.lender || '').toLowerCase().includes(t) || String(l.docNumber || '').toLowerCase().includes(t) || String(repo.partyName(l.partyId) || '').toLowerCase().includes(t));
  }
  return items.map(l => ({ ...l, summary: loanSummary(l.id) }))
    .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));
}

/** ثبت وام */
export function createLoan(data = {}) {
  const kind = LOAN_KIND[data.kind] ? data.kind : 'received';
  const principal = round(toNumber(data.principal));
  if (principal <= 0) throw new Error('مبلغ وام باید بزرگ‌تر از صفر باشد');
  if (kind === 'granted' && !data.partyId) throw new Error('برای وام اعطایی، گیرنده وام را انتخاب کنید');
  if (kind === 'received' && !String(data.lender || '').trim()) throw new Error('نام بانک/مؤسسه وام‌دهنده الزامی است');
  const errs = validateScheduleInput({ ...data, amount: principal });
  if (errs.length) throw new Error(errs[0]);

  const sched = buildSchedule({
    amount: principal,
    months: toNumber(data.months, 12),
    interval: data.interval || 'monthly',
    annualRate: toNumber(data.annualRate, 0),
    method: data.method || 'annuity',
    startDate: data.startDate || jFormat(new Date()),
    firstOffset: toNumber(data.firstOffset, 1),
    graceDays: toNumber(data.graceDays, 0),
    lateFeePercent: toNumber(data.lateFeePercent, 0),
    roundTo: toNumber(data.roundTo, 1),
    balloonPercent: toNumber(data.balloonPercent, 0),
    downPayment: 0,
  });
  assertOpen(sched.startDate, 'ثبت وام');

  const rec = normalizeLoan({
    ...data, kind, principal,
    months: sched.months, interval: sched.interval, annualRate: sched.annualRate,
    method: sched.method, startDate: sched.startDate, graceDays: sched.graceDays,
    lateFeePercent: sched.lateFeePercent, installments: sched.installments,
    status: 'draft',
  });
  if (!rec.docNumber) rec.docNumber = nextDocNumber('loan', rec.startDate).docNumber;
  cmd.add('loans', rec);
  log('ثبت وام', 'loans', rec.id, `${LOAN_KIND[kind].label} ${rec.docNumber} — ${principal}`);
  touch(true);
  emit('change:loans', { action: 'add', record: rec });
  return rec;
}

/** فعال‌سازی وام + ثبت دریافت/پرداخت اولیه اصل وام در مالی */
export function activateLoan(id, { registerPrincipal = true } = {}) {
  const l = getLoan(id);
  if (!l) throw new Error('وام یافت نشد');
  if (l.status === 'cancelled') throw new Error('وام لغوشده قابل فعال‌سازی نیست');
  if (l.status !== 'draft') return l;
  const patch = { status: 'active' };
  if (registerPrincipal && !l.receivedFinanceId) {
    assertOpen(l.startDate, 'فعال‌سازی وام');
    const meta = LOAN_KIND[l.kind];
    // وام دریافتی → پول به حساب ما می‌آید (تعهد)؛ وام اعطایی → پول پرداخت می‌کنیم (دارایی)
    const fin = addFinance({
      type: l.kind === 'received' ? 'receipt' : 'payment',
      partyId: l.partyId || '',
      accountId: l.accountId || l.repayAccountId || '',
      amount: l.principal, date: l.startDate, method: 'transfer',
      reference: l.docNumber,
      loanId: l.id, loanPart: 'principal',
      note: `${meta.label} ${l.docNumber} — ${l.lender || repo.partyName(l.partyId)}`,
    });
    patch.receivedFinanceId = fin.id;
    // کارمزد/هزینه‌های جانبی دریافت وام → هزینه مالی
    if (toNumber(l.fees) > 0) {
      addFinance({
        type: 'expense', category: 'financial',
        accountId: l.accountId || l.repayAccountId || '',
        amount: toNumber(l.fees), date: l.startDate, method: 'transfer',
        reference: l.docNumber, loanId: l.id, loanPart: 'fee',
        note: `کارمزد ${meta.label} ${l.docNumber}`,
      });
    }
  }
  const rec = cmd.update('loans', id, patch);
  log('فعال‌سازی وام', 'loans', id, rec.docNumber);
  touch(true);
  emit('change:loans', { action: 'update', record: rec });
  return rec;
}

export function loanSummary(id, refDate = '') {
  const l = typeof id === 'object' ? id : getLoan(id);
  if (!l) return null;
  const s = summarize(l.installments || [], refDate);
  const status = l.status === 'cancelled' ? 'cancelled' : l.status === 'draft' ? 'draft'
    : s.overdueCount > 0 ? 'overdue' : s.remaining <= 0.0001 && s.count > 0 ? 'completed' : 'active';
  return {
    ...s,
    principal: round(toNumber(l.principal)),
    fees: round(toNumber(l.fees)),
    lateFees: round(loanLateFees(l, refDate)),
    status,
    statusLabel: (LOAN_STATUS[status] || {}).label || '',
  };
}

export function loanLateFees(l, refDate = '') {
  const rate = toNumber(l && l.lateFeePercent, 0);
  if (!rate) return 0;
  const today = refDate || jFormat(new Date());
  let total = 0;
  for (const it of (l && l.installments) || []) {
    if (['paid', 'waived'].includes(it.status)) continue;
    if (toNumber(it.paid) >= toNumber(it.amount) - 0.0001) continue;
    if (daysBetween(it.dueDate, today) <= 0) continue;
    total += lateFee(it, { annualRate: rate, refDate: today });
  }
  return round(total);
}

/** پرداخت قسط وام */
export function payLoanInstallment(loanId, pay = {}) {
  const l = getLoan(loanId);
  if (!l) throw new Error('وام یافت نشد');
  if (l.status === 'cancelled') throw new Error('وام لغو شده است');
  if (l.status === 'draft') throw new Error('ابتدا وام را فعال کنید');
  const amount = round(toNumber(pay.amount));
  if (amount <= 0) throw new Error('مبلغ پرداخت باید بزرگ‌تر از صفر باشد');
  const date = pay.date || jFormat(new Date());
  assertOpen(date, 'ثبت پرداخت قسط وام');

  let installments, applied;
  if (pay.installmentNo) {
    installments = refreshStatuses(l.installments || [], date);
    const i = installments.findIndex(x => x.no === Number(pay.installmentNo));
    if (i < 0) throw new Error('قسط یافت نشد');
    const due = Math.max(0, round(toNumber(installments[i].amount) - toNumber(installments[i].paid)));
    if (amount > due + 0.0001) throw new Error(`مانده این قسط ${due} است`);
    const newPaid = round(toNumber(installments[i].paid) + amount);
    installments[i] = {
      ...installments[i], paid: newPaid, paidAt: date,
      status: newPaid >= toNumber(installments[i].amount) - 0.0001 ? 'paid' : 'partial',
    };
    applied = [{ no: installments[i].no, amount, remaining: Math.max(0, due - amount) }];
  } else {
    const res = applyPayment(l.installments || [], amount, { strategy: pay.strategy || 'oldest', refDate: date });
    if (!res.applied.length) throw new Error('همه اقساط تسویه شده‌اند');
    if (res.unapplied > 0.0001) throw new Error(`فقط ${round(amount - res.unapplied)} قابل تخصیص بود`);
    installments = res.installments;
    applied = res.applied;
    for (const a of applied) {
      const i = installments.findIndex(x => x.no === a.no);
      if (i >= 0) installments[i].paidAt = date;
    }
  }

  const meta = LOAN_KIND[l.kind];
  const fin = pay.financeId ? null : addFinance({
    type: meta.financeType,
    partyId: l.partyId || '',
    accountId: pay.accountId || l.repayAccountId || l.accountId || '',
    amount, date, method: pay.method || 'transfer',
    reference: `${l.docNumber}/ق${applied.map(a => a.no).join('و')}`,
    note: pay.note || `پرداخت قسط ${meta.label} ${l.docNumber}`,
    loanId: l.id, loanPart: 'installment', loanInstallmentNos: applied.map(a => a.no),
  });

  const summary = summarize(installments, date);
  const patch = {
    installments,
    payments: [...(l.payments || []), {
      id: uid('lpy_'), at: new Date().toISOString(), date, amount,
      financeId: fin ? fin.id : (pay.financeId || ''),
      installments: applied.map(a => a.no), method: pay.method || 'transfer',
      accountId: pay.accountId || l.repayAccountId || '', note: pay.note || '',
    }],
    totalPaid: round(summary.paid),
    status: summary.remaining <= 0.0001 ? 'completed' : (summary.overdueCount > 0 ? 'overdue' : 'active'),
  };
  const rec = cmd.update('loans', loanId, patch, { silent: true });
  log('پرداخت قسط وام', 'loans', loanId, `${l.docNumber} — ${amount}`);
  touch(true);
  emit('change:loans', { action: 'update', record: rec });
  return { loan: rec, applied, financeId: fin ? fin.id : (pay.financeId || ''), summary };
}

export function cancelLoan(loanId, { reversePayments = true, reason = '' } = {}) {
  const l = getLoan(loanId);
  if (!l) throw new Error('وام یافت نشد');
  if (l.status === 'cancelled') return l;
  if (reversePayments) {
    for (const p of (l.payments || [])) {
      if (p.financeId && query.find('finance', p.financeId)) {
        try { removeFinance(p.financeId); } catch (e) { log('خطا در برگشت پرداخت وام', 'loans', loanId, e.message); }
      }
    }
    if (l.receivedFinanceId && query.find('finance', l.receivedFinanceId)) {
      try { removeFinance(l.receivedFinanceId); } catch (e) { log('خطا در برگشت اصل وام', 'loans', loanId, e.message); }
    }
  }
  const rec = cmd.update('loans', loanId, { status: 'cancelled', note: reason ? `${l.note ? l.note + ' — ' : ''}لغو: ${reason}` : l.note });
  log('لغو وام', 'loans', loanId, l.docNumber);
  touch(true);
  emit('change:loans', { action: 'update', record: rec });
  return rec;
}

/** اقساط سررسیدگذشته همه وام‌ها */
export function loansOverdue({ days = 0 } = {}) {
  const today = jFormat(new Date());
  const out = [];
  for (const l of query.all('loans')) {
    if (l.status === 'cancelled' || l.status === 'draft') continue;
    for (const it of overdueList(l.installments || [], { days, refDate: today })) {
      const remaining = round(toNumber(it.amount) - toNumber(it.paid));
      if (remaining <= 0) continue;
      out.push({
        loanId: l.id, docNumber: l.docNumber, kind: l.kind, kindLabel: LOAN_KIND[l.kind].label,
        lender: l.lender || repo.partyName(l.partyId), no: it.no, dueDate: it.dueDate,
        amount: round(toNumber(it.amount)), remaining, daysLate: daysBetween(it.dueDate, today),
        lateFee: lateFee(it, { annualRate: toNumber(l.lateFeePercent), refDate: today }),
      });
    }
  }
  return out.sort((a, b) => b.daysLate - a.daysLate);
}

/** اقساط وام نزدیک به سررسید */
export function loansUpcoming({ days = 7 } = {}) {
  const today = jFormat(new Date());
  const out = [];
  for (const l of query.all('loans')) {
    if (l.status === 'cancelled' || l.status === 'draft') continue;
    for (const it of upcomingList(l.installments || [], { days, refDate: today })) {
      const remaining = round(toNumber(it.amount) - toNumber(it.paid));
      if (remaining <= 0) continue;
      out.push({ loanId: l.id, docNumber: l.docNumber, kind: l.kind, kindLabel: LOAN_KIND[l.kind].label, lender: l.lender || repo.partyName(l.partyId), no: it.no, dueDate: it.dueDate, amount: remaining, daysLeft: daysBetween(today, it.dueDate) });
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

/** آمار وام‌ها */
export function loanStats() {
  const all = query.all('loans').filter(l => l.status !== 'cancelled');
  const st = { loans: all.length, received: 0, granted: 0, receivedPrincipal: 0, grantedPrincipal: 0, paid: 0, remaining: 0, overdue: 0, fees: 0 };
  for (const l of all) {
    const s = loanSummary(l.id);
    if (!s) continue;
    if (l.kind === 'received') { st.received++; st.receivedPrincipal += toNumber(l.principal); }
    else { st.granted++; st.grantedPrincipal += toNumber(l.principal); }
    st.paid += s.paid; st.remaining += s.remaining; st.overdue += s.overdue; st.fees += s.lateFees + toNumber(l.fees);
  }
  st.receivedPrincipal = round(st.receivedPrincipal);
  st.grantedPrincipal = round(st.grantedPrincipal);
  st.paid = round(st.paid); st.remaining = round(st.remaining);
  st.overdue = round(st.overdue); st.fees = round(st.fees);
  return st;
}
