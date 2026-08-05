/**
 * فاکتوریار — نمای داشبورد مدیریتی
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { settings, repo, query } from '../data/db.js';
import { money, qty as qtyFmt, percent, toNumber } from '../utils/numbers.js';
import { pageHeader, card, kpi, statGrid, statusBadge, btn, emptyState, L } from '../ui/components.js';
import { lineChart, donutChart, hbarChart, sparkline } from '../utils/charts.js';
import { dashboardKPIs } from '../reports/index.js';
import { navigate } from '../router.js';
import { currentRole } from '../ui/auth.js';
import { inventoryList } from '../domain/inventory.js';
import { listCheques } from '../domain/cheques.js';
import { jFormat } from '../utils/jalaali.js';
import { DOC_TYPES, USER_ROLES, MOVEMENT_TYPES, CHEQUE_STATUS } from '../data/defaults.js';

const E = escapeHtml;

export default async function dashboardView() {
  const st = settings();
  const k = dashboardKPIs();

  /* داشبوردهای اختصاصی بر اساس نقش کاربر جاری */
  const role = currentRole();
  if (role === 'sales') return salesRoleDashboard(st, k);
  if (role === 'warehouse') return warehouseRoleDashboard(st, k);
  if (role === 'viewer') return viewerRoleDashboard(st, k);

  const page = h('div.page');

  page.appendChild(pageHeader('داشبورد مدیریتی', {
    icon: 'dashboard',
    subtitle: `نمای کلی عملکرد کسب‌وکار — ${st.company.name}`,
    actions: [
      btn('فاکتور فروش جدید', { icon: 'cart', variant: 'primary', onClick: () => navigate('doc-form', { type: 'sale', new: 1 }) }),
      btn('فاکتور خرید', { icon: 'truck', variant: 'soft', onClick: () => navigate('doc-form', { type: 'purchase', new: 1 }) }),
      btn('گزارش سود و زیان', { icon: 'chart', variant: 'outline', onClick: () => navigate('report-pnl') }),
    ],
  }));

  /* ---------- هشدارها ---------- */
  const alerts = buildAlerts(k);
  if (alerts) page.appendChild(alerts);

  /* ---------- KPIها ---------- */
  const trendSpark = sparkline(k.trend.map(t => t.sale), '#2f6df6');
  const profitSpark = sparkline(k.trend.map(t => t.profit), '#0ca678');
  page.appendChild(statGrid([
    kpi({
      title: 'فروش این ماه', value: money(k.month.net),
      sub: `${L(k.month.count)} فاکتور`, trend: k.month.growth, icon: 'cart', color: 'primary', spark: trendSpark,
      onClick: () => navigate('report-sales'),
    }),
    kpi({
      title: 'سود خالص این ماه', value: money(k.month.profit),
      sub: `حاشیه سود ${percent(k.month.margin, 1)}`, icon: 'chart', color: 'success', spark: profitSpark,
      onClick: () => navigate('report-pnl'),
    }),
    kpi({
      title: 'فروش امروز', value: money(k.today.total),
      sub: `${L(k.today.count)} فاکتور`, icon: 'cash', color: 'info',
      onClick: () => navigate('sale'),
    }),
    kpi({
      title: 'فروش سال جاری', value: money(k.year.net),
      sub: `${L(k.year.count)} فاکتور`, icon: 'report', color: 'purple',
      onClick: () => navigate('report-sales'),
    }),
  ], 4));

  page.appendChild(statGrid([
    kpi({ title: 'مطالبات از مشتریان', value: money(k.receivable), sub: 'مجموع مانده بدهکاران', icon: 'users', color: 'warning', onClick: () => navigate('report-accounts') }),
    kpi({ title: 'بدهی به تأمین‌کنندگان', value: money(k.payable), sub: 'مجموع مانده بستانکاران', icon: 'building', color: 'danger', onClick: () => navigate('report-accounts') }),
    kpi({ title: 'ارزش موجودی انبار', value: money(k.inventory.value), sub: `${L(k.inventory.count)} قلم کالا`, icon: 'box', color: 'info', onClick: () => navigate('inventory') }),
    kpi({ title: 'موجودی نقد و بانک', value: money(k.cash), sub: 'جمع مانده حساب‌ها', icon: 'wallet', color: 'success', onClick: () => navigate('accounts') }),
  ], 4));

  /* ---------- نمودارها ---------- */
  const chartRow = h('div.grid-2');
  chartRow.appendChild(card('روند فروش و سود (۶ ماه اخیر)',
    h('div', {
      html: lineChart(
        k.trend.map(t => t.label.replace(/ \d+$/, '')),
        [
          { label: 'فروش خالص', data: k.trend.map(t => t.sale), color: '#2f6df6' },
          { label: 'سود', data: k.trend.map(t => t.profit), color: '#0ca678' },
          { label: 'هزینه‌ها', data: k.trend.map(t => t.expense), color: '#e8590c' },
        ],
        { height: 268 },
      ),
    }), { actions: [btn('جزئیات', { size: 'sm', variant: 'ghost', icon: 'report', onClick: () => navigate('report-sales') })] }));

  const catData = (k.salesByCategory || []).slice(0, 7);
  chartRow.appendChild(card('ترکیب فروش ماه جاری بر اساس دسته‌بندی',
    catData.length
      ? h('div', { html: donutChart(catData, { centerText: money(catData.reduce((a, b) => a + b.value, 0), { noSymbol: true }), centerSub: 'جمع فروش ماه' }) })
      : emptyState('هنوز فروشی در این ماه ثبت نشده است', { icon: 'chart' }),
    { actions: [btn('گزارش کالاها', { size: 'sm', variant: 'ghost', icon: 'tag', onClick: () => navigate('report-products') })] }));
  page.appendChild(chartRow);

  /* ---------- نمودار روزانه + مالیات ---------- */
  const row2 = h('div.grid-2');
  row2.appendChild(card('فروش ۱۴ روز اخیر',
    h('div', { html: lineChart(k.daily.map(d => d.label), [{ label: 'فروش روزانه', data: k.daily.map(d => d.sale), color: '#7048e8' }], { height: 220 }) })));

  row2.appendChild(card('وضعیت مالیات بر ارزش افزوده (سال جاری)',
    h('div.vat-box', {
      html: `
      <div class="kv-list">
        <div class="kv-item"><span>مالیات فروش</span><b>${money(k.vat.salesVat)}</b></div>
        <div class="kv-item"><span>مالیات خرید (قابل استرداد)</span><b>${money(k.vat.purchaseVat)}</b></div>
        <div class="kv-item"><span>قابل پرداخت به دارایی</span><b style="color:${k.vat.payable > 0 ? 'var(--danger)' : 'var(--success)'}">${money(k.vat.payable)}</b></div>
      </div>
      <div style="margin-top:12px">${hbarChart([
        { label: 'مالیات فروش', value: k.vat.salesVat, color: '#e03131' },
        { label: 'مالیات خرید', value: k.vat.purchaseVat, color: '#0ca678' },
      ], { max: 2 })}</div>`,
    }), { actions: [btn('گزارش مالیات', { size: 'sm', variant: 'ghost', icon: 'percent', onClick: () => navigate('report-vat') })] }));
  page.appendChild(row2);

  /* ---------- جدول‌های سریع ---------- */
  const row3 = h('div.grid-2');

  // پرفروش‌ترین کالاها
  row3.appendChild(card('پرفروش‌ترین کالاهای ماه',
    k.topProducts.length
      ? h('div', { html: hbarChart(k.topProducts.map(p => ({ label: p.name, value: p.net, color: '#2f6df6' })), { max: 6 }) })
      : emptyState('داده‌ای وجود ندارد', { icon: 'tag' }),
    { actions: [btn('همه', { size: 'sm', variant: 'ghost', onClick: () => navigate('report-products') })] }));

  // مشتریان برتر
  row3.appendChild(card('مشتریان برتر ماه',
    k.topCustomers.length
      ? h('div.mini-list', {}, k.topCustomers.map((c, i) => h('div.mini-item', {
        // v1.5.1: card onclick → role=button + tabindex (رفع WCAG 2.1.1)\n  /* onclick */: () => navigate('report-accounts', { party: c.key }),
        html: `<span class="mi-ic">${icon('users', 16)}</span>
               <span class="mi-body"><b>${E(c.name)}</b><small>${L(c.count)} فاکتور • میانگین ${money(c.avg)}</small></span>
               <span class="mi-side">${money(c.net)}</span>`,
      })))
      : emptyState('داده‌ای وجود ندارد', { icon: 'users' }),
    { actions: [btn('همه', { size: 'sm', variant: 'ghost', onClick: () => navigate('report-accounts') })] }));
  page.appendChild(row3);

  /* ---------- هشدار موجودی + آخرین اسناد ---------- */
  const row4 = h('div.grid-2');
  row4.appendChild(card('کالاهای در حال اتمام / ناموجود',
    k.lowStock.length
      ? h('div.mini-list', {}, k.lowStock.map(p => h('div.mini-item', {
        onclick: () => navigate('inventory', { q: p.code }),
        html: `<span class="mi-ic" style="${p.status === 'out' ? 'background:var(--danger-soft);color:var(--danger)' : ''}">${icon('alert', 16)}</span>
               <span class="mi-body"><b>${E(p.name)}</b><small>${E(p.code || '')} • نقطه سفارش: ${qtyFmt(p.reorderPoint || 0)}</small></span>
               <span class="mi-side">${statusBadge(p.status)}<br><small class="mut">${qtyFmt(p.qty)} ${E(p.unit || '')}</small></span>`,
      })))
      : emptyState('همه کالاها موجودی کافی دارند 🎉', { icon: 'check' }),
    { actions: [btn('گزارش موجودی', { size: 'sm', variant: 'ghost', onClick: () => navigate('report-inventory') })] }));

  row4.appendChild(card('آخرین اسناد',
    k.recentDocs.length
      ? h('div.mini-list', {}, k.recentDocs.map(d => h('div.mini-item', {
        onclick: () => navigate('doc-form', { type: d.type, view: d.id }),
        html: `<span class="mi-ic">${icon((DOC_TYPES[d.type] || {}).icon || 'file', 16)}</span>
               <span class="mi-body"><b>${E(d.docNumber)} — ${E(repo.partyName(d.partyId))}</b>
               <small>${E((DOC_TYPES[d.type] || {}).label || d.type)} • ${L(d.date)}</small></span>
               <span class="mi-side">${money(d.calc.total)}<br>${statusBadge(d.status) ? '' : ''}</span>`,
      })))
      : emptyState('سندی ثبت نشده است', { icon: 'invoice', action: btn('صدور اولین فاکتور', { variant: 'primary', icon: 'plus', onClick: () => navigate('doc-form', { type: 'sale', new: 1 }) }) }),
    { actions: [btn('فهرست فاکتورها', { size: 'sm', variant: 'ghost', onClick: () => navigate('sale') })] }));
  page.appendChild(row4);

  /* ---------- یادآورها و سررسیدها ---------- */
  const remList = (await import('../domain/reminders.js')).reminders().slice(0, 6);
  if (remList.length) {
    page.appendChild(card('یادآورها و سررسیدها',
      h('div.mini-list', {}, remList.map(r => h('div.mini-item', {
        onclick: () => navigate(r.route, r.params || {}),
        html: `<span class="mi-ic" style="background:var(--${r.severity === 'danger' ? 'danger' : r.severity === 'warning' ? 'warning' : 'info'}-soft);color:var(--${r.severity === 'danger' ? 'danger' : r.severity === 'warning' ? 'warning' : 'info'})">${icon(r.icon || 'clock', 16)}</span>
               <span class="mi-body"><b>${escapeHtml(r.title)}</b><small>${escapeHtml(r.detail)}</small></span>
               <span class="mi-side">${r.amount ? money(r.amount, { noSymbol: true }) : ''}<br><small class="mut">${L(r.date)}</small></span>`,
      }))),
      { actions: [btn('همه یادآورها', { icon: 'clock', size: 'sm', variant: 'ghost', onClick: async () => { const { showReminders } = await import('../ui/reminders.js'); showReminders(); } })] }));
  }

  /* ---------- دسترسی سریع ---------- */
  page.appendChild(card('دسترسی سریع', quickActions()));

  return page;
}

function buildAlerts(k) {
  const alerts = [];
  if (k.lowStock.length) {
    alerts.push({
      kind: 'warning', icon: 'alert',
      text: `${L(k.lowStock.length)} قلم کالا در وضعیت «رو به اتمام» یا «ناموجود» است.`,
      action: { label: 'مشاهده و سفارش', onClick: () => navigate('inventory', { low: 1 }) },
    });
  }
  if (k.receivable > 0) {
    alerts.push({
      kind: 'info', icon: 'users',
      text: `مجموع مطالبات از مشتریان: <b>${money(k.receivable)}</b>`,
      action: { label: 'گزارش حساب اشخاص', onClick: () => navigate('report-accounts') },
    });
  }
  if (k.vat.payable > 0) {
    alerts.push({
      kind: 'danger', icon: 'percent',
      text: `مالیات بر ارزش افزوده قابل پرداخت سال جاری: <b>${money(k.vat.payable)}</b>`,
      action: { label: 'جزئیات', onClick: () => navigate('report-vat') },
    });
  }
  if (!repo.products().length) {
    alerts.push({
      kind: 'warning', icon: 'tag',
      text: 'هیچ کالایی تعریف نشده است. برای شروع، کالاها و خدمات خود را ثبت کنید یا داده نمونه را بارگذاری کنید.',
      action: { label: 'تعریف کالا', onClick: () => navigate('products') },
    });
  }
  if (!alerts.length) return null;
  return h('div.stack', { style: 'gap:8px' }, alerts.map(a => h(`div.alert-box.a-${a.kind}`, {
    html: `<span class="ab-ic">${icon(a.icon, 18)}</span><span class="ab-text">${a.text}</span>`,
  }, [])));
}

function quickActions() {
  const items = [
    { label: 'فاکتور فروش', icon: 'cart', route: 'doc-form', params: { type: 'sale', new: 1 }, color: 'primary' },
    { label: 'فاکتور خرید', icon: 'truck', route: 'doc-form', params: { type: 'purchase', new: 1 }, color: 'success' },
    { label: 'مرجوعی فروش', icon: 'back', route: 'doc-form', params: { type: 'sale_return', new: 1 }, color: 'warning' },
    { label: 'پیش‌فاکتور', icon: 'file', route: 'doc-form', params: { type: 'proforma', new: 1 }, color: 'info' },
    { label: 'رسید انبار', icon: 'download', route: 'stock-ops', params: { tab: 'receipt' }, color: 'primary' },
    { label: 'حواله انبار', icon: 'upload', route: 'stock-ops', params: { tab: 'issue' }, color: 'primary' },
    { label: 'انتقال بین انبار', icon: 'swap', route: 'stock-ops', params: { tab: 'transfer' }, color: 'info' },
    { label: 'برگه تولید', icon: 'factory', route: 'production', params: { new: 1 }, color: 'purple' },
    { label: 'دریافت از مشتری', icon: 'cash', route: 'finance', params: { new: 'receipt' }, color: 'success' },
    { label: 'پرداخت به تأمین‌کننده', icon: 'wallet', route: 'finance', params: { new: 'payment' }, color: 'warning' },
    { label: 'ثبت هزینه', icon: 'percent', route: 'expenses', params: { new: 'expense' }, color: 'danger' },
    { label: 'انبارگردانی', icon: 'check', route: 'stocktake', color: 'info' },
    { label: 'پشتیبان‌گیری', icon: 'cloud', route: 'data', color: 'primary' },
    { label: 'تنظیمات', icon: 'settings', route: 'settings', color: 'info' },
  ];
  const grid = h('div.quick-grid');
  items.forEach(it => {
    const b = h('button.quick-item', { type: 'button', onclick: () => navigate(it.route, it.params) });
    b.innerHTML = `<span class="qi-ic ${it.color}">${icon(it.icon, 20)}</span><span>${E(it.label)}</span>`;
    grid.appendChild(b);
  });
  return grid;
}

/* ================================================================== */
/*                    داشبوردهای اختصاصی هر نقش                        */
/* ================================================================== */

function roleQuickGrid(items) {
  const grid = h('div.quick-grid');
  items.forEach(it => {
    const b = h('button.quick-item', { type: 'button', onclick: () => navigate(it.route, it.params) });
    b.innerHTML = `<span class="qi-ic ${it.color}">${icon(it.icon, 20)}</span><span>${E(it.label)}</span>`;
    grid.appendChild(b);
  });
  return grid;
}

/* ---------------- نقش فروشنده ---------------- */
function salesRoleDashboard(st, k) {
  const page = h('div.page');
  page.appendChild(pageHeader('داشبورد فروش', {
    icon: 'cart',
    subtitle: `نمای اختصاصی نقش «${USER_ROLES.sales.label}» — ${st.company.name}`,
    actions: [
      btn('فاکتور فروش جدید', { icon: 'cart', variant: 'primary', onClick: () => navigate('doc-form', { type: 'sale', new: 1 }) }),
      btn('پیش‌فاکتور', { icon: 'file', variant: 'soft', onClick: () => navigate('doc-form', { type: 'proforma', new: 1 }) }),
    ],
  }));

  page.appendChild(statGrid([
    kpi({ title: 'فروش این ماه', value: money(k.month.net), sub: `${L(k.month.count)} فاکتور`, trend: k.month.growth, icon: 'cart', color: 'primary', spark: sparkline(k.trend.map(t => t.sale), '#2f6df6'), onClick: () => navigate('report-sales') }),
    kpi({ title: 'فروش امروز', value: money(k.today.total), sub: `${L(k.today.count)} فاکتور`, icon: 'cash', color: 'info', onClick: () => navigate('sale') }),
    kpi({ title: 'فروش سال جاری', value: money(k.year.net), sub: `${L(k.year.count)} فاکتور`, icon: 'report', color: 'purple', onClick: () => navigate('report-sales') }),
    kpi({ title: 'مطالبات از مشتریان', value: money(k.receivable), sub: 'کل مانده بدهکاران', icon: 'users', color: 'warning', onClick: () => navigate('finance') }),
  ], 4));

  const row = h('div.grid-2');
  row.appendChild(card('فروش روزانه (۱۴ روز اخیر)',
    h('div', { html: lineChart(k.daily.map(d => d.label), [{ label: 'فروش روزانه', data: k.daily.map(d => d.sale), color: '#2f6df6' }], { height: 230 }) })));
  row.appendChild(card('مشتریان برتر ماه',
    k.topCustomers.length
      ? h('div.mini-list', {}, k.topCustomers.map(c => h('div.mini-item', {
          onclick: () => navigate('customers'),
          html: `<span class="mi-ic">${icon('users', 16)}</span><span class="mi-body"><b>${E(c.name)}</b><small>${L(c.count)} فاکتور • میانگین ${money(c.avg)}</small></span><span class="mi-side">${money(c.net)}</span>`,
        })))
      : emptyState('داده‌ای وجود ندارد', { icon: 'users' }),
    { actions: [btn('مشتریان', { size: 'sm', variant: 'ghost', onClick: () => navigate('customers') })] }));
  page.appendChild(row);

  const row2 = h('div.grid-2');
  row2.appendChild(card('پرفروش‌ترین کالاهای ماه',
    k.topProducts.length
      ? h('div', { html: hbarChart(k.topProducts.map(p => ({ label: p.name, value: p.net, color: '#0ca678' })), { max: 6 }) })
      : emptyState('داده‌ای وجود ندارد', { icon: 'tag' }),
    { actions: [btn('عملکرد کالاها', { size: 'sm', variant: 'ghost', onClick: () => navigate('report-products') })] }));

  const saleDocs = k.recentDocs.filter(d => ['sale', 'sale_return', 'proforma'].includes(d.type));
  row2.appendChild(card('آخرین اسناد فروش',
    saleDocs.length
      ? h('div.mini-list', {}, saleDocs.map(d => h('div.mini-item', {
          onclick: () => navigate('doc-form', { type: d.type, view: d.id }),
          html: `<span class="mi-ic">${icon((DOC_TYPES[d.type] || {}).icon || 'file', 16)}</span><span class="mi-body"><b>${E(d.docNumber)} — ${E(repo.partyName(d.partyId))}</b><small>${E((DOC_TYPES[d.type] || {}).label || d.type)} • ${L(d.date)}</small></span><span class="mi-side">${money(d.calc.total)}</span>`,
        })))
      : emptyState('هنوز فاکتوری صادر نشده است', { icon: 'invoice' }),
    { actions: [btn('فهرست فاکتورها', { size: 'sm', variant: 'ghost', onClick: () => navigate('sale') })] }));
  page.appendChild(row2);

  // چک‌های دریافتی نزدیک سررسید (هماهنگی وصول)
  const due = listCheques({ kind: 'receivable', dueWithin: 14 }).slice(0, 6);
  if (due.length) {
    page.appendChild(card('چک‌های دریافتی با سررسید تا ۱۴ روز آینده',
      h('div.mini-list', {}, due.map(c => h('div.mini-item', {
        onclick: () => navigate('cheques'),
        html: `<span class="mi-ic" style="background:var(--warning-soft);color:var(--warning)">${icon('clock', 16)}</span>
               <span class="mi-body"><b>چک ${E(c.chequeNo || c.docNumber)} — ${E(repo.partyName(c.partyId))}</b><small>سررسید ${L(c.dueDate)} • ${E((CHEQUE_STATUS[c.status] || {}).label || c.status)}${c.bank ? ' • ' + E(c.bank) : ''}</small></span>
               <span class="mi-side">${money(c.amount)}</span>`,
      }))),
      { actions: [btn('همه چک‌ها', { size: 'sm', variant: 'ghost', onClick: () => navigate('cheques') })] }));
  }

  // کالاهای رو به اتمام — اطلاع‌رسانی برای هماهنگی با خرید
  if (k.lowStock.length) {
    page.appendChild(card('کالاهای رو به اتمام (جهت هماهنگی با خرید)',
      h('div.mini-list', {}, k.lowStock.slice(0, 6).map(p => h('div.mini-item', {
        html: `<span class="mi-ic">${icon('alert', 16)}</span><span class="mi-body"><b>${E(p.name)}</b><small>${E(p.code || '')} • نقطه سفارش: ${qtyFmt(p.reorderPoint || 0)}</small></span><span class="mi-side">${statusBadge(p.status)}<br><small class="mut">${qtyFmt(p.qty)} ${E(p.unit || '')}</small></span>`,
      }))),
      { actions: [btn('کالاها', { size: 'sm', variant: 'ghost', onClick: () => navigate('products') })] }));
  }

  page.appendChild(card('دسترسی سریع', roleQuickGrid([
    { label: 'فاکتور فروش', icon: 'cart', route: 'doc-form', params: { type: 'sale', new: 1 }, color: 'primary' },
    { label: 'پیش‌فاکتور', icon: 'file', route: 'doc-form', params: { type: 'proforma', new: 1 }, color: 'info' },
    { label: 'مرجوعی فروش', icon: 'back', route: 'doc-form', params: { type: 'sale_return', new: 1 }, color: 'warning' },
    { label: 'مشتری جدید', icon: 'users', route: 'customers', params: { new: 1 }, color: 'success' },
    { label: 'دریافت از مشتری', icon: 'cash', route: 'finance', params: { new: 'receipt' }, color: 'success' },
    { label: 'چک‌ها', icon: 'clock', route: 'cheques', color: 'purple' },
  ])));
  return page;
}

/* ---------------- نقش انباردار ---------------- */
function warehouseRoleDashboard(st, k) {
  const page = h('div.page');
  const today = jFormat(new Date());
  const monthStart = today.slice(0, 7) + '/01';
  const mvAll = query.all('movements');
  const mvToday = mvAll.filter(m => m.date === today);
  const inC = mvToday.filter(m => toNumber(m.qty) > 0).length;
  const outC = mvToday.filter(m => toNumber(m.qty) < 0).length;

  page.appendChild(pageHeader('داشبورد انبار', {
    icon: 'warehouse',
    subtitle: `نمای اختصاصی نقش «${USER_ROLES.warehouse.label}» — ${st.company.name}`,
    actions: [
      btn('رسید انبار', { icon: 'download', variant: 'primary', onClick: () => navigate('stock-ops', { tab: 'receipt' }) }),
      btn('حواله انبار', { icon: 'upload', variant: 'soft', onClick: () => navigate('stock-ops', { tab: 'issue' }) }),
    ],
  }));

  page.appendChild(statGrid([
    kpi({ title: 'ارزش موجودی انبار', value: money(k.inventory.value), sub: `${L(k.inventory.count)} قلم کالا`, icon: 'box', color: 'primary', onClick: () => navigate('report-inventory') }),
    kpi({ title: 'اقلام رو به اتمام/ناموجود', value: L(k.lowStock.length), sub: 'نیازمند اقدام سفارش', icon: 'alert', color: k.lowStock.length ? 'danger' : 'success', onClick: () => navigate('inventory', { low: 1 }) }),
    kpi({ title: 'گردش امروز', value: L(inC + outC), sub: `${L(inC)} ورود / ${L(outC)} خروج`, icon: 'swap', color: 'info', onClick: () => navigate('inventory') }),
    kpi({ title: 'حواله‌های فروش این ماه', value: L(mvAll.filter(m => m.type === 'sale' && String(m.date) >= monthStart).length), sub: 'ردیف گردش فروش', icon: 'cart', color: 'purple', onClick: () => navigate('inventory') }),
  ], 4));

  const row = h('div.grid-2');
  row.appendChild(card('اقلام نیازمند تأمین',
    k.lowStock.length
      ? h('div.mini-list', {}, k.lowStock.map(p => h('div.mini-item', {
          onclick: () => navigate('inventory', { q: p.code }),
          html: `<span class="mi-ic" style="${p.status === 'out' ? 'background:var(--danger-soft);color:var(--danger)' : ''}">${icon('alert', 16)}</span>
                 <span class="mi-body"><b>${E(p.name)}</b><small>${E(p.code || '')} • نقطه سفارش: ${qtyFmt(p.reorderPoint || 0)}</small></span>
                 <span class="mi-side">${statusBadge(p.status)}<br><small class="mut">${qtyFmt(p.qty)} ${E(p.unit || '')}</small></span>`,
        })))
      : emptyState('همه کالاها موجودی کافی دارند 🎉', { icon: 'check' }),
    { actions: [btn('موجودی کالا', { size: 'sm', variant: 'ghost', onClick: () => navigate('inventory') })] }));

  const topVal = inventoryList({ onlyStock: true }).sort((a, b) => toNumber(b.value) - toNumber(a.value)).slice(0, 8);
  row.appendChild(card('ارزشمندترین کالاهای موجود',
    topVal.length
      ? h('div', { html: hbarChart(topVal.map(p => ({ label: p.name, value: p.value, color: '#2f6df6' })), { max: 8 }) })
      : emptyState('داده‌ای وجود ندارد', { icon: 'box' }),
    { actions: [btn('گزارش موجودی', { size: 'sm', variant: 'ghost', onClick: () => navigate('report-inventory') })] }));
  page.appendChild(row);

  // آخرین گردش‌های انبار
  const recentMv = [...mvAll].sort((a, b) => String(b.date + '|' + (b.ts || '')).localeCompare(String(a.date + '|' + (a.ts || '')))).slice(0, 8);
  page.appendChild(card('آخرین گردش‌های انبار',
    recentMv.length
      ? h('table.dt', { html: `<thead><tr><th class="c">تاریخ</th><th class="l">کالا</th><th class="l">نوع گردش</th><th class="c">انبار</th><th class="n">تعداد</th></tr></thead>
        <tbody>${recentMv.map(m => {
          const p = repo.product(m.productId);
          const t = MOVEMENT_TYPES[m.type] || { label: m.type };
          return `<tr><td class="c num">${L(m.date)}</td><td class="l">${E(p ? p.name : '—')}</td><td class="l">${E(t.label)}</td><td class="c">${E(repo.warehouseName(m.warehouseId))}</td>
            <td class="n num" style="color:${toNumber(m.qty) >= 0 ? 'var(--success)' : 'var(--danger)'}">${qtyFmt(m.qty)}</td></tr>`;
        }).join('')}</tbody>` })
      : emptyState('هنوز گردشی ثبت نشده است', { icon: 'swap' }),
    { actions: [btn('کاردکس و گردش‌ها', { size: 'sm', variant: 'ghost', onClick: () => navigate('movements') })] }));

  // برگه‌های تولید باز
  const openOrders = query.where('production', o => ['draft', 'confirmed'].includes(o.status)).slice(0, 5);
  if (openOrders.length) {
    page.appendChild(card('برگه‌های تولید باز',
      h('div.mini-list', {}, openOrders.map(o => h('div.mini-item', {
        onclick: () => navigate('production'),
        html: `<span class="mi-ic">${icon('factory', 16)}</span><span class="mi-body"><b>${E(o.docNumber || o.id)}</b><small>${L(o.date || '')}</small></span><span class="mi-side">${statusBadge(o.status)}</span>`,
      }))),
      { actions: [btn('مدیریت تولید', { size: 'sm', variant: 'ghost', onClick: () => navigate('production') })] }));
  }

  page.appendChild(card('دسترسی سریع', roleQuickGrid([
    { label: 'رسید انبار', icon: 'download', route: 'stock-ops', params: { tab: 'receipt' }, color: 'primary' },
    { label: 'حواله انبار', icon: 'upload', route: 'stock-ops', params: { tab: 'issue' }, color: 'warning' },
    { label: 'انتقال بین انبار', icon: 'swap', route: 'stock-ops', params: { tab: 'transfer' }, color: 'info' },
    { label: 'انبارگردانی', icon: 'check', route: 'stocktake', color: 'success' },
    { label: 'موجودی کالا', icon: 'box', route: 'inventory', color: 'primary' },
    { label: 'گزارش موجودی', icon: 'report', route: 'report-inventory', color: 'purple' },
  ])));
  return page;
}

/* ---------------- نقش مشاهده‌گر ---------------- */
function viewerRoleDashboard(st, k) {
  const page = h('div.page');
  page.appendChild(pageHeader('داشبورد کلی', {
    icon: 'dashboard',
    subtitle: `نمای فقط‌خواندنی (نقش: ${USER_ROLES.viewer.label}) — ${st.company.name}`,
  }));

  page.appendChild(statGrid([
    kpi({ title: 'فروش این ماه', value: money(k.month.net), sub: `${L(k.month.count)} فاکتور`, trend: k.month.growth, icon: 'cart', color: 'primary', onClick: () => navigate('report-sales') }),
    kpi({ title: 'سود خالص این ماه', value: money(k.month.profit), sub: `حاشیه ${percent(k.month.margin, 1)}`, icon: 'chart', color: k.month.profit >= 0 ? 'success' : 'danger', onClick: () => navigate('report-pnl') }),
    kpi({ title: 'مطالبات از مشتریان', value: money(k.receivable), sub: 'کل مانده بدهکاران', icon: 'users', color: 'warning', onClick: () => navigate('report-accounts') }),
    kpi({ title: 'بدهی به تأمین‌کنندگان', value: money(k.payable), sub: 'کل مانده بستانکاران', icon: 'building', color: 'danger', onClick: () => navigate('report-accounts') }),
  ], 4));

  const row = h('div.grid-2');
  row.appendChild(card('روند فروش و سود (۶ ماه اخیر)',
    h('div', { html: lineChart(k.trend.map(t => t.label.replace(/ \d+$/, '')), [
      { label: 'فروش خالص', data: k.trend.map(t => t.sale), color: '#2f6df6' },
      { label: 'سود', data: k.trend.map(t => t.profit), color: '#0ca678' },
    ], { height: 250 }) })));
  const catData = (k.salesByCategory || []).slice(0, 7);
  row.appendChild(card('ترکیب فروش ماه بر اساس دسته‌بندی',
    catData.length
      ? h('div', { html: donutChart(catData, { centerText: money(catData.reduce((a, b) => a + b.value, 0), { noSymbol: true }), centerSub: 'جمع فروش ماه' }) })
      : emptyState('فروشی در این ماه ثبت نشده است', { icon: 'chart' })));
  page.appendChild(row);

  page.appendChild(card('پرفروش‌ترین کالاهای ماه',
    k.topProducts.length
      ? h('div', { html: hbarChart(k.topProducts.map(p => ({ label: p.name, value: p.net, color: '#7048e8' })), { max: 6 }) })
      : emptyState('داده‌ای وجود ندارد', { icon: 'tag' }),
    { actions: [btn('گزارش کالاها', { size: 'sm', variant: 'ghost', onClick: () => navigate('report-products') })] }));

  page.appendChild(h('div.alert-box.a-info', {
    html: `<span class="ab-ic">${icon('info', 18)}</span><span class="ab-text">سطح دسترسی شما <b>فقط مشاهده</b> است؛ امکان ایجاد یا تغییر اسناد وجود ندارد. برای دسترسی بیشتر با مدیر سامانه تماس بگیرید.</span>`,
  }, []));
  return page;
}
