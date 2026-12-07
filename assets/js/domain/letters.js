/**
 * فاکتوریار — مکاتبات اداری (دبیرخانه نامه‌ها)
 * ------------------------------------------------------------------
 * ثبت، شماره‌گذاری، ارجاع، پیگیری و بایگانی نامه‌های اداری:
 *   - نامه ورودی (از بیرون به ما) / خروجی (از ما به بیرون) / داخلی
 *   - شماره‌گذاری خودکار بر اساس الگوی دبیرخانه و سال
 *   - ارجاع به گیرنده/رونوشت، پیوست، و سلسله ارجاعات (پاسخ به نامه)
 *   - وضعیت پیگیری: ثبت → ارجاع → در دست اقدام → پاسخ داده → بایگانی
 *   - یادآوری سررسید پاسخ
 *   - چاپ سربرگ‌دار
 */
import { query, cmd, touch, emit, repo, settings, log, nextDocNumber } from '../data/db.js';
import { uid, compact } from '../utils/helpers.js';
import { toNumber, round } from '../utils/numbers.js';
import { jFormat, daysBetween, parseJalali } from '../utils/jalaali.js';

/* ================= ثابت‌ها ================= */

export const LETTER_DIRECTIONS = {
  inbound: { label: 'نامه ورودی', icon: 'download', color: 'info' },
  outbound: { label: 'نامه خروجی', icon: 'upload', color: 'primary' },
  internal: { label: 'مکاتبه داخلی', icon: 'swap', color: 'muted' },
};

export const LETTER_STATUS = {
  registered: { label: 'ثبت شده', color: 'muted', order: 1 },
  referred: { label: 'ارجاع شده', color: 'info', order: 2 },
  inProgress: { label: 'در دست اقدام', color: 'warning', order: 3 },
  answered: { label: 'پاسخ داده شد', color: 'success', order: 4 },
  archived: { label: 'بایگانی شد', color: 'muted', order: 5 },
  closed: { label: 'مختومه', color: 'success', order: 6 },
};

export const LETTER_PRIORITY = {
  normal: { label: 'عادی', color: 'muted', days: 14 },
  important: { label: 'مهم', color: 'info', days: 7 },
  urgent: { label: 'فوری', color: 'warning', days: 3 },
  immediate: { label: 'آنی', color: 'danger', days: 1 },
};

export const LETTER_TYPES = {
  general: 'عمومی',
  invoice: 'مطالبه/صورت‌حساب',
  tax: 'امور مالیاتی',
  bank: 'امور بانکی',
  contract: 'قرارداد',
  complaint: 'شکایت/اعتراض',
  request: 'درخواست',
  report: 'گزارش',
  invitation: 'دعوت‌نامه',
  employment: 'امور اداری و استخدام',
  legal: 'امور حقوقی',
  other: 'سایر',
};

/* ================= نرمال‌سازی ================= */

export function normalizeLetter(l = {}) {
  const now = new Date().toISOString();
  return compact({
    id: String(l.id || uid('ltr_')),
    docNumber: String(l.docNumber || ''),
    direction: LETTER_DIRECTIONS[l.direction] ? l.direction : 'outbound',
    type: LETTER_TYPES[l.type] ? l.type : 'general',
    status: LETTER_STATUS[l.status] ? l.status : 'registered',
    priority: LETTER_PRIORITY[l.priority] ? l.priority : 'normal',
    subject: String(l.subject || '').trim(),
    body: String(l.body || ''),
    date: String(l.date || jFormat(new Date())),
    receivedDate: String(l.receivedDate || ''),       // برای نامه ورودی: تاریخ دریافت در دبیرخانه
    dueDate: String(l.dueDate || ''),
    // طرفین
    fromName: String(l.fromName || '').trim(),
    fromTitle: String(l.fromTitle || '').trim(),
    fromOrg: String(l.fromOrg || '').trim(),
    toName: String(l.toName || '').trim(),
    toTitle: String(l.toTitle || '').trim(),
    toOrg: String(l.toOrg || '').trim(),
    partyId: String(l.partyId || ''),                 // طرف حساب مرتبط
    cc: Array.isArray(l.cc) ? l.cc.map(String) : String(l.cc || '').split(/[,،\n]/).map(x => x.trim()).filter(Boolean),
    assignedTo: String(l.assignedTo || ''),           // ارجاع‌شده به
    assignedAt: String(l.assignedAt || ''),
    // ارجاعات
    parentId: String(l.parentId || ''),               // نامه‌ای که این پاسخ آن است
    externalNo: String(l.externalNo || '').trim(),    // شماره نامه طرف مقابل
    externalDate: String(l.externalDate || ''),
    refNumbers: Array.isArray(l.refNumbers) ? l.refNumbers.map(String) : String(l.refNumbers || '').split(/[,،\n]/).map(x => x.trim()).filter(Boolean),
    // پیوست‌ها و مرتبط‌ها
    attachments: Array.isArray(l.attachments) ? l.attachments : [],
    hasAttachment: l.hasAttachment === undefined ? !!(Array.isArray(l.attachments) && l.attachments.length) : !!l.hasAttachment,
    docId: String(l.docId || ''),                     // سند مالی مرتبط
    contractId: String(l.contractId || ''),
    tags: Array.isArray(l.tags) ? l.tags.map(String) : String(l.tags || '').split(/[,،]/).map(x => x.trim()).filter(Boolean),
    history: Array.isArray(l.history) ? l.history : [],
    note: String(l.note || ''),
    createdBy: String(l.createdBy || (settings().security || {}).activeUserId || 'local'),
    createdAt: l.createdAt || now,
    updatedAt: now,
  });
}

/* ================= شماره‌گذاری ================= */

/**
 * ساخت شماره نامه بر اساس الگوی دبیرخانه
 * الگو: {prefix}/{year}/{seq:4} — نمونه: LTR-1404-0007
 * @param {string} direction جهت نامه (برای پیشوند جداگانه)
 * @param {string} date تاریخ شمسی
 */
export function letterNumber(direction = 'outbound', date = '') {
  const d = date || jFormat(new Date());
  const st = settings();
  const cfg = (st.numbering && st.numbering.letter) || { pattern: 'LTR-{year}-{seq:4}', pad: 4, resetYearly: true };
  const prefixMap = { inbound: 'IN', outbound: 'OUT', internal: 'INT' };
  const base = nextDocNumber('letter', d);
  const pref = (st.letters && st.letters.numberPrefix) || prefixMap[direction] || 'LTR';
  // اگر کاربر پیشوند دلخواه داد، جایگزین می‌کنیم
  if (base && base.docNumber && pref && !base.docNumber.startsWith(pref)) {
    const parts = String(base.docNumber).split('-');
    return { docNumber: [pref, ...parts.slice(1)].join('-'), seq: base.seq };
  }
  return { docNumber: base ? base.docNumber : `${pref}-${d.slice(0, 4)}-0001`, seq: base ? base.seq : 1, pattern: cfg.pattern };
}

/** پیش‌نمایش شماره بعدی بدون مصرف کردن آن */
export function peekLetterNumber(direction = 'outbound', date = '') {
  const d = date || jFormat(new Date());
  const prefixMap = { inbound: 'IN', outbound: 'OUT', internal: 'INT' };
  const pref = (settings().letters || {}).numberPrefix || prefixMap[direction] || 'LTR';
  const list = query.where('letters', x => x.direction === direction && String(x.date || '').startsWith(d.slice(0, 4)));
  let maxSeq = 0;
  for (const x of list) {
    const m = String(x.docNumber || '').match(/(\d+)\s*$/);
    if (m) maxSeq = Math.max(maxSeq, toNumber(m[1]));
  }
  const pad = toNumber((settings().numbering || {}).letter?.pad, 4) || 4;
  return `${pref}-${d.slice(0, 4)}-${String(maxSeq + 1).padStart(pad, '0')}`;
}

/* ================= CRUD ================= */

export function getLetter(id) { return query.find('letters', id); }

export function listLetters({ direction = '', status = '', priority = '', type = '', q = '', from = '', to = '', assignedTo = '', partyId = '', tag = '' } = {}) {
  let items = query.all('letters');
  if (direction) items = items.filter(l => Array.isArray(direction) ? direction.includes(l.direction) : l.direction === direction);
  if (status) items = items.filter(l => Array.isArray(status) ? status.includes(l.status) : l.status === status);
  if (priority) items = items.filter(l => l.priority === priority);
  if (type) items = items.filter(l => l.type === type);
  if (assignedTo) items = items.filter(l => l.assignedTo === assignedTo);
  if (partyId) items = items.filter(l => l.partyId === partyId);
  if (tag) items = items.filter(l => (l.tags || []).includes(tag));
  if (from) items = items.filter(l => l.date && daysBetween(from, l.date) >= 0);
  if (to) items = items.filter(l => l.date && daysBetween(l.date, to) >= 0);
  if (q) {
    const t = String(q).toLowerCase();
    items = items.filter(l => [l.subject, l.body, l.docNumber, l.fromName, l.fromOrg, l.toName, l.toOrg, l.externalNo, (l.tags || []).join(' '), l.note]
      .some(x => String(x || '').toLowerCase().includes(t)));
  }
  return items.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.docNumber).localeCompare(String(a.docNumber)));
}

/**
 * ثبت نامه
 * @param {Object} data
 */
export function saveLetter(data = {}) {
  if (!String(data.subject || '').trim()) throw new Error('موضوع نامه الزامی است');
  if (data.direction === 'inbound' && !String(data.externalNo || data.fromOrg || '').trim()) {
    throw new Error('برای نامه ورودی، شماره یا سازمان فرستنده را وارد کنید');
  }
  const existing = data.id ? getLetter(data.id) : null;
  const rec = normalizeLetter(data);
  // سررسید پاسخ: اگر داده نشد، از اولویت مشتق می‌شود
  if (!rec.dueDate) {
    const days = (LETTER_PRIORITY[rec.priority] || {}).days || 14;
    rec.dueDate = addDaysSafe(rec.receivedDate || rec.date, days);
  }
  if (existing) {
    rec.id = existing.id; rec.createdAt = existing.createdAt;
    rec.docNumber = existing.docNumber || rec.docNumber || peekLetterNumber(rec.direction, rec.date);
    rec.history = [...(existing.history || []), { at: jFormat(new Date()), action: 'edit', note: 'ویرایش نامه', by: rec.createdBy }];
    cmd.update('letters', existing.id, rec);
    log('ویرایش نامه', 'letters', rec.id, `${rec.docNumber} — ${rec.subject}`);
  } else {
    if (!rec.docNumber) rec.docNumber = peekLetterNumber(rec.direction, rec.date);
    rec.history = [{ at: jFormat(new Date()), action: 'create', note: 'ثبت نامه در دبیرخانه', by: rec.createdBy }];
    cmd.add('letters', rec);
    log('ثبت نامه', 'letters', rec.id, `${(LETTER_DIRECTIONS[rec.direction] || {}).label} ${rec.docNumber} — ${rec.subject}`);
  }
  touch(true);
  emit('change:letters', { action: existing ? 'update' : 'add', record: rec });
  return rec;
}

function addDaysSafe(dateStr, days) {
  const d = String(dateStr || '');
  if (!parseJalali(d)) return '';
  try {
    const { addDays } = require_jalaali();
    return addDays(d, toNumber(days));
  } catch { return ''; }
}
// import پویا برای جلوگیری از وابستگی حلقوی در زمان بارگذاری
let _jalaali = null;
function require_jalaali() {
  if (!_jalaali) _jalaali = { addDays: (s, n) => {
    const j = parseJalali(s);
    if (!j) return s;
    const d = new Date(j.jy, j.jm - 1, j.jd);
    d.setDate(d.getDate() + n);
    return jFormat(d);
  } };
  return _jalaali;
}

export function removeLetter(id) {
  const l = getLetter(id);
  if (!l) return false;
  cmd.remove('letters', id);
  log('حذف نامه', 'letters', id, `${l.docNumber} — ${l.subject}`);
  touch(true);
  emit('change:letters', { action: 'remove', id });
  return true;
}

/* ================= گردش کار ================= */

/** ارجاع نامه به یک شخص/واحد */
export function referLetter(id, { assignedTo, note = '', dueDate = '' } = {}) {
  const l = getLetter(id);
  if (!l) throw new Error('نامه یافت نشد');
  if (!String(assignedTo || '').trim()) throw new Error('گیرنده ارجاع را مشخص کنید');
  const rec = cmd.update('letters', id, {
    assignedTo: String(assignedTo).trim(),
    assignedAt: jFormat(new Date()),
    status: 'referred',
    dueDate: dueDate || l.dueDate,
    history: [...(l.history || []), { at: jFormat(new Date()), action: 'refer', note: note || `ارجاع به ${assignedTo}`, by: (settings().security || {}).activeUserId || 'local' }],
  });
  log('ارجاع نامه', 'letters', id, `${l.docNumber} → ${assignedTo}`);
  touch(true);
  emit('change:letters', { action: 'update', record: rec });
  return rec;
}

/** تغییر وضعیت نامه */
export function setLetterStatus(id, status, note = '') {
  if (!LETTER_STATUS[status]) throw new Error('وضعیت نامعتبر: ' + status);
  const l = getLetter(id);
  if (!l) throw new Error('نامه یافت نشد');
  const rec = cmd.update('letters', id, {
    status,
    history: [...(l.history || []), { at: jFormat(new Date()), action: 'status', note: note || `تغییر وضعیت به «${LETTER_STATUS[status].label}»`, by: (settings().security || {}).activeUserId || 'local' }],
  });
  log('تغییر وضعیت نامه', 'letters', id, `${l.docNumber}: ${status}`);
  touch(true);
  emit('change:letters', { action: 'update', record: rec });
  return rec;
}

/** افزودن پیوست (تصویر/فایل به‌صورت dataURL) */
export function addAttachment(id, attachment = {}) {
  const l = getLetter(id);
  if (!l) throw new Error('نامه یافت نشد');
  const att = compact({
    id: uid('att_'),
    name: String(attachment.name || 'پیوست').slice(0, 120),
    kind: String(attachment.kind || 'file'),
    dataUrl: String(attachment.dataUrl || ''),
    size: Math.max(0, Math.round(toNumber(attachment.size, 0))),
    at: jFormat(new Date()),
    note: String(attachment.note || ''),
  });
  if (!att.dataUrl) throw new Error('محتوای پیوست خالی است');
  const rec = cmd.update('letters', id, { attachments: [...(l.attachments || []), att], hasAttachment: true }, { silent: true });
  log('افزودن پیوست نامه', 'letters', id, `${l.docNumber} — ${att.name}`);
  touch(true);
  emit('change:letters', { action: 'update', record: rec });
  return att;
}

export function removeAttachment(id, attachmentId) {
  const l = getLetter(id);
  if (!l) return false;
  const attachments = (l.attachments || []).filter(a => a.id !== attachmentId);
  const rec = cmd.update('letters', id, { attachments, hasAttachment: attachments.length > 0 }, { silent: true });
  touch(true);
  emit('change:letters', { action: 'update', record: rec });
  return true;
}

/** افزودن رونوشت */
export function addCc(id, name) {
  const l = getLetter(id);
  if (!l) throw new Error('نامه یافت نشد');
  const v = String(name || '').trim();
  if (!v) throw new Error('نام گیرنده رونوشت خالی است');
  if ((l.cc || []).includes(v)) return l;
  const rec = cmd.update('letters', id, { cc: [...(l.cc || []), v] }, { silent: true });
  touch(true);
  emit('change:letters', { action: 'update', record: rec });
  return rec;
}

/**
 * ثبت پاسخ به یک نامه (نامه جدید با parentId)
 */
export function replyLetter(id, data = {}) {
  const parent = getLetter(id);
  if (!parent) throw new Error('نامه مادر یافت نشد');
  const direction = parent.direction === 'inbound' ? 'outbound' : (data.direction || parent.direction);
  const subject = data.subject || (parent.subject.startsWith('پاسخ:') ? parent.subject : `پاسخ: ${parent.subject}`);
  const rec = saveLetter({
    ...data,
    id: undefined, docNumber: '',
    direction, subject,
    date: data.date || jFormat(new Date()),
    fromName: direction === 'outbound' ? (settings().company || {}).name : parent.fromName,
    toName: direction === 'outbound' ? (parent.fromName || parent.fromOrg) : parent.toName,
    toOrg: direction === 'outbound' ? (parent.fromOrg || '') : parent.toOrg,
    fromOrg: direction === 'outbound' ? '' : (parent.toOrg || ''),
    parentId: parent.id,
    refNumbers: [...new Set([...(data.refNumbers || []), parent.docNumber])],
    partyId: data.partyId || parent.partyId,
    type: data.type || parent.type,
    priority: data.priority || parent.priority,
    status: data.status || 'registered',
  });
  // ثبت در تاریخچه نامه مادر
  cmd.update('letters', parent.id, {
    status: parent.status === 'registered' ? 'answered' : parent.status,
    history: [...(parent.history || []), { at: jFormat(new Date()), action: 'reply', note: `پاسخ با شماره ${rec.docNumber} ارسال شد`, by: rec.createdBy }],
  }, { silent: true });
  touch(true);
  emit('change:letters', { action: 'update', record: getLetter(parent.id) });
  return rec;
}

/** زنجیره مکاتبه (نامه مادر و همه پاسخ‌ها) */
export function threadOf(id) {
  const l = getLetter(id);
  if (!l) return [];
  // یافتن ریشه
  let root = l;
  const seen = new Set([l.id]);
  while (root.parentId && getLetter(root.parentId) && !seen.has(root.parentId)) {
    root = getLetter(root.parentId);
    seen.add(root.id);
  }
  const out = [root];
  const queue = [root.id];
  const visited = new Set([root.id]);
  while (queue.length) {
    const cur = queue.shift();
    for (const c of query.where('letters', x => x.parentId === cur)) {
      if (visited.has(c.id)) continue;
      visited.add(c.id);
      out.push(c);
      queue.push(c.id);
    }
  }
  return out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/* ================= گزارش و یادآوری ================= */

/** نامه‌های سررسیدگذشته یا نزدیک به سررسید */
export function dueLetters({ days = 7, includeAnswered = false } = {}) {
  const today = jFormat(new Date());
  const n = Math.max(0, toNumber(days, 7));
  return query.all('letters').filter(l => {
    if (!includeAnswered && ['answered', 'archived', 'closed'].includes(l.status)) return false;
    const due = String(l.dueDate || '');
    if (!due || !parseJalali(due)) return false;
    const d = daysBetween(today, due);
    return d <= n;
  }).map(l => {
    const due = String(l.dueDate || '');
    const d = daysBetween(today, due);
    return { ...l, daysLeft: d, isOverdue: d < 0, priorityLabel: (LETTER_PRIORITY[l.priority] || {}).label };
  }).sort((a, b) => a.daysLeft - b.daysLeft);
}

/** نامه‌های معوق (بی‌پاسخ و سررسیدگذشته) */
export function overdueLetters() {
  const today = jFormat(new Date());
  return query.all('letters').filter(l => {
    if (['answered', 'archived', 'closed'].includes(l.status)) return false;
    const due = String(l.dueDate || '');
    return due && parseJalali(due) && daysBetween(due, today) > 0;
  }).map(l => ({ ...l, daysLate: daysBetween(String(l.dueDate), today) })).sort((a, b) => b.daysLate - a.daysLate);
}

/** آمار دبیرخانه */
export function letterStats({ from = '', to = '' } = {}) {
  let all = query.all('letters');
  if (from) all = all.filter(l => l.date && daysBetween(from, l.date) >= 0);
  if (to) all = all.filter(l => l.date && daysBetween(l.date, to) >= 0);
  const byStatus = {}, byDirection = {}, byType = {};
  for (const k of Object.keys(LETTER_STATUS)) byStatus[k] = 0;
  for (const k of Object.keys(LETTER_DIRECTIONS)) byDirection[k] = 0;
  for (const l of all) {
    byStatus[l.status] = (byStatus[l.status] || 0) + 1;
    byDirection[l.direction] = (byDirection[l.direction] || 0) + 1;
    byType[l.type] = (byType[l.type] || 0) + 1;
  }
  const open = all.filter(l => !['answered', 'archived', 'closed'].includes(l.status));
  const od = overdueLetters();
  return {
    total: all.length,
    inbound: byDirection.inbound || 0,
    outbound: byDirection.outbound || 0,
    internal: byDirection.internal || 0,
    open: open.length,
    urgent: all.filter(l => ['urgent', 'immediate'].includes(l.priority) && !['answered', 'archived', 'closed'].includes(l.status)).length,
    overdue: od.length,
    dueSoon: dueLetters({ days: 7 }).length,
    archived: byStatus.archived || 0,
    answered: byStatus.answered || 0,
    byStatus, byDirection, byType,
    withAttachment: all.filter(l => (l.attachments || []).length).length,
    avgAnswerDays: avgAnswerDays(all),
  };
}

function avgAnswerDays(all) {
  const answered = all.filter(l => ['answered', 'closed'].includes(l.status) && l.history && l.history.length);
  const days = answered.map(l => {
    const create = (l.history || []).find(x => x.action === 'create');
    const reply = (l.history || []).find(x => x.action === 'reply' || x.action === 'status');
    if (!create || !reply) return null;
    const a = parseJalali(create.at), b = parseJalali(reply.at);
    if (!a || !b) return null;
    return daysBetween(create.at, reply.at);
  }).filter(x => x !== null && x >= 0);
  return days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : 0;
}

/** تنظیمات پیش‌فرض دبیرخانه */
export const DEFAULT_LETTER_SETTINGS = {
  enabled: true,
  numberPrefix: '',            // خالی = پیشوند خودکار بر اساس جهت (IN/OUT/INT)
  defaultPriority: 'normal',
  autoDueDays: 14,
  headerText: 'بسمه تعالی',
  footerText: '',
  signatory: '',               // نام و سمت امضاکننده
  showLogo: true,
  archiveAfterDays: 90,
  remindDays: 3,
};

export function letterSettings() {
  const st = settings();
  return { ...DEFAULT_LETTER_SETTINGS, ...((st.letters && typeof st.letters === 'object') ? st.letters : {}) };
}
