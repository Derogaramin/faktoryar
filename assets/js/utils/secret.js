/**
 * فاکتوریار — پوشش/گشودن رمزهای نگهداری‌شده روی دستگاه
 * ------------------------------------------------------------------
 * ⚠ این «مبهم‌سازی» (obfuscation) است، نه رمزنگاری واقعی:
 *   کلید از شناسه دستگاه ساخته می‌شود و هدفش فقط این است که گذرواژه
 *   به‌صورت متن روشن در localStorage دیده نشود (نگاه اتفاقی / خروجی JSON).
 *   در صورت نیاز به امنیت واقعی، از لایه سرور و توکن نشست استفاده کنید
 *   (کلید «ذخیره گذرواژه» را خاموش نگه دارید).
 *
 * قالب ذخیره: «o1» + هر نویسه به‌صورت base36 چهاررقمی (XOR با کلید)
 */

const PREFIX = 'o1';

/**
 * ساخت کلید ۳۲ نویسه‌ای از seed (شناسه دستگاه).
 * اثر seed روی همه جایگاه‌های کلید پخش می‌شود تا حتی برای رشته‌های کوتاه،
 * تغییر دستگاه/seed مقدار گشوده‌شده را عوض کند.
 */
function makeKey(seed = '') {
  const base = 'faktoryar::secret::' + String(seed || 'local');
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x1000193 >>> 0;
  for (let i = 0; i < base.length; i++) {
    h1 = (((h1 ^ base.charCodeAt(i)) >>> 0) * 16777619) >>> 0;
    h2 = (((h2 + base.charCodeAt(i) * (i + 7)) >>> 0) * 2654435761) >>> 0;
  }
  let out = '';
  for (let i = 0; i < 32; i++) {
    h1 = ((h1 * 1664525) + 1013904223) >>> 0;
    h2 = ((h2 * 22695477) + 1) >>> 0;
    out += String.fromCharCode((((h1 >>> 8) ^ (h2 >>> 20)) & 0x7f) + 1);
  }
  return out;
}

/**
 * پوشش یک رشته
 * @param {string} plain
 * @param {string} seed — معمولاً شناسه دستگاه
 * @returns {string} رشته پوشیده یا '' برای ورودی خالی
 */
export function encodeSecret(plain, seed = '') {
  const s = String(plain ?? '');
  if (!s) return '';
  const key = makeKey(seed);
  let out = PREFIX;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i) ^ key.charCodeAt(i % key.length);
    out += c.toString(36).padStart(4, '0');
  }
  return out;
}

/**
 * گشودن رشته پوشیده
 * @param {string} enc
 * @param {string} seed — باید همان seed زمان پوشش باشد
 * @returns {string} متن اصلی یا '' اگر نامعتبر/ناهم‌خوان باشد
 */
export function decodeSecret(enc, seed = '') {
  const raw = String(enc ?? '');
  if (!raw.startsWith(PREFIX)) return '';
  const body = raw.slice(PREFIX.length);
  if (!body || body.length % 4 !== 0) return '';
  const key = makeKey(seed);
  let out = '';
  for (let i = 0; i < body.length; i += 4) {
    const c = parseInt(body.slice(i, i + 4), 36);
    if (!Number.isFinite(c) || c < 0 || c > 0xffff) return '';
    out += String.fromCharCode(c ^ key.charCodeAt((i / 4) % key.length));
  }
  return out;
}

/** آیا مقدار ذخیره‌شده از قالب این ماژول است؟ */
export function isEncoded(enc) { return String(enc ?? '').startsWith(PREFIX); }

/** نمایش پوشیده برای رابط کاربری: «••••••» */
export function maskSecret(plain, ch = '•') {
  const n = Math.min(10, Math.max(4, String(plain ?? '').length || 6));
  return String(ch).repeat(n);
}
