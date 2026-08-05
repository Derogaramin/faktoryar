/**
 * فاکتوریار — لایه ذخیره‌سازی (localStorage)
 * تنها ماژولی که مستقیماً به localStorage دسترسی دارد.
 */
import { DEFAULT_SETTINGS } from './defaults.js';
import { clone, sizeOf, humanSize } from '../utils/helpers.js';

export const APP_VERSION = '1.0.0';
export const STORAGE_KEY = 'faktoryar_db_v1';
export const AUTOSAVE_KEY = 'faktoryar_autosave_v1';
export const PREFS_KEY = 'faktoryar_prefs_v1';
export const QUOTA_WARN_BYTES = 3.6 * 1024 * 1024;

const COLLECTIONS = ['categories', 'products', 'parties', 'warehouses', 'accounts', 'documents', 'movements', 'finance', 'production', 'stocktakes', 'cheques', 'journal', 'coa', 'outbox', 'counters', 'logs', 'users', 'backups'];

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
  return out;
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
  return {
    appSize: sizeOf(db),
    appSizeText: humanSize(sizeOf(db)),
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

/* ---------- پشتیبان‌های داخلی ---------- */
export function pushInternalBackup(note = '', limit = 5) {
  const snap = {
    id: 'bk' + Date.now(),
    at: new Date().toISOString(),
    note,
    size: sizeOf(db),
    data: JSON.stringify({ settings: db.settings, categories: db.categories, products: db.products, parties: db.parties, warehouses: db.warehouses, accounts: db.accounts, documents: db.documents, movements: db.movements, finance: db.finance, production: db.production, stocktakes: db.stocktakes, counters: db.counters, users: db.users, meta: db.meta }),
  };
  db.backups = db.backups || [];
  db.backups.unshift(snap);
  if (db.backups.length > limit) db.backups = db.backups.slice(0, limit);
  touch();
  return snap;
}

export function listInternalBackups() {
  return (db.backups || []).map(b => ({ id: b.id, at: b.at, note: b.note, size: b.size, sizeText: humanSize(b.size) }));
}

export function exportInternalBackup(id) {
  const b = (db.backups || []).find(x => x.id === id);
  if (!b) throw new Error('پشتیبان یافت نشد');
  const data = JSON.parse(b.data);
  return { app: 'faktoryar', version: APP_VERSION, exportedAt: b.at, note: b.note, internalBackupId: b.id, data };
}

export function restoreInternalBackup(id) {
  const b = (db.backups || []).find(x => x.id === id);
  if (!b) throw new Error('پشتیبان یافت نشد');
  const data = JSON.parse(b.data);
  const keepBackups = db.backups;
  db = migrate({ ...defaultDB(), ...data });
  db.backups = keepBackups;
  db.meta.restoredAt = new Date().toISOString();
  saveNow();
  emit('restored', {});
  return true;
}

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
