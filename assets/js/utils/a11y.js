/**
 * فاکتوریار — توابع کمکی دسترس‌پذیری (a11y)
 * v1.5.1: رفع نقض‌های WCAG 2.1 AA
 */

/** ساخت جفت label+input با for/id صحیح */
export function labeledField(labelText, inputEl, id) {
  const label = document.createElement('label');
  label.textContent = labelText;
  label.setAttribute('for', id);
  inputEl.id = id;
  const div = document.createElement('div');
  div.className = 'field';
  div.appendChild(label);
  div.appendChild(inputEl);
  return div;
}

/** افزودن role=button و tabindex به المان‌های قابل کلیک غیر-button */
export function makeClickable(el, opts = {}) {
  if (el.tagName !== 'BUTTON' && el.tagName !== 'A') {
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    if (opts.label) el.setAttribute('aria-label', opts.label);
    // فعال‌سازی کیبورد: Enter و Space
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.click();
      }
    });
  }
  return el;
}

/** افزودن aria-label به آیکون‌های فقط‌آیکون */
export function ariaLabel(el, label) {
  el.setAttribute('aria-label', label);
  if (!el.getAttribute('title')) el.setAttribute('title', label);
  return el;
}
