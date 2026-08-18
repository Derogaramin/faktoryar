/**
 * فاکتوریار — مرکز یادآورها (مودال زنگوله نوار بالا)
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { reminders, reminderBadges } from '../domain/reminders.js';
import { modal, btn, badge, emptyState, L } from './components.js';
import { money } from '../utils/numbers.js';
import { navigate } from '../router.js';
import { jFormat } from '../utils/jalaali.js';

const E = escapeHtml;

export function showReminders() {
  const list = reminders();
  const body = h('div', {}, [
    h('div.row-flex', { style: 'margin-bottom:12px' }, [
      badge(`${L(list.length)} یادآور`, 'primary'),
      badge(`${L(list.filter(r => r.severity === 'danger').length)} فوری`, 'danger'),
      badge(`${L(list.filter(r => r.severity === 'warning').length)} مهم`, 'warning'),
      h('span.small.mut', { text: `امروز: ${L(jFormat(new Date()))}` }),
    ]),
    list.length ? h('div.mini-list', {}, list.map(r => h('div.mini-item', {
      style: 'align-items:flex-start',
      html: `<span class="mi-ic" style="background:var(--${r.severity === 'danger' ? 'danger' : r.severity === 'warning' ? 'warning' : 'info'}-soft);color:var(--${r.severity === 'danger' ? 'danger' : r.severity === 'warning' ? 'warning' : 'info'})">${icon(r.icon || 'clock', 16)}</span>
        <span class="mi-body"><b>${E(r.title)}</b><small>${E(r.detail)} • ${L(E(r.date))}</small></span>
        <span class="mi-side">${r.amount ? money(r.amount, { noSymbol: true }) : ''}</span>`,
      onclick: () => { document.querySelector('.modal-backdrop')?.remove(); document.body.classList.remove('modal-open'); navigate(r.route, r.params || {}); },
    }))) : emptyState('یادآوری وجود ندارد 🎉', { icon: 'check' }),
  ]);

  const m = modal({
    title: 'یادآورها و سررسیدها', size: 'md', content: body,
    footer: [
      btn('بستن', { variant: 'ghost', onClick: () => m.close() }),
      btn('مدیریت چک‌ها', { icon: 'cash', variant: 'soft', onClick: () => { m.close(); navigate('cheques'); } }),
      btn('تنظیمات یادآور', { icon: 'settings', variant: 'outline', onClick: () => { m.close(); navigate('settings', { tab: 'reminders' }); } }),
    ],
  });
  return m;
}

/** به‌روزرسانی نشان تعداد روی زنگوله */
export function refreshBell() {
  const bell = document.getElementById('remindBtn');
  if (!bell) return;
  const b = reminderBadges();
  bell.innerHTML = icon('clock', 19) + (b.total ? `<span class="bell-badge${b.danger ? ' danger' : ''}">${L(b.total)}</span>` : '');
  bell.title = b.total ? `${L(b.total)} یادآور فعال` : 'یادآوری وجود ندارد';
}
