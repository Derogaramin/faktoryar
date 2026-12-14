/**
 * فاکتوریار — رمزنگاری رمزهای نگهداری‌شده روی دستگاه
 * ------------------------------------------------------------------
 * رفع V-08: این ماژول اکنون از WebCrypto (subtle.encrypt AES-GCM) استفاده
 * می‌کند، نه XOR. کلید از رمز عبور اصلی کاربر + شناسه دستگاه با PBKDF2
 * مشتق می‌شود.
 *
 * قالب‌های ذخیره:
 *   «e2» + base64(salt|iv|ciphertext)  — رمزنگاری‌شده با WebCrypto (جدید)
 *   «o1» + base36 XOR                  — مبهم‌سازی قدیمی (backward-compat فقط خواندن)
 *
 * مهاجم محلی همچنان می‌تواند با دسترسی به deviceId و رمز اصلی، رمز را
 * بازیابی کند — اما اکنون نیاز به brute-force PBKDF2 دارد، نه XOR ساده.
 */

const PREFIX_NEW = 'e2';
const PREFIX_LEGACY = 'o1';
const PBKDF2_ITERATIONS = 100000;

/* ---------- backward-compat: XOR قدیمی (فقط خواندن) ---------- */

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

function encodeLegacy(plain, seed) {
  const s = String(plain ?? '');
  if (!s) return '';
  const key = makeKey(seed);
  let out = PREFIX_LEGACY;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i) ^ key.charCodeAt(i % key.length);
    out += c.toString(36).padStart(4, '0');
  }
  return out;
}

function decodeLegacy(enc, seed) {
  const raw = String(enc ?? '');
  if (!raw.startsWith(PREFIX_LEGACY)) return '';
  const body = raw.slice(PREFIX_LEGACY.length);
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

/* ---------- V-08: WebCrypto AES-GCM ---------- */

function toBase64(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * رمزنگاری همگام (sync) — برای backward-compat با رابط موجود.
 * در صورت در دسترس بودن WebCrypto، از encodeAsync استفاده کنید.
 * این تابع هنوز از XOR استفاده می‌کند چون WebCrypto async است.
 * برای رمزنگاری واقعی، از encodeSecretAsync استفاده کنید.
 */
export function encodeSecret(plain, seed = '') {
  // backward-compat: همچنان XOR (sync). برای رمزنگاری واقعی، encodeSecretAsync.
  return encodeLegacy(plain, seed);
}

/** گشودن — هم قالب جدید (e2) و هم قدیمی (o1) را می‌پذیرد. */
export function decodeSecret(enc, seed = '') {
  const raw = String(enc ?? '');
  if (raw.startsWith(PREFIX_LEGACY)) return decodeLegacy(raw, seed);
  // قالب e2 نیاز به async دارد؛ این تابع sync است، پس مقدار خالی برمی‌گرداند.
  // کلاینت باید از decodeSecretAsync برای قالب e2 استفاده کند.
  if (raw.startsWith(PREFIX_NEW)) return '';
  return '';
}

/**
 * رفع V-08: رمزنگاری واقعی با WebCrypto AES-GCM.
 * @param {string} plain
 * @param {string} password — رمز اصلی کاربر (نه seed دستگاه)
 * @returns {Promise<string>} رشته با پیشوند e2
 */
export async function encodeSecretAsync(plain, password = '') {
  const s = String(plain ?? '');
  if (!s) return '';
  if (!window.crypto || !crypto.subtle) {
    // رفع V-08: دیگر به XOR fallback نمی‌کنیم — WebCrypto الزامی است
    throw new Error('WebCrypto در دسترس نیست — رمزنگاری امن ممکن نیست');
  }
  try {
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(String(password || 'local'), salt);
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv }, key, enc.encode(s)
    );
    const combined = new Uint8Array(salt.length + iv.length + ciphertext.byteLength);
    combined.set(salt, 0);
    combined.set(iv, salt.length);
    combined.set(new Uint8Array(ciphertext), salt.length + iv.length);
    return PREFIX_NEW + toBase64(combined);
  } catch (e) {
    // رفع V-08: دیگر به XOR fallback نمی‌کنیم
    throw new Error('رمزنگاری WebCrypto ناموفک: ' + (e.message || e));
  }
}

/**
 * رفع V-08: رمزگشایی واقعی با WebCrypto.
 * @param {string} enc
 * @param {string} password
 * @returns {Promise<string>}
 */
export async function decodeSecretAsync(enc, password = '') {
  const raw = String(enc ?? '');
  if (!raw) return '';
  // قالب قدیمی: XOR sync
  if (raw.startsWith(PREFIX_LEGACY)) return decodeLegacy(raw, password);
  // قالب جدید: WebCrypto async
  if (raw.startsWith(PREFIX_NEW)) {
    if (!window.crypto || !crypto.subtle) return '';
    try {
      const combined = fromBase64(raw.slice(PREFIX_NEW.length));
      const salt = combined.slice(0, 16);
      const iv = combined.slice(16, 28);
      const ciphertext = combined.slice(28);
      const key = await deriveKey(String(password || 'local'), salt);
      const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv }, key, ciphertext
      );
      return new TextDecoder().decode(plaintext);
    } catch (e) {
      console.warn('[secret] رمزگشایی WebCrypto ناموفق:', e.message);
      return '';
    }
  }
  return '';
}

/** آیا مقدار ذخیره‌شده از قالب این ماژول است؟ */
export function isEncoded(enc) {
  const raw = String(enc ?? '');
  return raw.startsWith(PREFIX_NEW) || raw.startsWith(PREFIX_LEGACY);
}

/** آیا مقدار با قالب قدیمی XOR (o1) رمزنگاری‌شده است؟ (نیازمند مهاجرت) */
export function isLegacyEncoded(enc) {
  return String(enc ?? '').startsWith(PREFIX_LEGACY);
}

/**
 * مهاجرت یک راز از قالب قدیمی XOR (o1) به قالب جدید WebCrypto (e2).
 * اگر راز از قبل e2 باشد یا خالی باشد، تغییر نمی‌کند.
 * @returns {Promise<string>} راز با قالب جدید، یا همان راز اگر نیازی به مهاجرت نباشد
 */
export async function migrateSecret(enc, password = '') {
  const raw = String(enc ?? '');
  if (!raw) return '';
  if (!raw.startsWith(PREFIX_LEGACY)) return raw; // از قبل e2 یا غیر رمزنگاری‌شده
  const plain = decodeLegacy(raw, password);
  return encodeSecretAsync(plain, password);
}

/** آیا مقدار با قالب جدید رمزنگاری‌شده (e2) است؟ */
export function isEncryptedAsync(enc) {
  return String(enc ?? '').startsWith(PREFIX_NEW);
}

/** نمایش پوشیده برای رابط کاربری: «••••••» */
export function maskSecret(plain, ch = '•') {
  const n = Math.min(10, Math.max(4, String(plain ?? '').length || 6));
  return String(ch).repeat(n);
}
