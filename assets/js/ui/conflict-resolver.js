/**
 * فاکتوریار — رابط کاربری حل تعارض
 * v1.7.2: نمایش تعارض همگام‌سازی و انتخاب کاربر
 */
import { h, escapeHtml } from '../utils/dom.js';
import { modal, btn } from './components.js';

const E = escapeHtml;

export function showConflictDialog(conflict) {
  return new Promise(resolve => {
    const body = h('div', {}, [
      h('div.tip-box', { html: `<b>تعارض همگام‌سازی:</b> رکورد «${E(conflict.label || conflict.id)}» توسط دستگاه دیگری ویرایش شده است.` }),
      h('div.conflict-versions', { style: 'display:flex;gap:12px;margin:14px 0' }, [
        versionCard('نسخه شما', conflict.local, 'local'),
        versionCard('نسخه سرور', conflict.remote, 'remote'),
      ]),
    ]);
    
    const m = modal({
      title: 'حل تعارض', size: 'lg', content: body,
      footer: [
        btn('نگه‌داشتن نسخه محلی', { variant: 'soft', onClick: () => { m.close(); resolve('local'); } }),
        btn('پذیرش نسخه سرور', { variant: 'soft', onClick: () => { m.close(); resolve('remote'); } }),
        btn('ادغان دستی', { variant: 'primary', onClick: () => { m.close(); resolve('merge'); } }),
      ],
    });
  });
}

function versionCard(title, data, side) {
  return h('div.conflict-card', { style: 'flex:1;padding:12px;border:1px solid #ddd;border-radius:8px' }, [
    h('h4', { text: title, style: 'margin:0 0 8px' }),
    h('pre', { style: 'font-size:12px;max-height:200px;overflow:auto', text: JSON.stringify(data, null, 2) }),
  ]);
}
