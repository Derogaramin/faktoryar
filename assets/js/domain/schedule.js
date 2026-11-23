/**
 * فاکتوریار — موتور زمان‌بندی اقساط (Schedule Engine)
 * ------------------------------------------------------------------
 * این ماژول «خالص» است (بدون دسترسی به پایگاه داده یا DOM) و بین
 * «فروش اقساطی» و «وام‌ها» مشترک است.
 *
 * روش‌های محاسبه سود:
 *  - none     : بدون سود (فقط تقسیم اصل مبلغ)
 *  - flat     : سود ثابت — کل سود از پیش محاسبه و مساوی تقسیم می‌شود
 *  - reducing : مانده کاهنده — سود هر قسط بر مانده ابتدای همان دوره
 *  - annuity  : قسط مساوی (PMT) — همه اقساط هم‌مبلغ، سهم سود نزولی
 *
 * نکته مهم: گردکردن باعث اختلاف جزئی می‌شود؛ اختلاف همیشه روی
 * «آخرین قسط» تسویه می‌شود تا جمع اقساط دقیقاً برابر مبلغ قابل پرداخت باشد.
 */
import { toNumber, round } from '../utils/numbers.js';
import { addMonths, addDays, parseJalali, jFormat, jalaliStr, daysBetween } from '../utils/jalaali.js';

export const INTEREST_METHODS = {
  none: { label: 'بدون سود', hint: 'تقسیم مساوی اصل مبلغ' },
  flat: { label: 'سود ثابت (Flat)', hint: 'کل سود از پیش محاسبه و مساوی تقسیم می‌شود' },
  reducing: { label: 'مانده کاهنده', hint: 'سود هر دوره بر مانده ابتدای همان دوره' },
  annuity: { label: 'قسط مساوی (Annuity)', hint: 'همه اقساط هم‌مبلغ؛ سهم سود به‌تدریج کم می‌شود' },
};

export const PAY_INTERVALS = {
  monthly: { label: 'ماهانه', months: 1 },
  bimonthly: { label: 'دوماهه', months: 2 },
  quarterly: { label: 'سه‌ماهه', months: 3 },
  semiannual: { label: 'شش‌ماهه', months: 6 },
  annual: { label: 'سالانه', months: 12 },
};

export const INSTALLMENT_STATUS = {
  pending: { label: 'در انتظار', color: 'muted' },
  partial: { label: 'پرداخت جزئی', color: 'warning' },
  paid: { label: 'پرداخت شده', color: 'success' },
  overdue: { label: 'سررسید گذشته', color: 'danger' },
  grace: { label: 'در مهلت تشویقی', color: 'info' },
  waived: { label: 'بخشیده شده', color: 'muted' },
};

/**
 * ساخت برنامه اقساط
 * @param {Object} o
 *  amount       مبلغ کل (قبل از پیش‌پرداخت)
 *  downPayment  پیش‌پرداخت نقدی
 *  downPercent  درصد پیش‌پرداخت (اگر downPayment داده نشود)
 *  months       تعداد اقساط
 *  interval     کلید PAY_INTERVALS (پیش‌فرض monthly)
 *  annualRate   نرخ سود سالانه (درصد)
 *  method       کلید INTEREST_METHODS
 *  startDate    تاریخ شروع (شمسی)
 *  firstOffset  فاصله نخستین سررسید از شروع (بر حسب دوره؛ پیش‌فرض ۱)
 *  roundTo      واحد گردکردن مبلغ هر قسط (پیش‌فرض ۱)
 *  graceDays    مهلت تشویقی (روز)
 *  lateFeePercent جریمه دیرکرد سالانه (درصد) — برای محاسبه تخمینی
 *  balloonPercent درصد پرداخت پایانی یکجا (بالون)
 * @returns {Object} برنامه کامل اقساط
 */
export function buildSchedule(o = {}) {
  const amount = Math.max(0, round(toNumber(o.amount)));
  const months = Math.max(1, Math.min(600, Math.round(toNumber(o.months, 12))));
  const intervalKey = PAY_INTERVALS[o.interval] ? o.interval : 'monthly';
  const perMonths = PAY_INTERVALS[intervalKey].months;
  const method = INTEREST_METHODS[o.method] ? o.method : 'flat';
  const annualRate = Math.max(0, toNumber(o.annualRate, 0));
  const roundTo = o.roundTo === undefined ? 1 : Math.max(0, toNumber(o.roundTo, 1));
  const graceDays = Math.max(0, Math.round(toNumber(o.graceDays, 0)));
  const lateFeePercent = Math.max(0, toNumber(o.lateFeePercent, 0));

  // پیش‌پرداخت
  let downPayment = toNumber(o.downPayment, 0);
  if (!downPayment && toNumber(o.downPercent, 0) > 0) downPayment = amount * toNumber(o.downPercent) / 100;
  downPayment = Math.min(amount, Math.max(0, round(downPayment)));
  const financed = round(amount - downPayment);

  // پرداخت بالون (یکجا در پایان)
  const balloonPercent = Math.min(90, Math.max(0, toNumber(o.balloonPercent, 0)));
  const balloon = round(financed * balloonPercent / 100);
  const principalToSplit = round(financed - balloon);

  // تاریخ‌ها
  const start = o.startDate || jFormat(new Date());
  const firstOffset = o.firstOffset === undefined ? 1 : Math.max(0, Math.round(toNumber(o.firstOffset, 1)));
  const dueDates = [];
  for (let i = 1; i <= months; i++) {
    dueDates.push(addMonths(start, (i - 1 + firstOffset) * perMonths));
  }

  // نرخ دوره‌ای
  const yearsPerPeriod = perMonths / 12;
  const ratePerPeriod = annualRate / 100 * yearsPerPeriod;

  let parts = [];
  let totalInterest = 0;

  if (method === 'none' || annualRate <= 0) {
    const each = roundDown(principalToSplit / months, roundTo);
    parts = Array.from({ length: months }, () => ({ principal: each, interest: 0 }));
  } else if (method === 'flat') {
    const years = (months * perMonths) / 12;
    totalInterest = round(principalToSplit * (annualRate / 100) * years);
    const pEach = roundDown(principalToSplit / months, roundTo);
    const iEach = roundDown(totalInterest / months, roundTo);
    parts = Array.from({ length: months }, () => ({ principal: pEach, interest: iEach }));
  } else if (method === 'reducing') {
    let balance = principalToSplit;
    for (let i = 0; i < months; i++) {
      const p = i === months - 1 ? balance : roundDown(principalToSplit / months, roundTo);
      const interest = round(balance * ratePerPeriod);
      balance = round(balance - p);
      parts.push({ principal: p, interest });
      totalInterest += interest;
    }
    totalInterest = round(totalInterest);
  } else if (method === 'annuity') {
    // PMT = P·r / (1 − (1+r)^−n)
    const r = ratePerPeriod;
    const pmt = r === 0
      ? principalToSplit / months
      : principalToSplit * r / (1 - Math.pow(1 + r, -months));
    let balance = principalToSplit;
    for (let i = 0; i < months; i++) {
      const interest = round(balance * r);
      let principal = roundDown(pmt - interest, roundTo);
      if (i === months - 1) principal = balance;
      if (principal > balance) principal = balance;
      balance = round(balance - principal);
      parts.push({ principal, interest });
      totalInterest += interest;
    }
    totalInterest = round(totalInterest);
  }

  // تسویه اختلاف گردکردن روی آخرین قسط
  const sumPrincipal = parts.reduce((a, p) => a + p.principal, 0);
  const diff = round(principalToSplit - sumPrincipal);
  if (Math.abs(diff) >= 0.0001 && parts.length) parts[parts.length - 1].principal = round(parts[parts.length - 1].principal + diff);

  const installments = parts.map((p, i) => {
    const amount = round2(p.principal + p.interest, roundTo);
    return {
      no: i + 1,
      dueDate: dueDates[i] || addMonths(start, (i + firstOffset) * perMonths),
      principal: round(p.principal),
      interest: round(p.interest),
      amount,
      paid: 0,
      paidAt: '',
      status: 'pending',
      financeId: '',
      note: '',
      graceUntil: graceDays ? addDays(dueDates[i] || start, graceDays) : '',
    };
  });

  // پرداخت بالون به‌عنوان قسط پایانی جداگانه
  if (balloon > 0) {
    installments.push({
      no: installments.length + 1,
      dueDate: addMonths(start, (months + firstOffset) * perMonths),
      principal: balloon, interest: 0, amount: balloon,
      paid: 0, paidAt: '', status: 'pending', financeId: '',
      note: 'پرداخت پایانی یکجا (بالون)',
      isBalloon: true,
      graceUntil: graceDays ? addDays(addMonths(start, (months + firstOffset) * perMonths), graceDays) : '',
    });
  }

  const totalPayable = round(installments.reduce((a, x) => a + x.amount, 0));
  const recomputedInterest = round(totalPayable - principalToSplit);

  return {
    method, interval: intervalKey, months: installments.length,
    amount, downPayment, financed, balloon,
    principalToSplit,
    annualRate, ratePerPeriod: round(ratePerPeriod * 1000000) / 1000000,
    startDate: start, firstOffset, graceDays, lateFeePercent, roundTo,
    totalInterest: recomputedInterest,
    totalPayable,
    totalWithDown: round(totalPayable + downPayment),
    installmentBase: roundDown(totalPayable / Math.max(1, installments.length), roundTo),
    installments,
  };
}

function roundDown(v, unit) {
  const n = toNumber(v);
  if (!unit || unit <= 1) return round(n);
  return Math.round(n / unit) * unit;
}
function round2(v, unit) {
  const n = toNumber(v);
  if (!unit || unit <= 1) return round(n);
  return Math.round(n / unit) * unit;
}

/* ================= وضعیت و خلاصه ================= */

/**
 * به‌روزرسانی وضعیت اقساط بر اساس مبلغ پرداختی و تاریخ مرجع
 * @param {Array} installments
 * @param {string} refDate تاریخ مرجع (پیش‌فرض امروز)
 */
export function refreshStatuses(installments = [], refDate = '') {
  const today = refDate || jFormat(new Date());
  return (installments || []).map(it => {
    const paid = toNumber(it.paid);
    const amount = toNumber(it.amount);
    if (it.status === 'waived') return { ...it };
    if (paid >= amount - 0.0001) return { ...it, status: 'paid' };
    if (paid > 0) return { ...it, status: 'partial' };
    const due = String(it.dueDate || '');
    if (due && daysBetween(due, today) > 0) {
      const grace = String(it.graceUntil || '');
      if (grace && daysBetween(grace, today) <= 0) return { ...it, status: 'grace' };
      return { ...it, status: 'overdue' };
    }
    return { ...it, status: 'pending' };
  });
}

/** خلاصه یک قرارداد/وام */
export function summarize(installments = [], refDate = '') {
  const list = refreshStatuses(installments, refDate);
  const today = refDate || jFormat(new Date());
  let paid = 0, remaining = 0, overdue = 0, overdueCount = 0, upcoming = 0, interestPaid = 0;
  let next = null;
  let waivedAmount = 0;
  for (const it of list) {
    const amt = toNumber(it.amount);
    const p = Math.min(amt, toNumber(it.paid));
    paid += p;
    // قسط بخشیده‌شده دیگر «مانده» نیست (به‌عنوان تخفیف/سوخت کنار گذاشته می‌شود)
    const rem = it.status === 'waived' ? 0 : Math.max(0, amt - p);
    if (it.status === 'waived') waivedAmount += Math.max(0, amt - p);
    remaining += rem;
    if (it.status === 'paid') interestPaid += toNumber(it.interest);
    if (it.status === 'overdue') { overdue += rem; overdueCount++; }
    if (rem > 0 && !next) next = it;
    if (rem > 0 && it.dueDate && daysBetween(today, it.dueDate) >= 0 && daysBetween(today, it.dueDate) <= 30) upcoming += rem;
  }
  return {
    count: list.length,
    paidCount: list.filter(i => i.status === 'paid').length,
    overdueCount,
    graceCount: list.filter(i => i.status === 'grace').length,
    partialCount: list.filter(i => i.status === 'partial').length,
    paid: round(paid),
    waivedCount: list.filter(i => i.status === 'waived').length,
    waived: round(waivedAmount),
    remaining: round(remaining),
    overdue: round(overdue),
    upcoming30: round(upcoming),
    interestPaid: round(interestPaid),
    total: round(paid + remaining + waivedAmount),
    progress: (paid + remaining + waivedAmount) > 0 ? round(paid / (paid + remaining + waivedAmount) * 1000) / 10 : 0,
    nextDue: next ? next.dueDate : '',
    nextAmount: next ? round(toNumber(next.amount) - Math.min(toNumber(next.amount), toNumber(next.paid))) : 0,
    nextNo: next ? next.no : 0,
    installments: list,
  };
}

/** جریمه دیرکرد تخمینی برای یک قسط سررسیدگذشته */
export function lateFee(installment, { annualRate = 0, refDate = '' } = {}) {
  const today = refDate || jFormat(new Date());
  const due = String(installment && installment.dueDate || '');
  if (!due || !annualRate) return 0;
  const days = Math.max(0, daysBetween(due, today));
  if (!days) return 0;
  const outstanding = Math.max(0, toNumber(installment.amount) - toNumber(installment.paid));
  return round(outstanding * (toNumber(annualRate) / 100) * (days / 365));
}

/** اقساط سررسیدگذشته تا N روز */
export function overdueList(installments = [], { days = 0, refDate = '' } = {}) {
  const today = refDate || jFormat(new Date());
  return refreshStatuses(installments, today).filter(it => {
    if (it.status !== 'overdue' && it.status !== 'partial') return false;
    if (!days) return true;
    const d = daysBetween(it.dueDate, today);
    return d <= toNumber(days);
  });
}

/** اقساط نزدیک به سررسید (برای یادآوری) */
export function upcomingList(installments = [], { days = 7, refDate = '' } = {}) {
  const today = refDate || jFormat(new Date());
  const n = Math.max(0, toNumber(days));
  return refreshStatuses(installments, today).filter(it => {
    if (['paid', 'waived'].includes(it.status)) return false;
    const d = daysBetween(today, it.dueDate);
    return d >= -n && d <= n;
  });
}

/**
 * تخصیص یک مبلغ پرداختی به اقساط (به‌ترتیب سررسید)
 * @returns {{applied:Array<{no,amount,remaining}>, unapplied:number}}
 */
export function applyPayment(installments, amount, { strategy = 'oldest', refDate = '' } = {}) {
  let rest = Math.max(0, round(toNumber(amount)));
  const list = refreshStatuses(installments, refDate);
  const order = list.map((it, i) => i);
  if (strategy === 'smallest') order.sort((a, b) => toNumber(list[a].amount) - toNumber(list[b].amount));
  else if (strategy === 'largest') order.sort((a, b) => toNumber(list[b].amount) - toNumber(list[a].amount));
  else order.sort((a, b) => String(list[a].dueDate).localeCompare(String(list[b].dueDate)) || list[a].no - list[b].no);

  const applied = [];
  for (const i of order) {
    if (rest <= 0) break;
    const it = list[i];
    if (it.status === 'waived') continue;
    const due = Math.max(0, round(toNumber(it.amount) - toNumber(it.paid)));
    if (due <= 0) continue;
    const pay = Math.min(due, rest);
    list[i] = { ...it, paid: round(toNumber(it.paid) + pay), status: pay >= due ? 'paid' : 'partial' };
    applied.push({ no: it.no, amount: round(pay), remaining: round(due - pay), dueDate: it.dueDate });
    rest = round(rest - pay);
  }
  return { installments: list, applied, unapplied: round(rest) };
}

/**
 * تبدیل برنامه به «طرح» قابل ذخیره (بدون وضعیت پرداخت)
 */
export function planFromSchedule(sched) {
  return {
    method: sched.method, interval: sched.interval, months: sched.months,
    annualRate: sched.annualRate, downPercent: sched.amount ? round(sched.downPayment / sched.amount * 1000) / 10 : 0,
    balloonPercent: 0, graceDays: sched.graceDays, lateFeePercent: sched.lateFeePercent, roundTo: sched.roundTo,
  };
}

/**
 * ساخت برنامه از یک «طرح» (template) + مبلغ
 */
export function scheduleFromPlan(plan = {}, { amount, startDate, downPayment, months, annualRate } = {}) {
  return buildSchedule({
    amount: amount !== undefined ? amount : toNumber(plan.amount, 0),
    downPayment: downPayment !== undefined ? downPayment : undefined,
    downPercent: downPayment === undefined ? toNumber(plan.downPercent, 0) : 0,
    months: months !== undefined ? months : toNumber(plan.months, 12),
    interval: plan.interval || 'monthly',
    annualRate: annualRate !== undefined ? annualRate : toNumber(plan.annualRate, 0),
    method: plan.method || 'flat',
    startDate: startDate || jFormat(new Date()),
    firstOffset: toNumber(plan.firstOffset, 1),
    roundTo: toNumber(plan.roundTo, 1),
    graceDays: toNumber(plan.graceDays, 0),
    lateFeePercent: toNumber(plan.lateFeePercent, 0),
    balloonPercent: toNumber(plan.balloonPercent, 0),
  });
}

/** اعتبارسنجی ورودی‌های ساخت برنامه */
export function validateScheduleInput(o = {}) {
  const errs = [];
  if (toNumber(o.amount) <= 0) errs.push('مبلغ باید بزرگ‌تر از صفر باشد');
  const m = Math.round(toNumber(o.months, 0));
  if (!m || m < 1) errs.push('تعداد اقساط باید حداقل ۱ باشد');
  if (m > 600) errs.push('تعداد اقساط بیش از حد زیاد است (حداکثر ۶۰۰)');
  if (toNumber(o.downPayment, 0) > toNumber(o.amount)) errs.push('پیش‌پرداخت نمی‌تواند بیشتر از مبلغ کل باشد');
  if (toNumber(o.annualRate, 0) < 0) errs.push('نرخ سود نمی‌تواند منفی باشد');
  if (toNumber(o.annualRate, 0) > 200) errs.push('نرخ سود غیرمنطقی است (بیش از ۲۰۰٪)');
  if (o.startDate && !parseJalali(o.startDate)) errs.push('تاریخ شروع معتبر نیست');
  return errs;
}

export { jalaliStr, daysBetween };
