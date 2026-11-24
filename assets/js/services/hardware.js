/**
 * فاکتوریار — سرویس سخت‌افزار (بارکدخوان، ترازوی دیجیتال، پرینتر فروشگاهی، کارتخوان)
 * ------------------------------------------------------------------
 * طراحی:
 *  ۱) همه «پارسر»ها و «سازنده‌های بایت» توابع خالص‌اند → بدون DOM قابل آزمون در Node.
 *  ۲) اتصال واقعی با Web Serial / Web HID / Web USB و در نبود آن‌ها،
 *     «حالت دستی» (ورود دستی وزن/بارکد/اطلاعات کارتخوان) که همیشه کار می‌کند.
 *  ۳) هیچ‌وقت داده‌ای بدون تأیید کاربر به فاکتور وارد نمی‌شود.
 *
 * پشتیبانی:
 *  - بارکدخوان: کیبورد-وج (Keyboard Wedge)، HID، سریال
 *  - ترازو: CAS / A&D / پارسه‌سنگ / پروتکل عمومی متنی و BCD پیوسته
 *  - پرینتر: ESC/POS (متن، راست‌چین، بارکد، QR، کشوی پول، برش) + حالت Raster
 *    برای چاپ فارسی صحیح (چون بیشتر پرینترهای فروشگاهی shaping عربی ندارند)
 *  - کارتخوان: ثبت دستی/سریال اطلاعات تراکنش (شبا، کد پیگیری، RRN، ترمینال)
 *  - برچسب‌زن: ZPL برای چاپ برچسب تنوع‌ها با بارکد
 */
import { toNumber, round } from '../utils/numbers.js';
import { toFa } from '../utils/numbers.js';

/* ================================================================== */
/*                        ۱) بارکدخوان                                 */
/* ================================================================== */

/**
 * بافر «کیبورد-وج»: بارکدخوان‌های USB مثل کیبورد تایپ می‌کنند.
 * تشخیص: سرعت تایپ بسیار بالا + پایان با Enter (یا هر کاراکتر خاتمه‌دهنده).
 */
export function createBarcodeBuffer(opts = {}) {
  const {
    maxIntervalMs = 60,      // حداکثر فاصله بین دو کلید (بارکدخوان سریع‌تر از انسان است)
    minLength = 4,           // کوتاه‌ترین بارکد قابل قبول
    maxLength = 64,
    terminator = 'Enter',    // نام کلید خاتمه‌دهنده
    prefix = '',             // پیشوندی که باید حذف شود
    suffix = '',
    keepCase = true,
  } = opts;

  let chars = [];
  let lastAt = 0;
  let fastStreak = 0;

  function reset() { chars = []; lastAt = 0; fastStreak = 0; }

  /**
   * پردازش یک رویداد کیبورد
   * @param {{key:string}} e
   * @returns {string|null} بارکد کامل یا null
   */
  function feed(e) {
    const key = e && e.key;
    if (!key) return null;
    const now = Date.now();
    const dt = lastAt ? now - lastAt : 0;
    lastAt = now;

    // فاصله زیاد = تایپ انسانی → بافر خالی شود تا متن عادی کاربر قاطی نشود
    if (dt > maxIntervalMs && chars.length) reset();
    if (dt <= maxIntervalMs) fastStreak++; else fastStreak = 0;

    if (key === terminator || key === '\n' || key === '\r') {
      const raw = chars.join('');
      reset();
      return finalize(raw);
    }
    if (key.length !== 1) return null;   // کلیدهای کنترلی (Shift، Tab، …)
    if (chars.length >= maxLength) { reset(); return null; }
    chars.push(key);
    return null;
  }

  function finalize(raw) {
    let code = String(raw || '');
    if (prefix && code.startsWith(prefix)) code = code.slice(prefix.length);
    if (suffix && code.endsWith(suffix)) code = code.slice(0, -suffix.length);
    code = code.trim();
    if (!keepCase) code = code.toUpperCase();
    if (code.length < minLength || code.length > maxLength) return null;
    // بارکد معتبر معمولاً فقط رقم/حرف/خط تیره است
    if (!/^[A-Za-z0-9._\-\/]+$/.test(code)) return null;
    return code;
  }

  return { feed, reset, finalize, get buffer() { return chars.join(''); }, get fastStreak() { return fastStreak; } };
}

/**
 * نرمال‌سازی کد اسکن‌شده (حذف فاصله/نیم‌فاصله، یکدست‌سازی ارقام فارسی)
 */
export function normalizeScanCode(code) {
  let s = String(code || '').trim();
  s = s.replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
       .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  s = s.replace(/[\u200c\u200f\u200e\s]/g, '');
  return s;
}

/**
 * جست‌وجوی کالا/تنوع با کد اسکن‌شده
 * @returns {{product:Object, variant:Object|null, match:'variant'|'product'|'sku'|null}}
 */
export function resolveScan(products, code) {
  const c = normalizeScanCode(code);
  if (!c) return { product: null, variant: null, match: null };
  const lc = c.toLowerCase();
  for (const p of (products || [])) {
    for (const v of (Array.isArray(p.variants) ? p.variants : [])) {
      if (v.active === false) continue;
      if (normalizeScanCode(v.barcode) === c) return { product: p, variant: v, match: 'variant' };
      if (String(v.sku || '').trim().toLowerCase() === lc) return { product: p, variant: v, match: 'sku' };
    }
    if (normalizeScanCode(p.barcode) === c) return { product: p, variant: null, match: 'product' };
    if (String(p.code || '').trim().toLowerCase() === lc) return { product: p, variant: null, match: 'sku' };
  }
  return { product: null, variant: null, match: null };
}

/** ساخت رقم کنترل EAN-13 (برای تولید/اعتبارسنجی بارکد) */
export function ean13CheckDigit(first12) {
  const s = String(first12).replace(/\D/g, '').slice(0, 12);
  if (s.length !== 12) return '';
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

/** اعتبارسنجی EAN-13 */
export function isValidEan13(code) {
  const s = String(code || '').replace(/\D/g, '');
  if (s.length !== 13) return false;
  return ean13CheckDigit(s.slice(0, 12)) === s[12];
}

/* ================================================================== */
/*                     ۲) ترازوی دیجیتال                              */
/* ================================================================== */

/** پروتکل‌های پشتیبانی‌شده ترازو */
export const SCALE_PROTOCOLS = {
  auto: { label: 'تشخیص خودکار', hint: 'قالب رایج متنی (ST,GS,…)' },
  cas: { label: 'CAS (کره)', hint: 'قالب پیوسته CAS — سریال ۹۶۰۰' },
  ad: { label: 'A&D', hint: 'قالب A&D / AND' },
  pars: { label: 'پارسه‌سنگ / محک', hint: 'قالب متنی ساده «وزن واحد»' },
  text: { label: 'متنی عمومی', hint: 'هر خط شامل یک عدد و واحد' },
  bcd: { label: 'BCD پیوسته (باینری)', hint: 'فریم ۶ بایتی BCD' },
};

const UNIT_MAP = {
  kg: 'kg', 'کگ': 'kg', 'كيلوگرم': 'kg', 'کیلوگرم': 'kg', 'kilo': 'kg',
  g: 'g', 'گرم': 'g', gr: 'g', gram: 'g',
  lb: 'lb', lbs: 'lb', پوند: 'lb',
  oz: 'oz', اونس: 'oz',
  tn: 't', t: 't', تن: 't', ton: 't',
};

/** یکدست‌سازی واحد وزن */
export function normalizeWeightUnit(u) {
  const s = String(u || '').trim().toLowerCase().replace(/\s+/g, '');
  return UNIT_MAP[s] || UNIT_MAP[String(u || '').trim()] || (s ? s : 'kg');
}

/** تبدیل وزن به کیلوگرم */
export function toKilogram(value, unit = 'kg') {
  const v = toNumber(value);
  switch (normalizeWeightUnit(unit)) {
    case 'g': return round(v / 1000, 4);
    case 'lb': return round(v * 0.45359237, 4);
    case 'oz': return round(v * 0.028349523, 4);
    case 't': return round(v * 1000, 4);
    default: return round(v, 4);
  }
}

/**
 * پارس یک قاب/خط وزن از ترازو
 * نمونه‌های پشتیبانی‌شده:
 *   "ST,GS,+  12.345kg"   (A&D / CAS حالت پیوسته)
 *   "ST,NT,+   1.234 kg"
 *   "WN+0012.34kg"
 *   "12.345 kg"
 *   "+12.345"
 * @returns {{weight:number, unit:string, kg:number, stable:boolean, net:boolean, zero:boolean, negative:boolean, raw:string}|null}
 */
export function parseWeightFrame(input) {
  if (input === null || input === undefined) return null;
  const raw = typeof input === 'string' ? input : bytesToText(input);
  const line = String(raw).replace(/[\r\n\0]+/g, ' ').trim();
  if (!line) return null;

  // --- قالب ساخت‌یافته: ST/US , GS/NT , علامت , عدد , واحد ---
  const m = line.match(/^(ST|US|WN|ST\s)?\s*,?\s*(GS|NT)?\s*,?\s*([-+])?\s*(\d+(?:\.\d+)?)\s*(kg|g|lb|lbs|oz|t|tn|کگ|گرم|پوند|تن)?/i);
  if (m && (m[1] || m[2] || m[5] || /[-+]/.test(line))) {
    const stable = !/^US/i.test(m[1] || '') && !/US/i.test(line.slice(0, 3));
    const net = /^NT/i.test(m[2] || '') || /NT/i.test(line.slice(0, 8));
    const negative = (m[3] === '-') || /\bGS,-/.test(line);
    const value = toNumber(m[4]);
    const unit = normalizeWeightUnit(m[5] || 'kg');
    return buildWeight(negative ? -value : value, unit, { stable, net, zero: value === 0, raw: line });
  }

  // --- قالب آزاد: نخستین عدد + واحد ---
  const m2 = line.match(/([-+]?\d+(?:\.\d+)?)\s*(kg|g|lb|lbs|oz|t|tn|کگ|گرم|پوند|تن)?/i);
  if (m2) {
    const value = toNumber(m2[1]);
    const unit = normalizeWeightUnit(m2[2] || 'kg');
    const stable = !/US|UNST|ن|ناپایدار/i.test(line.replace('ناپایدار', 'UNST'));
    return buildWeight(value, unit, { stable, net: /NT|خالص/i.test(line), zero: value === 0, raw: line });
  }
  return null;
}

function buildWeight(value, unit, extra = {}) {
  const v = round(toNumber(value), 4);
  return {
    weight: v,
    unit,
    kg: toKilogram(v, unit),
    stable: extra.stable !== false,
    net: !!extra.net,
    zero: extra.zero !== undefined ? extra.zero : Math.abs(v) < 1e-9,
    negative: v < 0,
    raw: extra.raw || '',
  };
}

/**
 * پارس فریم BCD پیوسته (برخی ترازوهای صنعتی)
 * قالب رایج ۶ بایتی: [وضعیت][۴ بایت BCD وزن][واحد/علامت]
 */
/**
 * پارس فریم BCD پیوسته (برخی ترازوهای صنعتی)
 * چیدمان قطعی ۶ بایتی:
 *   [0] وضعیت: بیت 0-2 = تعداد ارقام اعشار، بیت 4 = منفی، بیت 5 = ناپایدار، بیت 6 = خالص
 *   [1..4] وزن به‌صورت BCD (۸ رقم)
 *   [5] واحد/جمع‌کننده بررسی
 * اگر چیدمان قطعی جواب ندهد، پویش لغزان به‌عنوان راه‌حل پشتیبان انجام می‌شود.
 */
export function parseBcdFrame(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (b.length < 5) return null;
  const status = b[0];
  const dp = status & 0x07;                     // تعداد ارقام اعشار
  const negative = !!(status & 0x10);
  const stable = !(status & 0x20);
  const net = !!(status & 0x40);

  const decode = (start, count) => {
    if (start + count > b.length) return null;
    let digits = '';
    for (let i = 0; i < count; i++) {
      const hi = (b[start + i] >> 4) & 0x0f, lo = b[start + i] & 0x0f;
      if (hi > 9 || lo > 9) return null;          // BCD نامعتبر
      digits += String(hi) + String(lo);
    }
    const intLen = Math.max(0, digits.length - dp);
    return toNumber(digits.slice(0, intLen) + '.' + digits.slice(intLen));
  };

  // ۱) چیدمان قطعی: وضعیت + ۴ بایت وزن
  let value = decode(1, 4);
  // ۲) پشتیبان: پویش لغزان برای نخستین پنجره ۴ بایتی معتبر
  if (value === null) {
    for (let start = 0; start + 3 < b.length && value === null; start++) value = decode(start, 4);
  }
  if (value === null) return null;
  return buildWeight(negative ? -value : value, 'kg', {
    stable, net, raw: 'BCD:' + [...b].map(x => x.toString(16).padStart(2, '0')).join(' '),
  });
}

/** تبدیل بایت‌ها به متن (Latin-1/ASCII) */
export function bytesToText(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return s;
}

/** تبدیل متن به بایت */
export function textToBytes(str) {
  const s = String(str || '');
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/**
 * تجزیه یک جریان سریال به قاب‌های وزن
 * (تازه‌ترین وزن معتبر را برمی‌گرداند)
 */
export function parseScaleStream(chunk, protocol = 'auto') {
  const text = typeof chunk === 'string' ? chunk : bytesToText(chunk);
  if (protocol === 'bcd') return parseBcdFrame(chunk);
  const lines = text.split(/[\r\n]+/).map(s => s.trim()).filter(Boolean);
  let last = null;
  for (const l of lines) {
    const w = parseWeightFrame(l);
    if (w) last = w;
  }
  return last;
}

/** پیکربندی پیش‌فرض پورت سریال ترازو */
export const SCALE_SERIAL_PRESETS = {
  cas: { baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none' },
  ad: { baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none' },
  pars: { baudRate: 4800, dataBits: 8, stopBits: 1, parity: 'none' },
  custom: { baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none' },
};

/** وزن خالص = وزن ناخالص − ظرف (tare) */
export function netWeight(gross, tare) { return round(toNumber(gross) - toNumber(tare), 4); }

/**
 * محاسبه مبلغ از وزن و فی
 * @param {number} kg وزن بر حسب کیلوگرم
 * @param {number} pricePerKg فی بر حسب کیلوگرم
 * @param {number} roundTo گردکردن مبلغ
 */
export function weightPrice(kg, pricePerKg, roundToUnit = 1) {
  const raw = toNumber(kg) * toNumber(pricePerKg);
  return roundToUnit > 0 ? Math.round(raw / roundToUnit) * roundToUnit : round(raw);
}

/* ================================================================== */
/*                     ۳) پرینتر ESC/POS                                */
/* ================================================================== */

export const ESC = 0x1b, GS = 0x1d;

/** الحاق چند آرایه بایت */
export function concatBytes(...arrs) {
  const list = arrs.filter(a => a && a.length);
  const total = list.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const a of list) { out.set(a, o); o += a.length; }
  return out;
}

function bytes(...vals) { return new Uint8Array(vals); }

/** راه‌اندازی پرینتر (ESC @) */
export function escInit() { return bytes(ESC, 0x40); }

/** تراز: 0=چپ 1=وسط 2=راست */
export function escAlign(a = 'right') {
  const n = a === 'center' ? 1 : a === 'left' ? 0 : 2;
  return bytes(ESC, 0x61, n);
}

/** ضخیم (بولد) */
export function escBold(on = true) { return bytes(ESC, 0x45, on ? 1 : 0); }

/** زیرخط */
export function escUnderline(mode = 0) { return bytes(ESC, 0x2d, mode & 0x03); }

/** اندازه فونت: (width,height) از ۱ تا ۸ → GS ! n */
export function escSize(w = 1, hh = 1) {
  const n = ((Math.min(8, Math.max(1, w)) - 1) << 4) | (Math.min(8, Math.max(1, hh)) - 1);
  return bytes(GS, 0x21, n);
}

/** فونت کوچک (Font B) */
export function escFontB(on = true) { return bytes(ESC, 0x4d, on ? 1 : 0); }

/** سطح کدصفحه برای فارسی/عربی (بیشتر پرینترها PC1098 یا PC1256) */
export function escCodePage(n) { return bytes(ESC, 0x74, n & 0xff); }

/** پیشروی کاغذ n خط */
export function escFeed(n = 1) { return bytes(ESC, 0x64, Math.max(0, n | 0)); }

/** برش کاغذ: 'full' | 'partial' */
export function escCut(mode = 'partial') {
  return mode === 'full' ? bytes(GS, 0x56, 0x00) : bytes(GS, 0x56, 0x42, 0x00);
}

/** بازکردن کشوی پول (پین ۲ یا ۵) */
export function escOpenDrawer(pin = 2) {
  const m = pin === 5 ? 1 : 0;
  return bytes(ESC, 0x70, m, 25, 250);
}

/** بوق */
export function escBeep(times = 2, ms = 100) {
  const t = Math.max(1, Math.min(9, times)), d = Math.max(1, Math.min(9, Math.round(ms / 100)));
  return bytes(ESC, 0x42, t, d);
}

/**
 * متن ساده + LF
 * نکته: پرینترهای ESC/POS عموماً shaping عربی/فارسی ندارند؛
 * برای چاپ درست فارسی از escRaster() استفاده کنید.
 * @param {string} text
 * @param {Object} opts {faDigits:boolean, codePage:number, encoding:'latin1'|'utf8'}
 */
export function escText(text, opts = {}) {
  const s = String(text ?? '');
  const withDigits = opts.faDigits ? toFa(s) : s;
  if (opts.encoding === 'utf8') {
    const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
    const body = enc ? enc.encode(withDigits) : textToBytes(withDigits);
    return concatBytes(body, bytes(0x0a));
  }
  return concatBytes(textToBytes(withDigits), bytes(0x0a));
}

/** خط جداکننده */
export function escHr(ch = '-', width = 32) { return escText(String(ch).repeat(width)); }

/**
 * ردیف «عنوان ……… مبلغ» با پدینگ نقطه/فاصله (برای رسید ۵۸/۸۰ میلی‌متری)
 * @param {number} width تعداد کاراکتر عرض کاغذ (۳۲ برای ۸۰mm فونت A، ۴۲ برای فونت B، ۲۴ برای ۵۸mm)
 */
export function escKeyValue(label, value, { width = 32, pad = '.', alignValueLeft = true } = {}) {
  const l = String(label ?? ''), v = String(value ?? '');
  // دو فاصله جداکننده (پیش و پس از پدینگ) هم بخشی از عرض‌اند
  const w = Math.max(4, toNumber(width, 32));
  const free = Math.max(1, w - visibleLen(l) - visibleLen(v) - 2);
  const dots = pad === ' ' ? ' '.repeat(free) : (pad.repeat(Math.max(1, free)));
  return alignValueLeft ? `${l} ${dots} ${v}` : `${l}${' '.repeat(free)}${v}`;
}

/** طول قابل مشاهده (ارقام فارسی یک کاراکترند) */
export function visibleLen(s) { return [...String(s ?? '')].length; }

/**
 * بارکد (GS k)
 * @param {string} data
 * @param {Object} opts {type:'EAN13'|'CODE128'|'CODE39'|'EAN8'|'UPCA', height, width, text:boolean}
 */
export function escBarcode(data, opts = {}) {
  const types = { UPC_A: 0, EAN13: 2, EAN8: 3, CODE39: 4, CODE128: 8 };
  const key = String(opts.type || 'CODE128').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const t = key === 'EAN13' ? 2 : key === 'EAN8' ? 3 : key === 'CODE39' ? 4 : key === 'UPCA' ? 0 : 8;
  const height = Math.max(1, Math.min(255, toNumber(opts.height, 60)));
  const width = Math.max(2, Math.min(6, toNumber(opts.width, 3)));
  const hri = opts.text === false ? 0 : 2;                 // چاپ رقم زیر بارکد
  const d = textToBytes(String(data));
  if (t === 8) {
    // CODE128 با انتخاب خودکار مجموعه (GS k m=73 n len data)
    return concatBytes(bytes(GS, 0x48, hri), bytes(GS, 0x68, height), bytes(GS, 0x77, width),
      bytes(GS, 0x6b, 73, d.length), d);
  }
  return concatBytes(bytes(GS, 0x48, hri), bytes(GS, 0x68, height), bytes(GS, 0x77, width),
    bytes(GS, 0x6b, t), d, bytes(0x00));
}

/**
 * کد QR (GS ( k)
 */
export function escQR(text, { size = 6, correction = 'M' } = {}) {
  const d = textToBytes(String(text));
  const len = d.length + 3;
  const ec = { L: 48, M: 49, Q: 50, H: 51 }[String(correction).toUpperCase()] || 49;
  const s = Math.max(1, Math.min(16, toNumber(size, 6)));
  return concatBytes(
    bytes(GS, 0x28, 0x6b, 4, 0, 49, 65, 50, 0),          // مدل
    bytes(GS, 0x28, 0x6b, 3, 0, 49, 67, s),              // اندازه
    bytes(GS, 0x28, 0x6b, 3, 0, 49, 69, ec),             // سطح تصحیح
    bytes(GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 49, 80, 48), d,  // داده
    bytes(GS, 0x28, 0x6b, 3, 0, 49, 81, 48),             // چاپ
  );
}

/**
 * چاپ تصویر (Raster — GS v 0)؛ راه‌حل مطمئن برای متن فارسی
 * @param {Uint8Array|Array} pixels داده تک‌رنگ (هر پیکسل ۰/۱) به‌همراه width/height
 * @param {Object} opts {width, height, mode:0}
 */
export function escRaster(bits, { width, height, mode = 0 } = {}) {
  const w = toNumber(width), hh = toNumber(height);
  if (!w || !hh) return new Uint8Array(0);
  const bytesPerLine = Math.ceil(w / 8);
  const data = bits instanceof Uint8Array ? bits : new Uint8Array(bits || []);
  const expected = bytesPerLine * hh;
  const buf = new Uint8Array(expected);
  buf.set(data.subarray(0, Math.min(data.length, expected)));
  const p1 = bytesPerLine & 0xff, p2 = (bytesPerLine >> 8) & 0xff;
  const q1 = hh & 0xff, q2 = (hh >> 8) & 0xff;
  return concatBytes(bytes(GS, 0x76, 0x30, mode & 0x03, p1, p2, q1, q2), buf);
}

/**
 * تبدیل داده تصویری RGBA (مثل خروجی canvas) به بیت‌مپ تک‌رنگ ESC/POS
 * @param {Uint8Array|Array} rgba داده RGBA
 * @param {number} width
 * @param {number} height
 * @param {Object} opts {threshold:0.5, invert:false, dither:boolean}
 * @returns {{bits:Uint8Array,width:number,height:number}}
 */
export function rgbaToMonochrome(rgba, width, height, opts = {}) {
  const w = toNumber(width), hh = toNumber(height);
  const threshold = opts.threshold === undefined ? 0.5 : toNumber(opts.threshold);
  const src = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba || []);
  const bytesPerLine = Math.ceil(w / 8);
  const out = new Uint8Array(bytesPerLine * hh);
  const th = threshold * 255;
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = src[i + 3] === undefined ? 255 : src[i + 3];
      // روشنایی ادراکی
      const lum = (0.299 * (src[i] || 0) + 0.587 * (src[i + 1] || 0) + 0.114 * (src[i + 2] || 0));
      const dark = a > 128 && lum < th;      // در ESC/POS بیت ۱ = نقطه چاپ‌شده (تیره)
      const on = opts.invert ? !dark : dark;
      if (on) out[y * bytesPerLine + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { bits: out, width: w, height: hh };
}

/* ---------- ساخت رسید کامل ---------- */

/**
 * ساخت رسید فروشگاهی از یک «مشخصه» ساده و قابل آزمون
 * @param {Object} spec
 *  { header:{company,address,phone}, title, lines:[{label,value,bold,size,hr,center}],
 *    items:[{name,variant,qty,price,total}], totals:[{label,value,bold}],
 *    footer:string, barcode:string, qr:string, width:32, cut:true, drawer:false, faDigits:true }
 * @returns {Uint8Array} بایت‌های آماده ارسال به پرینتر
 */
export function buildReceipt(spec = {}) {
  const width = toNumber(spec.width, 32);
  const fa = spec.faDigits !== false;
  const parts = [escInit()];
  const push = (...b) => parts.push(...b);
  const T = (s, o = {}) => push(escText(o.faDigits === undefined ? (fa ? toFa(s) : s) : (o.faDigits ? toFa(s) : s), o));

  const head = spec.header || {};
  if (head.company) { push(escAlign('center'), escBold(true), escSize(1, 2)); T(head.company); push(escSize(1, 1), escBold(false)); }
  if (head.address) { push(escFontB(true), escAlign('center')); T(head.address); push(escFontB(false)); }
  if (head.phone) { push(escAlign('center'), escFontB(true)); T(head.phone); push(escFontB(false)); }
  if (spec.title) { push(escAlign('center'), escBold(true)); T(spec.title); push(escBold(false)); }
  push(escAlign('right'));
  T(escHrStr('=', width));

  for (const l of (spec.lines || [])) {
    if (l.hr) { T(escHrStr(l.hr === true ? '-' : l.hr, width)); continue; }
    if (l.label !== undefined && l.value !== undefined) {
      if (l.bold) push(escBold(true));
      if (l.size) push(escSize(l.size, l.size));
      if (l.center) push(escAlign('center'));
      T(escKeyValue(fa ? toFa(l.label) : l.label, fa ? toFa(l.value) : l.value, { width, pad: l.pad || '.' }));
      if (l.center) push(escAlign('right'));
      if (l.size) push(escSize(1, 1));
      if (l.bold) push(escBold(false));
      continue;
    }
    if (l.text !== undefined) {
      if (l.bold) push(escBold(true));
      if (l.center) push(escAlign('center'));
      T(l.text);
      if (l.center) push(escAlign('right'));
      if (l.bold) push(escBold(false));
    }
  }

  const items = spec.items || [];
  if (items.length) {
    T(escHrStr('-', width));
    push(escFontB(true));
    T(padRow('#', 'شرح', 'تعداد', 'مبلغ', width));
    push(escFontB(false));
    items.forEach((it, i) => {
      const name = String(it.name || '') + (it.variant ? ` (${it.variant})` : '');
      push(escFontB(true));
      T(padRow(String(i + 1), truncate(fa ? toFa(name) : name, Math.max(6, width - 22)), '', '', width));
      push(escFontB(false));
      const q = it.qty === undefined || it.qty === null ? '' : String(it.qty);
      const pr = it.price === undefined || it.price === null ? '' : String(it.price);
      const tot = it.total === undefined || it.total === null ? '' : String(it.total);
      T(padRow('', `${fa ? toFa(q) : q} × ${fa ? toFa(pr) : pr}`, '', fa ? toFa(tot) : tot, width));
    });
    T(escHrStr('-', width));
  }

  for (const t of (spec.totals || [])) {
    if (t.bold) push(escBold(true), escSize(t.size || 1, t.size || 1));
    T(escKeyValue(fa ? toFa(t.label) : t.label, fa ? toFa(t.value) : t.value, { width, pad: t.pad || '.' }));
    if (t.bold) push(escBold(false), escSize(1, 1));
  }

  if (spec.footer) { push(escAlign('center'), escFontB(true)); T(spec.footer); push(escFontB(false), escAlign('right')); }
  if (spec.barcode) { push(escAlign('center'), escBarcode(spec.barcode, { type: spec.barcodeType || 'CODE128', height: 50 })); }
  if (spec.qr) { push(escAlign('center'), escQR(spec.qr, { size: 6 })); }
  push(escFeed(spec.feed === undefined ? 3 : spec.feed));
  if (spec.drawer) push(escOpenDrawer(spec.drawerPin || 2));
  if (spec.cut !== false) push(escCut(spec.cutMode || 'partial'));
  if (spec.beep) push(escBeep(2, 120));

  return concatBytes(...parts);
}

function escHrStr(ch, width) { return String(ch).repeat(Math.max(4, toNumber(width, 32))); }
function truncate(s, n) { const t = String(s ?? ''); return visibleLen(t) > n ? [...t].slice(0, n - 1).join('') + '…' : t; }
function padRow(a, b, c, d, width) {
  const w = Math.max(8, toNumber(width, 32));
  // حذف ستون‌های خالی انتهایی
  const all = [String(a ?? ''), String(b ?? ''), String(c ?? ''), String(d ?? '')];
  while (all.length > 1 && all[all.length - 1] === '') all.pop();
  const used = all.reduce((n, p) => n + visibleLen(p), 0);
  const gaps = Math.max(1, all.length - 1);
  const gap = Math.max(1, Math.floor((w - used) / gaps));
  return all.join(' '.repeat(gap));
}

/* ================================================================== */
/*                     ۴) برچسب‌زن ZPL                                 */
/* ================================================================== */

/**
 * ساخت برچسب ZPL برای یک تنوع کالا (بارکد + نام + قیمت)
 * @param {Object} o {name, variantName, price, barcode, sku, widthDots, heightDots, colorHex}
 */
export function buildZplLabel(o = {}) {
  const w = toNumber(o.widthDots, 609);    // ~104mm @203dpi
  const hh = toNumber(o.heightDots, 302);  // ~50mm
  const name = zplEscape(o.name || '');
  const variant = zplEscape(o.variantName || '');
  const price = o.price ? zplEscape(String(o.price)) : '';
  const sku = zplEscape(o.sku || '');
  const bc = String(o.barcode || '').replace(/[^A-Za-z0-9\-]/g, '');
  return `^XA
^CW1,E:VAZIRMATN.FNT^FS
^FO20,20^A1N,34,34^FD${name}^FS
${variant ? `^FO20,60^A1N,28,28^FD${variant}^FS` : ''}
${price ? `^FO20,${variant ? 96 : 60}^A1N,30,30^FD${price}^FS` : ''}
${sku ? `^FO${w - 200},20^A0N,22,22^FD${sku}^FS` : ''}
${bc ? `^FO20,${hh - 130}^BY2,3,90^BCN,90,Y,N,N^FD${bc}^FS` : ''}
^XZ`;
}

/** فرار کاراکترهای خاص ZPL */
export function zplEscape(s) {
  return String(s ?? '').replace(/[\^~]/g, ' ').replace(/[\r\n]+/g, ' ').slice(0, 120);
}

/* ================================================================== */
/*                     ۵) کارتخوان (POS)                               */
/* ================================================================== */

/** وضعیت‌های تراکنش کارتخوان */
export const POS_TX_STATUS = {
  success: 'موفق', failed: 'ناموفق', pending: 'در انتظار', cancelled: 'لغوشده', timeout: 'اتمام زمان',
};

/**
 * نرمال‌سازی/اعتبارسنجی اطلاعات یک تراکنش کارتخوان
 * (بیشتر دستگاه‌های کارتخوان ایران API داده نمی‌دهند → ثبت دستی یا خواندن از رسید)
 */
export function normalizePosTx(tx = {}) {
  const amount = round(toNumber(tx.amount));
  const card = String(tx.cardNumber || '').replace(/[^\d*]/g, '');
  const digits = card.replace(/\D/g, '');
  return {
    amount,
    status: POS_TX_STATUS[tx.status] ? tx.status : (amount > 0 ? 'success' : 'failed'),
    terminalId: String(tx.terminalId || '').replace(/\s+/g, '').slice(0, 16),
    merchantId: String(tx.merchantId || '').replace(/\s+/g, '').slice(0, 20),
    authCode: String(tx.authCode || '').replace(/\s+/g, '').slice(0, 12),
    rrn: String(tx.rrn || '').replace(/\D/g, '').slice(0, 12),
    cardNumber: maskCard(card),
    cardLast4: cardLast4(card),
    // اگر بانک داده نشد، از شش رقم اول کارت (BIN) استنتاج می‌شود
    bank: (String(tx.bank || '').trim() || bankFromBin(digits)).slice(0, 32),
    traceNumber: String(tx.traceNumber || '').replace(/\D/g, '').slice(0, 6),
    txTime: tx.txTime || new Date().toISOString(),
    note: String(tx.note || '').slice(0, 200),
  };
}

/** پوشاندن شماره کارت: 6037 99** **** 1234 */
export function maskCard(card) {
  const digits = String(card || '').replace(/\D/g, '');
  if (digits.length < 8) return '';
  const head = digits.slice(0, 4), tail = digits.slice(-4);
  return `${head} **** **** ${tail}`;
}

/** چهار رقم آخر کارت */
export function cardLast4(card) {
  const digits = String(card || '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : '';
}

/** شناسایی بانک از شش رقم اول (BIN) — فهرست نمونه */
const BIN_TABLE = {
  '603799': 'ملی', '589210': 'سپه', '627648': 'توسعه صادرات', '610433': 'ملت',
  '627353': 'تجارت', '603770': 'کشاورزی', '589467': 'رفاه', '621986': 'سامان',
  '585983': 'اقتصاد نوین', '639607': 'سینا', '502229': 'پاسارگاد', '627412': 'انصار',
  '622106': 'پارسیان', '502908': 'توسعه تعاون', '610433': 'ملت', '504172': 'رسالت',
  '636214': 'آینده', '585949': 'دی', '639370': 'مهر اقتصاد', '507677': 'نور',
  '627961': 'صنعت و معدن', '606373': 'قرض‌الحسنه مهر ایران', '628023': 'مسکن',
};
export function bankFromBin(card) {
  const d = String(card || '').replace(/\D/g, '').slice(0, 6);
  return BIN_TABLE[d] || '';
}

/**
 * پارس خروجی سریال برخی پایانه‌های PC-POS
 * قالب نمونه: "OK;AMOUNT=125000;AUTH=123456;RRN=000123;CARD=6037********1234"
 */
export function parsePosSerial(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const upper = s.toUpperCase();
  const out = { raw: s };
  if (upper.startsWith('OK') || /RESULT\s*=\s*OK|APPROVED/i.test(upper)) out.status = 'success';
  else if (upper.startsWith('ERR') || /DECLINED|FAILED|RESULT\s*=\s*NOK/i.test(upper)) out.status = 'failed';
  else out.status = 'pending';
  const grab = (keys) => {
    for (const k of keys) {
      const m = s.match(new RegExp(`(?:^|[;|,\\s])${k}\\s*[=:]\\s*([^;|,\\r\\n]+)`, 'i'));
      if (m) return m[1].trim();
    }
    return '';
  };
  out.amount = toNumber(grab(['AMOUNT', 'AMT', 'MABLAGH']));
  out.authCode = grab(['AUTH', 'AUTHCODE', 'CODE']);
  out.rrn = grab(['RRN', 'REF', 'REFERENCE']);
  out.terminalId = grab(['TERMINAL', 'TID', 'TERM']);
  out.merchantId = grab(['MERCHANT', 'MID']);
  out.cardNumber = grab(['CARD', 'PAN', 'CARDNUMBER']);
  out.traceNumber = grab(['TRACE', 'STAN']);
  if (out.cardNumber) { out.bank = bankFromBin(out.cardNumber); out.cardLast4 = cardLast4(out.cardNumber); out.cardNumber = maskCard(out.cardNumber); }
  return out;
}

/** اعتبارسنجی شماره کارت بانکی ایران (الگوریتم Luhn + طول ۱۶) */
export function isValidCardNumber(card) {
  const d = String(card || '').replace(/\D/g, '');
  if (d.length !== 16) return false;
  let sum = 0;
  for (let i = 0; i < 16; i++) {
    let x = Number(d[i]) * (i % 2 === 0 ? 2 : 1);
    if (x > 9) x -= 9;
    sum += x;
  }
  return sum % 10 === 0;
}

/* ================================================================== */
/*              ۶) لایه اتصال (Serial / HID / دستی)                    */
/* ================================================================== */

/** قابلیت‌های سخت‌افزاری این مرورگر */
export function capabilities() {
  const g = typeof globalThis !== 'undefined' ? globalThis : {};
  return {
    serial: !!(g.navigator && g.navigator.serial),
    hid: !!(g.navigator && g.navigator.hid),
    usb: !!(g.navigator && g.navigator.usb),
    bluetooth: !!(g.navigator && g.navigator.bluetooth),
    clipboard: !!(g.navigator && g.navigator.clipboard),
    // بارکدخوان کیبورد-وج در همه مرورگرها کار می‌کند
    keyboardWedge: typeof g.document !== 'undefined',
  };
}

/** توضیح فارسی برای هر قابلیت (برای نمایش در تنظیمات) */
export function capabilityReport() {
  const c = capabilities();
  return [
    { key: 'serial', label: 'Web Serial (ترازو/پرینتر/کارتخوان سریال)', ok: c.serial, hint: c.serial ? '' : 'فقط در Chrome/Edge روی HTTPS یا localhost' },
    { key: 'hid', label: 'Web HID (بارکدخوان/نمایشگر مشتری)', ok: c.hid, hint: c.hid ? '' : 'در این مرورگر پشتیبانی نمی‌شود' },
    { key: 'usb', label: 'Web USB', ok: c.usb, hint: c.usb ? '' : 'در این مرورگر پشتیبانی نمی‌شود' },
    { key: 'keyboardWedge', label: 'بارکدخوان کیبوردی (USB)', ok: c.keyboardWedge, hint: 'همیشه قابل استفاده — دستگاه را مثل کیبورد به کار می‌گیرد' },
  ];
}

/**
 * مدیر اتصال سریال — اگر Web Serial نبود، «حالت دستی» فعال می‌ماند.
 * همه متدها در نبود پشتیبانی، خطای فارسی روشن می‌دهند (نه crash).
 */
export function createSerialDevice(config = {}) {
  const cfg = { baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none', ...config };
  let port = null, reader = null, writer = null, opened = false;
  const listeners = new Set();

  function emit(ev) { for (const l of listeners) { try { l(ev); } catch (e) { console.error(e); } } }

  async function list() {
    if (!capabilities().serial) throw new Error('این مرورگر از Web Serial پشتیبانی نمی‌کند. از حالت دستی استفاده کنید یا از Chrome/Edge بهره بگیرید.');
    return await navigator.serial.getPorts();
  }

  async function open(options = {}) {
    if (!capabilities().serial) throw new Error('Web Serial در این مرورگر در دسترس نیست — حالت دستی فعال است.');
    if (opened) return true;
    port = options.port || await navigator.serial.requestPort(options.filters ? { filters: options.filters } : undefined);
    await port.open({ ...cfg, ...options });
    opened = true;
    emit({ type: 'open', port });
    return true;
  }

  async function startRead(onData) {
    if (!opened) throw new Error('پورت سریال باز نیست');
    const dec = port.readable;
    if (!dec) throw new Error('پورت قابل خواندن نیست');
    reader = dec.getReader();
    (async () => {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length) onData ? onData(value) : emit({ type: 'data', bytes: value });
        }
      } catch (e) { emit({ type: 'error', error: e }); }
      finally { try { reader.releaseLock(); } catch { /* بسته شده */ } }
    })();
    return true;
  }

  async function write(data) {
    if (!opened) throw new Error('پورت سریال باز نیست');
    if (!port.writable) throw new Error('پورت قابل نوشتن نیست');
    writer = port.writable.getWriter();
    try { await writer.write(data instanceof Uint8Array ? data : new Uint8Array(data)); }
    finally { writer.releaseLock(); writer = null; }
    return true;
  }

  async function close() {
    try { if (reader) { await reader.cancel(); reader = null; } } catch { /* ignore */ }
    try { if (port && opened) await port.close(); } catch { /* ignore */ }
    opened = false; port = null;
    emit({ type: 'close' });
    return true;
  }

  return {
    list, open, close, write, startRead,
    on: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    get isOpen() { return opened; },
    get supported() { return capabilities().serial; },
    config: cfg,
  };
}

/** تنظیمات پیش‌فرض سخت‌افزار */
export const DEFAULT_HARDWARE_SETTINGS = {
  barcode: {
    enabled: true, mode: 'wedge',            // wedge|hid|serial|manual
    prefix: '', suffix: '', terminator: 'Enter',
    minIntervalMs: 60, minLength: 4,
    autoFocus: true,                         // فوکوس خودکار روی فیلد بارکد
    autoAddToInvoice: true,                  // افزودن خودکار به فاکتور
    autoQty: 1,
    beepOnScan: true,
    unknownAction: 'notify',                 // notify|create|ignore
  },
  scale: {
    enabled: false, mode: 'manual',          // manual|serial
    protocol: 'auto', baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none',
    unit: 'kg', decimals: 3,
    autoRead: false,                         // خواندن خودکار پیوسته
    stableOnly: true,                        // فقط وزن پایدار پذیرفته شود
    tare: 0,
    priceMode: 'perKg',                      // perKg|perUnit
    roundAmountTo: 1,
  },
  printer: {
    enabled: false, mode: 'manual',          // manual|serial|usb
    kind: 'escpos',                          // escpos|zpl|browser
    baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none',
    paperWidth: 80,                          // 58|80
    charsPerLine: 32,
    raster: true,                            // چاپ فارسی به‌صورت تصویر (پیشنهادی)
    faDigits: true,
    cut: true, openDrawer: false, beep: false,
    copies: 1,
    headerLines: [], footerText: '',
    labelWidthDots: 609, labelHeightDots: 302,
  },
  pos: {
    enabled: false, mode: 'manual',          // manual|serial
    baudRate: 9600,
    terminalId: '', merchantId: '',
    requireAuthCode: true, requireRrn: false,
    autoLinkToPayment: true,                 // اتصال خودکار به دریافت فاکتور
    accountId: '',
    maskCard: true,
  },
};

/** ادغام تنظیمات کاربر با پیش‌فرض‌ها */
export function normalizeHardwareSettings(s = {}) {
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_HARDWARE_SETTINGS)) {
    const cur = s && typeof s[k] === 'object' && s[k] ? s[k] : {};
    out[k] = { ...def };
    for (const [f, dv] of Object.entries(def)) {
      if (cur[f] === undefined || cur[f] === null) continue;
      out[k][f] = typeof dv === 'number' ? toNumber(cur[f], dv) : typeof dv === 'boolean' ? !!cur[f] : cur[f];
    }
  }
  // تعداد کاراکتر هر خط: اگر کاربر صریحاً تعیین نکرده باشد، از عرض کاغذ مشتق می‌شود
  const explicitChars = !!(s && s.printer && s.printer.charsPerLine);
  if (!explicitChars) out.printer.charsPerLine = out.printer.paperWidth >= 80 ? 32 : 24;
  else out.printer.charsPerLine = Math.max(8, toNumber(out.printer.charsPerLine, 32));
  return out;
}
