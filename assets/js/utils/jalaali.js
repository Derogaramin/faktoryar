/**
 * فاکتوریار — ابزار تقویم شمسی (جلالی)
 * الگوریتم: jalaali-js (دقت ۱۲۰۵ تا ۱۶۳۴ هجری شمسی)
 */

const breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
const JGREG = 752;

function div(a, b) { return ~~(a / b); }
function mod(a, b) { return a - ~~(a / b) * b; }

function jalCal(jy) {
  const bl = breaks.length, gy = jy + 621;
  let leapJ = -14, jp = breaks[0], jm, jump, leap, leapG, march, n, i;
  if (jy < jp || jy >= breaks[bl - 1]) throw new Error('Invalid Jalaali year ' + jy);
  for (i = 1; i < bl; i += 1) {
    jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}

export function j2d(jy, jm, jd) {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

export function d2j(jdn) {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  let jd, jm, k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185) {
      jm = 1 + div(k, 31);
      jd = mod(k, 31) + 1;
      return { jy, jm, jd };
    } else {
      k -= 186;
    }
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  jm = 7 + div(k, 30);
  jd = mod(k, 30) + 1;
  return { jy, jm, jd };
}

export function g2d(gy, gm, gd) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4)
    + div(153 * mod(gm + 9, 12) + 2, 5)
    + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + JGREG;
  return d;
}

export function d2g(jdn) {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

export function isJLeap(jy) { return jalCal(jy).leap === 0; }
export function jMonthLength(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJLeap(jy) ? 30 : 29;
}

export const J_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
export const G_MONTHS = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'];
export const WEEK_DAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
export const WEEK_DAYS_SHORT = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

/** امروز به شمسی */
export function todayJ() { return toJalali(new Date()); }

/** محدوده سال میلادی پشتیبانی‌شده (معادل ۱۰۰۰ تا ۳۱۰۰ شمسی، با حاشیه امن) */
const GY_MIN = 1000, GY_MAX = 3000;

export function toJalali(date) {
  if (!date) return null;
  const d = (date instanceof Date) ? date : new Date(date);
  if (isNaN(d.getTime())) return null;
  const gy = d.getFullYear();
  if (gy < GY_MIN || gy > GY_MAX) return null;   // جلوگیری از سال‌های خارج از دامنه جلالی
  try {
    return d2j(g2d(gy, d.getMonth() + 1, d.getDate()));
  } catch { return null; }
}

export function toGregorian(jy, jm, jd) {
  const g = d2g(j2d(jy, jm, jd));
  return new Date(g.gy, g.gm - 1, g.gd);
}

export function pad(n, w = 2) { return String(n).padStart(w, '0'); }

/** خروجی: 1404/07/16 */
export function jFormat(date, withTime = false) {
  const j = toJalali(date);
  if (!j) return '—';
  let s = `${j.jy}/${pad(j.jm)}/${pad(j.jd)}`;
  if (withTime && (date instanceof Date)) s += ` ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return s;
}

/** خروجی: ۱۶ مهر ۱۴۰۴ */
export function jFormatLong(date) {
  const j = toJalali(date);
  if (!j) return '—';
  return `${j.jd} ${J_MONTHS[j.jm - 1]} ${j.jy}`;
}

/** نام روز هفته شمسی */
export function jWeekDay(date) {
  const d = (date instanceof Date) ? date : new Date(date);
  // getDay: 0=Sunday → شنبه = 6
  return WEEK_DAYS[(d.getDay() + 1) % 7];
}

export function jNow(withTime = true) {
  const d = new Date();
  const j = toJalali(d);
  return `${j.jy}/${pad(j.jm)}/${pad(j.jd)}` + (withTime ? ` ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` : '');
}

/**
 * '1404-07-16' یا '1404/07/16' → آبجکت شمسی
 * خروجی برای رشته‌های نامعتبر/خارج از دامنه همیشه null است (هرگز throw نمی‌کند).
 */
export function parseJalali(str) {
  if (!str) return null;
  if (typeof str === 'object' && str.jy) return isValidJDate(str.jy, str.jm, str.jd) ? str : null;
  const t = String(str).trim();
  const m = t.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (m) {
    const jy = +m[1], jm = +m[2], jd = +m[3];
    return isValidJDate(jy, jm, jd) ? { jy, jm, jd } : null;
  }
  // fallback میلادی: فقط ایزو یا قالب‌های امن
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const gy = +iso[1];
    if (gy < GY_MIN || gy > GY_MAX) return null;
    const d = new Date(t);
    return isNaN(d.getTime()) ? null : toJalali(d);
  }
  return null;
}

/** اعتبارسنجی اجزای تاریخ شمسی */
export function isValidJDate(jy, jm, jd) {
  jy = +jy; jm = +jm; jd = +jd;
  if (!Number.isFinite(jy) || !Number.isFinite(jm) || !Number.isFinite(jd)) return false;
  if (jy < 1000 || jy > 3100) return false;
  if (jm < 1 || jm > 12) return false;
  if (jd < 1) return false;
  try { return jd <= jMonthLength(jy, jm); } catch { return false; }
}

/**
 * مقایسه‌ی دو تاریخ شمسی به‌صورت رشته (مانند '1403/05/12').
 * رفع نقد ۰۱-۵-۴: این تابع به‌عنوان منبع واحد cmpJalali به utils/jalaali.js
 * منتقل شد تا دو نسخه‌ی تکراری در domain/documents.js:365 (cmpDate) و
 * domain/finance.js:107 (cmp) حذف شوند.
 *
 * @param {string} a تاریخ شمسی
 * @param {string} b تاریخ شمسی
 * @returns {number} منفی اگر a<b، صفر اگر مساوی، مثبت اگر a>b.
 *                   اگر یکی نامعتبر باشد، 0 بازمی‌گردد (سازگار با رفتار قبلی).
 */
export function cmpJalali(a, b) {
  const da = parseJalali(a), db = parseJalali(b);
  if (!da || !db) return 0;
  return (da.jy - db.jy) || (da.jm - db.jm) || (da.jd - db.jd);
}

/** آبجکت شمسی → Date محلی (برای مقایسه و مرتب‌سازی) */
export function jalaliToDate(str) {
  const j = parseJalali(str);
  if (!j) return null;
  return toGregorian(j.jy, j.jm, j.jd);
}

/** تاریخ ذخیره‌شده را به کلید مرتب‌سازی YYYY-MM-DD میلادی تبدیل می‌کند */
export function dateKey(str) {
  const d = jalaliToDate(str);
  if (!d) return '0000-00-00';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function daysBetween(a, b) {
  const d1 = jalaliToDate(a), d2 = jalaliToDate(b);
  if (!d1 || !d2) return 0;
  return Math.round((d2 - d1) / 86400000);
}

export function addDays(str, n) {
  const d = jalaliToDate(str);
  if (!d) return str;
  d.setDate(d.getDate() + n);
  return jFormat(d);
}

/**
 * افزودن ماه شمسی به یک تاریخ (با مهار روز در انتهای ماه).
 * نمونه: ۱۴۰۴/۱۱/۳۰ + ۱ ماه → ۱۴۰۴/۱۲/۲۹ (اسفند ۲۹ روز دارد)
 * @param {string} str تاریخ شمسی
 * @param {number} n تعداد ماه (می‌تواند منفی باشد)
 * @returns {string}
 */
export function addMonths(str, n) {
  const j = parseJalali(str);
  if (!j) return str;
  const total = j.jy * 12 + (j.jm - 1) + Math.trunc(toNumberLike(n));
  let jy = Math.floor(total / 12);
  let jm = (total % 12) + 1;
  if (jm <= 0) { jm += 12; jy -= 1; }
  const len = jMonthLength(jy, jm);
  const jd = Math.min(j.jd, len);
  return `${jy}/${pad(jm)}/${pad(jd)}`;
}

/** افزودن سال شمسی (۲۹ اسفند در سال کبیسه به ۲۹ یا ۳۰ مهار می‌شود) */
export function addYears(str, n) { return addMonths(str, Math.trunc(toNumberLike(n)) * 12); }

function toNumberLike(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }

export function jalaliStr(j) { return `${j.jy}/${pad(j.jm)}/${pad(j.jd)}`; }

/** شروع/پایان ماه شمسی جاری */
export function monthRange(ref) {
  const j = toJalali(ref || new Date());
  return { from: `${j.jy}/${pad(j.jm)}/01`, to: `${j.jy}/${pad(j.jm)}/${pad(jMonthLength(j.jy, j.jm))}`, jy: j.jy, jm: j.jm };
}

export function yearRange(ref) {
  const j = toJalali(ref || new Date());
  return { from: `${j.jy}/01/01`, to: `${j.jy}/12/${pad(jMonthLength(j.jy, 12))}`, jy: j.jy };
}

/** تولید بازه روزانه بین دو تاریخ شمسی */
export function eachDay(from, to) {
  const out = [];
  let d = jalaliToDate(from);
  const end = jalaliToDate(to);
  if (!d || !end) return out;
  let guard = 0;
  while (d <= end && guard++ < 4000) {
    out.push(jFormat(d));
    d = new Date(d.getTime() + 86400000);
  }
  return out;
}

/** ۱۲ ماه اخیر به کلید '1404/07' */
export function lastMonths(n = 12, ref) {
  const j = toJalali(ref || new Date());
  const out = [];
  let jy = j.jy, jm = j.jm;
  for (let i = 0; i < n; i++) {
    out.unshift(`${jy}/${pad(jm)}`);
    jm--; if (jm === 0) { jm = 12; jy--; }
  }
  return out;
}

export function monthKey(str) {
  const j = parseJalali(str);
  return j ? `${j.jy}/${pad(j.jm)}` : '';
}

export function jMonthLabel(key) {
  const [y, m] = String(key).split('/');
  return `${J_MONTHS[(+m) - 1]} ${y}`;
}

/** ساخت ردیف‌های تقویم یک ماه شمسی (شنبه اول هفته) */
export function calendarGrid(jy, jm) {
  const first = toGregorian(jy, jm, 1);
  const offset = (first.getDay() + 1) % 7; // تعداد روزهای خالی قبل از اول ماه
  const len = jMonthLength(jy, jm);
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= len; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
