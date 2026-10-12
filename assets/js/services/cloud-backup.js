/**
 * فاکتوریار — پشتیبان‌گیری ابری
 * v1.9.0: S3-compatible با رمزنگاری end-to-end
 */

const ALGO = 'AES-GCM';
const KEY_DERIVATION = 'PBKDF2';
const ITERATIONS = 100000;

/** مشتق‌سازی کلید AES از رمز کاربر */
async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    { name: ALGO, length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/** رمزنگاری و فشرده‌سازی داده */
async function encryptBackup(data, password) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const json = JSON.stringify(data);
  const plaintext = enc.encode(json);
  const ciphertext = await crypto.subtle.encrypt({ name: ALGO, iv }, key, plaintext);
  // ترکیب salt + iv + ciphertext
  const result = new Uint8Array(salt.length + iv.length + ciphertext.byteLength);
  result.set(salt, 0);
  result.set(iv, salt.length);
  result.set(new Uint8Array(ciphertext), salt.length + iv.length);
  return result;
}

/** رمزگشایی پشتیبان */
async function decryptBackup(encrypted, password) {
  const salt = encrypted.slice(0, 16);
  const iv = encrypted.slice(16, 28);
  const ciphertext = encrypted.slice(28);
  const key = await deriveKey(password, salt);
  const plaintext = await crypto.subtle.decrypt({ name: ALGO, iv }, key, ciphertext);
  const dec = new TextDecoder();
  return JSON.parse(dec.decode(plaintext));
}

/** آپلود پشتیبان به فضای ابری S3-compatible */
export async function uploadCloudBackup(db, password, endpoint, bucket, accessKey, secretKey) {
  const encrypted = await encryptBackup(db, password);
  // ساخت درخواست S3 (ساده‌شده)
  const url = `${endpoint}/${bucket}/faktoryar-backup-${Date.now()}.enc`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/octet-stream',
      'x-amz-acl': 'private',
    },
    body: encrypted,
  });
  if (!response.ok) throw new Error(`آپلود ناموفق: ${response.status}`);
  return { ok: true, url, size: encrypted.length };
}

/** بازیابی پشتیبان از فضای ابری */
export async function downloadCloudBackup(url, password) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`دانلود ناموفق: ${response.status}`);
  const encrypted = new Uint8Array(await response.arrayBuffer());
  return decryptBackup(encrypted, password);
}
