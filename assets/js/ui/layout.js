/**
 * فاکتوریار — پوسته برنامه: نوار کناری، هدر، جست‌وجوی سراسری، میان‌برها
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { settings, repo, query, on as onDb } from '../data/db.js';
import { toggleTheme, currentMode } from './theme.js';
import { navigate, getRoute } from '../router.js';
import { modal, btn, notify, L } from './components.js';
import { money } from '../utils/numbers.js';
import { jFormatLong, jWeekDay, jFormat } from '../utils/jalaali.js';
import { syncState, testConnection, sync } from '../services/server.js';
import { refreshBell } from './reminders.js';
import { storageInfo } from '../data/store.js';
import { getStock } from '../domain/inventory.js';
import { canRoute, currentUser } from './auth.js';
import { APP_VERSION } from '../data/store.js';

export const NAV = [
  {
    group: 'نمای کلی', items: [
      { key: 'dashboard', label: 'داشبورد', icon: 'dashboard' },
    ],
  },
  {
    group: 'فروش و مشتریان', items: [
      { key: 'sale', label: 'فاکتور فروش', icon: 'cart' },
      { key: 'sale_return', label: 'مرجوعی فروش', icon: 'back' },
      { key: 'proforma', label: 'پیش‌فاکتور', icon: 'file' },
      { key: 'customers', label: 'مشتریان', icon: 'users' },
      { key: 'crm', label: 'مدیریت ارتباط با مشتری (CRM)', icon: 'users' },
    ],
  },
  {
    group: 'خرید و تأمین', items: [
      { key: 'purchase', label: 'فاکتور خرید', icon: 'truck' },
      { key: 'purchase_return', label: 'مرجوعی خرید', icon: 'back' },
      { key: 'suppliers', label: 'تأمین‌کنندگان', icon: 'building' },
    ],
  },
  {
    group: 'انبار و موجودی', items: [
      { key: 'inventory', label: 'موجودی کالا', icon: 'box' },
      { key: 'movements', label: 'گردش انبار', icon: 'list' },
      { key: 'stock-ops', label: 'رسید / حواله / انتقال', icon: 'swap' },
      { key: 'stocktake', label: 'انبارگردانی', icon: 'check' },
      { key: 'warehouses', label: 'انبارها', icon: 'warehouse' },
    ],
  },
  {
    group: 'تولید', items: [
      { key: 'production', label: 'برگه‌های تولید', icon: 'factory' },
      { key: 'bom', label: 'فرمول تولید (BOM)', icon: 'grid' },
    ],
  },
  {
    group: 'مالی', items: [
      { key: 'finance', label: 'دریافت و پرداخت', icon: 'cash' },
      { key: 'cheques', label: 'چک‌ها و سررسیدها', icon: 'clock' },
      { key: 'installments', label: 'فروش اقساطی', icon: 'installment' },
      { key: 'loans', label: 'وام‌ها', icon: 'loan' },
      { key: 'expenses', label: 'هزینه‌ها', icon: 'wallet' },
      { key: 'accounts', label: 'صندوق و بانک', icon: 'database' },
      { key: 'assets', label: 'دارایی ثابت و استهلاک', icon: 'building' },
      { key: 'ledger', label: 'دفتر کل و ترازنامه', icon: 'book' },
    ],
  },
  {
    group: 'گزارش‌ها', items: [
      { key: 'report-pnl', label: 'سود و زیان', icon: 'chart' },
      { key: 'report-sales', label: 'خلاصه فروش', icon: 'report' },
      { key: 'report-purchases', label: 'خلاصه خرید', icon: 'report' },
      { key: 'report-inventory', label: 'گزارش موجودی', icon: 'box' },
      { key: 'report-accounts', label: 'حساب اشخاص', icon: 'users' },
      { key: 'report-products', label: 'عملکرد کالاها', icon: 'tag' },
      { key: 'report-vat', label: 'گزارش مالیات', icon: 'percent' },
      { key: 'report-cash', label: 'گردش نقدی', icon: 'cash' },
      { key: 'report-production', label: 'گزارش تولید', icon: 'factory' },
      { key: 'report-compare', label: 'مقایسه دوره‌ها', icon: 'chart' },
    ],
  },
  {
    group: 'تعاریف پایه', items: [
      { key: 'products', label: 'کالاها و خدمات', icon: 'tag' },
      { key: 'categories', label: 'دسته‌بندی‌ها', icon: 'grid' },
      { key: 'parties', label: 'طرف‌های حساب', icon: 'users' },
    ],
  },
  {
    group: 'سامانه', items: [
      { key: 'hardware', label: 'اتصال سخت‌افزار', icon: 'plug' },
      { key: 'letters', label: 'مکاتبات اداری', icon: 'mail' },
      { key: 'mouodian', label: 'سامانه مؤدیان', icon: 'shield' },
      { key: 'settings', label: 'تنظیمات سامانه', icon: 'settings' },
      { key: 'data', label: 'داده، پشتیبان و سرور', icon: 'database' },
      { key: 'users', label: 'کاربران و دسترسی', icon: 'user' },
      { key: 'logs', label: 'رویدادها', icon: 'list' },
      { key: 'guide', label: 'راهنما', icon: 'help' },
      { key: 'about', label: 'درباره', icon: 'info' },
    ],
  },
];

const FLAT = NAV.flatMap(g => g.items);

export function buildLayout() {
  const app = document.getElementById('app');
  app.innerHTML = '';

  const sidebar = h('aside.sidebar', { id: 'sidebar', role: 'navigation', 'aria-label': 'منوی اصلی فاکتوریار' });
  sidebar.appendChild(buildSidebarContent());

  const main = h('div.main');
  main.appendChild(buildTopbar());
  const content = h('main#content', { role: 'main', 'aria-label': 'محتوای اصلی' });
  main.appendChild(content);

  app.appendChild(sidebar);
  app.appendChild(main);
  app.appendChild(h('div.sidebar-backdrop', { id: 'sidebarBackdrop' }));
  app.appendChild(h('div#print-root'));

  bindGlobal();
  document.addEventListener('view-rendered', () => refreshBell());
  // تازه‌سازی زنگوله پس از هر تغییر داده (نقد C-13)
  let bellT = null;
  onDb('*', () => { clearTimeout(bellT); bellT = setTimeout(refreshBell, 450); });
  return content;
}

function buildSidebarContent() {
  const frag = h('div.sb-inner');
  const st = settings();
  const brand = h('div.brand');
  brand.innerHTML = `
    ${st.company.logo ? `<img src="${st.company.logo}" alt="لوگو" class="brand-logo"/>` : `<span class="brand-mark">${icon('logo', 22)}</span>`}
    <span class="brand-text"><b>فاکتوریار</b><small>${escapeHtml(st.company.name || 'سامانه حسابداری')}</small></span>`;
  brand.addEventListener('click', () => navigate('dashboard'));
  frag.appendChild(brand);

  const nav = h('nav.sb-nav');
  const current = getRoute();
  for (const g of NAV) {
    const items = g.items.filter(it => canRoute(it.key));
    if (!items.length) continue;
    nav.appendChild(h('div.sb-group', { text: g.group }));
    for (const it of items) {
      const a = h(`a.sb-item${it.key === current ? '.active' : ''}`, { href: '#/' + it.key });
      a.innerHTML = `<span class="sb-ic">${icon(it.icon, 17)}</span><span class="sb-label">${escapeHtml(it.label)}</span>`;
      a.dataset.key = it.key;
      nav.appendChild(a);
    }
  }
  frag.appendChild(nav);

  const foot = h('div.sb-foot');
  const info = storageInfo();
  foot.innerHTML = `
    <div class="sb-storage">
      <div class="sb-storage-top"><span>فضای ذخیره‌سازی محلی</span><b>${L(Math.round(info.percent))}٪</b></div>
      <div class="sb-bar"><i style="width:${Math.min(100, info.percent).toFixed(1)}%"></i></div>
      <small>${info.appSizeText} از ~۵ مگابایت</small>
    </div>
    <div class="sb-version">نسخه ${L(APP_VERSION)} — حالت ${syncState().enabled ? 'سرور' : 'محلی'}</div>`;
  frag.appendChild(foot);
  return frag;
}

function buildTopbar() {
  const bar = h('header.topbar');
  bar.innerHTML = `
    <button class="icon-btn ghost" id="menuToggle" title="منو" aria-label="منو">${icon('menu', 20)}</button>
    <button class="global-search" id="globalSearch" title="جست‌وجوی سراسری (Ctrl+K)">
      ${icon('search', 17)}<span>جست‌وجوی کالا، مشتری، فاکتور…</span><kbd>Ctrl</kbd><kbd>K</kbd>
    </button>
    <div class="tb-spacer"></div>
    <div class="today-box" id="todayBox"></div>
    <button class="icon-btn ghost bell-btn" id="remindBtn" title="یادآورها و سررسیدها"></button>
    <button class="icon-btn ghost server-btn" id="serverBtn" title="وضعیت سرور"></button>
    <button class="icon-btn ghost" id="quickSale" title="فاکتور فروش جدید (Ctrl+N)">${icon('plus', 19)}</button>
    <button class="icon-btn ghost" id="themeToggle" title="تغییر تم روز/شب"></button>
    <div class="user-chip" id="userChip"></div>`;
  return bar;
}

export function refreshTopbar() {
  const st = settings();
  const today = document.getElementById('todayBox');
  if (today) {
    const d = new Date();
    today.innerHTML = `<b>${jWeekDay(d)} ${jFormatLong(d)}</b><small>${jFormat(d, true)}</small>`;
  }
  const theme = document.getElementById('themeToggle');
  if (theme) {
    theme.innerHTML = icon(currentMode() === 'dark' ? 'sun' : 'moon', 19);
    theme.title = currentMode() === 'dark' ? 'تغییر به تم روز' : 'تغییر به تم شب';
  }
  const srv = document.getElementById('serverBtn');
  if (srv) {
    const s = syncState();
    const map = {
      online: ['shield', 'متصل به سرور'],
      syncing: ['refresh', 'در حال همگام‌سازی'],
      error: ['alert', 'خطای اتصال'],
      auth: ['lock', 'نیازمند ورود به سرور'],
      off: ['database', 'حالت محلی'],
    };
    const [ic, title] = s.enabled ? (map[s.status] || map.off) : map.off;
    srv.innerHTML = icon(ic, 18);
    srv.title = title
      + (s.enabled && s.lastError ? ` — ${s.lastError}` : '')
      + (s.lastSyncAt ? ` — آخرین همگام‌سازی: ${jFormat(new Date(s.lastSyncAt), true)}` : '');
    srv.dataset.status = s.status;
  }
  const chip = document.getElementById('userChip');
  if (chip) {
    const u = currentUser();
    chip.innerHTML = `<span class="uc-avatar">${icon('user', 16)}</span><span class="uc-name">${escapeHtml(u ? u.name : 'کاربر محلی')}</span>`;
    chip.title = (u ? `نقش: ${u.role || '—'} — کلیک برای مدیریت نشست` : 'کاربر محلی (بدون احراز هویت) — کلیک کنید');
    chip.style.cursor = 'pointer';
  }
  const sb = document.querySelector('.sb-version');
  if (sb) sb.textContent = `نسخه ${APP_VERSION} — حالت ${syncState().enabled ? 'سرور' : 'محلی'}`;
}

function bindGlobal() {
  document.getElementById('menuToggle')?.addEventListener('click', () => {
    document.body.classList.toggle('sidebar-open');
    document.getElementById('sidebarBackdrop')?.classList.toggle('show', document.body.classList.contains('sidebar-open'));
  });
  document.getElementById('sidebarBackdrop')?.addEventListener('click', () => {
    document.body.classList.remove('sidebar-open');
    document.getElementById('sidebarBackdrop')?.classList.remove('show');
  });
  document.getElementById('themeToggle')?.addEventListener('click', () => { toggleTheme(); refreshTopbar(); });
  document.getElementById('globalSearch')?.addEventListener('click', openGlobalSearch);
  document.getElementById('remindBtn')?.addEventListener('click', async () => {
    const { showReminders } = await import('./reminders.js');
    showReminders();
  });
  document.getElementById('quickSale')?.addEventListener('click', () => navigate('sale', { new: 1 }));
  document.getElementById('serverBtn')?.addEventListener('click', async () => {
    const s = syncState();
    if (!s.enabled) { notify.info('اتصال به سرور غیرفعال است — از بخش «داده، پشتیبان و سرور» فعال کنید.'); navigate('data'); return; }
    const AUTH_TEXT = { valid: 'توکن معتبر', expired: 'توکن منقضی شده', none: 'وارد نشده‌اید', error: 'ورود ناموفق' };
    const m = modal({
      title: 'همگام‌سازی با سرور', size: 'sm',
      content: h('div', { html: `
        <p>وضعیت: <b>${s.status}</b></p>
        <p>احراز هویت: <span class="badge-inline ${s.auth}">${AUTH_TEXT[s.auth] || s.auth}</span>${s.username ? ` — کاربر <b>${escapeHtml(s.username)}</b>` : ''}</p>
        <p>آخرین همگام‌سازی: <b>${s.lastSyncAt ? jFormat(new Date(s.lastSyncAt), true) : '—'}</b></p>
        <p>رکوردهای در انتظار ارسال: <b>${L(s.pending)}</b></p>
        ${s.lastError ? `<div class="err-box" style="margin-top:8px">${icon('alert', 16)}<div>${escapeHtml(s.lastError)}</div></div>` : ''}` }),
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => m.close() }),
        s.auth === 'valid'
          ? btn('همگام‌سازی اکنون', { variant: 'primary', icon: 'refresh', onClick: async () => { m.close(); try { const r = await sync(); notify.success(`همگام‌سازی انجام شد: ${L(r.sent)} ارسال، ${L(r.applied)} دریافت`); } catch (e) { notify.error(e.message); } refreshTopbar(); } })
          : btn('ورود به سرور', { variant: 'primary', icon: 'lock', onClick: () => { m.close(); notify.info('در بخش «داده، پشتیبان و سرور ← اتصال به سرور» وارد شوید.'); navigate('data', { tab: 'server' }); } }),
        btn('آزمون کامل اتصال', { variant: 'soft', onClick: async () => {
          const r = await testConnection();
          const failStage = (r.stages || []).find(x => !x.ok);
          r.ok ? notify.success(`اتصال و احراز هویت برقرار — تأخیر ${L(r.latency)} میلی‌ثانیه`)
               : notify.error(failStage ? `${failStage.label}: ${failStage.detail}` : r.error);
          refreshTopbar();
        } }),
      ],
    });
  });

  // بستن منو هنگام جابه‌جایی در موبایل
  document.addEventListener('click', e => {
    const a = e.target.closest('.sb-item');
    if (a) {
      document.body.classList.remove('sidebar-open');
      document.getElementById('sidebarBackdrop')?.classList.remove('show');
    }
  });
}

export function setActiveNav(key) {
  document.querySelectorAll('.sb-item').forEach(a => a.classList.toggle('active', a.dataset.key === key));
}

/* ---------------- جست‌وجوی سراسری ---------------- */
export function openGlobalSearch() {
  const input = h('input.gs-input', { type: 'text', placeholder: 'نام کالا، کد، مشتری، شماره فاکتور…' });
  const results = h('div.gs-results');
  const box = h('div.gs-box', {}, [input, results]);

  function search(q) {
    results.innerHTML = '';
    q = String(q || '').trim();
    if (q.length < 1) { results.innerHTML = '<div class="gs-empty">حداقل یک نویسه وارد کنید</div>'; return; }
    const s = q.toLowerCase();
    const groups = [];

    const prods = query.all('products').filter(p => (p.name || '').toLowerCase().includes(s) || (p.code || '').toLowerCase().includes(s) || (p.barcode || '').includes(s)).slice(0, 6);
    if (prods.length) groups.push({
      title: 'کالاها', items: prods.map(p => {
        const stock = getStockOf(p.id);
        return { label: p.name, meta: `${p.code || ''} • موجودی: ${L(stock)}`, icon: 'tag', onClick: () => navigate('products', { edit: p.id }) };
      }),
    });

    const parties = query.all('parties').filter(p => (p.name || '').toLowerCase().includes(s) || (p.mobile || '').includes(s) || (p.phone || '').includes(s)).slice(0, 5);
    if (parties.length) groups.push({
      title: 'طرف‌های حساب', items: parties.map(p => ({ label: p.name, meta: p.mobile || p.phone || '', icon: 'users', onClick: () => navigate('parties', { edit: p.id }) })),
    });

    const docs = query.all('documents').filter(d => (d.docNumber || '').toLowerCase().includes(s) || (d.taxUid || '').includes(s)).slice(0, 6);
    if (docs.length) groups.push({
      title: 'اسناد', items: docs.map(d => ({ label: `${d.docNumber} — ${repo.partyName(d.partyId)}`, meta: `${d.date} • ${money(d.calc.total)}`, icon: 'invoice', onClick: () => navigate(d.type, { view: d.id }) })),
    });

    const nav = FLAT.filter(n => n.label.includes(q)).slice(0, 5);
    if (nav.length) groups.push({ title: 'بخش‌ها', items: nav.map(n => ({ label: n.label, meta: 'رفتن به بخش', icon: n.icon, onClick: () => navigate(n.key) })) });

    if (!groups.length) { results.innerHTML = '<div class="gs-empty">نتیجه‌ای یافت نشد</div>'; return; }

    for (const g of groups) {
      results.appendChild(h('div.gs-group-title', { text: g.title }));
      g.items.forEach((it, idx) => {
        const r = h('button.gs-item', { type: 'button' });
        r.innerHTML = `<span class="gs-ic">${icon(it.icon || 'file', 16)}</span><span class="gs-txt"><b>${escapeHtml(it.label)}</b><small>${escapeHtml(it.meta || '')}</small></span>`;
        r.addEventListener('click', () => { m.close(); it.onClick(); });
        results.appendChild(r);
      });
    }
  }

  const m = modal({ title: 'جست‌وجوی سراسری', content: box, size: 'lg', class: 'gs-modal' });
  input.addEventListener('input', () => search(input.value));
  setTimeout(() => { input.focus(); search(''); }, 60);
  return m;
}

function getStockOf(id) {
  try { return getStock(id).qty; } catch { return 0; }
}

export function closeSidebar() {
  document.body.classList.remove('sidebar-open');
  document.getElementById('sidebarBackdrop')?.classList.remove('show');
}

export { FLAT as NAV_ITEMS };
