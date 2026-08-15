/**
 * فاکتوریار — موتور یادآورها (سررسید چک‌ها، فاکتورهای معوق، موجودی، پشتیبان)
 */
import { query, repo, settings } from '../data/db.js';
import { toNumber, money } from '../utils/numbers.js';
import { jFormat, daysBetween, jalaliToDate } from '../utils/jalaali.js';
import { dueReminders } from './cheques.js';
import { inventoryList } from './inventory.js';
import { getPrefs } from '../data/store.js';

const todayStr = () => jFormat(new Date());

/**
 * فهرست یکپارچه یادآورها
 * @returns {Array<{id,type,severity,title,detail,date,amount,route,params,icon}>}
 */
export function reminders() {
  const st = settings();
  const rem = st.reminders || { enabled: true, chequeDays: 7, invoiceDays: 7, stockAlert: true, backupDays: 7 };
  if (rem.enabled === false) return [];
  const out = [];
  const today = todayStr();

  /* ---------- ۱. چک‌های سررسیدشده / نزدیک سررسید ---------- */
  for (const c of dueReminders(rem.chequeDays ?? 7)) {
    const days = daysBetween(today, c.dueDate);
    out.push({
      id: 'chq-' + c.id,
      type: days < 0 ? 'cheque-overdue' : 'cheque-due',
      severity: days < 0 ? 'danger' : days <= 2 ? 'warning' : 'info',
      icon: 'cash',
      title: days < 0
        ? `چک ${c.kind === 'receivable' ? 'دریافتنی' : 'پرداختنی'} معوق: ${c.docNumber}`
        : `سررسید چک ${c.kind === 'receivable' ? 'دریافتنی' : 'پرداختنی'} ${c.docNumber} در ${days === 0 ? 'امروز' : days + ' روز آینده'}`,
      detail: `${c.partyName} • ${c.bank || '—'} • وضعیت: ${c.statusLabel}`,
      date: c.dueDate,
      amount: toNumber(c.amount),
      route: 'cheques',
      params: { q: c.docNumber },
    });
  }

  /* ---------- ۲. فاکتورهای سررسید گذشته / نزدیک سررسید ---------- */
  const invoiceDays = rem.invoiceDays ?? 7;
  for (const d of query.where('documents', x => x.status === 'confirmed' && x.type !== 'proforma' && toNumber(x.calc.balance) > 0 && x.dueDate)) {
    const days = daysBetween(today, d.dueDate);
    if (days > invoiceDays) continue;
    const isSale = d.type === 'sale' || d.type === 'sale_return';
    out.push({
      id: 'inv-' + d.id,
      type: days < 0 ? 'invoice-overdue' : 'invoice-due',
      severity: days < 0 ? 'danger' : 'warning',
      icon: 'invoice',
      title: days < 0
        ? `${isSale ? 'مطلبه معوق' : 'بدهی سررسید گذشته'}: ${d.docNumber}`
        : `سررسید ${isSale ? 'دریافت' : 'پرداخت'} ${d.docNumber} در ${days === 0 ? 'امروز' : days + ' روز آینده'}`,
      detail: `${repo.partyName(d.partyId)} • مانده: ${money(d.calc.balance)}`,
      date: d.dueDate,
      amount: toNumber(d.calc.balance),
      route: 'doc-form',
      params: { type: d.type, view: d.id },
    });
  }

  /* ---------- ۳. کالاهای رو به اتمام ---------- */
  if (rem.stockAlert !== false) {
    const low = inventoryList({ onlyLow: true });
    if (low.length) {
      out.push({
        id: 'stock-low',
        type: 'stock',
        severity: low.some(p => p.status === 'out') ? 'danger' : 'warning',
        icon: 'box',
        title: `${low.length} قلم کالا نیازمند تأمین است`,
        detail: low.slice(0, 4).map(p => `${p.name} (${p.qty})`).join('، ') + (low.length > 4 ? '، …' : ''),
        date: today,
        amount: 0,
        route: 'inventory',
        params: { low: 1 },
      });
    }
  }

  /* ---------- ۴. یادآوری پشتیبان‌گیری ---------- */
  const prefs = getPrefs();
  const backupDays = rem.backupDays ?? 7;
  const last = prefs.lastBackupRemind ? Date.parse(prefs.lastBackupRemind) : (prefs.lastFullBackup ? Date.parse(prefs.lastFullBackup) : 0);
  if (last && (Date.now() - last) / 86400000 > backupDays) {
    out.push({
      id: 'backup',
      type: 'backup',
      severity: 'info',
      icon: 'cloud',
      title: 'زمان پشتیبان‌گیری فرا رسیده است',
      detail: `آخرین یادآوری: ${jFormat(new Date(last))} — از بخش «داده و پشتیبان» فایل پشتیبان بگیرید`,
      date: jFormat(new Date(last)),
      amount: 0,
      route: 'data',
      params: {},
    });
  } else if (!last) {
    out.push({
      id: 'backup-first',
      type: 'backup',
      severity: 'info',
      icon: 'cloud',
      title: 'هنوز پشتیبان نگرفته‌اید',
      detail: 'برای امنیت داده‌ها، یک فایل پشتیبان JSON دانلود کنید',
      date: today,
      amount: 0,
      route: 'data',
      params: {},
    });
  }

  /* ---------- ۵. چک‌های برگشت‌خورده باز ---------- */
  for (const c of query.all('cheques').filter(x => x.status === 'bounced')) {
    out.push({
      id: 'chq-bounce-' + c.id,
      type: 'cheque-bounced',
      severity: 'danger',
      icon: 'alert',
      title: `چک برگشت‌خورده: ${c.docNumber}`,
      detail: `${repo.partyName(c.partyId)} • ${money(c.amount)} • ${c.bounceNote || 'در پیگیری'}`,
      date: c.bounceDate || c.dueDate,
      amount: toNumber(c.amount),
      route: 'cheques',
      params: { status: 'bounced' },
    });
  }

  const order = { danger: 0, warning: 1, info: 2 };
  return out.sort((a, b) => (order[a.severity] - order[b.severity]) || String(a.date).localeCompare(String(b.date)));
}

export function reminderCount() { return reminders().length; }
export function reminderBadges() {
  const list = reminders();
  return {
    total: list.length,
    danger: list.filter(r => r.severity === 'danger').length,
    warning: list.filter(r => r.severity === 'warning').length,
  };
}
