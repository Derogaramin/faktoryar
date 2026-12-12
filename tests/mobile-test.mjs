/**
 * آزمون منوی موبایل — v1.6.1 (رفع نقد A-32)
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testMobileMenuModuleExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    ok = fs.existsSync('assets/js/ui/mobile-menu.js');
  } catch {}
  assertEquals('ماژول mobile-menu.js موجود است', ok, true, 0);
}

async function testMobileMenuWiredInApp() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/app.js', 'utf-8');
    ok = content.includes('initMobileMenu') && content.includes('mobile-menu.js');
  } catch {}
  assertEquals('initMobileMenu در app.js فراخوانی شده', ok, true, 0);
}

async function testMobileCSSExists() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/css/style.css', 'utf-8');
    ok = content.includes('max-width: 768px') && content.includes('sidebar');
  } catch {}
  assertEquals('CSS موبایل موجود است', ok, true, 0);
}

runTests('منوی موبایل v1.6.1', [testMobileMenuModuleExists, testMobileMenuWiredInApp, testMobileCSSExists]);
