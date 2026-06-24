/**
 * فاکتوریار — لایه دسترسی به داده (CRUD عمومی + رویدادها + شماره‌گذاری اسناد)
 */
import { getDB, touch, saveNow, load, setDB, clearAll, migrate } from './store.js';
import { uid, clone, sortBy } from '../utils/helpers.js';
import { toJalali, pad, parseJalali } from '../utils/jalaali.js';
import { DEFAULT_SETTINGS, DOC_TYPES } from './defaults.js';

const handlers = new Map();

export function on(event, fn) {
  if (!handlers.has(event)) handlers.set(event, new Set());
  handlers.get(event).add(fn);
  return () => handlers.get(event).delete(fn);
}

export function emit(event, payload) {
  const fire = (name) => {
    const set = handlers.get(name);
    if (set) for (const fn of set) { try { fn(payload); } catch (e) { console.error(e); } }
  };
  fire(event);
  fire('*');
}

export function init() {
  load();
  // باطل‌سازی ایندکس‌های مشتق (انبار/بها) تا از داده تازه بازسازی شوند
  try { invalidateInventory(); } catch {}
  return getDB();
}

export function settings() { return getDB().settings; }

export function setSettings(patch, deep = true) {
  const db = getDB();
  if (deep) mergeDeep(db.settings, patch);
  else db.settings = { ...DEFAULT_SETTINGS, ...patch };
  touch();
  emit('settings', db.settings);
  return db.settings;
}

function mergeDeep(target, src) {
  for (const k of Object.keys(src || {})) {
    const v = src[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) mergeDeep(target[k], v);
    else target[k] = v;
  }
  return target;
}

/* ================== CRUD عمومی ================== */

function coll(name) {
  const db = getDB();
  if (!db[name]) db[name] = {};
  return db[name];
}

export const query = {
  /** همه رکوردها به‌صورت آرایه */
  all(name) { return Object.values(coll(name)); },

  find(name, id) { return coll(name)[id] || null; },

  where(name, predicate) { return Object.values(coll(name)).filter(predicate); },

  first(name, predicate) { return Object.values(coll(name)).find(predicate) || null; },

  count(name, predicate) { return predicate ? query.where(name, predicate).length : Object.keys(coll(name)).length; },

  /** مرتب‌سازی + صفحه‌بندی */
  page(name, { sort = 'name', dir = 1, page = 1, limit = 20, filter = null, search = '', searchFields = ['name', 'code'] } = {}) {
    let items = query.all(name);
    if (filter) items = items.filter(filter);
    if (search) {
      const q = String(search).toLowerCase();
      items = items.filter(it => searchFields.some(f => String(it[f] ?? '').toLowerCase().includes(q)));
    }
    if (sort) {
      items = sortBy(items, (it) => {
        const v = typeof sort === 'function' ? sort(it) : it[sort];
        return v === undefined || v === null ? '' : v;
      }, dir);
    }
    const total = items.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const p = Math.min(Math.max(1, page), pages);
    return { items: items.slice((p - 1) * limit, p * limit), total, pages, page: p };
  },

  /** مجموع یک فیلد */
  sum(name, field) { return query.all(name).reduce((a, b) => a + (Number(b[field]) || 0), 0); },

  exists(name, predicate) { return !!query.first(name, predicate); },
};

export const cmd = {
  /** افزودن رکورد جدید */
  add(name, data, { silent = false } = {}) {
    const rec = { ...data };
    if (!rec.id) rec.id = uid(name.slice(0, 2) + '_');
    rec.createdAt = rec.createdAt || new Date().toISOString();
    rec.updatedAt = new Date().toISOString();
    coll(name)[rec.id] = rec;
    touch();
    if (!silent) emit('change:' + name, { action: 'add', record: rec });
    return rec;
  },

  /** افزودن دسته‌ای (برای واردات/seed) */
  addMany(name, list, { silent = false } = {}) {
    const out = [];
    for (const d of list) out.push(cmd.add(name, d, { silent: true }));
    touch(true);
    if (!silent) emit('change:' + name, { action: 'bulk', count: out.length });
    return out;
  },

  update(name, id, patch, { silent = false } = {}) {
    const rec = coll(name)[id];
    if (!rec) return null;
    Object.assign(rec, patch, { updatedAt: new Date().toISOString() });
    touch();
    if (!silent) emit('change:' + name, { action: 'update', record: rec });
    return rec;
  },

  remove(name, id, { silent = false } = {}) {
    const rec = coll(name)[id];
    if (!rec) return false;
    delete coll(name)[id];
    touch();
    if (!silent) emit('change:' + name, { action: 'remove', id, record: rec });
    return true;
  },

  removeMany(name, ids) {
    let n = 0;
    for (const id of ids) { if (coll(name)[id]) { delete coll(name)[id]; n++; } }
    touch(true);
    emit('change:' + name, { action: 'remove-many', count: n });
    return n;
  },

  /** جایگزینی کامل یک کالکشن */
  replace(name, records) {
    const db = getDB();
    const map = {};
    for (const r of records) if (r && r.id) map[r.id] = r;
    db[name] = map;
    touch(true);
    emit('change:' + name, { action: 'replace', count: records.length });
    return map;
  },
};

/* ================== شمارشگر و شماره سند ================== */

export function nextDocNumber(type, dateStr) {
  const db = getDB();
  const cfg = (db.settings.numbering && db.settings.numbering[type]) || { prefix: type.slice(0, 3).toUpperCase(), pad: 4, pattern: '{prefix}-{year}-{seq}' };
  const j = parseJalali(dateStr) || toJalali(new Date());
  const yearKey = String(j.jy);
  db.counters[type] = db.counters[type] || {};
  const key = cfg.resetYearly === false ? '_' : yearKey;
  const seq = (db.counters[type][key] || 0) + 1;
  db.counters[type][key] = seq;
  touch();
  const num = buildNumber(cfg, { year: yearKey, seq: pad(seq, cfg.pad || 4), prefix: cfg.prefix || '', month: pad(j.jm), day: pad(j.jd) });
  return { docNumber: num, seq };
}

export function buildNumber(cfg, vars) {
  let pattern = cfg.pattern || '{prefix}-{year}-{seq}';
  return pattern.replace(/\{(\w+)(?::(\d+))?\}/g, (_, name, w) => {
    let v = vars[name] !== undefined ? String(vars[name]) : '';
    if (w && /^\d+$/.test(v)) v = v.padStart(+w, '0');
    return v;
  });
}

/** پیش‌نمایش شماره بعدی بدون مصرف شمارشگر */
export function peekDocNumber(type, dateStr) {
  const db = getDB();
  const cfg = (db.settings.numbering && db.settings.numbering[type]) || {};
  const j = parseJalali(dateStr) || toJalali(new Date());
  const key = cfg.resetYearly === false ? '_' : String(j.jy);
  const seq = (db.counters[type] && db.counters[type][key] || 0) + 1;
  return buildNumber({ prefix: 'X', pad: 4, ...cfg }, { year: String(j.jy), seq: pad(seq, cfg.pad || 4), prefix: cfg.prefix || '', month: pad(j.jm), day: pad(j.jd) });
}

/** آزادسازی شماره در صورت ذخیره‌نشدن سند */
export function releaseDocNumber(type, dateStr) {
  const db = getDB();
  const cfg = (db.settings.numbering && db.settings.numbering[type]) || {};
  const j = parseJalali(dateStr) || toJalali(new Date());
  const key = cfg.resetYearly === false ? '_' : String(j.jy);
  if (db.counters[type] && db.counters[type][key] > 0) { db.counters[type][key]--; touch(); }
}

/* ================== دسترسی‌های سطح بالاتر ================== */

export const repo = {
  products: () => query.all('products'),
  activeProducts: () => query.where('products', p => p.active !== false),
  product: (id) => query.find('products', id),
  productByCode: (code) => query.first('products', p => String(p.code).toLowerCase() === String(code).toLowerCase()),
  categories: () => query.all('categories'),
  category: (id) => query.find('categories', id),
  parties: (type) => type ? query.where('parties', p => p.type === type || p.type === 'both') : query.all('parties'),
  party: (id) => query.find('parties', id),
  partyName: (id) => { const p = query.find('parties', id); return p ? p.name : '—'; },
  warehouses: () => query.all('warehouses'),
  warehouse: (id) => query.find('warehouses', id),
  warehouseName: (id) => { const w = query.find('warehouses', id); return w ? w.name : '—'; },
  defaultWarehouseId: () => getDB().settings.inventory.defaultWarehouseId || (query.all('warehouses').find(w => w.isDefault) || {}).id || '',
  accounts: () => query.all('accounts'),
  account: (id) => query.find('accounts', id),
  accountName: (id) => { const a = query.find('accounts', id); return a ? a.name : '—'; },
  documents: (type) => type ? query.where('documents', d => d.type === type) : query.all('documents'),
  document: (id) => query.find('documents', id),
  confirmedDocs: () => query.where('documents', d => d.status === 'confirmed'),
  movements: () => query.all('movements'),
  finance: () => query.all('finance'),
  production: () => query.all('production'),
  users: () => query.all('users'),
  logs: () => getDB().logs || [],
};

/* ================== گزارش عملیات ================== */

export function log(action, entity, entityId, detail = '') {
  const db = getDB();
  if (!db.logs) db.logs = [];
  const entry = {
    id: uid('lg_'),
    ts: new Date().toISOString(),
    actor: (db.settings.security && db.settings.security.activeUser) || 'local',
    action, entity, entityId: entityId || '', detail,
  };
  db.logs.unshift(entry);
  if (db.logs.length > 800) db.logs.length = 800;
  touch();
  return entry;
}

export function clearLogs() { getDB().logs = []; touch(true); emit('change:logs', { action: 'clear' }); }

/* ================== داده کامل / بازنشانی ================== */

export function exportAll() {
  const db = getDB();
  return {
    app: 'faktoryar',
    version: db.meta.version,
    schemaVersion: db.meta.schemaVersion,
    exportedAt: new Date().toISOString(),
    deviceId: db.meta.deviceId,
    data: clone(db),
  };
}

export function importAll(payload, mode = 'replace') {
  const incoming = payload && payload.data ? payload.data : payload;
  if (!incoming || typeof incoming !== 'object') throw new Error('ساختار فایل نامعتبر است');
  if (mode === 'replace') {
    setDB(migrate(incoming));
    emit('imported', { mode, counts: countAll() });
    return { mode, counts: countAll() };
  }
  // ادغام: رکوردهای جدید اضافه، موجودها با updatedAt جدیدتر جایگزین
  const db = getDB();
  let added = 0, updated = 0;
  for (const key of Object.keys(incoming)) {
    if (['meta', 'settings', 'logs', 'backups'].includes(key)) continue;
    const src = incoming[key];
    if (Array.isArray(src)) continue;
    if (!src || typeof src !== 'object') continue;
    for (const [id, rec] of Object.entries(src)) {
      const cur = db[key] && db[key][id];
      if (!cur) { db[key][id] = rec; added++; }
      else if (new Date(rec.updatedAt || 0) > new Date(cur.updatedAt || 0)) { db[key][id] = rec; updated++; }
    }
  }
  touch(true);
  emit('imported', { mode, added, updated });
  return { mode, added, updated };
}

export function countAll() {
  const db = getDB();
  const out = {};
  for (const k of Object.keys(db)) {
    if (['meta', 'settings'].includes(k)) continue;
    out[k] = Array.isArray(db[k]) ? db[k].length : Object.keys(db[k] || {}).length;
  }
  return out;
}

export function resetAll() {
  clearAll();
  try { invalidateInventory(); } catch {}
  emit('reset', {});
}

export { getDB, setDB, saveNow, touch, clone };

/* ---------- ارجاع تنبل برای پرهیز از وابستگی حلقوی ---------- */
let invalidateInventory = () => {};
export function setInventoryInvalidator(fn) { invalidateInventory = fn; }
