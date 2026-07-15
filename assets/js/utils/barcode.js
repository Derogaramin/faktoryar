/**
 * فاکتوریار — تولید بارکد Code128 (کد B) به‌صورت SVG
 * بدون وابستگی خارجی؛ مناسب چاپ فاکتور، رسید و برچسب انبار.
 *
 * منبع جدول کدگذاری: استاندارد GS1 Code128 (همان جدول jsbarcode)
 */

/* الگوی بیتی ۱۰۷ نماد Code128 (۰..۱۰۶) */
const BARS = [
  11011001100, 11001101100, 11001100110, 10010011000, 10010001100, 10001001100, 10011001000, 10011000100,
  10001100100, 11001001000, 11001000100, 11000100100, 10110011100, 10011011100, 10011001110, 10111001100,
  10011101100, 10011100110, 11001110010, 11001011100, 11001001110, 11011100100, 11001110100, 11101101110,
  11101001100, 11100101100, 11100100110, 11101100100, 11100110100, 11100110010, 11011011000, 11011000110,
  11000110110, 10100011000, 10001011000, 10001000110, 10110001000, 10001101000, 10001100010, 11010001000,
  11000101000, 11000100010, 10110111000, 10110001110, 10001101110, 10111011000, 10111000110, 10001110110,
  11101110110, 11010001110, 11000101110, 11011101000, 11011100010, 11011101110, 11101011000, 11101000110,
  11100010110, 11101101000, 11101100010, 11100011010, 11101111010, 11001000010, 11110001010, 10100110000,
  10100001100, 10010110000, 10010000110, 10000101100, 10000100110, 10110010000, 10110000100, 10011010000,
  10011000010, 10000110100, 10000110010, 11000010010, 11001010000, 11110111010, 11000010100, 10001111010,
  10100111100, 10010111100, 10010011110, 10111100100, 10011110100, 10011110010, 11110100100, 11110010100,
  11110010010, 11011011110, 11011110110, 11110110110, 10101111000, 10100011110, 10001011110, 10111101000,
  10111100010, 11110101000, 11110100010, 10111011110, 10111101110, 11101011110, 11110101110, 11010000100,
  11010010000, 11010011100, 1100011101011
];

const START_A = 103;
const START_B = 104;
const START_C = 105;
const CODE_B = 100;
const CODE_C = 99;
const STOP = 106;
const MODULO = 103;

/** پاک‌سازی ورودی: فقط نویسه‌های ASCII چاپی (۳۲ تا ۱۲۶) */
export function sanitize(text) {
  return String(text ?? '')
    .split('')
    .filter(c => {
      const code = c.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');
}

const isDigit = c => c >= '0' && c <= '9';

/** شمارش رقم‌های پیوسته از موقعیت i */
function digitRun(data, i) {
  let n = 0;
  while (i + n < data.length && isDigit(data[i + n])) n++;
  return n;
}

/** آیا متن تماماً رقمی و زوج‌طول است؟ */
export function isPureEvenDigits(data) {
  return data.length >= 2 && data.length % 2 === 0 && data.split('').every(isDigit);
}

/**
 * کدگذاری خودکار Code128 — مطابق الگوریتم CODE128(AUTO):
 *  • اگر متن با ≥ ۲ رقم شروع شود → شروع با کد C
 *  • در میانه متن با ≥ ۴ رقم پیوسته (یا ≥ ۲ رقم هنگامی که در کد C هستیم) → سوییچ به C
 *  • سایر نویسه‌ها با کد B (همه ASCII چاپی ۳۲..۱۲۶)
 *  • در پایان: رقم کنترل (Checksum) و نماد STOP
 *
 * خروجی کوتاه‌ترین بارکد معتبر است (رشته‌های رقمی فشرده می‌شوند).
 *
 * @param {string} text متن بارکد
 * @returns {number[]} آرایه مقادیر نمادها (۰..۱۰۶)
 */
export function encode(text) {
  const data = sanitize(text);
  if (!data.length) return [];

  const values = [];
  if (digitRun(data, 0) >= 2) { values.push(START_C); encodeSetC(data, 0, values); }
  else { values.push(START_B); encodeSetB(data, 0, values); }

  values.push(checksumOf(values), STOP);
  return values;
}

/** کد B: هر نویسه → code − 32؛ در برخورد با ≥۴ رقم پیوسته به کد C سوییچ می‌کند */
function encodeSetB(data, i, out) {
  while (i < data.length) {
    const run = digitRun(data, i);
    if (run >= 4) {
      out.push(CODE_C);
      i = encodeSetC(data, i, out);
      continue;
    }
    out.push(data.charCodeAt(i) - 32);
    i++;
  }
  return i;
}

/** کد C: هر دو رقم → یک نماد ۰..۹۹؛ در پایان ارقام به کد B بازمی‌گردد */
function encodeSetC(data, i, out) {
  while (i + 1 < data.length && isDigit(data[i]) && isDigit(data[i + 1])) {
    out.push(parseInt(data.substr(i, 2), 10));
    i += 2;
  }
  if (i < data.length) {
    out.push(CODE_B);
    i = encodeSetB(data, i, out);
  }
  return i;
}

/** رقم کنترل Code128: start×1 + Σ(مقدار × موقعیت) به پیمانه ۱۰۳ */
export function checksumOf(values) {
  let sum = values[0];
  for (let k = 1; k < values.length; k++) sum += values[k] * k;
  return sum % MODULO;
}

/** کدگذاری فقط با کد B (بدون سوییچ) — برای مقایسه/آزمون */
export function encodeBOnly(text) {
  const data = sanitize(text);
  if (!data.length) return [];
  const values = [START_B];
  for (const ch of data) values.push(ch.charCodeAt(0) - 32);
  values.push(checksumOf(values), STOP);
  return values;
}

/** کدگذاری فقط با کد C — تنها برای متن تماماً رقمی زوج‌طول */
export function encodeCOnly(text) {
  const data = sanitize(text);
  if (!isPureEvenDigits(data)) return [];
  const values = [START_C];
  for (let i = 0; i < data.length; i += 2) values.push(parseInt(data.substr(i, 2), 10));
  values.push(checksumOf(values), STOP);
  return values;
}

/** نوع کدگذاری به‌کاررفته (برای اشکال‌زدایی) */
export function usedSet(text) {
  return digitRun(sanitize(text), 0) >= 2 ? 'C' : 'B';
}

/** تبدیل مقادیر به رشته بیتی (۱ = میله سیاه، ۰ = فاصله) */
export function toBits(values) {
  return values.map(v => String(BARS[v] ?? '')).join('');
}

/**
 * تولید بارکد به‌صورت رشته بیتی فشرده (run-length)
 * @returns {{runs:number[], startWithBar:boolean, total:number}}
 */
export function toRuns(bits) {
  const runs = [];
  let cur = bits[0];
  let len = 0;
  for (const b of bits) {
    if (b === cur) len++;
    else { runs.push(len); cur = b; len = 1; }
  }
  runs.push(len);
  return { runs, startWithBar: bits[0] === '1', total: bits.length };
}

/**
 * ساخت SVG بارکد
 * @param {string} text متن بارکد
 * @param {Object} o {module, height, showText, width, background, foreground, margin}
 */
export function barcodeSVG(text, o = {}) {
  const values = encode(text);
  if (!values.length) return '';
  const bits = toBits(values);
  const { runs } = toRuns(bits);

  const module = Number(o.module) || 1.6;      // پهنای هر ماژول (پیکسل)
  const height = Number(o.height) || 46;      // ارتفاع میله‌ها
  const showText = o.showText !== false;
  const textH = showText ? 15 : 0;
  const margin = Number(o.margin ?? 6);
  const bg = o.background || 'transparent';
  const fg = o.foreground || 'currentColor';
  const totalW = bits.length * module + margin * 2;
  const totalH = height + textH + margin * 2;

  // ساخت مستطیل‌ها به‌جای مسیر، برای سازگاری کامل با html2canvas
  let x = margin;
  let isBar = true;
  const rects = [];
  for (const r of runs) {
    const w = r * module;
    if (isBar) rects.push(`<rect x="${x.toFixed(2)}" y="${margin}" width="${w.toFixed(2)}" height="${height}" fill="${fg}"/>`);
    x += w;
    isBar = !isBar;
  }
  const label = showText
    ? `<text x="${(totalW / 2).toFixed(2)}" y="${(margin + height + 11).toFixed(2)}" text-anchor="middle" font-family="monospace" font-size="10" fill="${fg}" letter-spacing="1">${escapeXml(sanitize(text))}</text>`
    : '';

  return `<svg class="barcode" xmlns="http://www.w3.org/2000/svg" width="${totalW.toFixed(0)}" height="${totalH.toFixed(0)}" viewBox="0 0 ${totalW.toFixed(2)} ${totalH.toFixed(2)}" role="img" aria-label="بارکد ${escapeXml(sanitize(text))}">` +
    (bg && bg !== 'transparent' ? `<rect width="100%" height="100%" fill="${bg}"/>` : '') +
    rects.join('') + label + `</svg>`;
}

/**
 * بارکد به‌صورت HTML ساده (بدون SVG) — سازگار با هر موتور چاپ
 * از جدول div با عرض‌های درصدی استفاده می‌کند.
 */
export function barcodeHTML(text, o = {}) {
  const values = encode(text);
  if (!values.length) return '';
  const bits = toBits(values);
  const { runs } = toRuns(bits);
  const module = Number(o.module) || 2;
  const height = Number(o.height) || 46;
  const width = bits.length * module;
  let x = 0;
  let isBar = true;
  const bars = [];
  for (const r of runs) {
    const w = r * module;
    if (isBar) bars.push(`<i style="left:${x}px;width:${w}px"></i>`);
    x += w;
    isBar = !isBar;
  }
  const showText = o.showText !== false;
  return `<span class="bc-wrap" style="width:${width}px">
    <span class="bc-bars" style="height:${height}px">${bars.join('')}</span>
    ${showText ? `<span class="bc-text">${escapeHtml(sanitize(text))}</span>` : ''}
  </span>`;
}

function escapeXml(s) {
  return String(s ?? '').replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}
function escapeHtml(s) { return escapeXml(s); }

/** اعتبارسنجی ساده: طول و محتوای قابل کدگذاری */
export function isValid(text) {
  return sanitize(text).length > 0 && sanitize(text).length === String(text ?? '').length;
}

export { BARS, START_A, START_B, START_C, CODE_B, CODE_C, STOP, MODULO };
