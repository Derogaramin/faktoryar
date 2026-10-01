/**
 * فاکتوریار — موتور چک و اسناد دریافتنی/پرداختنی
 * چرخه: در صندوق → سپرده‌شده (در جریان وصول) → وصول/پرداخت‌شده
 *       هر وضعیت → برگشت‌خورده / باطل (طبق ماتریس مجاز)
 * اثر مالی: هنگام «وصول/پرداخت» و «برگشت پس از وصول» تراکنش مالی خودکار ثبت می‌شود.
 */
import { query, cmd, touch, emit, repo, settings, log, nextDocNumber } from '../data/db.js';
import { uid } from '../utils/helpers.js';
import { toNumber, round } from '../utils/numbers.js';
import { jFormat, jalaliToDate, daysBetween, parseJalali } from '../utils/jalaali.js';
import { CHEQUE_KIND, CHEQUE_STATUS, CHEQUE_TRANSITIONS, CHEQUE_TRANSITIONS_PAYABLE } from '../data/defaults.js';
import { addFinance } from './finance.js';
import { assertOpen } from './period.js';

const cmp = (a, b) => {
  const da = parseJalali(a), db2 = parseJalali(b);
  if (!da || !db2) return 0;
  return (da.jy - db2.jy) || (da.jm - db2.jm) || (da.jd - db2.jd);
};

/* ---------------- ثبت و ویرایش ---------------- */

export function addCheque(data) {
  const kind = data.kind === 'payable' ? 'payable' : 'receivable';
  if (!data.partyId) throw new Error('طرف حساب (صادرکننده/ذی‌نفع) الزامی است');
  if (toNumber(data.amount) <= 0) throw new Error('مبلغ چک باید بزرگ‌تر از صفر باشد');
  if (!data.dueDate) throw new Error('تاریخ سررسید الزامی است');
  if (data.issueDate && cmp(data.dueDate, data.issueDate) < 0) throw new Error('سررسید نمی‌تواند پیش از تاریخ صدور باشد');
  assertOpen(data.issueDate || jFormat(new Date()), 'ثبت چک');

  const rec = {
    id: data.id || uid('chq_'),
    docNumber: data.docNumber || nextDocNumber('cheque', data.issueDate).docNumber,
    chequeNo: String(data.chequeNo || '').trim(),
    sayadId: String(data.sayadId || '').trim(),
    kind,
    partyId: data.partyId,
    accountId: data.accountId || '',
    bank: data.bank || '',
    branch: data.branch || '',
    amount: round(toNumber(data.amount)),
    issueDate: data.issueDate || jFormat(new Date()),
    dueDate: data.dueDate,
    status: data.status || 'safe',
    relatedDocId: data.relatedDocId || '',
    note: data.note || '',
    history: [{ date: jFormat(new Date()), action: 'create', note: 'ثبت چک' }],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (data.id && query.find('cheques', data.id)) cmd.update('cheques', data.id, rec, { silent: true });
  else cmd.add('cheques', rec, { silent: true });
  log('ثبت چک', 'cheques', rec.id, `${CHEQUE_KIND[kind]} ${rec.docNumber} — ${rec.amount}`);
  touch(true);
  emit('change:cheques', { action: 'add', record: rec });
  return rec;
}

export function updateCheque(id, patch) {
  const c = query.find('cheques', id);
  if (!c) throw new Error('چک یافت نشد');
  if (c.status !== 'safe' && ['amount', 'partyId', 'dueDate', 'kind'].some(k => k in patch)) {
    throw new Error('چک از وضعیت «در صندوق» خارج شده؛ این فیلدها قابل ویرایش نیستند');
  }
  const rec = cmd.update('cheques', id, patch);
  log('ویرایش چک', 'cheques', id, rec.docNumber);
  touch(true);
  emit('change:cheques', { action: 'update', record: rec });
  return rec;
}

/* ---------------- تغییر وضعیت ---------------- */

/** عملیات‌های مجاز برای چک بر اساس نوع و وضعیت */
export function allowedActions(cheque) {
  const map = cheque.kind === 'payable' ? CHEQUE_TRANSITIONS_PAYABLE : CHEQUE_TRANSITIONS;
  return map[cheque.status] || [];
}

export function transition(id, action, opts = {}) {
  const c = query.find('cheques', id);
  if (!c) throw new Error('چک یافت نشد');
  const allowed = allowedActions(c);
  if (!allowed.includes(action)) {
    throw new Error(`انتقال «${c.status}» → «${action}» مجاز نیست`);
  }
  const date = opts.date || jFormat(new Date());
  assertOpen(date, 'تغییر وضعیت چک');
  const note = opts.note || '';
  const accountId = opts.accountId || c.accountId || '';
  const history = [...(c.history || []), { date, action, note }];
  const patch = { history };
  let financeRec = null;

  switch (action) {
    case 'deposit':
      patch.status = 'deposited';
      patch.depositDate = date;
      patch.depositAccountId = accountId;
      break;

    case 'clear': {
      patch.status = 'cleared';
      patch.clearDate = date;
      // اثر مالی: دریافت (چک دریافتنی) یا پرداخت (چک پرداختنی)
      financeRec = addFinance({
        type: c.kind === 'receivable' ? 'receipt' : 'payment',
        date, partyId: c.partyId, amount: c.amount,
        method: 'cheque', reference: c.chequeNo || c.docNumber,
        accountId: accountId || undefined,
        note: `${c.kind === 'receivable' ? 'وصول چک' : 'پرداخت چک'} ${c.docNumber}${note ? ' — ' + note : ''}`,
        chequeId: c.id,
      });
      patch.financeId = financeRec.id;
      break;
    }

    case 'bounce': {
      patch.status = 'bounced';
      patch.bounceDate = date;
      patch.bounceNote = note;
      // اگر پیش‌تر وصول شده بود، اثر مالی معکوس ثبت می‌شود
      if (c.status === 'cleared') {
        financeRec = addFinance({
          type: c.kind === 'receivable' ? 'payment' : 'receipt',
          date, partyId: c.partyId, amount: c.amount,
          method: 'cheque', reference: (c.chequeNo || c.docNumber) + '-B',
          accountId: accountId || undefined,
          note: `برگشت چک ${c.docNumber}${note ? ' — ' + note : ''}`,
          chequeId: c.id,
          bounce: true,
        });
        patch.reverseFinanceId = financeRec.id;
      }
      break;
    }

    case 'cancel':
      patch.status = 'cancelled';
      patch.cancelDate = date;
      patch.cancelNote = note;
      break;

    default:
      throw new Error('عملیات نامعتبر: ' + action);
  }

  const rec = cmd.update('cheques', id, patch);
  log('تغییر وضعیت چک', 'cheques', id, `${c.docNumber} → ${CHEQUE_STATUS[rec.status].label}`);
  touch(true);
  emit('change:cheques', { action, record: rec });
  return { cheque: rec, finance: financeRec };
}

export function removeCheque(id) {
  const c = query.find('cheques', id);
  if (!c) return false;
  if (c.status === 'cleared') throw new Error('چک وصول/پرداخت‌شده قابل حذف نیست؛ آن را «برگشت» بزنید یا باطل کنید');
  const fins = query.where('finance', f => f.chequeId === id);
  fins.forEach(f => cmd.remove('finance', f.id, { silent: true }));
  cmd.remove('cheques', id, { silent: true });
  log('حذف چک', 'cheques', id, c.docNumber);
  touch(true);
  emit('change:cheques', { action: 'remove', id });
  return true;
}

/* ---------------- پرس‌وجو ---------------- */

export function listCheques({ kind = '', status = '', partyId = '', from = '', to = '', q = '', dueWithin = 0 } = {}) {
  let items = query.all('cheques');
  if (kind) items = items.filter(c => c.kind === kind);
  if (status) items = items.filter(c => Array.isArray(status) ? status.includes(c.status) : c.status === status);
  if (partyId) items = items.filter(c => c.partyId === partyId);
  if (from) items = items.filter(c => cmp(c.dueDate, from) >= 0);
  if (to) items = items.filter(c => cmp(c.dueDate, to) <= 0);
  if (q) {
    const s = String(q).toLowerCase();
    items = items.filter(c =>
      (c.docNumber || '').toLowerCase().includes(s) ||
      (c.chequeNo || '').toLowerCase().includes(s) ||
      (c.sayadId || '').includes(s) ||
      (repo.party(c.partyId)?.name || '').toLowerCase().includes(s) ||
      (c.bank || '').toLowerCase().includes(s));
  }
  if (dueWithin > 0) {
    const today = jFormat(new Date());
    items = items.filter(c => ['safe', 'deposited'].includes(c.status) && cmp(c.dueDate, today) >= 0 && daysBetween(today, c.dueDate) <= dueWithin);
  }
  return items
    .sort((a, b) => cmp(a.dueDate, b.dueDate))
    .map(enrich);
}

export function enrich(c) {
  const today = jFormat(new Date());
  const days = daysBetween(today, c.dueDate);
  const open = ['safe', 'deposited'].includes(c.status);
  return {
    ...c,
    kindLabel: CHEQUE_KIND[c.kind] || c.kind,
    statusLabel: (CHEQUE_STATUS[c.status] || {}).label || c.status,
    statusColor: (CHEQUE_STATUS[c.status] || {}).color || 'muted',
    partyName: repo.partyName(c.partyId),
    accountName: c.accountId ? repo.accountName(c.accountId) : '—',
    daysLeft: open ? days : null,
    isOverdue: open && days < 0,
    isDueSoon: open && days >= 0 && days <= (settings().reminders?.chequeDays ?? 7),
    relatedDoc: c.relatedDocId ? repo.document(c.relatedDocId)?.docNumber || '' : '',
  };
}

export function chequeSummary({ from = '', to = '' } = {}) {
  const all = listCheques({});
  const filtered = (from || to) ? all.filter(c => (!from || cmp(c.dueDate, from) >= 0) && (!to || cmp(c.dueDate, to) <= 0)) : all;
  const sum = (f) => round(filtered.filter(f).reduce((a, c) => a + toNumber(c.amount), 0));
  const today = jFormat(new Date());
  return {
    receivableOpen: sum(c => c.kind === 'receivable' && ['safe', 'deposited'].includes(c.status)),
    payableOpen: sum(c => c.kind === 'payable' && ['safe', 'deposited'].includes(c.status)),
    receivableCleared: sum(c => c.kind === 'receivable' && c.status === 'cleared'),
    payableCleared: sum(c => c.kind === 'payable' && c.status === 'cleared'),
    bounced: sum(c => c.status === 'bounced'),
    bouncedCount: filtered.filter(c => c.status === 'bounced').length,
    overdue: sum(c => ['safe', 'deposited'].includes(c.status) && cmp(c.dueDate, today) < 0),
    overdueCount: filtered.filter(c => ['safe', 'deposited'].includes(c.status) && cmp(c.dueDate, today) < 0).length,
    dueSoon: sum(c => c.isDueSoon),
    dueSoonCount: filtered.filter(c => c.isDueSoon).length,
    total: sum(() => true),
    count: filtered.length,
  };
}

/** سررسیدهای پیش‌رو و معوق (برای یادآورها) */
export function dueReminders(days = 7) {
  const today = jFormat(new Date());
  return listCheques({ status: ['safe', 'deposited'] })
    .map(c => ({ ...c, _days: daysBetween(today, c.dueDate) }))
    .filter(c => c._days <= days)
    .sort((a, b) => a._days - b._days);
}

export { CHEQUE_KIND, CHEQUE_STATUS, CHEQUE_TRANSITIONS, CHEQUE_TRANSITIONS_PAYABLE, cmp };
