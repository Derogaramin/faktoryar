/**
 * فاکتوریار — ابزار اعداد، قالب‌بندی پول و ارقام فارسی
 */

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toFa(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[0-9]/g, d => FA_DIGITS[+d]).replace(/[٠-٩]/g, d => FA_DIGITS[d.charCodeAt(0) - 0x0660]);
}

export function toEn(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/،/g, ',').replace(/٫/g, '.').replace(/−/g, '-');
}

export function toNumber(v, def = 0) {
  if (typeof v === 'number') return isFinite(v) ? v : def;
  if (v === null || v === undefined || v === '') return def;
  const s = toEn(String(v)).replace(/[, ]|\u066C|\u200C/g, '').replace(/[^\d.\-]/g, '');
  const n = parseFloat(s);
  return isFinite(n) ? n : def;
}

export function round(n, digits = 0) {
  const p = Math.pow(10, digits);
  return Math.round((toNumber(n) + Number.EPSILON) * p) / p;
}

/** گرد کردن به نزدیک‌ترین واحد (مثلاً ۱۰ تومان) */
export function roundTo(n, unit = 1) {
  if (!unit || unit <= 1) return round(n);
  return Math.round(toNumber(n) / unit) * unit;
}

export function sum(arr, fn) {
  return arr.reduce((a, b) => a + (fn ? toNumber(fn(b)) : toNumber(b)), 0);
}

/** جداکننده هزارگان */
export function groupDigits(n, digits = 0) {
  const v = toNumber(n);
  const fixed = Math.abs(v).toFixed(digits);
  const [int, dec] = fixed.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (v < 0 ? '-' : '') + grouped + (dec ? '.' + dec : '');
}

let _settings = { faDigits: true, currency: 'تومان', decimals: 0 };
export function setNumberSettings(s) { _settings = Object.assign(_settings, s || {}); }
export function getNumberSettings() { return _settings; }

/** قالب پول: ۱,۲۵۰,۰۰۰ تومان */
export function money(v, opts = {}) {
  const s = _settings;
  const digits = opts.decimals !== undefined ? opts.decimals : s.decimals;
  let out = groupDigits(v, digits);
  if (s.faDigits) out = toFa(out);
  return out + (opts.noSymbol ? '' : ' ' + (opts.currency || s.currency));
}

/** فقط عدد بدون نماد */
export function num(v, digits) {
  const s = _settings;
  const d = digits !== undefined ? digits : (Math.abs(toNumber(v)) % 1 === 0 ? 0 : 2);
  let out = groupDigits(v, d);
  return s.faDigits ? toFa(out) : out;
}

export function qty(v) {
  const n = toNumber(v);
  const d = Math.abs(n % 1) === 0 ? 0 : 2;
  const out = groupDigits(n, d);
  return _settings.faDigits ? toFa(out) : out;
}

export function percent(v, digits = 1) {
  const out = groupDigits(toNumber(v), digits) + '٪';
  return _settings.faDigits ? toFa(out.replace('٪', '%')) : out.replace('٪', '%');
}

export function signed(v, digits = 0) {
  const n = toNumber(v);
  const s = money(Math.abs(n), { decimals: digits });
  return (n < 0 ? '(' + s + ')' : s);
}

/** تبدیل عدد به حروف فارسی (تا میلیارد) */
const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه', 'ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = ['', 'یکصد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
const SCALES = ['', ' هزار', ' میلیون', ' میلیارد', ' بیلیون'];

function threeDigits(n) {
  const parts = [];
  const h = Math.floor(n / 100), rem = n % 100;
  if (h) parts.push(HUNDREDS[h]);
  if (rem >= 20) { parts.push(TENS[Math.floor(rem / 10)]); if (rem % 10) parts.push(ONES[rem % 10]); }
  else if (rem) parts.push(ONES[rem]);
  return parts.join(' و ');
}

export function numberToWords(v, currencyName) {
  let n = Math.abs(Math.round(toNumber(v)));
  if (n === 0) return (currencyName ? 'صفر ' + currencyName : 'صفر');
  const groups = [];
  while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000); }
  const parts = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    if (!groups[i]) continue;
    parts.push(threeDigits(groups[i]) + SCALES[i]);
  }
  const txt = parts.join(' و ');
  return currencyName ? txt + ' ' + currencyName : txt;
}

/** تبدیل «۱۲۵۰۰۰۰» تومان به ریال و بالعکس */
export function tomanToRial(v) { return round(toNumber(v) * 10); }
export function rialToToman(v) { return round(toNumber(v) / 10); }

/**
 * تقسیم مبلغ روی n سهم متناسب با وزن‌ها؛
 * اختلاف گردکردن روی بزرگ‌ترین سهم تسویه می‌شود تا جمع دقیقاً برابر مبلغ باشد.
 */
export function allocate(amount, weights) {
  const ws = (weights || []).map(w => Math.max(0, toNumber(w)));
  const total = ws.reduce((a, b) => a + b, 0);
  const amt = round(toNumber(amount));
  if (!ws.length || !total || !amt) return ws.map(() => 0);
  const out = ws.map(w => round(amt * w / total));
  const diff = amt - out.reduce((a, b) => a + b, 0);
  if (diff !== 0) {
    let idx = 0;
    for (let i = 1; i < out.length; i++) if (out[i] > out[idx]) idx = i;
    out[idx] += diff;
  }
  return out;
}

/** میانگین موزون */
export function weightedAvg(pairs) {
  const totQty = sum(pairs, p => p.qty);
  if (!totQty) return 0;
  return sum(pairs, p => p.qty * p.cost) / totQty;
}

export function clamp(n, min, max) { return Math.min(Math.max(n, min), max); }

export function safeDiv(a, b, def = 0) { const d = toNumber(b); return d ? toNumber(a) / d : def; }
