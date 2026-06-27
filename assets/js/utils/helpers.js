/**
 * فاکتوریار — ابزارهای عمومی
 */
import { toNumber, toFa, getNumberSettings } from './numbers.js';
import { jFormat, jFormatLong, jWeekDay, jalaliToDate } from './jalaali.js';

/** شناسه یکتا */
export function uid(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** شناسه کوتاه برای شماره سند */
export function shortId(len = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

/** شناسه یکتای مالیاتی‌مانند (۲۲ رقمی ساده‌شده) */
export function taxUid() {
  return String(Date.now()) + Math.floor(Math.random() * 1e6).toString().padStart(6, '0') + Math.floor(Math.random() * 1e5).toString().padStart(5, '0');
}

export function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

export function debounce(fn, ms = 250) {
  let t;
  return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), ms); };
}

export function throttle(fn, ms = 300) {
  let last = 0, timer = null;
  return function (...args) {
    const now = Date.now();
    const remain = ms - (now - last);
    if (remain <= 0) { last = now; fn.apply(this, args); }
    else if (!timer) {
      timer = setTimeout(() => { last = Date.now(); timer = null; fn.apply(this, args); }, remain);
    }
  };
}

export function get(obj, path, def) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj) ?? def;
}

export function set(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (typeof o[keys[i]] !== 'object' || o[keys[i]] === null) o[keys[i]] = {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
  return obj;
}

export function groupBy(arr, keyFn) {
  const m = new Map();
  for (const it of arr) {
    const k = typeof keyFn === 'function' ? keyFn(it) : it[keyFn];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(it);
  }
  return m;
}

export function uniq(arr) { return [...new Set(arr)]; }

export function sortBy(arr, keyFn, dir = 1) {
  return [...arr].sort((a, b) => {
    const x = typeof keyFn === 'function' ? keyFn(a) : a[keyFn];
    const y = typeof keyFn === 'function' ? keyFn(b) : b[keyFn];
    if (x === y) return 0;
    return (x > y ? 1 : -1) * dir;
  });
}

export function sumBy(arr, keyFn) {
  return arr.reduce((a, b) => a + toNumber(typeof keyFn === 'function' ? keyFn(b) : b[keyFn]), 0);
}

/** فرمت تاریخ ذخیره‌شده برای نمایش */
export function fmtDate(str, long = false) {
  if (!str) return '—';
  const d = jalaliToDate(str);
  if (!d) return String(str);
  return long ? `${jWeekDay(d)} ${jFormatLong(d)}` : jFormat(d);
}

export function fmtDateTime(str) {
  if (!str) return '—';
  const d = new Date(str.includes('T') ? str : String(str).replace(' ', 'T'));
  if (isNaN(d.getTime())) return jFormat(str);
  return `${jFormat(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** تبدیل متن به اسلاگ */
export function slug(str) {
  return String(str || '').trim().toLowerCase()
    .replace(/[\u200c\s]+/g, '-')
    .replace(/[^\w\u0600-\u06FF\-]/g, '');
}

export function escapeHtml(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function escapeAttr(s) { return escapeHtml(s); }

/** هایلایت عبارت جست‌وجو */
export function highlight(text, q) {
  const t = escapeHtml(text ?? '');
  if (!q) return t;
  try {
    const re = new RegExp('(' + String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
    return t.replace(re, '<mark>$1</mark>');
  } catch { return t; }
}

/** نمایش ارقام بر اساس تنظیمات */
export function localize(v) { return getNumberSettings().faDigits ? toFa(v) : String(v); }

export function isValidEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || '')); }

export function isValidPhone(s) { return /^[0-9+\-() ]{6,20}$/.test(String(s || '').trim()); }

export function isValidNationalId(code) {
  const s = String(code || '').trim();
  if (!/^\d{10}$/.test(s)) return false;
  if (/^(\d)\1{9}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (+s[i]) * (10 - i);
  const r = sum % 11;
  const check = +s[9];
  return (r < 2 && check === r) || (r >= 2 && check === 11 - r);
}

export function isValidEconomicCode(code) {
  const s = String(code || '').trim();
  return /^\d{11,14}$/.test(s);
}

/** تولید شماره‌های سریال */
export function* seqGen(start = 1) { let i = start; while (true) yield i++; }

export function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export function pick(obj, keys) {
  const o = {};
  for (const k of keys) if (obj && obj[k] !== undefined) o[k] = obj[k];
  return o;
}

export function omit(obj, keys) {
  const o = { ...obj };
  for (const k of keys) delete o[k];
  return o;
}

/** حذف فیلدهای خالی برای فشرده‌سازی ذخیره‌سازی */
export function compact(obj) {
  if (Array.isArray(obj)) return obj.map(compact);
  if (obj && typeof obj === 'object' && !(obj instanceof Date)) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v === '' || v === null || v === undefined) continue;
      out[k] = compact(v);
    }
    return out;
  }
  return obj;
}

export function sizeOf(obj) {
  try { return new Blob([JSON.stringify(obj)]).size; } catch { return JSON.stringify(obj).length; }
}

export function humanSize(bytes) {
  const u = ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت'];
  let i = 0, n = toNumber(bytes);
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${Math.round(n * 100) / 100} ${u[i]}`;
}

export function randomColor(seed) {
  const palette = ['#2f6df6', '#12b886', '#f59f00', '#e8590c', '#7048e8', '#0ca678', '#d6336c', '#1098ad', '#5c940d', '#c2255c'];
  let h = 0;
  for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) % palette.length;
  return palette[h];
}

export function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
