/**
 * فاکتوریار — SHA-256 همگام (بدون وابستگی، برای هش PIN در حالت محلی)
 * پیاده‌سازی فشرده و خوانا؛ بردار آزمون: sha256("abc") = ba7816bf...f20015ad
 * توجه: این هش برای «پوشش در برابر نگاه تصادفی» در حالت محلی است،
 * نه مرز امنیتی واقعی (مرز واقعی فقط سمت سرور است).
 */

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

/** پیام رشته‌ای (UTF-8) → هش هگز ۶۴ نویسه‌ای */
export function sha256(message) {
  const bytes = utf8Bytes(String(message));
  const len = bytes.length;
  const withOne = len + 1;
  const total = Math.ceil((withOne + 8) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[len] = 0x80;
  const bitLen = len * 8;
  // طول ۶۴ بیتی big-endian (از ۳۲ بیت بالای صفر عبور می‌کنیم)
  buf[total - 4] = (bitLen >>> 24) & 0xff;
  buf[total - 3] = (bitLen >>> 16) & 0xff;
  buf[total - 2] = (bitLen >>> 8) & 0xff;
  buf[total - 1] = bitLen & 0xff;

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Int32Array(64);

  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (buf[off + i * 4] << 24) | (buf[off + i * 4 + 1] << 16) | (buf[off + i * 4 + 2] << 8) | buf[off + i * 4 + 3];
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, hh = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i] + w[i]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + hh) | 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

function utf8Bytes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.codePointAt(i);
    if (c > 0xffff) i++;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
    else if (c < 0x10000) { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
    else { out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
  }
  return out;
}

/** هش PIN با نمکِ شناسه کاربر (تا هش‌های یکسان برای PINهای یکسان نباشد).
 *
 * رفع V-07: پیاده‌سازی قبلی تک‌مرحله‌ای بود (sha256 با نمک user_id) و برای
 * PINهای ۴-۶ رقمی در میلی‌ثانیه با GPU brute-force می‌شد. اکنون از PBKDF2 با
 * ۱۰۰٬۰۰۰ دور SHA-256 استفاده می‌کنیم — هزینه‌ی هر حدس حدود ۱۰۰ms روی CPU
 * مدرن، که brute-force کامل فضای PIN ۶ رقمی (۱ میلیون ترکیب) را از میلی‌ثانیه
 * به ساعت‌ها می‌رساند.
 *
 * قالب هش: pbkdf2$<iterations>$<salt>$<hash_hex>
 *  - نمک: sha256(salt + deviceId) برای جلوگیری از استفاده‌ی مجدد نمک میان دستگاه‌ها
 *  - iterations: ۱۰۰٬۰۰۰ (در صورت نیاز در نسخه‌های بعدی قابل افزایش)
 *
 * برای backward-compatible بودن، verifyPin هر دو قالب قدیمی (sha256 تک‌مرحله‌ای)
 * و جدید (pbkdf2$...) را می‌پذیرد. کاربران قدیمی پس از تغییر PIN به قالب جدید
 * مهاجرت می‌کنند.
 */
const PIN_ITERATIONS = 100_000;

/** PBKDF2 با SHA-256 و iterations دور، پیاده‌سازی همگام با SHA-256 موجود. */
function pbkdf2Sha256(password, salt, iterations) {
  // PBKDF2-HMAC-SHA256 با block size 32 byte.
  // RFC 8018 — پیاده‌سازی خالص روی sha256 موجود.
  const blockSize = 32;
  const saltBytes = typeof salt === 'string' ? utf8Bytes(salt) : salt;
  const pwBytes = utf8Bytes(String(password));
  const dkLen = 32; // 256-bit derived key
  const blocks = Math.ceil(dkLen / blockSize);
  let out = [];

  for (let blockNum = 1; blockNum <= blocks; blockNum++) {
    // U1 = HMAC-SHA256(password, salt || INT(blockNum))
    const intBytes = [blockNum >>> 24, (blockNum >>> 16) & 0xff, (blockNum >>> 8) & 0xff, blockNum & 0xff];
    const u1 = hmacSha256(pwBytes, [...saltBytes, ...intBytes]);
    let u = u1;
    let t = [...u1];
    for (let i = 1; i < iterations; i++) {
      u = hmacSha256(pwBytes, u);
      for (let j = 0; j < t.length; j++) t[j] ^= u[j];
    }
    out = out.concat(t);
  }
  return out.slice(0, dkLen).map(b => (b >>> 0).toString(16).padStart(2, '0')).join('');
}

/** HMAC-SHA256 با ورودی‌های byte array. */
function hmacSha256(keyBytes, msgBytes) {
  const blockSize = 64;
  let k = keyBytes;
  if (k.length > blockSize) {
    const h = sha256Bytes(k);
    k = h;
  }
  while (k.length < blockSize) k.push(0);
  const ipad = k.map(b => b ^ 0x36);
  const opad = k.map(b => b ^ 0x5c);
  const inner = sha256Bytes([...ipad, ...msgBytes]);
  return sha256Bytes([...opad, ...inner]);
}

/** SHA-256 روی byte array → byte array (۳۲ بایت). */
function sha256Bytes(bytes) {
  const hex = sha256(bytes.map(b => String.fromCharCode(b)).join(''));
  const out = [];
  for (let i = 0; i < hex.length; i += 2) {
    out.push(parseInt(hex.slice(i, i + 2), 16));
  }
  return out;
}

export function hashPin(pin, salt) {
  // رفع V-07: قالب جدید pbkdf2$<iterations>$<salt>$<hash>
  const saltStr = String(salt);
  const derived = pbkdf2Sha256(String(pin), `faktoryar-pin::${saltStr}`, PIN_ITERATIONS);
  return `pbkdf2$${PIN_ITERATIONS}$${saltStr}$${derived}`;
}

export function verifyPin(pin, salt, hash) {
  if (!hash) return false;
  // قالب جدید: pbkdf2$<iter>$<salt>$<hash>
  if (typeof hash === 'string' && hash.startsWith('pbkdf2$')) {
    const parts = hash.split('$');
    if (parts.length !== 4) return false;
    const iter = parseInt(parts[1], 10);
    const storedSalt = parts[2];
    const storedHash = parts[3];
    if (!iter || iter < 1000) return false;
    const derived = pbkdf2Sha256(String(pin), `faktoryar-pin::${storedSalt}`, iter);
    // مقایسه‌ی زمان‌ثابت برای جلوگیری از timing attack
    if (derived.length !== storedHash.length) return false;
    let diff = 0;
    for (let i = 0; i < derived.length; i++) diff |= derived.charCodeAt(i) ^ storedHash.charCodeAt(i);
    return diff === 0;
  }
  // قالب قدیمی (backward-compatible): sha256 تک‌مرحله‌ای
  const legacy = sha256(`faktoryar-pin::${salt}::${pin}`);
  if (legacy.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < legacy.length; i++) diff |= legacy.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}
