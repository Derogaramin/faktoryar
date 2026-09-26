/**
 * فاکتوریار — لایه ذخیره‌سازی (localStorage)
 * تنها ماژولی که مستقیماً به localStorage دسترسی دارد.
 */
import { DEFAULT_SETTINGS } from './defaults.js';
import { clone, sizeOf, humanSize } from '../utils/helpers.js';
import { hashPin } from '../utils/sha256.js';
import { encodeSecret, isEncoded } from '../utils/secret.js';

export const APP_VERSION = '1.8.0';
export const STORAGE_KEY = 'faktoryar_db_v1';
export const AUTOSAVE_KEY = 'faktoryar_autosave_v1';
export const PREFS_KEY = 'faktoryar_prefs_v1';
export const QUOTA_WARN_BYTES = 3.6 * 1024 * 1024;

const COLLECTIONS = ['categories', 'products', 'parties', 'warehouses', 'accounts', 'documents', 'movements', 'finance', 'production', 'stocktakes', 'cheques', 'journal', 'coa', 'outbox', 'assets', 'installmentPlans', 'installmentContracts', 'loans', 'crm', 'messages', 'campaigns', 'coupons', 'priceLists', 'letters', 'counters', 'logs', 'users', 'backups'];

let db = null;
let dirty = false;
let saveTimer = null;
const listeners = new Set();

export function defaultDB() {
  const o = {
    meta: {
      app: 'faktoryar',
      version: APP_VERSION,
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deviceId: 'dev-' + Math.random().toString(36).slice(2, 10),
      lastSyncAt: null,
      syncedRev: 0,
    },
    settings: clone(DEFAULT_SETTINGS),
  };
  for (const c of COLLECTIONS) o[c] = {};
  o.counters = {};
  o.logs = [];
  o.backups = [];
  return o;
}

export function onLoad(cb) { listeners.add(cb); }
function emit(event, payload) { for (const cb of listeners) { try { cb(event, payload); } catch (e) { console.error(e); } } }

export function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      db = JSON.parse(raw);
      db = migrate(db);
      migrateLegacyBackups();
    } else {
      db = defaultDB();
      saveNow();
    }
  } catch (e) {
    console.error('خطا در خواندن داده محلی — بازنشانی:', e);
    try { localStorage.setItem(STORAGE_KEY + '_corrupt_' + Date.now(), localStorage.getItem(STORAGE_KEY) || ''); } catch {}
    db = defaultDB();
    saveNow();
  }
  return db;
}

export function migrate(d) {
  const base = defaultDB();
  const out = { ...base, ...d };
  out.meta = { ...base.meta, ...(d.meta || {}) };
  out.settings = deepMerge(clone(base.settings), d.settings || {});
  for (const c of COLLECTIONS) if (!out[c] || typeof out[c] !== 'object') out[c] = c === 'logs' || c === 'backups' ? [] : {};
  if (!Array.isArray(out.logs)) out.logs = [];
  migratePinHashes(out);
  migrateServerSecrets(out);
  migrateMessagingSecrets(out);
  return out;
}

/** C-17: تبدیل PIN متن روشن به هش نمک‌دار (یک‌باره برای هر کاربر) */
function migratePinHashes(d) {
  const users = d && d.users;
  if (!users || typeof users !== 'object') return;
  for (const u of Object.values(users)) {
    if (u && u.pin && !u.pinHash) {
      u.pinHash = hashPin(String(u.pin), u.id);
      delete u.pin;
    }
  }
}

/**
 * C-33: حذف گذرواژه متن روشن سرور از تنظیمات
 * - اگر «ذخیره گذرواژه» روشن بوده، به شکل مبهم‌شده (passwordEnc) منتقل می‌شود
 * - در غیر این صورت پاک می‌شود
 * همچنین وضعیت‌های جدید اتصال (net/auth) از روی داده‌های قدیمی ساخته می‌شوند.
 */
function migrateServerSecrets(d) {
  const s = d && d.settings && d.settings.server;
  if (!s || typeof s !== 'object') return;
  const seed = (d.meta && d.meta.deviceId) || (s.deviceId || 'local');
  if (s.password) {
    if (s.rememberPassword && !s.passwordEnc) s.passwordEnc = encodeSecret(String(s.password), seed);
    s.password = '';
  }
  if (!s.net) s.net = s.status === 'error' ? 'error' : (s.status === 'online' ? 'online' : 'unknown');
  if (!s.auth) s.auth = s.token ? (s.tokenExp && new Date(s.tokenExp).getTime() < Date.now() ? 'expired' : 'valid') : 'none';
  if (s.rememberKey === undefined) s.rememberKey = true;
}

/**
 * مهاجرت رمزهای پنل پیامک/ایمیل.
 * کلید API و گذرواژه هرگز به‌صورت متن روشن در localStorage نمی‌مانند؛
 * با کلید مشتق‌شده از شناسه دستگاه مبهم‌سازی می‌شوند (مانند رمز سرور).
 */
function migrateMessagingSecrets(d) {
  const m = d && d.settings && d.settings.messaging;
  if (!m || typeof m !== 'object') return;
  const seed = (d.meta && d.meta.deviceId) || (d.settings.server && d.settings.server.deviceId) || 'local';
  if (!m.sms) m.sms = {};
  if (m.sms.apiKey && !isEncoded(m.sms.apiKey)) {
    if (m.sms.sessionKeyOnly) { m.sms.apiKey = ''; }          // فقط نشست → ذخیره نمی‌شود
    else { m.sms.apiKeyEnc = m.sms.apiKeyEnc || encodeSecret(String(m.sms.apiKey), seed); m.sms.apiKey = ''; }
  }
  if (m.sms.password && !isEncoded(m.sms.password)) {
    m.sms.passwordEnc = m.sms.passwordEnc || encodeSecret(String(m.sms.password), seed);
    m.sms.password = '';
  }
  if (!Array.isArray(m.templates)) m.templates = [];
  if (!m.triggers) m.triggers = {};
}

function deepMerge(target, src) {
  for (const k of Object.keys(src || {})) {
    const v = src[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object') deepMerge(target[k], v);
    else if (v !== undefined) target[k] = v;
  }
  return target;
}

export function getDB() { if (!db) load(); return db; }

export function setDB(newDb) {
  db = migrate(newDb);
  saveNow();
}

/** ثبت تغییر و ذخیره با تأخیر کوتاه (debounced) برای کارایی */
export function touch(immediate = false) {
  db.meta.updatedAt = new Date().toISOString();
  db.meta.rev = (db.meta.rev || 0) + 1;
  dirty = true;
  clearTimeout(saveTimer);
  if (immediate) saveNow();
  else saveTimer = setTimeout(saveNow, 350);
}

export function saveNow() {
  if (!db) return { ok: false };
  clearTimeout(saveTimer);
  try {
    const payload = JSON.stringify(db);
    localStorage.setItem(STORAGE_KEY, payload);
    dirty = false;
    const size = payload.length;
    if (size > QUOTA_WARN_BYTES) emit('quota', { size });
    emit('saved', { size, at: db.meta.updatedAt });
    return { ok: true, size };
  } catch (e) {
    console.error('ذخیره‌سازی ناموفق:', e);
    emit('quota', { error: e.message || 'خطای ذخیره‌سازی' });
    return { ok: false, error: e };
  }
}

export function isDirty() { return dirty; }

export function storageInfo() {
  const raw = localStorage.getItem(STORAGE_KEY) || '';
  let est = 0;
  try { est = localStorage.length ? Object.keys(localStorage).reduce((a, k) => a + (localStorage.getItem(k) || '').length + k.length, 0) : raw.length; } catch { est = raw.length; }
  const bkSize = backupsTotalSize();
  return {
    appSize: sizeOf(db),
    appSizeText: humanSize(sizeOf(db)),
    backupsSize: bkSize,
    backupsSizeText: humanSize(bkSize),
    totalUsed: est * 2,
    totalUsedText: humanSize(est * 2),
    quota: 5 * 1024 * 1024,
    percent: Math.min(100, (est * 2) / (5 * 1024 * 1024) * 100),
    counts: COLLECTIONS.reduce((a, c) => {
      const v = db && db[c];
      a[c] = Array.isArray(v) ? v.length : Object.keys(v || {}).length;
      return a;
    }, {}),
  };
}

/* ---------- پشتیبان‌های داخلی (بدنه در کلیدهای جدا از داده اصلی — نقد C-05) ---------- */
const BK_PREFIX = 'faktoryar_bk_';

function snapshotPayload() {
  return JSON.stringify({
    settings: db.settings, categories: db.categories, products: db.products, parties: db.parties,
    warehouses: db.warehouses, accounts: db.accounts, documents: db.documents, movements: db.movements,
    finance: db.finance, production: db.production, stocktakes: db.stocktakes, counters: db.counters,
    users: db.users, meta: db.meta,
  });
}

function toNumSafe(v) { const n = Number(v); return isFinite(n) ? n : 0; }

/**
 * پشتیبان داخلی: بدنه در کلید مستقل ذخیره می‌شود تا سهمیه کلید اصلی داده مصرف نشود.
 * در db.backups فقط متادیتا (شناسه/زمان/شرح/حجم) نگه داشته می‌شود.
 */
export function pushInternalBackup(note = '', limit = 5) {
  const id = 'bk' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const payload = snapshotPayload();
  try {
    localStorage.setItem(BK_PREFIX + id, payload);
  } catch (e) {
    emit('quota', { error: 'فضای کافی برای پشتیبان داخلی نیست' });
    throw new Error('فضای ذخیره‌سازی برای پشتیبان کافی نیست — ابتدا پشتیبان خارجی بگیرید و نسخه‌های قدیمی را حذف کنید');
  }
  db.backups = db.backups || [];
  db.backups.unshift({ id, at: new Date().toISOString(), note, size: payload.length });
  while (db.backups.length > limit) {
    const old = db.backups.pop();
    try { localStorage.removeItem(BK_PREFIX + old.id); } catch {}
  }
  touch();
  return db.backups[0];
}

export function listInternalBackups() {
  return (db.backups || [])
    .filter(b => { try { return localStorage.getItem(BK_PREFIX + b.id) !== null || !!b.data; } catch { return false; } })
    .map(b => ({ id: b.id, at: b.at, note: b.note, size: toNumSafe(b.size), sizeText: humanSize(toNumSafe(b.size)) }));
}

export function backupsTotalSize() {
  return (db.backups || []).reduce((a, b) => a + toNumSafe(b.size), 0);
}

export function exportInternalBackup(id) {
  const meta = (db.backups || []).find(x => x.id === id);
  if (!meta) throw new Error('پشتیبان یافت نشد');
  const raw = localStorage.getItem(BK_PREFIX + id) || meta.data;
  if (!raw) throw new Error('بدنه پشتیبان در دسترس نیست');
  return { app: 'faktoryar', version: APP_VERSION, exportedAt: meta.at, note: meta.note, internalBackupId: id, data: JSON.parse(raw) };
}

export function restoreInternalBackup(id) {
  const meta = (db.backups || []).find(x => x.id === id);
  const raw = meta ? (localStorage.getItem(BK_PREFIX + id) || meta.data) : null;
  if (!raw) throw new Error('پشتیبان یافت نشد (بدنه آن حذف شده است)');
  const data = JSON.parse(raw);
  const keepBackups = db.backups;
  db = migrate({ ...defaultDB(), ...data });
  db.backups = keepBackups;
  db.meta.restoredAt = new Date().toISOString();
  saveNow();
  emit('restored', {});
  return true;
}

export function deleteInternalBackup(id) {
  const i = (db.backups || []).findIndex(x => x.id === id);
  if (i < 0) return false;
  db.backups.splice(i, 1);
  try { localStorage.removeItem(BK_PREFIX + id); } catch {}
  touch();
  return true;
}

/** مهاجرت پشتیبان‌های قدیمی (بدنه داخل db) به کلیدهای جدا */
function migrateLegacyBackups() {
  if (!Array.isArray(db.backups) || !db.backups.length) return;
  let changed = false;
  for (const b of db.backups) {
    if (b && b.data) {
      try { localStorage.setItem(BK_PREFIX + b.id, b.data); } catch {}
      b.size = toNumSafe(b.size) || String(b.data).length;
      delete b.data;
      changed = true;
    }
  }
  if (changed) saveNow();
}

/* ---------- پیش‌نویس خودکار فرم‌ها (نقد C-10) ---------- */
const DRAFT_PREFIX = 'faktoryar_draft_';
export function saveDraft(key, obj) { try { localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify(obj)); } catch {} }
export function loadDraft(key) { try { const r = localStorage.getItem(DRAFT_PREFIX + key); return r ? JSON.parse(r) : null; } catch { return null; } }
export function clearDraft(key) { try { localStorage.removeItem(DRAFT_PREFIX + key); } catch {} }

/* ---------- تنظیمات سطح مرورگر (غیر از داده کسب‌وکار) ---------- */
export function getPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch { return {}; }
}
export function setPrefs(patch) {
  const p = { ...getPrefs(), ...patch };
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch {}
  return p;
}

export function clearAll() {
  try {
    const keys = Object.keys(localStorage).filter(k => k.startsWith('faktoryar'));
    keys.forEach(k => localStorage.removeItem(k));
  } catch {}
  db = defaultDB();
  saveNow();
  emit('reset', {});
}

export { COLLECTIONS };
