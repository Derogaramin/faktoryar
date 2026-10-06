/**
 * فاکتوریار — سرویس اتصال به سرور (PHP + MySQL)
 * پروتکل: REST/JSON — جزئیات در docs/API.md
 */
import { getDB, query, settings, setSettings, log, touch } from '../data/db.js';
import { exportAll, importAll } from './io.js';

const SYNCABLE = ['categories', 'products', 'parties', 'warehouses', 'accounts', 'documents', 'movements', 'finance', 'production', 'stocktakes', 'users'];

let timer = null;
let busy = false;
let sessionApiKey = null;   // نقد C-18: وقتی «ذخیره کلید» غیرفعال است، کلید فقط در حافظه نشست می‌ماند

export function setSessionApiKey(key) { sessionApiKey = key || null; }
export function getSessionApiKey() { return sessionApiKey; }

function cfg() {
  const c = settings().server || {};
  return { ...c, apiKey: sessionApiKey || c.apiKey || '' };
}

function url(action) {
  const c = cfg();
  const base = String(c.baseUrl || '').replace(/\/+$/, '');
  const sep = base.includes('?') ? '&' : '?';
  return `${base}/api.php${sep}action=${encodeURIComponent(action)}`;
}

async function call(action, payload = null, method = null) {
  const c = cfg();
  if (!c.baseUrl) throw new Error('آدرس سرور تنظیم نشده است');
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-API-Key': c.apiKey || '',
    'X-Device-Id': getDB().meta.deviceId || '',
  };
  if (c.token) headers['Authorization'] = 'Bearer ' + c.token;
  const opt = { method: payload ? 'POST' : 'GET', headers, cache: 'no-store' };
  if (payload) opt.body = JSON.stringify(payload);
  const res = await fetch(url(action), opt);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('پاسخ سرور معتبر نیست: ' + text.slice(0, 200)); }
  if (!res.ok || data.ok === false) throw new Error(data.error || data.message || `خطای سرور (${res.status})`);
  return data;
}

export async function ping() {
  const t0 = Date.now();
  const data = await call('ping');
  return { ...data, latency: Date.now() - t0 };
}

export async function login(username, password) {
  const data = await call('login', { username, password });
  setSettings({ server: { token: data.token || '', username, status: 'online' } });
  log('ورود به سرور', 'server', '', username);
  return data;
}

export async function logout() {
  try { await call('logout', {}); } catch {}
  setSettings({ server: { token: '', status: 'off' } });
}

/** ارسال تغییرات از زمان آخرین همگام‌سازی و دریافت تغییرات سرور */
export async function sync({ full = false } = {}) {
  if (busy) throw new Error('همگام‌سازی قبلی هنوز در جریان است');
  busy = true;
  setStatus('syncing');
  try {
    const db = getDB();
    const since = full ? '' : (db.meta.lastSyncAt || '');
    const changes = [];
    for (const entity of SYNCABLE) {
      const recs = entity === 'logs' ? [] : query.all(entity);
      for (const r of recs) {
        const at = r.updatedAt || r.createdAt || '';
        if (!since || String(at) > String(since)) changes.push({ entity, id: r.id, data: r, op: r.__deleted ? 'delete' : 'upsert', at });
      }
    }
    const startedAt = new Date().toISOString();
    const res = await call('sync', {
      deviceId: db.meta.deviceId,
      since,
      appVersion: db.meta.version,
      changes,
      full,
      backup: full ? { payload: exportAll() } : undefined,
    });

    // اعمال تغییرات دریافتی از سرور
    let applied = 0;
    if (res && Array.isArray(res.changes)) {
      for (const ch of res.changes) {
        if (!SYNCABLE.includes(ch.entity)) continue;
        if (ch.op === 'delete') {
          const coll = getDB()[ch.entity];
          if (coll && coll[ch.id]) { delete coll[ch.id]; applied++; }
        } else if (ch.data && ch.data.id) {
          const coll = getDB()[ch.entity];
          const cur = coll[ch.data.id];
          if (!cur || String(ch.data.updatedAt || '') >= String(cur.updatedAt || '')) {
            coll[ch.data.id] = { ...cur, ...ch.data };
            applied++;
          }
        }
      }
    }
    db.meta.lastSyncAt = res.serverTime || startedAt;
    db.meta.syncedRev = (db.meta.rev || 0);
    setSettings({ server: { lastSyncAt: db.meta.lastSyncAt, status: 'online' } });
    touch(true);
    log('همگام‌سازی با سرور', 'server', '', `${changes.length} ارسال، ${applied} دریافت`);
    setStatus('online');
    return { sent: changes.length, received: (res.changes || []).length, applied, serverTime: res.serverTime, conflicts: res.conflicts || [] };
  } catch (e) {
    setStatus('error');
    throw e;
  } finally {
    busy = false;
  }
}

/** پشتیبان کامل روی سرور */
export async function pushBackup(note = 'دستی از کلاینت') {
  const db = getDB();
  const payload = exportAll();
  const res = await call('backup_push', { deviceId: db.meta.deviceId, note, payload });
  log('ارسال پشتیبان به سرور', 'server', '', note);
  return res;
}

export async function pullBackup(id) {
  const res = await call('backup_pull' + (id ? '&id=' + encodeURIComponent(id) : ''), {});
  if (res && res.payload) {
    importAll(res.payload, 'replace');
    log('بازیابی پشتیبان از سرور', 'server', '', id || 'آخرین نسخه');
    return true;
  }
  return false;
}

export async function serverStats() {
  return await call('stats');
}

/** دریافت یک رکورد از سرور (برای حل تعارض) */
export async function getRecord(entity, id) {
  return await call(`get&entity=${encodeURIComponent(entity)}&id=${encodeURIComponent(id)}`);
}

/**
 * حل تعارض همگام‌سازی (نقد C-26)
 * @param {Object} conflict {entity, id, reason}
 * @param {'server'|'local'} mode
 */
export async function resolveConflict(conflict, mode) {
  if (mode === 'local') {
    const rec = query.find(conflict.entity, conflict.id);
    if (!rec) return false;
    // با جلو‌انداختن زمان به‌روزرسانی، نسخه محلی در همگام‌سازی بعدی برنده می‌شود
    cmd.update(conflict.entity, conflict.id, { updatedAt: new Date(Date.now() + 5000).toISOString() }, { silent: true });
    touch(true);
    log('حل تعارض به نفع نسخه محلی', 'server', conflict.id, conflict.entity);
    return true;
  }
  const r = await getRecord(conflict.entity, conflict.id);
  if (r.deleted) {
    cmd.remove(conflict.entity, conflict.id, { silent: true });
  } else if (r.data && r.data.id) {
    const coll = getDB()[conflict.entity];
    if (coll) coll[r.data.id] = { ...coll[r.data.id], ...r.data };
    touch(true);
  }
  log('حل تعارض به نفع نسخه سرور', 'server', conflict.id, conflict.entity);
  return true;
}

export async function listEntities(entity, params = {}) {
  const qs = new URLSearchParams(params).toString();
  return await call(`entities&entity=${encodeURIComponent(entity)}${qs ? '&' + qs : ''}`);
}

export function setStatus(status) {
  setSettings({ server: { status } });
  document.dispatchEvent(new CustomEvent('server-status', { detail: { status } }));
}

export function startAutoSync() {
  stopAutoSync();
  const c = cfg();
  if (!c.enabled || !c.autoSync) return;
  const ms = Math.max(1, Number(c.intervalMinutes) || 15) * 60000;
  timer = setInterval(() => {
    sync().catch(e => console.warn('همگام‌سازی خودکار ناموفق:', e.message));
  }, ms);
  document.dispatchEvent(new CustomEvent('autosync-started', { detail: { ms } }));
}

export function stopAutoSync() { if (timer) { clearInterval(timer); timer = null; } }

export async function testConnection() {
  const out = { ok: false };
  try {
    const p = await ping();
    out.ok = true;
    out.info = p;
    setStatus('online');
  } catch (e) {
    out.error = e.message;
    setStatus('error');
  }
  return out;
}

export function syncState() {
  const db = getDB();
  const c = cfg();
  return {
    enabled: !!c.enabled,
    baseUrl: c.baseUrl || '',
    status: c.status || 'off',
    lastSyncAt: db.meta.lastSyncAt || c.lastSyncAt || null,
    deviceId: db.meta.deviceId,
    pending: countPending(),
    autoSync: !!c.autoSync,
    intervalMinutes: c.intervalMinutes,
  };
}

export function countPending() {
  const db = getDB();
  const since = db.meta.lastSyncAt || '';
  if (!since) return SYNCABLE.reduce((a, e) => a + query.all(e).length, 0);
  let n = 0;
  for (const e of SYNCABLE) n += query.all(e).filter(r => String(r.updatedAt || r.createdAt || '') > String(since)).length;
  return n;
}

export { SYNCABLE };
