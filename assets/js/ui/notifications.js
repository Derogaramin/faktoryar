/**
 * فاکتوریار — اعلان درون‌برنامه‌ای
 * v1.7.2: اعلان برای کاربران هم‌زمان
 */
import { h } from '../utils/dom.js';

const container = () => {
  let el = document.getElementById('notif-container');
  if (!el) {
    el = h('div#notif-container', { style: 'position:fixed;top:16px;left:16px;z-index:9999;display:flex;flex-direction:column;gap:8px' });
    document.body.appendChild(el);
  }
  return el;
};

export function showNotification({ title, body, type = 'info', timeout = 5000 }) {
  const colors = { info: '#2f6df6', success: '#28a745', warning: '#ffc107', error: '#dc3545' };
  const card = h('div.notif-card', {
    style: `background:#fff;border-right:4px solid ${colors[type]};border-radius:8px;padding:12px 16px;box-shadow:0 2px 8px rgba(0,0,0,0.15);min-width:280px;max-width:360px;animation:slideIn 0.3s`,
    html: `<div style="font-weight:700;margin-bottom:4px">${title}</div><div style="font-size:13px;color:#555">${body}</div>`,
  });
  const close = h('button', { text: '×', style: 'position:absolute;top:4px;left:8px;background:none;border:none;cursor:pointer;font-size:18px' });
  card.style.position = 'relative';
  card.prepend(close);
  close.onclick = () => card.remove();
  container().appendChild(card);
  if (timeout > 0) setTimeout(() => { try { card.remove(); } catch {} }, timeout);
}
