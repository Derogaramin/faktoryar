/**
 * فاکتوریار — نمای داشبورد مدیریتی
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { settings, repo } from '../data/db.js';
import { money, qty as qtyFmt, percent } from '../utils/numbers.js';
import { pageHeader, card, kpi, statGrid, statusBadge, btn, emptyState, L } from '../ui/components.js';
import { lineChart, donutChart, hbarChart, sparkline } from '../utils/charts.js';
import { dashboardKPIs } from '../reports/index.js';
import { navigate } from '../router.js';
import { DOC_TYPES } from '../data/defaults.js';

const E = escapeHtml;

export default async function dashboardView() {
  const st = settings();
  const k = dashboardKPIs();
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
        onclick: () => navigate('report-accounts', { party: c.key }),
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
