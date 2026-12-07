/**
 * فاکتوریار — مدیریت ارتباط با مشتریان (CRM) و بازاریابی
 * ------------------------------------------------------------------
 * CRM:
 *   - سرنخ (Lead) و فرصت فروش (Opportunity) با مراحل قیف
 *   - فعالیت‌ها (تماس، جلسه، پیگیری، ایمیل، پیامک)
 *   - وظایف و یادآوری پیگیری
 *   - امتیازدهی سرنخ و بخش‌بندی مشتریان (Segmentation)
 * بازاریابی:
 *   - کمپین (پیامک/ایمیل) با فهرست گیرندگان و وضعیت ارسال
 *   - کوپن تخفیف با شرط‌ها (حداقل مبلغ، سقف استفاده، تاریخ اعتبار)
 *   - فهرست قیمت (خرده/عمده/نمایندگی)
 *   - وفاداری مشتری (امتیاز و جایزه)
 *
 * نکته: کوپن‌ها در محاسبه فاکتور اعمال می‌شوند (domain/documents.js).
 */
import { query, cmd, touch, emit, repo, settings, log, nextDocNumber } from '../data/db.js';
import { uid, compact } from '../utils/helpers.js';
import { toNumber, round } from '../utils/numbers.js';
import { jFormat, jalaliToDate, daysBetween, addDays, parseJalali } from '../utils/jalaali.js';

/* ================================================================== */
/*                        ۱) قیف فروش (CRM)                            */
/* ================================================================== */

/** مراحل قیف فروش */
export const PIPELINE_STAGES = {
  new: { label: 'سرنخ جدید', color: 'muted', order: 1, probability: 10 },
  contacted: { label: 'تماس گرفته شد', color: 'info', order: 2, probability: 25 },
  qualified: { label: 'واجد شرایط', color: 'info', order: 3, probability: 40 },
  proposal: { label: 'پیشنهاده/پیش‌فاکتور', color: 'primary', order: 4, probability: 60 },
  negotiation: { label: 'مذاکره', color: 'warning', order: 5, probability: 75 },
  won: { label: 'موفق (فروش قطعی)', color: 'success', order: 6, probability: 100 },
  lost: { label: 'ناموفق', color: 'danger', order: 7, probability: 0 },
};

export const LEAD_SOURCES = {
  website: 'وب‌سایت', phone: 'تماس تلفنی', referral: 'معرفی دوستان', instagram: 'اینستاگرام',
  telegram: 'تلگرام', exhibition: 'نمایشگاه', advertisement: 'تبلیغات', walkin: 'مراجعه حضوری',
  campaign: 'کمپین پیامکی/ایمیلی', other: 'سایر',
};

export const ACTIVITY_TYPES = {
  call: { label: 'تماس تلفنی', icon: 'phone' },
  meeting: { label: 'جلسه', icon: 'users' },
  email: { label: 'ایمیل', icon: 'mail' },
  sms: { label: 'پیامک', icon: 'sms' },
  visit: { label: 'بازدید حضوری', icon: 'building' },
  note: { label: 'یادداشت', icon: 'file' },
  task: { label: 'وظیفه', icon: 'check' },
  quote: { label: 'صدور پیش‌فاکتور', icon: 'invoice' },
};

export const TASK_STATUS = {
  open: { label: 'باز', color: 'warning' },
  doing: { label: 'در حال انجام', color: 'info' },
  done: { label: 'انجام شد', color: 'success' },
  cancelled: { label: 'لغو شد', color: 'muted' },
};

/** نرمال‌سازی یک سرنخ/فرصت */
export function normalizeLead(l = {}) {
  const now = new Date().toISOString();
  return compact({
    id: String(l.id || uid('crm_')),
    name: String(l.name || '').trim(),
    company: String(l.company || '').trim(),
    partyId: String(l.partyId || ''),
    stage: PIPELINE_STAGES[l.stage] ? l.stage : 'new',
    source: LEAD_SOURCES[l.source] ? l.source : 'other',
    owner: String(l.owner || ''),
    phone: String(l.phone || '').trim(),
    mobile: String(l.mobile || '').trim(),
    email: String(l.email || '').trim(),
    city: String(l.city || '').trim(),
    value: round(toNumber(l.value)),              // ارزش تخمینی فرصت
    probability: l.probability === undefined ? null : Math.min(100, Math.max(0, toNumber(l.probability))),
    expectedCloseDate: String(l.expectedCloseDate || ''),
    score: Math.min(100, Math.max(0, Math.round(toNumber(l.score, 0)))),
    tags: Array.isArray(l.tags) ? l.tags.map(String) : String(l.tags || '').split(/[,،]/).map(x => x.trim()).filter(Boolean),
    lostReason: String(l.lostReason || ''),
    campaignId: String(l.campaignId || ''),
    note: String(l.note || ''),
    createdAt: l.createdAt || now,
    updatedAt: now,
  });
}

export function getLead(id) { return query.find('crm', id); }

export function listLeads({ stage = '', source = '', q = '', owner = '', tag = '', sortBy = 'updatedAt' } = {}) {
  let items = query.all('crm');
  if (stage) items = items.filter(l => Array.isArray(stage) ? stage.includes(l.stage) : l.stage === stage);
  if (source) items = items.filter(l => l.source === source);
  if (owner) items = items.filter(l => l.owner === owner);
  if (tag) items = items.filter(l => (l.tags || []).includes(tag));
  if (q) {
    const t = String(q).toLowerCase();
    items = items.filter(l => [l.name, l.company, l.phone, l.mobile, l.email, l.city, (l.tags || []).join(' '), l.note]
      .some(x => String(x || '').toLowerCase().includes(t)));
  }
  const dir = sortBy === 'value' || sortBy === 'score' ? -1 : -1;
  return items.sort((a, b) => {
    if (sortBy === 'value') return toNumber(b.value) - toNumber(a.value);
    if (sortBy === 'score') return toNumber(b.score) - toNumber(a.score);
    if (sortBy === 'stage') return (PIPELINE_STAGES[a.stage] || {}).order - (PIPELINE_STAGES[b.stage] || {}).order;
    return dir * String(a[sortBy] || '').localeCompare(String(b[sortBy] || ''));
  });
}

export function saveLead(data = {}) {
  if (!String(data.name || data.company || '').trim()) throw new Error('نام سرنخ یا شرکت الزامی است');
  const existing = data.id ? getLead(data.id) : null;
  const rec = normalizeLead(data);
  if (existing) {
    rec.id = existing.id; rec.createdAt = existing.createdAt;
    cmd.update('crm', existing.id, rec);
    log('ویرایش سرنخ', 'crm', rec.id, rec.name || rec.company);
  } else {
    cmd.add('crm', rec);
    log('ثبت سرنخ جدید', 'crm', rec.id, `${rec.name || rec.company} — ${(PIPELINE_STAGES[rec.stage] || {}).label}`);
  }
  touch(true);
  emit('change:crm', { action: existing ? 'update' : 'add', record: rec });
  return rec;
}

export function removeLead(id) {
  const l = getLead(id);
  if (!l) return false;
  cmd.remove('crm', id);
  log('حذف سرنخ', 'crm', id, l.name || l.company);
  touch(true);
  emit('change:crm', { action: 'remove', id });
  return true;
}

/** تغییر مرحله سرنخ (با ثبت خودکار فعالیت) */
export function moveStage(id, stage, note = '') {
  if (!PIPELINE_STAGES[stage]) throw new Error('مرحله نامعتبر: ' + stage);
  const l = getLead(id);
  if (!l) throw new Error('سرنخ یافت نشد');
  const from = l.stage;
  const patch = { stage };
  if (stage === 'lost' && !note) patch.lostReason = note || '';
  if (stage === 'lost') patch.lostReason = note || l.lostReason || '';
  const rec = cmd.update('crm', id, patch);
  addActivity({
    leadId: id, type: 'note', at: jFormat(new Date()),
    subject: `تغییر مرحله: ${(PIPELINE_STAGES[from] || {}).label} ← ${(PIPELINE_STAGES[stage] || {}).label}`,
    body: note || '', by: (settings().security || {}).activeUserId || 'local',
  });
  log('تغییر مرحله سرنخ', 'crm', id, `${rec.name || rec.company}: ${from} → ${stage}`);
  touch(true);
  emit('change:crm', { action: 'update', record: rec });
  return rec;
}

/** تبدیل سرنخ به مشتری (ساخت طرف حساب) */
export function convertToParty(id) {
  const l = getLead(id);
  if (!l) throw new Error('سرنخ یافت نشد');
  if (l.partyId && repo.party(l.partyId)) return repo.party(l.partyId);
  const party = {
    id: uid('pt_'),
    name: l.company || l.name,
    contactName: l.name && l.company ? l.name : '',
    type: 'customer',
    mobile: l.mobile || '', phone: l.phone || '',
    email: l.email || '', city: l.city || '',
    address: '', nationalId: '', economicCode: '', postalCode: '',
    note: `از سرنخ CRM تبدیل شد (${(LEAD_SOURCES[l.source] || l.source)})`,
    active: true, balanceOpening: 0, creditLimit: 0,
    tags: l.tags || [], source: 'crm', leadId: l.id,
    createdAt: new Date().toISOString(),
  };
  cmd.add('parties', party);
  const rec = cmd.update('crm', id, { partyId: party.id, stage: 'won' });
  addActivity({ leadId: id, type: 'note', at: jFormat(new Date()), subject: 'تبدیل به مشتری', body: `طرف حساب «${party.name}» ساخته شد`, by: (settings().security || {}).activeUserId || 'local' });
  log('تبدیل سرنخ به مشتری', 'crm', id, party.name);
  touch(true);
  emit('change:parties', { action: 'add', record: party });
  emit('change:crm', { action: 'update', record: rec });
  return party;
}

/* ---------------- فعالیت‌ها ---------------- */

/** نرمال‌سازی فعالیت (روی خود رکورد سرنخ نگهداری می‌شود تا همگام‌سازی ساده بماند) */
export function normalizeActivity(a = {}) {
  return compact({
    id: String(a.id || uid('act_')),
    leadId: String(a.leadId || ''),
    type: ACTIVITY_TYPES[a.type] ? a.type : 'note',
    at: String(a.at || jFormat(new Date())),
    subject: String(a.subject || '').trim(),
    body: String(a.body || ''),
    by: String(a.by || (settings().security || {}).activeUserId || 'local'),
    durationMin: Math.max(0, Math.round(toNumber(a.durationMin, 0))),
    outcome: String(a.outcome || ''),
    createdAt: a.createdAt || new Date().toISOString(),
  });
}

export function addActivity(data = {}) {
  if (!data.leadId) throw new Error('سرنخ مربوطه مشخص نشده است');
  const l = getLead(data.leadId);
  if (!l) throw new Error('سرنخ یافت نشد');
  const act = normalizeActivity(data);
  const activities = Array.isArray(l.activities) ? [...l.activities, act] : [act];
  const rec = cmd.update('crm', l.id, { activities, lastActivityAt: act.at }, { silent: true });
  log('ثبت فعالیت CRM', 'crm', l.id, `${(ACTIVITY_TYPES[act.type] || {}).label}: ${act.subject}`);
  touch(true);
  emit('change:crm', { action: 'update', record: rec });
  return act;
}

export function removeActivity(leadId, activityId) {
  const l = getLead(leadId);
  if (!l) return false;
  const activities = (l.activities || []).filter(a => a.id !== activityId);
  cmd.update('crm', leadId, { activities }, { silent: true });
  touch(true);
  emit('change:crm', { action: 'update', record: getLead(leadId) });
  return true;
}

export function listActivities(leadId) {
  const l = getLead(leadId);
  return ((l && l.activities) || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/* ---------------- وظایف و پیگیری ---------------- */

/** ثبت وظیفه پیگیری */
export function addTask(data = {}) {
  if (!data.leadId) throw new Error('سرنخ مربوطه مشخص نشده است');
  if (!String(data.title || '').trim()) throw new Error('عنوان وظیفه الزامی است');
  const act = addActivity({
    leadId: data.leadId, type: 'task',
    at: data.at || jFormat(new Date()),
    subject: String(data.title).trim(),
    body: data.body || '',
    by: data.by || (settings().security || {}).activeUserId || 'local',
  });
  // سررسید وظیفه در یادداشت ساختاریافته نگه داشته می‌شود
  const l = getLead(data.leadId);
  const activities = (l.activities || []).map(a => a.id === act.id
    ? { ...a, dueDate: String(data.dueDate || ''), status: TASK_STATUS[data.status] ? data.status : 'open' }
    : a);
  cmd.update('crm', data.leadId, { activities }, { silent: true });
  touch(true);
  emit('change:crm', { action: 'update', record: getLead(data.leadId) });
  return activities.find(a => a.id === act.id);
}

export function setTaskStatus(leadId, activityId, status) {
  if (!TASK_STATUS[status]) throw new Error('وضعیت نامعتبر');
  const l = getLead(leadId);
  if (!l) throw new Error('سرنخ یافت نشد');
  const activities = (l.activities || []).map(a => a.id === activityId ? { ...a, status } : a);
  const rec = cmd.update('crm', leadId, { activities }, { silent: true });
  log('تغییر وضعیت وظیفه', 'crm', leadId, status);
  touch(true);
  emit('change:crm', { action: 'update', record: rec });
  return rec;
}

/** همه وظایف باز/عقب‌افتاده */
export function openTasks({ overdueOnly = false } = {}) {
  const today = jFormat(new Date());
  const out = [];
  for (const l of query.all('crm')) {
    for (const a of (l.activities || [])) {
      if (a.type !== 'task') continue;
      if (a.status === 'done' || a.status === 'cancelled') continue;
      const due = String(a.dueDate || '');
      const isOverdue = due && daysBetween(due, today) > 0;
      if (overdueOnly && !isOverdue) continue;
      out.push({ leadId: l.id, leadName: l.name || l.company, ...a, isOverdue, daysLate: isOverdue ? daysBetween(due, today) : 0 });
    }
  }
  return out.sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')));
}

/** سرنخ‌های نیازمند پیگیری (بی‌فعالیت بیش از N روز) */
export function needsFollowUp(days = 7) {
  const today = jFormat(new Date());
  const n = Math.max(1, toNumber(days, 7));
  return query.all('crm').filter(l => {
    if (['won', 'lost'].includes(l.stage)) return false;
    const last = String(l.lastActivityAt || l.updatedAt || l.createdAt || '');
    const lastDate = parseJalali(last) ? last : (last ? jFormat(new Date(last)) : '');
    if (!lastDate) return true;
    return daysBetween(lastDate, today) >= n;
  });
}

/* ---------------- امتیازدهی سرنخ ---------------- */

/**
 * امتیاز خودکار سرنخ (۰ تا ۱۰۰)
 * معیارها: ارزش فرصت، مرحله، تازگی، کامل بودن اطلاعات، تعداد فعالیت‌ها
 */
export function leadScore(lead = {}) {
  let score = 0;
  const value = toNumber(lead.value);
  // ارزش فرصت (تا ۳۵ امتیاز، لگاریتمی)
  if (value > 0) score += Math.min(35, Math.round(Math.log10(value) * 6));
  // مرحله قیف (تا ۳۰)
  const stageScore = { new: 5, contacted: 12, qualified: 18, proposal: 24, negotiation: 30, won: 30, lost: 0 };
  score += stageScore[lead.stage] || 0;
  // کامل بودن اطلاعات (تا ۲۰)
  const filled = ['name', 'company', 'mobile', 'email', 'city'].filter(k => String(lead[k] || '').trim()).length;
  score += filled * 4;
  // تعداد فعالیت‌ها (تا ۱۵)
  const acts = Array.isArray(lead.activities) ? lead.activities.length : 0;
  score += Math.min(15, acts * 3);
  return Math.max(0, Math.min(100, score));
}

/** رده‌بندی سرنخ بر اساس امتیاز */
export function scoreBand(score) {
  const s = toNumber(score);
  if (s >= 75) return { key: 'hot', label: 'داغ', color: 'danger' };
  if (s >= 50) return { key: 'warm', label: 'گرم', color: 'warning' };
  if (s >= 25) return { key: 'cool', label: 'خنک', color: 'info' };
  return { key: 'cold', label: 'سرد', color: 'muted' };
}

/** باز محاسبه امتیاز همه سرنخ‌ها */
export function rescoreAll() {
  let n = 0;
  for (const l of query.all('crm')) {
    const s = leadScore(l);
    if (l.score !== s) { cmd.update('crm', l.id, { score: s }, { silent: true }); n++; }
  }
  if (n) { touch(true); emit('change:crm', { action: 'rescore', count: n }); }
  return n;
}

/* ---------------- آمار قیف ---------------- */

export function funnelStats() {
  const all = query.all('crm');
  const byStage = {};
  for (const k of Object.keys(PIPELINE_STAGES)) byStage[k] = { count: 0, value: 0, weighted: 0 };
  for (const l of all) {
    const k = PIPELINE_STAGES[l.stage] ? l.stage : 'new';
    byStage[k].count++;
    byStage[k].value += toNumber(l.value);
    byStage[k].weighted += round(toNumber(l.value) * (l.probability === null || l.probability === undefined
      ? (PIPELINE_STAGES[k] || {}).probability || 0 : toNumber(l.probability)) / 100);
  }
  for (const k of Object.keys(byStage)) { byStage[k].value = round(byStage[k].value); byStage[k].weighted = round(byStage[k].weighted); }
  const open = all.filter(l => !['won', 'lost'].includes(l.stage));
  const won = all.filter(l => l.stage === 'won');
  const lost = all.filter(l => l.stage === 'lost');
  return {
    total: all.length, byStage,
    open: open.length, openValue: round(open.reduce((a, l) => a + toNumber(l.value), 0)),
    pipelineValue: round(open.reduce((a, l) => a + toNumber(l.value) * ((PIPELINE_STAGES[l.stage] || {}).probability || 0) / 100, 0)),
    won: won.length, wonValue: round(won.reduce((a, l) => a + toNumber(l.value), 0)),
    lost: lost.length, lostValue: round(lost.reduce((a, l) => a + toNumber(l.value), 0)),
    winRate: (won.length + lost.length) ? round(won.length / (won.length + lost.length) * 1000) / 10 : 0,
    bySource: sourceBreakdown(all),
    avgDaysToClose: avgDaysToClose(won),
    needsFollowUp: needsFollowUp(7).length,
    openTasks: openTasks({}).length,
  };
}

function sourceBreakdown(all) {
  const out = {};
  for (const l of all) {
    const k = l.source || 'other';
    if (!out[k]) out[k] = { count: 0, won: 0, value: 0 };
    out[k].count++;
    out[k].value += toNumber(l.value);
    if (l.stage === 'won') out[k].won++;
  }
  for (const k of Object.keys(out)) out[k].value = round(out[k].value);
  return out;
}

function avgDaysToClose(won) {
  const days = won.map(l => {
    const c = String(l.createdAt || '').slice(0, 10);
    const u = String(l.updatedAt || '').slice(0, 10);
    if (!c || !u) return null;
    const a = new Date(c), b = new Date(u);
    if (isNaN(a) || isNaN(b)) return null;
    return Math.round((b - a) / 86400000);
  }).filter(x => x !== null && x >= 0);
  return days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : 0;
}

/* ---------------- بخش‌بندی مشتریان ---------------- */

/**
 * بخش‌بندی خودکار مشتریان بر اساس رفتار خرید
 * @returns {Array<{key,label,count,total,lastBuy,customers:Array}>}
 */
export function customerSegments({ from = '', to = '' } = {}) {
  const docs = query.where('documents', d => (d.type === 'sale' || d.type === 'sale_return') && d.status === 'confirmed'
    && (!from || daysBetween(from, d.date) >= 0) && (!to || daysBetween(d.date, to) >= 0));
  const byParty = new Map();
  for (const d of docs) {
    if (!d.partyId) continue;
    const cur = byParty.get(d.partyId) || { count: 0, total: 0, lastBuy: '', firstBuy: d.date };
    cur.count++;
    cur.total += toNumber(d.calc && d.calc.total);
    if (!cur.lastBuy || String(d.date) > String(cur.lastBuy)) cur.lastBuy = d.date;
    byParty.set(d.partyId, cur);
  }
  const today = jFormat(new Date());
  const out = {
    vip: { key: 'vip', label: 'مشتریان طلایی (VIP)', color: 'danger', count: 0, total: 0, customers: [] },
    regular: { key: 'regular', label: 'مشتریان فعال', color: 'success', count: 0, total: 0, customers: [] },
    atrisk: { key: 'atrisk', label: 'در معرض ریزش (بی‌خرید)', color: 'warning', count: 0, total: 0, customers: [] },
    lost: { key: 'lost', label: 'ریزش‌کرده', color: 'muted', count: 0, total: 0, customers: [] },
    never: { key: 'never', label: 'بدون خرید', color: 'info', count: 0, total: 0, customers: [] },
  };
  const totals = [...byParty.values()].map(v => v.total);
  const vipThreshold = totals.length ? totals.sort((a, b) => b - a)[Math.max(0, Math.floor(totals.length * 0.15))] : Infinity;

  for (const p of repo.parties('customer')) {
    const s = byParty.get(p.id);
    if (!s) {
      out.never.count++; out.never.customers.push({ id: p.id, name: p.name, mobile: p.mobile || '', email: p.email || '' });
      continue;
    }
    const gap = s.lastBuy ? daysBetween(s.lastBuy, today) : 9999;
    const row = { id: p.id, name: p.name, mobile: p.mobile || '', email: p.email || '', count: s.count, total: round(s.total), lastBuy: s.lastBuy, gapDays: gap };
    let key;
    if (s.total >= vipThreshold && s.count >= 3) key = 'vip';
    else if (gap <= 90) key = 'regular';
    else if (gap <= 180) key = 'atrisk';
    else key = 'lost';
    out[key].count++;
    out[key].total += row.total;
    out[key].customers.push(row);
  }
  for (const k of Object.keys(out)) out[k].total = round(out[k].total);
  return Object.values(out);
}

/* ================================================================== */
/*                        ۲) کمپین بازاریابی                            */
/* ================================================================== */

export const CAMPAIGN_STATUS = {
  draft: { label: 'پیش‌نویس', color: 'muted' },
  scheduled: { label: 'زمان‌بندی‌شده', color: 'info' },
  running: { label: 'در حال اجرا', color: 'primary' },
  done: { label: 'انجام شد', color: 'success' },
  cancelled: { label: 'لغو شد', color: 'warning' },
};

export const CAMPAIGN_CHANNELS = {
  sms: { label: 'پیامک', icon: 'sms' },
  email: { label: 'ایمیل', icon: 'mail' },
  both: { label: 'پیامک و ایمیل', icon: 'send' },
};

/** نرمال‌سازی کمپین */
export function normalizeCampaign(c = {}) {
  return compact({
    id: String(c.id || uid('cmp_')),
    docNumber: String(c.docNumber || ''),
    name: String(c.name || '').trim(),
    channel: CAMPAIGN_CHANNELS[c.channel] ? c.channel : 'sms',
    templateId: String(c.templateId || ''),
    message: String(c.message || ''),
    subject: String(c.subject || ''),
    audience: String(c.audience || 'all'),         // all|vip|regular|atrisk|lost|never|segment|manual|leadStage
    audienceParam: String(c.audienceParam || ''),
    recipients: Array.isArray(c.recipients) ? c.recipients : [],
    status: CAMPAIGN_STATUS[c.status] ? c.status : 'draft',
    scheduledAt: String(c.scheduledAt || ''),
    sentAt: String(c.sentAt || ''),
    total: Math.max(0, Math.round(toNumber(c.total))),
    sent: Math.max(0, Math.round(toNumber(c.sent))),
    failed: Math.max(0, Math.round(toNumber(c.failed))),
    cost: round(toNumber(c.cost)),
    couponCode: String(c.couponCode || ''),
    leadIds: Array.isArray(c.leadIds) ? c.leadIds : [],
    goal: String(c.goal || '').trim(),
    result: round(toNumber(c.result)),              // درآمد نسبت‌داده‌شده
    note: String(c.note || ''),
    createdAt: c.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

export function getCampaign(id) { return query.find('campaigns', id); }

export function listCampaigns({ status = '', q = '' } = {}) {
  let items = query.all('campaigns');
  if (status) items = items.filter(c => c.status === status);
  if (q) {
    const t = String(q).toLowerCase();
    items = items.filter(c => String(c.name || '').toLowerCase().includes(t) || String(c.message || '').toLowerCase().includes(t));
  }
  return items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/**
 * ساخت فهرست گیرندگان کمپین بر اساس مخاطب انتخابی
 * @returns {Array<{partyId,name,mobile,email}>}
 */
export function buildAudience(campaign = {}) {
  const audience = campaign.audience || 'all';
  const param = campaign.audienceParam || '';
  const out = [];
  const push = (p) => {
    if (!p) return;
    const row = { partyId: p.id, name: p.name, mobile: p.mobile || '', email: p.email || '' };
    if (!row.mobile && !row.email) return;
    out.push(row);
  };

  if (audience === 'manual') {
    for (const id of (campaign.recipients || [])) push(repo.party(id));
    return out;
  }
  if (audience === 'leadStage') {
    // گیرندگان از سرنخ‌های CRM (هنوز مشتری نشده‌اند)
    return listLeads({ stage: param || '' }).filter(l => l.mobile || l.email)
      .map(l => ({ partyId: l.partyId || '', leadId: l.id, name: l.name || l.company, mobile: l.mobile || '', email: l.email || '' }));
  }
  if (audience === 'segment') {
    const segs = customerSegments({});
    const seg = segs.find(s => s.key === param);
    if (seg) for (const c of seg.customers) push(repo.party(c.id));
    return out;
  }
  const parties = repo.parties('customer').filter(p => p.active !== false);
  if (audience === 'all') { parties.forEach(push); return out; }
  const segs = customerSegments({});
  const seg = segs.find(s => s.key === audience);
  if (seg) { const ids = new Set(seg.customers.map(c => c.id)); parties.filter(p => ids.has(p.id)).forEach(push); }
  return out;
}

export function saveCampaign(data = {}) {
  if (!String(data.name || '').trim()) throw new Error('نام کمپین الزامی است');
  if (!String(data.message || '').trim()) throw new Error('متن پیام کمپین الزامی است');
  const existing = data.id ? getCampaign(data.id) : null;
  const rec = normalizeCampaign(data);
  // شمارش مخاطبان برای پیش‌نمایش
  if (!rec.total) rec.total = buildAudience(rec).length;
  if (existing) {
    rec.id = existing.id; rec.createdAt = existing.createdAt; rec.docNumber = existing.docNumber;
    cmd.update('campaigns', existing.id, rec);
    log('ویرایش کمپین', 'campaigns', rec.id, rec.name);
  } else {
    if (!rec.docNumber) rec.docNumber = nextDocNumber('campaign', jFormat(new Date())).docNumber;
    cmd.add('campaigns', rec);
    log('ایجاد کمپین', 'campaigns', rec.id, `${rec.name} — ${rec.total} گیرنده`);
  }
  touch(true);
  emit('change:campaigns', { action: existing ? 'update' : 'add', record: rec });
  return rec;
}

export function removeCampaign(id) {
  const c = getCampaign(id);
  if (!c) return false;
  cmd.remove('campaigns', id);
  log('حذف کمپین', 'campaigns', id, c.name);
  touch(true);
  emit('change:campaigns', { action: 'remove', id });
  return true;
}

/**
 * اجرای کمپین (ارسال انبوه)
 * @param {string} id
 * @param {Object} opts {dryRun, limit, onProgress}
 */
export async function runCampaign(id, opts = {}) {
  const c = getCampaign(id);
  if (!c) throw new Error('کمپین یافت نشد');
  if (c.status === 'cancelled') throw new Error('کمپین لغوشده قابل اجرا نیست');
  const audience = buildAudience(c);
  const limit = toNumber(opts.limit, 0) || audience.length;
  const targets = audience.slice(0, limit);
  if (!targets.length) throw new Error('گیرنده‌ای برای این مخاطب یافت نشد');

  const { sendSMS, sendEmail, renderTemplate, normalizeMobile, isValidEmail, smsSegments } = await import('../services/messaging.js');
  const varsBase = {
    '{campaign}': c.name,
    '{discount}': c.couponCode ? c.couponCode : '',
    '{company}': (settings().company || {}).name || '',
  };
  let sent = 0, failed = 0;
  const results = [];
  for (const t of targets) {
    const vars = { ...varsBase, '{customer}': t.name || 'مشتری گرامی', '{phone}': t.mobile || '' };
    const body = renderTemplate(c.message, vars);
    const subject = renderTemplate(c.subject || c.name, vars);
    if (opts.dryRun) { results.push({ to: t.mobile || t.email, status: 'dry' }); continue; }
    const useSms = (c.channel === 'sms' || c.channel === 'both') && normalizeMobile(t.mobile);
    const useMail = (c.channel === 'email' || c.channel === 'both') && isValidEmail(t.email);
    if (useSms) {
      const r = await sendSMS({ to: t.mobile, body, trigger: 'campaign', partyId: t.partyId || '', refType: 'campaign', refId: c.id, note: c.name });
      r.status === 'failed' ? failed++ : sent++;
      results.push({ to: t.mobile, status: r.status, error: r.error });
    }
    if (useMail) {
      const r = await sendEmail({ to: t.email, subject, body, trigger: 'campaign', partyId: t.partyId || '', refType: 'campaign', refId: c.id });
      r.status === 'failed' ? failed++ : sent++;
      results.push({ to: t.email, status: r.status, error: r.error });
    }
    if (!useSms && !useMail) { failed++; results.push({ to: t.name, status: 'skipped', error: 'راه ارتباطی معتبر ندارد' }); }
    if (opts.onProgress) opts.onProgress({ sent, failed, total: targets.length });
  }

  const patch = {
    sent: toNumber(c.sent) + sent, failed: toNumber(c.failed) + failed,
    total: Math.max(toNumber(c.total), audience.length),
    status: opts.dryRun ? c.status : (sent + failed >= audience.length ? 'done' : 'running'),
    sentAt: opts.dryRun ? c.sentAt : new Date().toISOString(),
  };
  const rec = cmd.update('campaigns', id, patch);
  log(opts.dryRun ? 'آزمون کمپین' : 'اجرای کمپین', 'campaigns', id, `${c.name} — ارسال ${sent}، خطا ${failed}`);
  touch(true);
  emit('change:campaigns', { action: 'update', record: rec });
  return { campaign: rec, sent, failed, results, audienceCount: audience.length };
}

/** آمار کمپین‌ها */
export function campaignStats() {
  const all = query.all('campaigns');
  return {
    total: all.length,
    draft: all.filter(c => c.status === 'draft').length,
    done: all.filter(c => c.status === 'done').length,
    sent: all.reduce((a, c) => a + toNumber(c.sent), 0),
    failed: all.reduce((a, c) => a + toNumber(c.failed), 0),
    cost: round(all.reduce((a, c) => a + toNumber(c.cost), 0)),
    result: round(all.reduce((a, c) => a + toNumber(c.result), 0)),
    roi: all.reduce((a, c) => a + toNumber(c.cost), 0) > 0
      ? round((all.reduce((a, c) => a + toNumber(c.result), 0) - all.reduce((a, c) => a + toNumber(c.cost), 0)) / all.reduce((a, c) => a + toNumber(c.cost), 0) * 1000) / 10 : 0,
  };
}

/* ================================================================== */
/*                        ۳) کوپن تخفیف                                */
/* ================================================================== */

export const COUPON_TYPES = {
  percent: { label: 'درصدی' },
  amount: { label: 'مبلغ ثابت' },
  free_shipping: { label: 'حمل رایگان' },
};

export function normalizeCoupon(c = {}) {
  return compact({
    id: String(c.id || uid('cpn_')),
    code: String(c.code || '').trim().toUpperCase().replace(/\s+/g, ''),
    label: String(c.label || '').trim(),
    type: COUPON_TYPES[c.type] ? c.type : 'percent',
    value: Math.max(0, toNumber(c.value)),
    maxAmount: Math.max(0, toNumber(c.maxAmount)),      // سقف تخفیف ریالی (برای درصدی)
    minOrder: Math.max(0, toNumber(c.minOrder)),
    validFrom: String(c.validFrom || ''),
    validTo: String(c.validTo || ''),
    usageLimit: Math.max(0, Math.round(toNumber(c.usageLimit))),   // 0 = نامحدود
    perCustomerLimit: Math.max(0, Math.round(toNumber(c.perCustomerLimit))),
    used: Math.max(0, Math.round(toNumber(c.used))),
    usedBy: Array.isArray(c.usedBy) ? c.usedBy : [],
    stackable: !!c.stackable,
    appliesTo: String(c.appliesTo || 'all'),           // all|category|product
    appliesToId: String(c.appliesToId || ''),
    active: c.active === undefined ? true : !!c.active,
    note: String(c.note || ''),
    createdAt: c.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

export function getCoupon(id) { return query.find('coupons', id); }
export function findCoupon(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!c) return null;
  return query.first('coupons', x => String(x.code || '').toUpperCase() === c) || null;
}
export function listCoupons({ activeOnly = false, q = '' } = {}) {
  let items = query.all('coupons');
  if (activeOnly) items = items.filter(c => c.active !== false);
  if (q) {
    const t = String(q).toLowerCase();
    items = items.filter(c => String(c.code || '').toLowerCase().includes(t) || String(c.label || '').toLowerCase().includes(t));
  }
  return items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/**
 * اعتبارسنجی کوپن برای یک سبد
 * @returns {{ok:boolean, discount:number, reason:string, coupon:Object|null}}
 */
export function validateCoupon(code, { subtotal = 0, partyId = '', items = [], date = '' } = {}) {
  const today = date || jFormat(new Date());
  const c = findCoupon(code);
  if (!c) return { ok: false, discount: 0, reason: 'کد تخفیف یافت نشد', coupon: null };
  if (c.active === false) return { ok: false, discount: 0, reason: 'این کد تخفیف غیرفعال است', coupon: c };
  if (c.validFrom && daysBetween(c.validFrom, today) < 0) return { ok: false, discount: 0, reason: `این کد از ${c.validFrom} فعال می‌شود`, coupon: c };
  if (c.validTo && daysBetween(today, c.validTo) < 0) return { ok: false, discount: 0, reason: `اعتبار این کد در ${c.validTo} تمام شده است`, coupon: c };
  const sub = round(toNumber(subtotal));
  if (c.minOrder && sub < toNumber(c.minOrder)) return { ok: false, discount: 0, reason: `حداقل مبلغ خرید برای این کد ${c.minOrder} است`, coupon: c };
  if (toNumber(c.usageLimit) && toNumber(c.used) >= toNumber(c.usageLimit)) return { ok: false, discount: 0, reason: 'سقف استفاده این کد پر شده است', coupon: c };
  if (partyId && toNumber(c.perCustomerLimit)) {
    const mine = (c.usedBy || []).filter(u => u.partyId === partyId).length;
    if (mine >= toNumber(c.perCustomerLimit)) return { ok: false, discount: 0, reason: `هر مشتری حداکثر ${c.perCustomerLimit} بار می‌تواند از این کد استفاده کند`, coupon: c };
  }
  if (c.appliesTo === 'category' && c.appliesToId) {
    const okItems = (items || []).some(i => { const p = repo.product(i.productId); return p && (p.categoryId === c.appliesToId); });
    if (!okItems) return { ok: false, discount: 0, reason: 'این کد فقط برای کالاهای یک دسته خاص معتبر است', coupon: c };
  }
  if (c.appliesTo === 'product' && c.appliesToId) {
    if (!(items || []).some(i => i.productId === c.appliesToId)) return { ok: false, discount: 0, reason: 'این کد فقط برای یک کالای خاص معتبر است', coupon: c };
  }
  let discount = 0;
  if (c.type === 'percent') discount = round(sub * toNumber(c.value) / 100);
  else if (c.type === 'amount') discount = round(toNumber(c.value));
  else discount = 0;   // حمل رایگان → در هزینه جانبی اعمال می‌شود
  if (c.maxAmount && discount > toNumber(c.maxAmount)) discount = round(toNumber(c.maxAmount));
  discount = Math.min(discount, sub);
  return { ok: true, discount, reason: '', coupon: c };
}

/** ثبت استفاده از کوپن */
export function redeemCoupon(code, { partyId = '', docId = '', amount = 0 } = {}) {
  const c = findCoupon(code);
  if (!c) throw new Error('کد تخفیف یافت نشد');
  const rec = cmd.update('coupons', c.id, {
    used: toNumber(c.used) + 1,
    usedBy: [...(c.usedBy || []), { partyId: partyId || '', docId: docId || '', amount: round(toNumber(amount)), at: new Date().toISOString() }],
  }, { silent: true });
  log('استفاده از کوپن تخفیف', 'coupons', c.id, `${c.code} — ${amount}`);
  touch(true);
  emit('change:coupons', { action: 'update', record: rec });
  return rec;
}

/** برگشت استفاده کوپن (هنگام ابطال فاکتور) */
export function unredeemCoupon(code, docId) {
  const c = findCoupon(code);
  if (!c) return null;
  const usedBy = (c.usedBy || []).filter(u => u.docId !== docId);
  const removed = (c.usedBy || []).length - usedBy.length;
  if (!removed) return c;
  const rec = cmd.update('coupons', c.id, { used: Math.max(0, toNumber(c.used) - removed), usedBy }, { silent: true });
  log('برگشت کوپن تخفیف', 'coupons', c.id, `${c.code} — سند ${docId}`);
  touch(true);
  emit('change:coupons', { action: 'update', record: rec });
  return rec;
}

export function saveCoupon(data = {}) {
  const code = String(data.code || '').trim().toUpperCase();
  if (!code) throw new Error('کد تخفیف الزامی است');
  if (findCoupon(code) && (!data.id || findCoupon(code).id !== data.id)) throw new Error('این کد تخفیف پیش‌تر ثبت شده است');
  if (data.type === 'percent' && (toNumber(data.value) <= 0 || toNumber(data.value) > 100)) throw new Error('درصد تخفیف باید بین ۱ تا ۱۰۰ باشد');
  if (data.type === 'amount' && toNumber(data.value) <= 0) throw new Error('مبلغ تخفیف باید بزرگ‌تر از صفر باشد');
  const existing = data.id ? getCoupon(data.id) : null;
  const rec = normalizeCoupon({ ...data, code });
  if (existing) { rec.id = existing.id; rec.createdAt = existing.createdAt; rec.used = toNumber(existing.used); rec.usedBy = existing.usedBy || []; cmd.update('coupons', existing.id, rec); log('ویرایش کوپن', 'coupons', rec.id, rec.code); }
  else { cmd.add('coupons', rec); log('افزودن کوپن', 'coupons', rec.id, rec.code); }
  touch(true);
  emit('change:coupons', { action: existing ? 'update' : 'add', record: rec });
  return rec;
}

export function removeCoupon(id) {
  const c = getCoupon(id);
  if (!c) return false;
  cmd.remove('coupons', id);
  log('حذف کوپن', 'coupons', id, c.code);
  touch(true);
  emit('change:coupons', { action: 'remove', id });
  return true;
}

/** ساخت کد تخفیف تصادفی خوانا */
export function generateCouponCode(len = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const n = Math.max(4, Math.min(12, Math.round(toNumber(len, 6))));
  for (let i = 0; i < n; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/* ================================================================== */
/*                        ۴) وفاداری مشتری                             */
/* ================================================================== */

/**
 * امتیاز وفاداری یک مشتری
 * @param {Object} opts {perAmount: امتیاز به ازای هر واحد پول, bonusVip}
 */
export function loyaltyPoints(partyId, opts = {}) {
  const perAmount = toNumber(opts.perAmount, 100000);   // هر ۱۰۰٬۰۰۰ تومان = ۱ امتیاز
  const docs = query.where('documents', d => d.partyId === partyId && d.type === 'sale' && d.status === 'confirmed');
  let total = 0, redeemed = 0;
  for (const d of docs) total += Math.floor(toNumber(d.calc && d.calc.total) / Math.max(1, perAmount));
  const p = repo.party(partyId);
  redeemed = toNumber(p && p.loyaltyUsed);
  return { earned: total, redeemed, available: Math.max(0, total - redeemed), orders: docs.length };
}

/** اعمال امتیاز وفاداری به‌عنوان تخفیف */
export function redeemLoyalty(partyId, points, { perPoint = 10000 } = {}) {
  const l = loyaltyPoints(partyId);
  const want = Math.max(0, Math.round(toNumber(points)));
  if (want > l.available) throw new Error(`امتیاز قابل استفاده ${l.available} است`);
  const p = repo.party(partyId);
  if (!p) throw new Error('مشتری یافت نشد');
  const rec = cmd.update('parties', partyId, { loyaltyUsed: toNumber(p.loyaltyUsed) + want }, { silent: true });
  log('استفاده از امتیاز وفاداری', 'parties', partyId, `${want} امتیاز`);
  touch(true);
  emit('change:parties', { action: 'update', record: rec });
  return { points: want, discount: round(want * toNumber(perPoint, 10000)) };
}

/* ================================================================== */
/*                     ۵) فهرست قیمت (Price List)                      */
/* ================================================================== */

export function normalizePriceList(p = {}) {
  return compact({
    id: String(p.id || uid('prl_')),
    name: String(p.name || '').trim(),
    kind: ['retail', 'wholesale', 'dealer', 'export', 'custom'].includes(p.kind) ? p.kind : 'retail',
    currency: String(p.currency || 'IRR'),
    validFrom: String(p.validFrom || ''),
    validTo: String(p.validTo || ''),
    adjustMode: ['percent', 'absolute'].includes(p.adjustMode) ? p.adjustMode : 'percent',
    adjustValue: toNumber(p.adjustValue),
    prices: Array.isArray(p.prices) ? p.prices : [],
    active: p.active === undefined ? true : !!p.active,
    note: String(p.note || ''),
    createdAt: p.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

export function savePriceList(data = {}) {
  if (!String(data.name || '').trim()) throw new Error('نام فهرست قیمت الزامی است');
  const existing = data.id ? query.find('priceLists', data.id) : null;
  const rec = normalizePriceList(data);
  if (existing) { rec.id = existing.id; rec.createdAt = existing.createdAt; cmd.update('priceLists', existing.id, rec); log('ویرایش فهرست قیمت', 'priceLists', rec.id, rec.name); }
  else { cmd.add('priceLists', rec); log('افزودن فهرست قیمت', 'priceLists', rec.id, rec.name); }
  touch(true);
  emit('change:priceLists', { action: existing ? 'update' : 'add', record: rec });
  return rec;
}

export function listPriceLists({ activeOnly = false } = {}) {
  let items = query.all('priceLists');
  if (activeOnly) items = items.filter(p => p.active !== false);
  return items.sort((a, b) => String(a.name).localeCompare(String(b.name), 'fa'));
}

export function removePriceList(id) {
  cmd.remove('priceLists', id);
  touch(true);
  emit('change:priceLists', { action: 'remove', id });
  return true;
}

/**
 * قیمت یک کالا/تنوع در یک فهرست قیمت
 * اولویت: قیمت صریح ردیف فهرست → تعدیل درصدی/مقداری روی قیمت پایه
 */
export function priceFromList(priceList, product, variantId = '') {
  if (!priceList || !product) return 0;
  const base = toNumber(product.salePrice);
  const row = (priceList.prices || []).find(p => String(p.productId) === String(product.id) && String(p.variantId || '') === String(variantId || ''));
  const explicit = toNumber(row && row.price);
  let price = explicit || base;
  const mode = priceList.adjustMode || 'percent';
  const val = toNumber(priceList.adjustValue);
  if (!explicit && val) price = mode === 'absolute' ? price + val : price * (1 + val / 100);
  return round(Math.max(0, price));
}

/** ساخت فهرست قیمت از قیمت‌های جاری با یک تعدیل سراسری */
export function buildPriceListFromProducts({ name, kind = 'retail', adjustMode = 'percent', adjustValue = 0, categoryId = '' }) {
  let products = repo.products().filter(p => p.type !== 'service');
  if (categoryId) products = products.filter(p => p.categoryId === categoryId);
  const prices = [];
  for (const p of products) {
    const list = { id: uid('prl_'), name, kind, adjustMode: 'none', adjustValue: 0, prices: [], active: true };
    list.adjustMode = adjustMode; list.adjustValue = adjustValue;
    prices.push({ productId: p.id, variantId: '', code: p.code, name: p.name, base: toNumber(p.salePrice), price: priceFromList({ ...list, prices: [] }, p) });
    for (const v of (p.variants || [])) {
      if (v.active === false) continue;
      prices.push({ productId: p.id, variantId: v.id, code: v.sku || p.code, name: `${p.name} — ${v.name}`, base: toNumber(v.salePrice) || toNumber(p.salePrice), price: 0 });
    }
  }
  // اعمال تعدیل روی تنوع‌ها
  const tmp = { adjustMode, adjustValue };
  for (const r of prices) if (!r.price) r.price = round(Math.max(0, tmp.adjustMode === 'absolute' ? r.base + toNumber(tmp.adjustValue) : r.base * (1 + toNumber(tmp.adjustValue) / 100)));
  return normalizePriceList({ name, kind, adjustMode, adjustValue, prices });
}
