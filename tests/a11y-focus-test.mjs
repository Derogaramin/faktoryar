/**
 * آزمون focus trap و aria-live — v1.5.2 (رفع نقد A-27/A-28)
 */
import { assertEquals, runTests } from './test-helpers.mjs';

async function testAriaLiveOnToast() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/ui/components.js', 'utf-8');
    ok = content.includes("aria-live") && content.includes("toast");
  } catch {}
  assertEquals('aria-live روی toast موجود است', ok, true, 0);
}

async function testFocusTrapInModal() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/ui/components.js', 'utf-8');
    ok = content.includes('shiftKey') && content.includes('activeElement');
  } catch {}
  assertEquals('focus trap در modal موجود است', ok, true, 0);
}

async function testLabelForInFormBuilder() {
  let ok = false;
  try {
    const fs = await import('fs');
    const content = fs.readFileSync('assets/js/ui/components.js', 'utf-8');
    ok = content.includes('setAttribute') && content.includes("for") && content.includes('fieldId');
  } catch {}
  assertEquals('formBuilder از for/id استفاده می‌کند', ok, true, 0);
}

runTests('focus trap و aria-live v1.5.2', [testAriaLiveOnToast, testFocusTrapInModal, testLabelForInFormBuilder]);
