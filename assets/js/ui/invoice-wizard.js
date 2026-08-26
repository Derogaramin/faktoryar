/**
 * فاکتوریار — ویزارد چندمرحله‌ای فرم فاکتور
 * v1.6.2: رفع شکایت ۱۴.۴٪ کاربران (فرم فاکتور اسکرولی)
 */
import { h } from '../utils/dom.js';

export function createInvoiceWizard(steps = ['طرف حساب', 'اقلام', 'پرداخت']) {
  let current = 0;
  const container = h('div.wizard', {});
  const indicator = h('div.wizard-steps', { html: steps.map((s, i) => 
    `<div class="wizard-step ${i === 0 ? 'active' : ''}" data-step="${i}"><span class="step-num">${i + 1}</span><span class="step-label">${s}</span></div>`
  ).join('') });
  const content = h('div.wizard-content', {});
  const nav = h('div.wizard-nav', {});
  
  const prevBtn = h('button.btn.btn-ghost', { text: '← مرحله قبل', onClick: () => go(-1) });
  const nextBtn = h('button.btn.btn-primary', { text: 'مرحله بعد →', onClick: () => go(1) });
  nav.appendChild(prevBtn);
  nav.appendChild(nextBtn);
  
  container.appendChild(indicator);
  container.appendChild(content);
  container.appendChild(nav);
  
  function go(dir) {
    const next = current + dir;
    if (next < 0 || next >= steps.length) return;
    current = next;
    updateUI();
  }
  
  function updateUI() {
    indicator.querySelectorAll('.wizard-step').forEach((el, i) => {
      el.classList.toggle('active', i === current);
      el.classList.toggle('done', i < current);
    });
    prevBtn.style.display = current === 0 ? 'none' : '';
    nextBtn.style.display = current === steps.length - 1 ? 'none' : '';
  }
  
  updateUI();
  return { container, content, goTo: (i) => { current = i; updateUI(); } };
}
