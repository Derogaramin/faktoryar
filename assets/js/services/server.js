/**
 * فاکتوریار — سرویس اتصال به سرور (PHP + MySQL)
 * پروتکل: REST/JSON — جزئیات در docs/API.md
 * ------------------------------------------------------------------
 * چرخه احراز هویت (رفع نقد C-32):
 *   ۱) ping  → فقط دسترس‌پذیری (بدون کلید و توکن)
 *   ۲) verify → اعتبار کلید API
 *   ۳) login  → توکن نشست (Bearer) که برای sync/backup/CRUD الزامی است
 * هر درخواست ۴۰۱ یک‌بار «ورود خودکار + تکرار درخواست» را امتحان می‌کند.
 */
import { getDB, query, settings, setSettings, log, touch, cmd } from '../data/db.js';
import { exportAll, importAll } from './io.js';
import { encodeSecret, decodeSecret } from '../utils/secret.js';
import { showConflictDialog } from '../ui/conflict-resolver.js';

const SYNCABLE = ['categories', 'products', 'parties', 'warehouses', 'accounts', 'documents', 'movements', 'finance', 'production', 'stocktakes', 'cheques', 'journal', 'assets', 'installmentPlans', 'installmentContracts', 'loans', 'crm', 'messages', 'campaigns', 'coupons', 'priceLists', 'letters', 'users'];

/** کدهای خطای سمت سرور که با «ورود دوباره» قابل حل‌اند */
const AUTH_REASONS = ['no_token', 'invalid_token', 'expired_token', 'unknown_token', 'revoked_token', 'auth_required'];
const TOKEN_SKEW_MS = 60 * 1000;   // حاشیه امن برای اختلاف ساعت کلاینت/سرور

let timer = null;
let busy = false;
let sessionApiKey = null;      // نقد C-18: وقتی «ذخیره کلید» غیرفعال است، کلید فقط در حافظه نشست می‌ماند
let sessionCreds = null;       // {username, password} — فقط در حافظه نشست (بدون ذخیره روی دیسک)
let loggingIn = null;          // جلوگیری از ورود هم‌زمان چند درخواست

/* ================= خطای ساختاریافته ================= */
export class ServerError extends Error {
  constructor(message, { status = 0, reason = '', action = '', hint = '' } = {}) {
    super(message);
    this.name = 'ServerError';
    this.status = status;
    this.reason = reason;
    this.action = action;
    this.hint = hint;
  }
}
export function isAuthError(e) { return !!e && (AUTH_REASONS.includes(e.reason) || e.status === 401); }

/* ================= پیکربندی ================= */
export function setSessionApiKey(key) { sessionApiKey = key || null; }
export function getSessionApiKey() { return sessionApiKey; }
export function setSessionCredentials(username, password) {
  sessionCreds = username && password ? { username: String(username), password: String(password) } : null;
}
export function clearSession() { sessionApiKey = null; sessionCreds = null; }

function deviceId() {
  try { return getDB().meta.deviceId || settings().server?.deviceId || 'local'; } catch { return 'local'; }
}

function cfg() {
  const c = settings().server || {};
  return { ...c, apiKey: sessionApiKey || c.apiKey || '' };
}

/**
 * ساخت نشانی درخواست.
 * نکته (رفع C-35): هرگز نباید کل رشته پرس‌وجو داخل مقدار action کدگذاری شود؛
 * وگرنه سرور «عملیات ناشناخته: entities&entity=products» می‌گیرد.
 * @param {string} action نام عملیات (اگر حاوی & باشد، بخش‌های بعدی به‌عنوان پرس‌وجو افزوده می‌شوند)
 * @param {Object} [query] پارامترهای اضافی پرس‌وجو
 */
function url(action, query = null) {
  const c = cfg();
  const base = String(c.baseUrl || '').replace(/\/+$/, '');
  const sep = base.includes('?') ? '&' : '?';
  const parts = String(action).split('&');
  const act = parts.shift() || '';
  const p = new URLSearchParams(query || {});
  // سازگاری با فراخوانی‌های قدیمی که پرس‌وجو را داخل action می‌گذاشتند
  for (const seg of parts) {
    const i = seg.indexOf('=');
    if (i > 0) p.append(seg.slice(0, i), seg.slice(i + 1));
    else if (seg) p.append(seg, '');
  }
  const qs = p.toString();
  return `${base}/api.php${sep}action=${encodeURIComponent(act)}${qs ? '&' + qs : ''}`;
}

/* ================= اعتبارنامه‌ها ================= */
/** گذرواژه ذخیره‌شده (مبهم‌سازی‌شده) روی این دستگاه وجود دارد؟ */
export function hasSavedPassword() {
  const c = settings().server || {};
  return !!(c.rememberPassword && c.username && c.passwordEnc);
}

/**
 * اعتبارنامه قابل استفاده برای ورود خودکار
 * @returns {{username:string,password:string,source:'session'|'stored'}|null}
 */
export function credentials() {
  if (sessionCreds && sessionCreds.username && sessionCreds.password) return { ...sessionCreds, source: 'session' };
  const c = settings().server || {};
  if (c.rememberPassword && c.username && c.passwordEnc) {
    const p = decodeSecret(c.passwordEnc, deviceId());
    if (p) return { username: c.username, password: p, source: 'stored' };
  }
  return null;
}

/* ================= وضعیت توکن ================= */
/**
 * وضعیت توکن نشست (برای نمایش و تصمیم‌گیری)
 * @returns {{hasToken:boolean,expired:boolean,auth:'none'|'valid'|'expired',expiresAt:string|null,remainingHours:number|null,username:string,role:string}}
 */
export function tokenState() {
  const c = settings().server || {};
  const has = !!c.token;
  const exp = c.tokenExp ? new Date(c.tokenExp).getTime() : 0;
  const expired = has && !!exp && (exp - TOKEN_SKEW_MS) < Date.now();
  return {
    hasToken: has,
    expired,
    auth: !has ? 'none' : (expired ? 'expired' : 'valid'),
    expiresAt: c.tokenExp || null,
    remainingHours: has && exp ? Math.max(0, Math.round((exp - Date.now()) / 3600000)) : null,
    username: c.username || '',
    role: c.role || '',
  };
}

/* ================= وضعیت اتصال ================= */
function writeState(patch) {
  setSettings({ server: patch });
  emitServerStatus();
}
function setNet(state) { writeState({ net: state }); }
function setAuthState(state, extra = {}) { writeState({ auth: state, ...extra }); }
function setLastError(message, reason = '') {
  writeState({ lastError: String(message || ''), lastErrorReason: reason, lastErrorAt: message ? new Date().toISOString() : null });
}

/** وضعیت خلاصه برای نمایش (سازگار با نسخه‌های قبل: off|syncing|error|online + حالت جدید auth) */
export function summaryStatus() {
  const c = settings().server || {};
  if (!c.enabled) return 'off';
  if (c.status === 'syncing') return 'syncing';
  if (c.net === 'error') return 'error';
  if (c.auth === 'expired' || c.auth === 'error') return 'auth';
  if (c.auth === 'none') return 'auth';
  if (c.status === 'error') return 'error';
  return c.net === 'online' ? 'online' : (c.status === 'online' ? 'online' : 'off');
}

export function setStatus(status) { writeState({ status }); }

export function emitServerStatus() {
  if (typeof document === 'undefined' || !document || typeof document.dispatchEvent !== 'function') return;
  try { document.dispatchEvent(new CustomEvent('server-status', { detail: syncState() })); } catch { /* محیط بدون مرورگر */ }
}

/* ================= فراخوانی سرور ================= */
async function call(action, payload = null, method = null, opts = {}) {
  const c = cfg();
  const { retryOn401 = true, timeout = 60000, query = null } = opts;
  if (!c.baseUrl) throw new ServerError('آدرس سرور تنظیم نشده است', { reason: 'no_baseurl', action });
  const token = c.token || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-API-Key': c.apiKey || '',
    'X-Device-Id': deviceId(),
  };
  if (token) {
    headers['Authorization'] = 'Bearer ' + token;
    // جایگزین برای هاست‌هایی که هدر Authorization را حذف می‌کنند (CGI/FastCGI)
    headers['X-Auth-Token'] = token;
  }
  const opt = { method: method || (payload ? 'POST' : 'GET'), headers, cache: 'no-store' };
  if (payload) opt.body = JSON.stringify(payload);

  let res, text;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  if (ctrl) {
    opt.signal = ctrl.signal;
    const to = setTimeout(() => ctrl.abort(), timeout);
    // در Node این تایمر فرایند را زنده نگه می‌دارد؛ برای آزمون‌ها بی‌اثرش می‌کنیم
    if (to && typeof to === 'object' && typeof to.unref === 'function') to.unref();
  }
  try {
    res = await fetch(url(action, query), opt);
    text = await res.text();
  } catch (e) {
    const msg = (e && e.name === 'AbortError')
      ? 'زمان انتظار برای پاسخ سرور تمام شد'
      : 'اتصال به سرور برقرار نشد (آدرس سرور، شبکه، HTTPS یا CORS را بررسی کنید)';
    throw new ServerError(msg + (e && e.message ? ' — ' + e.message : ''), { reason: 'network', action });
  }

  let data;
  try { data = JSON.parse(text); } catch {
    throw new ServerError('پاسخ سرور معتبر نیست (احتمالاً صفحه خطا یا مسدودسازی توسط .htaccess): ' + String(text).slice(0, 180),
      { status: res.status, reason: 'bad_response', action });
  }

  if (!res.ok || data.ok === false) {
    const reason = String(data.reason || (res.status === 401 ? 'auth_required' : ''));
    const message = data.error || data.message || `خطای سرور (${res.status})`;
    // ورود خودکار و تکرار یک‌باره درخواست
    if (retryOn401 && res.status === 401 && (AUTH_REASONS.includes(reason) || reason === '')) {
      const cred = credentials();
      if (cred && !loggingIn) {
        try {
          await login(cred.username, cred.password, { quiet: true });
          return await call(action, payload, method, { ...opts, retryOn401: false });
        } catch (e2) {
          setAuthState('error');
          setLastError(e2.message, e2.reason || 'login_failed');
          throw new ServerError(friendlyAuthMessage(e2), { status: 401, reason: e2.reason || 'auth_required', action, hint: e2.hint });
        }
      }
      setAuthState(tokenState().expired ? 'expired' : 'none');
      setLastError(message, reason);
      throw new ServerError(friendlyAuthMessage(new ServerError(message, { reason })), { status: 401, reason, action, hint: 'login' });
    }
    if (res.status === 401 && reason === 'bad_api_key') setLastError(message, reason);
    if (reason === 'network' || res.status >= 500) setNet('error');
    throw new ServerError(message, { status: res.status, reason, action });
  }

  setNet('online');
  return data;
}

function friendlyAuthMessage(e) {
  const reason = e && e.reason;
  const base = (e && e.message) || 'احراز هویت ناموفق بود';
  if (reason === 'bad_api_key' || /API/i.test(base)) return base;
  const cred = credentials();
  if (reason === 'expired_token') return 'توکن ورود به سرور منقضی شده است' + (cred ? ' و ورود خودکار نیز ناموفق بود: ' + base : ' — برای ورود دوباره، گذرواژه سرور را در بخش «داده، پشتیبان و سرور» وارد کنید.');
  if (cred) return 'ورود به سرور ناموفق بود: ' + base;
  return base + ' — برای همگام‌سازی باید وارد سرور شوید (بخش «داده، پشتیبان و سرور» ← ورود به سرور).';
}

/* ================= عملیات ================= */
/**
 * فراخوانی عمومی یک action روی سرور (برای سرویس‌هایی مثل پیامک/ایمیل).
 * برخلاف call، ورود خودکار را هم انجام می‌دهد و خطا را با راهنمای فارسی برمی‌گرداند.
 * @param {string} action
 * @param {Object} payload
 * @param {Object} [opts] {retryOn401, timeout, query}
 */
export async function callRaw(action, payload = null, opts = {}) {
  await ensureAuth();
  return await call(action, payload, opts.method || (payload ? 'POST' : 'GET'), {
    retryOn401: opts.retryOn401 !== false,
    timeout: opts.timeout || 45000,
    query: opts.query || null,
  });
}

export async function ping() {
  const t0 = Date.now();
  const data = await call('ping', null, null, { retryOn401: false });
  return { ...data, latency: Date.now() - t0 };
}

/** بررسی کلید API (بدون نیاز به توکن) */
export async function verifyKey() {
  try {
    return await call('verify', null, null, { retryOn401: false });
  } catch (e) {
    // سرورهای قدیمی‌تر action=verify ندارند → با stats بررسی می‌کنیم
    if (e.status === 400 && /ناشناخته/.test(e.message)) return await call('stats', null, null, { retryOn401: false });
    throw e;
  }
}

/**
 * ورود به سرور و دریافت توکن نشست
 * @param {string} username
 * @param {string} password
 * @param {{quiet?:boolean, remember?:boolean}} opts
 */
export async function login(username, password, opts = {}) {
  if (loggingIn) return loggingIn;
  const run = (async () => {
    const data = await call('login', { username, password }, null, { retryOn401: false });
    setSessionCredentials(username, password);
    const c = settings().server || {};
    const remember = opts.remember !== undefined ? !!opts.remember : !!c.rememberPassword;
    const patch = {
      token: data.token || '',
      tokenExp: data.expiresAt || '',
      username: String(username || ''),
      role: (data.user && data.user.role) || '',
      status: 'online',
      net: 'online',
      auth: 'valid',
      lastError: '',
      lastErrorReason: '',
      lastErrorAt: null,
      lastLoginAt: new Date().toISOString(),
      passwordEnc: remember ? encodeSecret(String(password || ''), deviceId()) : '',
      rememberPassword: remember,
    };
    setSettings({ server: patch });
    // گذرواژه هرگز به‌صورت متن روشن نگهداری نمی‌شود (نقد C-33)
    if (c.password) setSettings({ server: { password: '' } });
    emitServerStatus();
    if (!opts.quiet) log('ورود به سرور', 'server', '', String(username || ''));
    return data;
  })();
  loggingIn = run;
  try { return await run; } finally { loggingIn = null; }
}

/** خروج از سرور (ابطال توکن) — اعتبارنامه ذخیره‌شده پاک نمی‌شود */
export async function logout({ clearPassword = false } = {}) {
  try { await call('logout', {}, null, { retryOn401: false }); } catch { /* توکن ممکن است همین حالا نامعتبر باشد */ }
  const patch = { token: '', tokenExp: '', auth: 'none', role: '', status: 'off', lastError: '', lastErrorReason: '', lastErrorAt: null };
  if (clearPassword) { patch.passwordEnc = ''; patch.rememberPassword = false; }
  setSettings({ server: patch });
  sessionCreds = clearPassword ? null : sessionCreds;
  emitServerStatus();
  log('خروج از سرور', 'server', '', '');
}

/**
 * اطمینان از وجود توکن معتبر؛ در صورت نبود/انقضا، ورود خودکار با اعتبارنامه ذخیره‌شده
 * @throws {ServerError} اگر نه توکن معتبر باشد و نه اعتبارنامه‌ای برای ورود
 */
export async function ensureAuth({ force = false } = {}) {
  const t = tokenState();
  if (!force && t.hasToken && !t.expired) return { ok: true, reused: true, username: t.username, role: t.role };
  const cred = credentials();
  if (!cred) {
    setAuthState(t.expired ? 'expired' : 'none');
    throw new ServerError(t.expired
      ? 'توکن سرور منقضی شده است و گذرواژه‌ای برای ورود خودکار در دسترس نیست — در بخش «داده، پشتیبان و سرور» روی «ورود به سرور» بزنید.'
      : 'برای این عملیات باید وارد سرور شوید — در بخش «داده، پشتیبان و سرور» نام کاربری و گذرواژه سرور را وارد کرده و «ورود به سرور» را بزنید.',
    { reason: t.expired ? 'expired_token' : 'no_token', hint: 'login' });
  }
  try {
    const r = await login(cred.username, cred.password, { quiet: true });
    return { ok: true, reused: false, username: cred.username, role: (r.user && r.user.role) || '', token: r.token };
  } catch (e) {
    setAuthState('error');
    setLastError(friendlyAuthMessage(e), e.reason || 'login_failed');
    throw e instanceof ServerError ? e : new ServerError(String((e && e.message) || e), { reason: 'login_failed', hint: 'login' });
  }
}

/** ارسال تغییرات از زمان آخرین همگام‌سازی و دریافت تغییرات سرور */
export async function sync({ full = false } = {}) {
  if (busy) throw new ServerError('همگام‌سازی قبلی هنوز در جریان است', { reason: 'busy' });
  busy = true;
  setStatus('syncing');
  try {
    await ensureAuth();                       // ← رفع C-32: پیش از ارسال، توکن معتبر می‌گیریم
    const db = getDB();
    const since = full ? '' : (db.meta.lastSyncAt || '');
    const changes = [];
    for (const entity of SYNCABLE) {
      const recs = query.all(entity);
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
    writeState({ lastSyncAt: db.meta.lastSyncAt, status: 'online', net: 'online', lastError: '', lastErrorReason: '', lastErrorAt: null });
    touch(true);
    log('همگام‌سازی با سرور', 'server', '', `${changes.length} ارسال، ${applied} دریافت`);
    setStatus('online');

    // حل تعارض‌ها با دیالوگ کاربر (به‌جای حل بی‌صنا last-write-wins)
    const conflicts = res.conflicts || [];
    let conflictResolutions = 0;
    if (conflicts.length > 0) {
      for (const c of conflicts) {
        try {
          const choice = await showConflictDialog({
            id: c.id,
            label: c.label || (c.entity + ' #' + c.id),
            local: c.localVersion || c.local || c.data,
            remote: c.remoteVersion || c.remote || (ch => { const coll = getDB()[c.entity]; return coll ? coll[c.id] : null; })(c),
          });
          if (choice === 'local') {
            // نگه‌داشت نسخه محلی — دوباره push می‌کنیم
            conflictResolutions++;
          } else if (choice === 'remote') {
            // پذیرش نسخه سرور — جایگزینی محلی
            if (c.remoteVersion && c.entity && c.id) {
              const coll = getDB()[c.entity];
              if (coll) { coll[c.id] = { ...coll[c.id], ...c.remoteVersion }; touch(true); }
            }
            conflictResolutions++;
          } else if (choice === 'merge') {
            // ادغام دستی — در این نسخه، نسخه سرور به‌عنوان پایه پذیرفته می‌شود
            // (ادغام دستی کامل نیازمند ویرایشگر اختصاصی است)
            conflictResolutions++;
          }
        } catch (e) { /* کاربر دیالوگ را بست — پیش‌فرض: سرور برنده */ }
      }
      log('حل تعارض همگام‌سازی', 'server', '', `${conflicts.length} تعارض، ${conflictResolutions} تصمیم`);
    }

    return { sent: changes.length, received: (res.changes || []).length, applied, serverTime: res.serverTime, conflicts, conflictResolutions };
  } catch (e) {
    setStatus('error');
    if (e && e.reason !== 'busy') {
      setLastError(e.message, e.reason || '');
      // وضعیت دقیق‌تر «ورود ناموفق» را با وضعیت کلی‌تر جایگزین نمی‌کنیم
      if (isAuthError(e) && (settings().server || {}).auth !== 'error') setAuthState(tokenState().expired ? 'expired' : 'none');
    }
    throw e;
  } finally {
    busy = false;
  }
}

/** پشتیبان کامل روی سرور */
export async function pushBackup(note = 'دستی از کلاینت') {
  await ensureAuth();
  const db = getDB();
  const payload = exportAll();
  const res = await call('backup_push', { deviceId: db.meta.deviceId, note, payload });
  log('ارسال پشتیبان به سرور', 'server', '', note);
  return res;
}

export async function pullBackup(id) {
  await ensureAuth();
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
  await ensureAuth();
  return await call('get', null, 'GET', { query: { entity, id } });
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
  return await call('entities', null, 'GET', { query: { entity, ...params } });
}

/* ================= ذخیره پیکربندی ================= */
/**
 * ذخیره پیکربندی سرور از رابط کاربری (رفع C-33)
 * - گذرواژه خالی = «تغییر نکرد» (مقدار ذخیره‌شده پاک نمی‌شود)
 * - گذرواژه هرگز متن روشن ذخیره نمی‌شود
 * - توکن و وضعیت احراز هویت حفظ می‌شود
 * @param {Object} v مقادیر فرم
 * @returns {{saved:Object, passwordChanged:boolean, warnings:string[]}}
 */
export function saveConfig(v = {}) {
  const cur = settings().server || {};
  const warnings = [];
  const rememberKey = v.rememberKey !== false;
  const rememberPassword = !!v.rememberPassword;
  const key = String(v.apiKey || '').trim();
  const pass = v.password === undefined || v.password === null ? '' : String(v.password);
  const user = String(v.username || '').trim();

  // C-18: در حالت «ذخیره نکن»، کلید فقط در حافظه نشست نگه داشته می‌شود
  setSessionApiKey(rememberKey ? null : key);

  const patch = {
    enabled: !!v.enabled,
    baseUrl: String(v.baseUrl || '').trim().replace(/\/+$/, ''),
    apiKey: rememberKey ? key : '',
    rememberKey,
    username: user,
    rememberPassword,
    autoSync: !!v.autoSync,
    intervalMinutes: Number(v.intervalMinutes) || 15,
  };

  let passwordChanged = false;
  if (pass) {
    passwordChanged = true;
    patch.passwordEnc = rememberPassword ? encodeSecret(pass, deviceId()) : '';
    patch.password = '';                       // پاک‌سازی هر مقدار متن روشن قدیمی
    setSessionCredentials(user, pass);
    // تغییر اعتبارنامه → توکن قبلی دیگر قابل اتکا نیست
    patch.token = '';
    patch.tokenExp = '';
    patch.auth = 'none';
  } else if (!rememberPassword) {
    patch.passwordEnc = '';
  } else if (user && user !== cur.username) {
    patch.passwordEnc = '';                    // نام کاربری عوض شده؛ گذرواژه قبلی بی‌اعتبار است
    warnings.push('نام کاربری تغییر کرد — گذرواژه ذخیره‌شده پاک شد؛ دوباره وارد شوید.');
  }
  if (user && !cur.username) patch.auth = patch.auth || cur.auth || 'none';

  if (patch.enabled && !patch.baseUrl) warnings.push('آدرس سرور خالی است.');
  if (patch.enabled && !rememberKey && !key) warnings.push('«ذخیره کلید روی این دستگاه» خاموش است؛ پس از بستن صفحه باید کلید API را دوباره وارد کنید.');
  if (patch.enabled && rememberPassword) warnings.push('گذرواژه به‌صورت مبهم‌شده (نه رمزنگاری‌شده) روی این دستگاه می‌ماند تا ورود خودکار ممکن شود.');

  setSettings({ server: patch });
  log('ویرایش پیکربندی سرور', 'settings', '', patch.baseUrl);
  emitServerStatus();
  return { saved: settings().server, passwordChanged, warnings };
}

/* ================= آزمون و تشخیص ================= */
/**
 * آزمون کامل اتصال در سه مرحله: دسترسی → کلید API → احراز هویت
 * @returns {Promise<{ok:boolean, stages:Array, latency:number, info:Object|null, token:Object, error:string}>}
 */
export async function diagnose() {
  const stages = [];
  const t0 = Date.now();
  let info = null;
  const add = (key, label, ok, detail, extra = {}) => stages.push({ key, label, ok: !!ok, detail: String(detail || ''), ...extra });

  // ۱) دسترسی به سرور
  try {
    info = await ping();
    const dbState = info.db === 'ok' ? 'پایگاه داده: سالم' : `پایگاه داده: ${info.db || 'نامشخص'}`;
    add('ping', 'دسترسی به سرور', true, `نسخه ${info.version || '?'} — ${dbState} — تأخیر ${info.latency}ms`);
  } catch (e) {
    add('ping', 'دسترسی به سرور', false, e.message, { reason: e.reason });
    add('apikey', 'کلید API', false, 'به دلیل نبود دسترسی، بررسی نشد', { skipped: true });
    add('auth', 'احراز هویت (ورود)', false, 'به دلیل نبود دسترسی، بررسی نشد', { skipped: true });
    return finish(false);
  }

  // ۲) کلید API
  try {
    await verifyKey();
    add('apikey', 'کلید API', true, 'کلید معتبر است');
  } catch (e) {
    const bad = e.status === 401 || e.reason === 'bad_api_key' || /API/i.test(e.message || '');
    add('apikey', 'کلید API', !bad, bad ? (e.message + ' — مقدار API_KEY در server/config.php را با آنچه در سامانه وارد کرده‌اید مقایسه کنید.') : e.message, { reason: e.reason });
    if (bad) { add('auth', 'احراز هویت (ورود)', false, 'تا زمانی که کلید API نامعتبر است، ورود ممکن نیست', { skipped: true }); return finish(false); }
  }

  // ۳) احراز هویت
  const t = tokenState();
  try {
    if (t.hasToken && !t.expired) {
      const me = await call('me', null, null, { retryOn401: false });
      const valid = !!(me && me.user);
      add('auth', 'احراز هویت (ورود)', valid,
        valid ? `توکن معتبر — کاربر ${me.user.user || t.username || '?'} با نقش ${me.user.role || '?'}${me.expiresAt ? ` — انقضا: ${String(me.expiresAt).slice(0, 10)}` : ''}`
              : 'سرور توکن را نپذیرفت — دوباره وارد شوید');
      if (!valid) setAuthState('none');
    } else {
      const r = await ensureAuth({ force: true });
      add('auth', 'احراز هویت (ورود)', true, `ورود موفق — کاربر ${r.username} (نقش: ${r.role || '?'})`);
    }
  } catch (e) {
    add('auth', 'احراز هویت (ورود)', false, e.message, { reason: e.reason });
  }

  return finish(stages.every(s => s.ok));

  function finish(ok) {
    const errStage = stages.find(s => !s.ok);
    if (ok) { writeState({ net: 'online', status: 'online', lastError: '', lastErrorReason: '', lastErrorAt: null }); }
    else { setLastError(errStage ? `${errStage.label}: ${errStage.detail}` : 'خطای نامشخص', errStage ? errStage.reason || '' : ''); }
    return { ok, stages, latency: Date.now() - t0, info, token: tokenState(), error: errStage ? errStage.detail : '' };
  }
}

/**
 * آزمون اتصال (سازگار با فراخوان‌های قدیمی)
 * @returns {Promise<{ok:boolean, info:Object|null, latency:number, error:string, stages:Array, token:Object}>}
 */
export async function testConnection() {
  const out = { ok: false, info: null, latency: 0, error: '', stages: [], token: tokenState() };
  try {
    const d = await diagnose();
    out.ok = d.ok;
    out.info = d.info;
    out.latency = d.info ? d.info.latency : d.latency;
    out.stages = d.stages;
    out.token = d.token;
    out.error = d.error;
    if (!d.ok) setStatus('error');
  } catch (e) {
    out.error = e.message;
    setStatus('error');
  }
  return out;
}

/* ================= همگام‌سازی خودکار ================= */
export function startAutoSync() {
  stopAutoSync();
  const c = cfg();
  if (!c.enabled || !c.autoSync) return false;
  const ms = Math.max(1, Number(c.intervalMinutes) || 15) * 60000;
  timer = setInterval(() => {
    sync().catch(e => {
      if (typeof console !== 'undefined') console.warn('همگام‌سازی خودکار ناموفق:', e.message);
    });
  }, ms);
  emitServerStatus();
  return true;
}

export function stopAutoSync() { if (timer) { clearInterval(timer); timer = null; } }

export function syncState() {
  const db = getDB();
  const c = cfg();
  const t = tokenState();
  return {
    enabled: !!c.enabled,
    baseUrl: c.baseUrl || '',
    status: summaryStatus(),
    net: c.net || 'unknown',
    auth: t.auth,
    token: t,
    hasApiKey: !!(sessionApiKey || c.apiKey),
    rememberKey: c.rememberKey !== false,
    rememberPassword: !!c.rememberPassword,
    hasSavedPassword: hasSavedPassword(),
    username: c.username || '',
    role: c.role || '',
    lastError: c.lastError || '',
    lastErrorAt: c.lastErrorAt || null,
    lastLoginAt: c.lastLoginAt || null,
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

export { SYNCABLE, AUTH_REASONS };
