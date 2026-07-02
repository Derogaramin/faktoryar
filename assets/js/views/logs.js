/**
 * فاکتوریار — گزارش عملیات (Audit Log)
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { query, getDB, log, clearLogs } from '../data/db.js';
import { pageHeader, card, toolbar, dataTable, btn, confirmDialog, notify, emptyState, L, badge } from '../ui/components.js';
import { jFormat } from '../utils/jalaali.js';
import { exportRowsCSV } from '../services/io.js';

const E = escapeHtml;

const ENTITY_LABEL = {
  products: 'کالا', parties: 'طرف حساب', documents: 'سند', movements: 'انبار', finance: 'مالی',
  production: 'تولید', stocktakes: 'انبارگردانی', categories: 'دسته‌بندی', warehouses: 'انبار',
  accounts: 'حساب مالی', users: 'کاربر', settings: 'تنظیمات', server: 'سرور', system: 'سامانه', logs: 'گزارش',
};

export default async function logsView(params = {}) {
  const page = h('div.page');
  const state = { q: params.q || '', entity: params.entity || '' };

  page.appendChild(pageHeader('گزارش عملیات', {
    icon: 'history',
    subtitle: 'تاریخچه رویدادها و تغییرات انجام‌شده در سامانه (برای پیگیری و حسابرسی)',
    breadcrumb: ['سامانه', 'گزارش عملیات'],
    actions: [
      btn('خروجی CSV', { icon: 'download', variant: 'soft', onClick: () => { const rows = data(); exportRowsCSV(rows.map(toPlain), Object.keys(toPlain(rows[0] || {})).map(k => ({ key: k, label: k })), 'audit-log.csv'); notify.success('دانلود شد'); } }),
      btn('پاک‌سازی گزارش', {
        icon: 'trash', variant: 'ghost',
        onClick: async () => {
          const ok = await confirmDialog({ title: 'پاک‌سازی گزارش عملیات', message: 'همه رویدادهای ثبت‌شده حذف شوند؟', danger: true, confirmText: 'پاک‌سازی' });
          if (!ok) return;
          clearLogs(); notify.success('گزارش پاک شد'); render();
        },
      }),
    ],
  }));

  function toPlain(r) {
    return {
      'زمان': r.ts, 'زمان شمسی': jFormat(new Date(r.ts), true), 'عملیات': r.action,
      'موجودیت': ENTITY_LABEL[r.entity] || r.entity, 'شناسه': r.entityId || '', 'جزئیات': r.detail || '', 'کاربر': r.actor || '',
    };
  }

  function data() {
    let items = (getDB().logs || []);
    if (state.entity) items = items.filter(l => l.entity === state.entity);
    if (state.q) {
      const q = state.q.toLowerCase();
      items = items.filter(l => (l.action || '').toLowerCase().includes(q) || (l.detail || '').toLowerCase().includes(q) || (l.entityId || '').toLowerCase().includes(q));
    }
    return items;
  }

  function render() {
    page.querySelectorAll('.dynamic').forEach(n => n.remove());
    const items = data();
    const wrap = h('div.stack.dynamic');

    wrap.appendChild(toolbar([
      { type: 'search', placeholder: 'جست‌وجو در رویدادها…', value: state.q, onInput: v => { state.q = v; render(); } },
      {
        type: 'select', label: 'بخش', value: state.entity, placeholder: 'همه',
        options: Object.entries(ENTITY_LABEL).map(([id, label]) => ({ id, label })),
        onChange: v => { state.entity = v; render(); },
      },
      { type: 'spacer' },
      { type: 'label', html: `<span class="tb-count">${L(items.length)} رویداد</span>` },
    ]));

    wrap.appendChild(card(null, items.length ? dataTable({
      columns: [
        { key: 'ts', label: 'زمان', align: 'center', width: '168px', value: r => `<span class="num small">${jFormat(new Date(r.ts), true)}</span>` },
        { key: 'action', label: 'عملیات', align: 'left', width: '190px', value: r => `<b>${E(r.action)}</b>` },
        { key: 'entity', label: 'بخش', align: 'center', width: '120px', value: r => `<span class="badge b-muted">${E(ENTITY_LABEL[r.entity] || r.entity || '—')}</span>` },
        { key: 'detail', label: 'جزئیات', align: 'left', value: r => `<span class="small">${E(r.detail || '—')}</span>` },
        { key: 'actor', label: 'کاربر', align: 'center', width: '120px', value: r => E(r.actor || '—') },
        { key: 'entityId', label: 'شناسه', align: 'center', width: '150px', value: r => `<span class="mono small mut" dir="ltr">${E((r.entityId || '').slice(0, 18))}</span>` },
      ],
      rows: items, pageSize: 30, dense: true, sortKey: 'ts', sortDir: -1,
      empty: 'رویدادی ثبت نشده است',
    }).el : emptyState('رویدادی یافت نشد', { icon: 'history' })));

    page.appendChild(wrap);
  }

  render();
  return page;
}
