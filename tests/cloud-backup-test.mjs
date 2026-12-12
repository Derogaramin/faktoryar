/**
 * آزمون پشتیبان‌گیری ابری — v1.9.0 (رفع نقد A-46)
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testCloudBackupModuleExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/services/cloud-backup.js');
  } catch {}
  assertEquals('ماژول cloud-backup.js موجود است', ok, true, 0);
}

async function testWebCryptoUsed() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/services/cloud-backup.js', 'utf-8');
    ok = content.includes('subtle.encrypt') && content.includes('subtle.decrypt') && content.includes('AES-GCM');
  } catch {}
  assertEquals('cloud-backup از WebCrypto AES-GCM استفاده می‌کند', ok, true, 0);
}

async function testSecretV08Fixed() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/utils/secret.js', 'utf-8');
    ok = content.includes('encodeSecretAsync') && content.includes('decodeSecretAsync') && content.includes('subtle.encrypt');
  } catch {}
  assertEquals('V-08: secret.js دارای توابع async WebCrypto است', ok, true, 0);
}

runTests('پشتیبان‌گیری ابری v1.9.0', [testCloudBackupModuleExists, testWebCryptoUsed, testSecretV08Fixed]);
