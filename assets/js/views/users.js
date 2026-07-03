/**
 * فاکتوریار — مدیریت کاربران، نقش‌ها و سطح دسترسی
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { query, cmd, settings, setSettings, log } from '../data/db.js';
import { pageHeader, card, dataTable, btn, badge, modal, formBuilder, confirmDialog, notify, emptyState, L, tabs } from '../ui/components.js';
import { USER_ROLES, PERMISSIONS } from '../data/defaults.js';
import { uid } from '../utils/helpers.js';
import { hashPin, verifyPin } from '../utils/sha256.js';
import { refreshTopbar } from '../ui/layout.js';
import { navigate } from '../router.js';

const E = escapeHtml;

export default async function usersView(params = {}) {
  const page = h('div.page');
  let active = params.tab || 'users';

  page.appendChild(pageHeader('کاربران و سطح دسترسی', {
    icon: 'lock',
    subtitle: 'تعریف کاربر، نقش و محدوده دسترسی در سامانه',
    breadcrumb: ['سامانه', 'کاربران و دسترسی'],
    actions: [btn('کاربر جدید', { icon: 'plus', variant: 'primary', onClick: () => openForm(null) })],
  }));

  page.appendChild(h('div.tip-box', {
    html: `${icon('alert', 17)}<div><b>توجه امنیتی:</b> در حالت «کاملاً محلی» (بدون سرور)، داده‌ها در حافظه مرورگر ذخیره می‌شوند و هر کسی که به مرورگر این دستگاه دسترسی داشته باشد می‌تواند آن‌ها را ببیند.
    بنابراین کنترل دسترسی در این حالت صرفاً برای <b>جلوگیری از تغییر تصادفی</b> و تفکیک کاری است، نه امنیت واقعی.
    برای محیط چندکاربره و امن، لایه <b>سرور PHP</b> را فعال کنید (بخش «داده، پشتیبان و سرور»).</div>`,
  }));

  page.appendChild(tabs([
    { key: 'users', label: 'کاربران', icon: 'users', badge: query.count('users') },
    { key: 'roles', label: 'نقش‌ها و دسترسی‌ها', icon: 'shield' },
    { key: 'session', label: 'نشست فعال', icon: 'user' },
  ], active, k => { active = k; render(); }));

  const holder = h('div');
  page.appendChild(holder);

  function render() {
    holder.innerHTML = '';
    holder.appendChild({ users: usersPanel, roles: rolesPanel, session: sessionPanel }[active]());
  }

  function usersPanel() {
    const users = query.all('users').sort((a, b) => (USER_ROLES[b.role]?.level || 0) - (USER_ROLES[a.role]?.level || 0));
    const st = settings();
    if (!users.length) return card('کاربران', emptyState('کاربری تعریف نشده است', { icon: 'users', action: btn('افزودن کاربر', { variant: 'primary', icon: 'plus', onClick: () => openForm(null) }) }));
    return card('فهرست کاربران', dataTable({
      columns: [
        { key: 'name', label: 'نام', align: 'left', value: r => `<b>${E(r.name)}</b><div class="small mut">${E(r.username)}</div>` },
        { key: 'role', label: 'نقش', align: 'center', width: '150px', value: r => `<span class="badge b-${r.role === 'admin' ? 'danger' : r.role === 'accountant' ? 'primary' : 'info'}">${E(USER_ROLES[r.role]?.label || r.role)}</span>` },
        { key: 'level', label: 'سطح دسترسی', align: 'center', width: '110px', value: r => L(USER_ROLES[r.role]?.level || 0) },
        { key: 'phone', label: 'تماس', align: 'center', width: '140px', value: r => r.phone ? `<span class="num small" dir="ltr">${L(E(r.phone))}</span>` : '—' },
        { key: 'pin', label: 'رمز عبور/PIN', align: 'center', width: '110px', value: r => r.pinHash ? '<span class="badge b-muted">هش‌شده ✓</span>' : '<span class="mut">—</span>' },
        { key: 'active', label: 'وضعیت', align: 'center', width: '100px', value: r => r.active === false ? badge('غیرفعال', 'muted') : badge('فعال', 'success') },
        { key: 'current', label: 'نشست', align: 'center', width: '104px', value: r => st.security.activeUserId === r.id ? badge('کاربر جاری', 'primary') : '—' },
        { key: 'lastLogin', label: 'آخرین ورود', align: 'center', width: '150px', value: r => r.lastLogin ? `<span class="num small">${L(r.lastLogin)}</span>` : '—' },
      ],
      rows: users, pageSize: 20, dense: true,
      onRowClick: r => openForm(r),
      actions: [
        { icon: 'edit', title: 'ویرایش', variant: 'soft', onClick: r => openForm(r) },
        {
          icon: 'user', title: 'ورود به‌عنوان این کاربر', variant: 'success',
          onClick: async r => {
            // رفع V-01: شرط r.pin همیشه false بود (چون migratePinHashes در store.js:87
            // فیلد pin را delete می‌کرد و فقط pinHash باقی می‌ماند). باید pinHash بررسی شود.
            if (r.pinHash) {
              const ok = await askPin(r);
              if (!ok) { notify.error('رمز نادرست است'); return; }
            }
            setSettings({ security: { activeUserId: r.id } });
            cmd.update('users', r.id, { lastLogin: new Date().toISOString() });
            log('ورود کاربر', 'users', r.id, r.name);
            refreshTopbar();
            notify.success(`خوش آمدید ${r.name}`);
            render();
          },
        },
        {
          icon: 'eye', title: (r) => (r.active === false ? 'فعال‌سازی' : 'غیرفعال‌سازی'),
          onClick: r => { cmd.update('users', r.id, { active: r.active === false }); notify.success('وضعیت تغییر کرد'); render(); },
        },
        {
          icon: 'trash', title: 'حذف', variant: 'danger',
          onClick: async r => {
            if (query.count('users') <= 1) { notify.error('حداقل یک کاربر باید باقی بماند'); return; }
            const ok = await confirmDialog({ title: 'حذف کاربر', message: `کاربر «${r.name}» حذف شود؟`, danger: true, confirmText: 'حذف' });
            if (!ok) return;
            if (settings().security.activeUserId === r.id) setSettings({ security: { activeUserId: '' } });
            cmd.remove('users', r.id);
            log('حذف کاربر', 'users', r.id, r.name);
            notify.success('حذف شد'); render();
          },
        },
      ],
    }).el);
  }

  function rolesPanel() {
    const rows = Object.entries(USER_ROLES).map(([key, r]) => ({
      key, label: r.label, level: r.level,
      perms: (PERMISSIONS[key] || []).join('، '),
      count: query.where('users', u => u.role === key).length,
    }));
    return card('نقش‌ها و محدوده دسترسی', dataTable({
      columns: [
        { key: 'label', label: 'نقش', align: 'left', width: '170px', value: r => `<b>${E(r.label)}</b><div class="small mut">${E(r.key)}</div>` },
        { key: 'level', label: 'سطح', align: 'center', width: '80px', value: r => L(r.level) },
        { key: 'count', label: 'کاربران', align: 'center', width: '92px', value: r => L(r.count) },
        { key: 'perms', label: 'دسترسی‌ها', align: 'left', value: r => r.perms === '*' ? '<span class="badge b-success">دسترسی کامل</span>' : `<span class="small">${E(r.perms)}</span>` },
      ],
      rows, pageSize: 10, dense: true,
    }).el);
  }

  function sessionPanel() {
    const st = settings();
    const u = st.security.activeUserId ? query.find('users', st.security.activeUserId) : null;
    return card('نشست فعال', h('div.stack', { style: 'gap:14px' }, [
      h('div.kv-list', {
        html: [
          ['کاربر جاری', u ? `<b>${E(u.name)}</b> (${E(USER_ROLES[u.role]?.label || u.role)})` : 'کاربر محلی (بدون احراز هویت)'],
          ['سطح دسترسی', u ? L(USER_ROLES[u.role]?.level || 0) : '—'],
          ['زمان ورود', u && u.lastLogin ? L(u.lastLogin) : '—'],
          ['حالت احراز هویت', st.security.requireLogin ? 'ورود اجباری فعال است' : 'ورود اجباری غیرفعال است'],
          ['قفل خودکار', toNumberSafe(st.security.lockMinutes) ? `پس از ${L(st.security.lockMinutes)} دقیقه بی‌کاری` : 'غیرفعال'],
          ['شناسه دستگاه', `<span class="mono small" dir="ltr">${E(st.server?.deviceId || '—')}</span>`],
        ].map(([k, v]) => `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`).join(''),
      }),
      h('div.row-flex', {}, [
        u ? btn('خروج از حساب کاربری', { icon: 'lock', variant: 'danger', onClick: () => { setSettings({ security: { activeUserId: '' } }); log('خروج کاربر', 'users', u.id, u.name); refreshTopbar(); notify.info('از حساب خارج شدید'); render(); } }) : null,
        btn('تنظیمات امنیت', { icon: 'settings', variant: 'soft', onClick: () => navigate('settings', { tab: 'security' }) }),
      ].filter(Boolean)),
    ]));
  }

  function toNumberSafe(v) { const n = parseFloat(v); return isFinite(n) ? n : 0; }

  function openForm(record) {
    const isNew = !record;
    const r = record || {};
    const fb = formBuilder([
      { name: 'name', label: 'نام و نام خانوادگی', required: true },
      { name: 'username', label: 'نام کاربری', required: true, validate: v => /^[a-zA-Z0-9_.-]{3,32}$/.test(String(v || '')) ? '' : 'نام کاربری باید ۳ تا ۳۲ نویسه لاتین/عدد باشد' },
      { name: 'role', label: 'نقش', type: 'select', required: true, options: Object.entries(USER_ROLES).map(([id, m]) => ({ id, label: `${m.label} (سطح ${m.level})` })), valueKey: 'id', labelKey: 'label' },
      { name: 'pin', label: 'رمز عبور / PIN جدید', hint: 'به‌صورت هش نمک‌دار ذخیره می‌شود؛ خالی = بدون تغییر', autocomplete: 'new-password' },
      { name: 'phone', label: 'تلفن تماس' },
      { name: 'email', label: 'ایمیل' },
      { name: 'active', label: 'وضعیت', type: 'switch', onLabel: 'فعال' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ], { active: true, role: 'sales', ...JSON.parse(JSON.stringify(r)) }, { columns: 2 });

    const m = modal({
      title: isNew ? 'کاربر جدید' : `ویرایش کاربر — ${E(r.name || '')}`, size: 'md',
      content: h('div', {}, [
        h('div.tip-box', { html: `${icon('shield', 17)}<div>دسترسی‌های هر نقش در تب «نقش‌ها و دسترسی‌ها» قابل مشاهده است. رمز عبور به‌صورت ساده در حافظه محلی ذخیره می‌شود؛ برای امنیت واقعی از لایه سرور استفاده کنید.</div>`, style: 'margin-bottom:14px' }),
        fb.root,
      ]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn(isNew ? 'افزودن کاربر' : 'ذخیره تغییرات', {
          icon: 'save', variant: 'primary',
          onClick: () => {
            const errs = fb.validate();
            if (errs) { notify.error(errs[0].msg); return; }
            const v = fb.getValues();
            const dup = query.first('users', u => u.username === v.username && u.id !== (r.id || ''));
            if (dup) { notify.error('نام کاربری تکراری است'); return; }
            const pinPlain = v.pin;
            delete v.pin;
            if (pinPlain) v.pinHash = hashPin(String(pinPlain), v.id || 'pending');
            if (isNew) {
              const id = uid('u_');
              if (pinPlain) v.pinHash = hashPin(String(pinPlain), id);
              cmd.add('users', { ...v, id }); log('افزودن کاربر', 'users', v.username, v.name); notify.success('کاربر افزوده شد');
            } else {
              if (!pinPlain) delete v.pinHash;   // خالی = بدون تغییر
              else v.pinHash = hashPin(String(pinPlain), r.id);
              cmd.update('users', r.id, v); log('ویرایش کاربر', 'users', r.id, v.name); notify.success('ذخیره شد');
            }
            m.close(); render();
          },
        }),
      ],
    });
  }

  function askPin(user) {
    return new Promise(resolve => {
      const inp = h('input.inp', { type: 'password', placeholder: 'رمز عبور', autocomplete: 'current-password' });
      const m = modal({
        title: `ورود به‌عنوان ${E(user.name)}`, size: 'sm',
        content: h('div.field', {}, [h('label', { text: 'رمز عبور / PIN' }), inp]),
        footer: [
          btn('انصراف', { variant: 'ghost', onClick: () => { m.close(); resolve(false); } }),
          btn('ورود', { variant: 'primary', icon: 'lock', onClick: check }),
        ],
      });
      function check() { const ok = verifyPin(inp.value, user.id, user.pinHash); m.close(); resolve(ok); }
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') check(); });
      setTimeout(() => inp.focus(), 80);
    });
  }

  render();
  return page;
}
