/**
 * فاکتوریار — مرکز گزارش‌گیری
 * گزارش‌ها: سود و زیان، فروش، خرید، موجودی، حساب اشخاص، عملکرد کالاها، مالیات، گردش نقدی، تولید
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, settings } from '../data/db.js';
import { money, qty as qtyFmt, toNumber, round, percent, num } from '../utils/numbers.js';
import { jFormat, monthRange, yearRange, addDays, jMonthLabel } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, badge, datePicker, notify, emptyState, statGrid, kpi, L, modal, statusBadge } from '../ui/components.js';
import * as R from '../reports/index.js';
import { partyStatement, agingReport, accountsSummary, cashFlow, vatSummary, partiesWithBalance } from '../domain/finance.js';
import { getStock } from '../domain/inventory.js';
import { exportRowsCSV, exportRowsXML, exportRowsToXLSX } from '../services/io.js';
import { lineChart, barChart, donutChart, hbarChart } from '../utils/charts.js';
import { vatReport, quarterlyTransactions } from '../reports/tax-reports.js';
import { DOC_TYPES, EXPENSE_CATEGORIES } from '../data/defaults.js';
import { navigate } from '../router.js';

const E = escapeHtml;

/* ================================================================== */
/*                          پوسته مشترک گزارش                          */
/* ================================================================== */

function reportShell({ title, subtitle, icon: ic, breadcrumb, defaultFrom, defaultTo, builder }) {
  const page = h('div.page');
  const mr = monthRange(new Date());
  const state = { from: defaultFrom !== undefined ? defaultFrom : mr.from, to: defaultTo !== undefined ? defaultTo : mr.to, extra: {} };

  function render() {
    page.innerHTML = '';
    page.appendChild(pageHeader(title, { icon: ic, subtitle, breadcrumb }));

    const fromDp = datePicker({ value: state.from });
    const toDp = datePicker({ value: state.to });
    fromDp.querySelector('input').addEventListener('change', () => { state.from = fromDp.dataset.dateValue; refresh(); });
    toDp.querySelector('input').addEventListener('change', () => { state.to = toDp.dataset.dateValue; refresh(); });

    const presets = h('div.btn-group');
    [
      { label: 'امروز', f: () => { const t = jFormat(new Date()); return [t, t]; } },
      { label: 'این ماه', f: () => { const r = monthRange(new Date()); return [r.from, r.to]; } },
      { label: 'ماه قبل', f: () => { const r = R.previousMonthRange(new Date()); return [r.from, r.to]; } },
      { label: 'امسال', f: () => { const r = yearRange(new Date()); return [r.from, r.to]; } },
      { label: '۳ ماه اخیر', f: () => [addDays(jFormat(new Date()), -90), jFormat(new Date())] },
      { label: 'همه', f: () => ['1390/01/01', jFormat(addDays(jFormat(new Date()), 365))] },
    ].forEach(p => presets.appendChild(btn(p.label, {
      size: 'sm', variant: 'ghost',
      onClick: () => { const [f, t] = p.f(); state.from = f; state.to = t; render(); },
    })));

    page.appendChild(toolbar([
      h('div.date-filter', {}, [h('label', { text: 'از تاریخ' }), fromDp, h('label', { text: 'تا تاریخ' }), toDp, presets]),
      { type: 'spacer' },
      ...(builder.filters ? builder.filters(state, () => render()) : []),
      {
        type: 'group', items: [
          { label: 'چاپ', icon: 'print', variant: 'ghost', size: 'sm', onClick: () => doPrint() },
          { label: 'PDF', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doPdf() },
          { label: 'CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('csv') },
          { label: 'اکسل', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('xlsx') },
          { label: 'XML', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('xml') },
        ],
      },
    ]));

    const content = h('div.stack');
    page.appendChild(content);
    const res = builder.render(content, state);
    state._res = res;
  }

  function tableSpec() {
    const spec = builder.printSpec ? builder.printSpec(state) : null;
    return spec;
  }

  function doPrint() {
    const spec = tableSpec();
    if (!spec) { notify.info('این گزارش قالب چاپی ندارد'); return; }
    import('../services/print.js').then(({ printReport }) => printReport({ ...spec, title, subtitle: `بازه: ${state.from} تا ${state.to}` }));
  }

  async function doPdf() {
    const spec = tableSpec();
    if (!spec) { notify.info('این گزارش قالب PDF ندارد'); return; }
    const { genericDocHTML, exportPDF } = await import('../services/print.js');
    await exportPDF(genericDocHTML(title, { ...spec, subtitle: `بازه: ${state.from} تا ${state.to}` }), `report-${ic}`);
    notify.success('فایل PDF ساخته شد');
  }

  function doExport(kind) {
    const rows = builder.exportRows ? builder.exportRows(state) : null;
    if (!rows || !rows.length) { notify.warn('داده‌ای برای خروجی وجود ندارد'); return; }
    const cols = Object.keys(rows[0]).map(k => ({ key: k, label: k }));
    try {
      if (kind === 'csv') exportRowsCSV(rows, cols, `${ic}-report.csv`);
      else if (kind === 'xlsx') exportRowsToXLSX(rows, cols, title);
      else exportRowsXML(rows, title);
      notify.success('خروجی دانلود شد');
    } catch (e) { notify.error(e.message); }
  }

  function refresh() { render(); }
  render();
  return page;
}

function tbl(container, columns, rows, opts = {}) {
  const t = dataTable({ columns, rows, pageSize: opts.pageSize || 25, dense: opts.dense !== false, sortKey: opts.sortKey || null, sortDir: opts.sortDir || -1, empty: opts.empty || 'داده‌ای در این بازه یافت نشد', summary: opts.summary || null, onRowClick: opts.onRowClick, actions: opts.actions });
  container.appendChild(card(opts.title || null, t.el, opts.cardOpts || {}));
  return t;
}

/* ================================================================== */
/*                            سود و زیان                               */
/* ================================================================== */

export function pnlView(params = {}) {
  return reportShell({
    title: 'صورت سود و زیان', icon: 'chart',
    subtitle: 'درآمد، بهای تمام‌شده، هزینه‌ها و سود خالص دوره',
    breadcrumb: ['گزارش‌ها', 'سود و زیان'],
    builder: {
      render(container, state) {
        const p = R.profitAndLoss({ from: state.from, to: state.to });
        container.appendChild(statGrid([
          kpi({ title: 'فروش خالص', value: money(p.netSales), sub: `${L(p.saleCount)} فاکتور • میانگین ${money(p.avgInvoice)}`, icon: 'cart', color: 'primary' }),
          kpi({ title: 'سود ناخالص', value: money(p.grossProfit), sub: `حاشیه ${percent(p.grossMargin, 1)}`, icon: 'chart', color: p.grossProfit >= 0 ? 'success' : 'danger' }),
          kpi({ title: 'هزینه‌های دوره', value: money(p.totalExpenses), sub: `${L(p.expenseRows.length)} دسته هزینه`, icon: 'wallet', color: 'warning' }),
          kpi({ title: 'سود (زیان) خالص', value: money(p.netProfit), sub: `حاشیه ${percent(p.netMargin, 1)}`, icon: p.netProfit >= 0 ? 'arrowUp' : 'arrowDown', color: p.netProfit >= 0 ? 'success' : 'danger' }),
        ], 4));

        // صورت‌حساب
        const gl = R.generalLedgerSummary({ from: state.from, to: state.to });
        container.appendChild(card('صورت سود و زیان دوره', h('table.dt', {
          html: `<thead><tr><th class="l">شرح</th><th class="n">مبلغ (${E(settings().locale.currency)})</th><th class="n">٪ از فروش</th></tr></thead>
          <tbody>${gl.rows.map(r => `<tr${r.kind === 'total' || r.kind === 'grand' ? ' style="background:var(--primary-soft);font-weight:800"' : ''}>
            <td class="l">${r.kind === 'total' || r.kind === 'grand' ? '<b>' + E(r.label) + '</b>' : E(r.label)}</td>
            <td class="n num" style="color:${r.value < 0 ? 'var(--danger)' : r.kind === 'grand' ? (r.value >= 0 ? 'var(--success)' : 'var(--danger)') : 'inherit'}">${r.value < 0 ? '(' + money(Math.abs(r.value), { noSymbol: true }) + ')' : money(r.value, { noSymbol: true })}</td>
            <td class="n num mut">${p.netSales ? L(Math.round(Math.abs(r.value) / p.netSales * 1000) / 10) + '٪' : '—'}</td></tr>`).join('')}</tbody>`,
        })));

        // نمودارها
        const trend = R.monthlyTrend(12);
        container.appendChild(card('روند ماهانه فروش، هزینه و سود', h('div', {
          html: lineChart(trend.map(t => t.label.replace(/ \d+$/, '')), [
            { label: 'فروش خالص', data: trend.map(t => t.sale), color: '#2f6df6' },
            { label: 'بهای تمام‌شده', data: trend.map(t => t.cogs), color: '#f59f00' },
            { label: 'هزینه‌ها', data: trend.map(t => t.expense), color: '#e8590c' },
            { label: 'سود', data: trend.map(t => t.profit), color: '#0ca678' },
          ], { height: 300 }),
        })));

        const row = h('div.grid-2');
        row.appendChild(card('ترکیب هزینه‌ها', p.expenseRows.length
          ? h('div', { html: donutChart(p.expenseRows.map(e => ({ label: e.label, value: e.value })), { centerText: money(p.totalExpenses, { noSymbol: true }), centerSub: 'جمع هزینه' }) })
          : emptyState('هزینه‌ای ثبت نشده است')));
        row.appendChild(card('اطلاعات تکمیلی دوره', h('div.kv-list', {
          html: [
            ['فروش ناخالص', money(p.grossSales)], ['برگشت از فروش', money(p.salesReturns)],
            ['تخفیفات', money(p.salesDiscount)], ['بهای کالای فروش‌رفته', money(p.cogs)],
            ['سود عملیاتی', money(p.operatingProfit)], ['درآمد متفرقه', money(p.otherIncomeTotal)],
            ['برگه‌های تولید', `${L(p.productionCount)} • بهای تولید ${money(p.productionCost)}`],
            ['نقطه سربه‌سر (نسبت هزینه به سود ناخالص)', percent(p.breakEvenRatio, 0)],
            ['گردش نقدی دوره', `ورودی ${money(p.cash.inflow)} / خروجی ${money(p.cash.outflow)}`],
            ['مالیات ارزش افزوده قابل پرداخت', money(p.vat.payable)],
          ].map(([k, v]) => `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`).join(''),
        })));
        container.appendChild(row);
        return p;
      },
      printSpec: state => {
        const gl = R.generalLedgerSummary({ from: state.from, to: state.to });
        return {
          columns: [{ label: 'شرح', align: 'left', value: r => E(r.label) }, { label: 'مبلغ', align: 'right', value: r => money(r.value, { noSymbol: true }) }],
          rows: gl.rows, sign: true,
        };
      },
      exportRows: state => R.generalLedgerSummary({ from: state.from, to: state.to }).rows.map(r => ({ 'شرح': r.label, 'مبلغ': r.value, 'نوع': r.kind })),
    },
  });
}

/* ================================================================== */
/*                            گزارش فروش                              */
/* ================================================================== */

export function salesReportView(params = {}) {
  let groupBy = params.group || 'month';
  return reportShell({
    title: 'گزارش فروش', icon: 'report',
    subtitle: 'تحلیل فروش بر اساس زمان، مشتری، کالا و انبار',
    breadcrumb: ['گزارش‌ها', 'خلاصه فروش'],
    builder: {
      filters: (state, rerender) => [h('div.mini-select', {}, [
        h('label', { text: 'گروه‌بندی' }),
        (() => {
          const s = h('select.inp');
          [['month', 'ماهانه'], ['day', 'روزانه'], ['party', 'مشتری'], ['product', 'کالا'], ['warehouse', 'انبار']].forEach(([v, l]) => {
            const o = h('option', { value: v, text: l }); if (v === groupBy) o.selected = true; s.appendChild(o);
          });
          s.addEventListener('change', () => { groupBy = s.value; rerender(); });
          return s;
        })(),
      ])],
      render(container, state) {
        const rep = R.salesReport({ from: state.from, to: state.to, groupBy });
        container.appendChild(statGrid([
          kpi({ title: 'فروش خالص', value: money(rep.totals.net), sub: `${L(rep.totals.count)} فاکتور`, icon: 'cart', color: 'primary' }),
          kpi({ title: 'سود ناخالص', value: money(rep.totals.profit), sub: `حاشیه ${percent(rep.totals.margin, 1)}`, icon: 'chart', color: 'success' }),
          kpi({ title: 'تخفیفات اعطاشده', value: money(rep.totals.discount), sub: `${percent(rep.totals.gross ? rep.totals.discount / rep.totals.gross * 100 : 0, 1)} از فروش`, icon: 'percent', color: 'warning' }),
          kpi({ title: 'مالیات ارزش افزوده', value: money(rep.totals.vat), sub: 'قابل پرداخت به دارایی', icon: 'percent', color: 'info' }),
        ], 4));

        container.appendChild(card('نمودار', h('div', {
          html: ['day', 'month'].includes(groupBy)
            ? lineChart(rep.rows.map(r => r.label), [
              { label: 'فروش خالص', data: rep.rows.map(r => r.net), color: '#2f6df6' },
              { label: 'بهای تمام‌شده', data: rep.rows.map(r => r.cogs), color: '#f59f00' },
              { label: 'سود', data: rep.rows.map(r => r.profit), color: '#0ca678' },
            ], { height: 280 })
            : hbarChart(rep.rows.map(r => ({ label: r.label, value: r.net })), { max: 12 }),
        })));

        tbl(container, [
          { key: 'label', label: { day: 'تاریخ', month: 'ماه', year: 'سال', party: 'مشتری', product: 'کالا', warehouse: 'انبار' }[groupBy] || 'گروه', align: 'left', value: r => `<b>${E(r.label)}</b>` },
          { key: 'count', label: 'تعداد سند', align: 'center', width: '96px', value: r => L(r.count) },
          { key: 'qty', label: 'مقدار', align: 'right', width: '92px', value: r => qtyFmt(r.qty) },
          { key: 'gross', label: 'جمع ناخالص', align: 'right', width: '126px', value: r => money(r.gross, { noSymbol: true }) },
          { key: 'discount', label: 'تخفیف', align: 'right', width: '116px', value: r => r.discount ? money(r.discount, { noSymbol: true }) : '—' },
          { key: 'net', label: 'فروش خالص', align: 'right', width: '132px', value: r => `<b>${money(r.net, { noSymbol: true })}</b>` },
          { key: 'vat', label: 'مالیات', align: 'right', width: '112px', value: r => money(r.vat, { noSymbol: true }) },
          { key: 'cogs', label: 'بهای تمام‌شده', align: 'right', width: '128px', value: r => money(r.cogs, { noSymbol: true }) },
          { key: 'profit', label: 'سود ناخالص', align: 'right', width: '130px', value: r => `<b style="color:${r.profit >= 0 ? 'var(--success)' : 'var(--danger)'}">${money(r.profit, { noSymbol: true })}</b>` },
          { key: 'margin', label: 'حاشیه سود', align: 'center', width: '96px', value: r => `<span class="badge b-${r.margin > 30 ? 'success' : r.margin > 10 ? 'warning' : 'danger'}">${L(Math.round(r.margin))}٪</span>` },
        ], rep.rows, {
          title: 'جزئیات فروش',
          sortKey: 'net',
          summary: ['جمع کل', L(rep.totals.count), qtyFmt(rep.totals.qty), money(rep.totals.gross, { noSymbol: true }), money(rep.totals.discount, { noSymbol: true }), money(rep.totals.net, { noSymbol: true }), money(rep.totals.vat, { noSymbol: true }), money(rep.totals.cogs, { noSymbol: true }), money(rep.totals.profit, { noSymbol: true }), L(Math.round(rep.totals.margin)) + '٪'],
        });
        return rep;
      },
      printSpec: state => {
        const rep = R.salesReport({ from: state.from, to: state.to, groupBy });
        return {
          columns: [
            { label: 'گروه', align: 'left', value: r => E(r.label) },
            { label: 'تعداد', align: 'center', value: r => L(r.count) },
            { label: 'فروش خالص', align: 'right', value: r => money(r.net, { noSymbol: true }) },
            { label: 'بهای تمام‌شده', align: 'right', value: r => money(r.cogs, { noSymbol: true }) },
            { label: 'سود', align: 'right', value: r => money(r.profit, { noSymbol: true }) },
            { label: 'حاشیه', align: 'center', value: r => L(Math.round(r.margin)) + '٪' },
          ],
          rows: rep.rows,
          totals: ['جمع', L(rep.totals.count), money(rep.totals.net, { noSymbol: true }), money(rep.totals.cogs, { noSymbol: true }), money(rep.totals.profit, { noSymbol: true }), L(Math.round(rep.totals.margin)) + '٪'],
          sign: true,
        };
      },
      exportRows: state => R.salesReport({ from: state.from, to: state.to, groupBy }).rows.map(r => ({ 'گروه': r.label, 'تعداد سند': r.count, 'مقدار': r.qty, 'جمع ناخالص': r.gross, 'تخفیف': r.discount, 'فروش خالص': r.net, 'مالیات': r.vat, 'بهای تمام‌شده': r.cogs, 'سود': r.profit, 'حاشیه سود': Math.round(r.margin) })),
    },
  });
}

/* ================================================================== */
/*                            گزارش خرید                              */
/* ================================================================== */

export function purchaseReportView(params = {}) {
  let groupBy = params.group || 'month';
  return reportShell({
    title: 'گزارش خرید', icon: 'truck', subtitle: 'تحلیل خرید بر اساس زمان، تأمین‌کننده و کالا',
    breadcrumb: ['گزارش‌ها', 'خلاصه خرید'],
    builder: {
      filters: (state, rerender) => [h('div.mini-select', {}, [
        h('label', { text: 'گروه‌بندی' }),
        (() => { const s = h('select.inp'); [['month', 'ماهانه'], ['day', 'روزانه'], ['party', 'تأمین‌کننده'], ['product', 'کالا']].forEach(([v, l]) => { const o = h('option', { value: v, text: l }); if (v === groupBy) o.selected = true; s.appendChild(o); }); s.addEventListener('change', () => { groupBy = s.value; rerender(); }); return s; })(),
      ])],
      render(container, state) {
        const rep = R.purchaseReport({ from: state.from, to: state.to, groupBy });
        container.appendChild(statGrid([
          kpi({ title: 'جمع خرید خالص', value: money(rep.totals.net), sub: `${L(rep.totals.count)} فاکتور`, icon: 'truck', color: 'primary' }),
          kpi({ title: 'با مالیات', value: money(rep.totals.total), sub: `مالیات: ${money(rep.totals.vat)}`, icon: 'percent', color: 'info' }),
          kpi({ title: 'تخفیفات دریافتی', value: money(rep.totals.discount), sub: 'از تأمین‌کنندگان', icon: 'percent', color: 'success' }),
          kpi({ title: 'مقدار خریداری‌شده', value: qtyFmt(rep.totals.qty), sub: 'جمع واحدها', icon: 'box', color: 'warning' }),
        ], 4));
        container.appendChild(card('نمودار', h('div', {
          html: ['day', 'month'].includes(groupBy)
            ? barChart(rep.rows.map(r => r.label), [{ label: 'خرید خالص', data: rep.rows.map(r => r.net), color: '#12b886' }], { height: 260 })
            : hbarChart(rep.rows.map(r => ({ label: r.label, value: r.net })), { max: 12 }),
        })));
        tbl(container, [
          { key: 'label', label: 'گروه', align: 'left', value: r => `<b>${E(r.label)}</b>` },
          { key: 'count', label: 'تعداد سند', align: 'center', width: '96px', value: r => L(r.count) },
          { key: 'qty', label: 'مقدار', align: 'right', width: '92px', value: r => qtyFmt(r.qty) },
          { key: 'gross', label: 'جمع ناخالص', align: 'right', width: '126px', value: r => money(r.gross, { noSymbol: true }) },
          { key: 'discount', label: 'تخفیف', align: 'right', width: '116px', value: r => r.discount ? money(r.discount, { noSymbol: true }) : '—' },
          { key: 'net', label: 'خرید خالص', align: 'right', width: '132px', value: r => `<b>${money(r.net, { noSymbol: true })}</b>` },
          { key: 'vat', label: 'مالیات', align: 'right', width: '112px', value: r => money(r.vat, { noSymbol: true }) },
          { key: 'total', label: 'جمع کل', align: 'right', width: '132px', value: r => money(r.total, { noSymbol: true }) },
        ], rep.rows, {
          title: 'جزئیات خرید', sortKey: 'net',
          summary: ['جمع', L(rep.totals.count), qtyFmt(rep.totals.qty), money(rep.totals.gross, { noSymbol: true }), money(rep.totals.discount, { noSymbol: true }), money(rep.totals.net, { noSymbol: true }), money(rep.totals.vat, { noSymbol: true }), money(rep.totals.total, { noSymbol: true })],
        });
        return rep;
      },
      printSpec: state => {
        const rep = R.purchaseReport({ from: state.from, to: state.to, groupBy });
        return {
          columns: [{ label: 'گروه', align: 'left', value: r => E(r.label) }, { label: 'تعداد', align: 'center', value: r => L(r.count) }, { label: 'خرید خالص', align: 'right', value: r => money(r.net, { noSymbol: true }) }, { label: 'مالیات', align: 'right', value: r => money(r.vat, { noSymbol: true }) }, { label: 'جمع کل', align: 'right', value: r => money(r.total, { noSymbol: true }) }],
          rows: rep.rows, totals: ['جمع', L(rep.totals.count), money(rep.totals.net, { noSymbol: true }), money(rep.totals.vat, { noSymbol: true }), money(rep.totals.total, { noSymbol: true })], sign: true,
        };
      },
      exportRows: state => R.purchaseReport({ from: state.from, to: state.to, groupBy }).rows.map(r => ({ 'گروه': r.label, 'تعداد': r.count, 'مقدار': r.qty, 'ناخالص': r.gross, 'تخفیف': r.discount, 'خالص': r.net, 'مالیات': r.vat, 'جمع کل': r.total })),
    },
  });
}

/* ================================================================== */
/*                          گزارش موجودی                              */
/* ================================================================== */

export function inventoryReportView(params = {}) {
  let warehouseId = '', categoryId = '', valuation = 'average';
  return reportShell({
    title: 'گزارش موجودی و ارزش انبار', icon: 'box',
    subtitle: 'موجودی لحظه‌ای، بهای تمام‌شده و ارزش‌گذاری انبارها',
    breadcrumb: ['گزارش‌ها', 'گزارش موجودی'],
    defaultFrom: '', defaultTo: '',
    builder: {
      filters: (state, rerender) => [
        h('div.mini-select', {}, [h('label', { text: 'انبار' }), selectOf([{ id: '', label: 'همه انبارها' }, ...repo.warehouses().map(w => ({ id: w.id, label: w.name }))], warehouseId, v => { warehouseId = v; rerender(); })]),
        h('div.mini-select', {}, [h('label', { text: 'دسته‌بندی' }), selectOf([{ id: '', label: 'همه' }, ...repo.categories().map(c => ({ id: c.id, label: c.name }))], categoryId, v => { categoryId = v; rerender(); })]),
        h('div.mini-select', {}, [h('label', { text: 'بهایابی' }), selectOf([{ id: 'average', label: 'میانگین موزون' }, { id: 'fixed', label: 'بهای ثابت' }], valuation, v => { valuation = v; rerender(); })]),
      ],
      render(container, state) {
        const rep = R.inventoryReport({ warehouseId, categoryId, valuation });
        container.appendChild(statGrid([
          kpi({ title: 'ارزش کل موجودی', value: money(rep.totals.value), sub: `${L(rep.totals.skuCount)} قلم کالا`, icon: 'box', color: 'primary' }),
          kpi({ title: 'ارزش فروش بالقوه', value: money(rep.totals.potentialRevenue), sub: 'با قیمت فروش جاری', icon: 'cart', color: 'info' }),
          kpi({ title: 'سود بالقوه', value: money(rep.totals.potentialProfit), sub: 'در صورت فروش کامل', icon: 'chart', color: 'success' }),
          kpi({ title: 'اقلام ناموجود / رو به اتمام', value: `${L(rep.totals.outCount)} / ${L(rep.totals.lowCount)}`, sub: 'نیازمند تأمین', icon: 'alert', color: 'warning' }),
        ], 4));

        if (rep.byCategory.length) {
          container.appendChild(card('ارزش موجودی بر اساس دسته‌بندی', h('div', { html: donutChart(rep.byCategory.map(c => ({ label: c.label, value: c.value })), { centerText: money(rep.totals.value, { noSymbol: true }), centerSub: 'ارزش کل انبار' }) })));
        }

        tbl(container, [
          { key: 'code', label: 'کد', align: 'center', width: '92px', value: r => `<span class="num">${L(E(r.code || '—'))}</span>` },
          { key: 'name', label: 'نام کالا', align: 'left', value: r => `<b>${E(r.name)}</b><div class="small mut">${E(r.category)}</div>` },
          { key: 'unit', label: 'واحد', align: 'center', width: '72px', value: r => E(r.unit) },
          { key: 'qty', label: 'موجودی', align: 'right', width: '96px', value: r => `<b class="num">${qtyFmt(r.qty)}</b>` },
          { key: 'avgCost', label: 'بهای میانگین', align: 'right', width: '120px', value: r => money(r.avgCost, { noSymbol: true }) },
          { key: 'value', label: 'ارزش موجودی', align: 'right', width: '132px', value: r => `<b>${money(r.value, { noSymbol: true })}</b>` },
          { key: 'salePrice', label: 'قیمت فروش', align: 'right', width: '120px', value: r => money(r.salePrice, { noSymbol: true }) },
          { key: 'potentialProfit', label: 'سود بالقوه', align: 'right', width: '126px', value: r => `<span style="color:var(--success)">${money(r.potentialProfit, { noSymbol: true })}</span>` },
          { key: 'reorderPoint', label: 'نقطه سفارش', align: 'center', width: '96px', value: r => r.reorderPoint ? qtyFmt(r.reorderPoint) : '—' },
          { key: 'status', label: 'وضعیت', align: 'center', width: '104px', value: r => statusBadge(r.status) },
        ], rep.rows, {
          title: 'فهرست موجودی', sortKey: 'value',
          summary: ['', '', '', qtyFmt(rep.totals.qty), '', money(rep.totals.value, { noSymbol: true }), '', money(rep.totals.potentialProfit, { noSymbol: true }), '', ''],
          onRowClick: r => navigate('movements', { product: r.id }),
        });
        return rep;
      },
      printSpec: state => {
        const rep = R.inventoryReport({ warehouseId, categoryId, valuation });
        return {
          columns: [
            { label: 'کد', align: 'center', value: r => L(E(r.code)) }, { label: 'نام کالا', align: 'left', value: r => E(r.name) },
            { label: 'واحد', align: 'center', value: r => E(r.unit) }, { label: 'موجودی', align: 'right', value: r => qtyFmt(r.qty) },
            { label: 'بهای واحد', align: 'right', value: r => money(r.avgCost, { noSymbol: true }) }, { label: 'ارزش', align: 'right', value: r => money(r.value, { noSymbol: true }) },
            { label: 'وضعیت', align: 'center', value: r => E(r.statusLabel) },
          ],
          rows: rep.rows,
          totals: ['جمع', '', '', qtyFmt(rep.totals.qty), '', money(rep.totals.value, { noSymbol: true }), ''], sign: true,
        };
      },
      exportRows: state => R.inventoryReport({ warehouseId, categoryId, valuation }).rows.map(r => ({ 'کد': r.code, 'نام کالا': r.name, 'دسته': r.category, 'واحد': r.unit, 'موجودی': r.qty, 'بهای میانگین': r.avgCost, 'ارزش موجودی': r.value, 'قیمت فروش': r.salePrice, 'سود بالقوه': r.potentialProfit, 'نقطه سفارش': r.reorderPoint, 'وضعیت': r.statusLabel })),
    },
  });
}

/* ================================================================== */
/*                         حساب اشخاص                                 */
/* ================================================================== */

export function accountsReportView(params = {}) {
  let type = params.type || 'customer';
  return reportShell({
    title: 'گزارش حساب اشخاص', icon: 'users',
    subtitle: 'مانده حساب مشتریان و تأمین‌کنندگان، گردش حساب و سن مطالبات',
    breadcrumb: ['گزارش‌ها', 'حساب اشخاص'],
    builder: {
      filters: (state, rerender) => [
        h('div.mini-select', {}, [h('label', { text: 'نوع' }), selectOf([{ id: 'customer', label: 'مشتریان' }, { id: 'supplier', label: 'تأمین‌کنندگان' }, { id: '', label: 'همه' }], type, v => { type = v; rerender(); })]),
      ],
      render(container, state) {
        const list = partiesWithBalance({ type });
        const parties = list.filter(p => !type || p.type === type || p.type === 'both');
        const receivable = parties.filter(p => p.balance > 0).reduce((a, p) => a + p.balance, 0);
        const payable = parties.filter(p => p.balance < 0).reduce((a, p) => a - p.balance, 0);
        container.appendChild(statGrid([
          kpi({ title: 'جمع مطالبات', value: money(receivable), sub: `${L(parties.filter(p => p.balance > 0).length)} شخص بدهکار`, icon: 'download', color: 'danger' }),
          kpi({ title: 'جمع بدهی‌ها', value: money(payable), sub: `${L(parties.filter(p => p.balance < 0).length)} شخص بستانکار`, icon: 'upload', color: 'warning' }),
          kpi({ title: 'خالص', value: money(receivable - payable), sub: receivable - payable >= 0 ? 'مطالبات بیش از بدهی‌ها' : 'بدهی‌ها بیش از مطالبات', icon: 'wallet', color: 'info' }),
          kpi({ title: 'تعداد طرف‌های حساب', value: L(parties.length), sub: 'فعال در دوره', icon: 'users', color: 'primary' }),
        ], 4));

        container.appendChild(card('بدهکاران برتر', h('div', { html: hbarChart(parties.filter(p => p.balance > 0).slice(0, 8).map(p => ({ label: p.name, value: p.balance, color: '#e03131' })), { max: 8 }) })));

        tbl(container, [
          { key: 'code', label: 'کد', align: 'center', width: '86px', value: r => `<span class="num">${L(E(r.code || '—'))}</span>` },
          { key: 'name', label: 'نام', align: 'left', value: r => `<b>${E(r.name)}</b><div class="small mut">${E((r.mobile || r.phone || ''))}</div>` },
          { key: 'type', label: 'نوع', align: 'center', width: '122px', value: r => `<span class="badge b-${r.type === 'customer' ? 'primary' : r.type === 'supplier' ? 'success' : 'info'}">${E({ customer: 'مشتری', supplier: 'تأمین‌کننده', both: 'هر دو' }[r.type] || r.type)}</span>` },
          { key: 'docs', label: 'اسناد', align: 'center', width: '76px', value: r => L(query.where('documents', d => d.partyId === r.id && d.status === 'confirmed').length) },
          { key: 'balanceOpening', label: 'مانده اولیه', align: 'right', width: '122px', value: r => money(r.balanceOpening, { noSymbol: true }) },
          { key: 'balance', label: 'مانده فعلی', align: 'right', width: '134px', value: r => `<b class="num" style="color:${r.balance > 0 ? 'var(--danger)' : r.balance < 0 ? 'var(--success)' : 'var(--muted)'}">${money(r.balance, { noSymbol: true })}</b>` },
          { key: 'state', label: 'وضعیت', align: 'center', width: '96px', value: r => r.balance > 0 ? badge('بدهکار', 'danger') : r.balance < 0 ? badge('بستانکار', 'success') : badge('تسویه', 'muted') },
          { key: 'creditLimit', label: 'سقف اعتبار', align: 'right', width: '122px', value: r => r.creditLimit ? money(r.creditLimit, { noSymbol: true }) : '—' },
          { key: 'usage', label: 'مصرف اعتبار', align: 'center', width: '110px', value: r => r.creditLimit ? `<span class="badge b-${r.creditUsed > 100 ? 'danger' : r.creditUsed > 70 ? 'warning' : 'success'}">${L(Math.round(r.creditUsed))}٪</span>` : '—' },
          { key: 'lastDoc', label: 'آخرین سند', align: 'center', width: '104px', value: r => r.lastDoc ? `<span class="num small">${L(r.lastDoc.date)}</span>` : '—' },
        ], parties, {
          title: 'مانده حساب اشخاص', sortKey: 'balance',
          summary: ['', '', '', '', money(parties.reduce((a, p) => a + toNumber(p.balanceOpening), 0), { noSymbol: true }), money(parties.reduce((a, p) => a + p.balance, 0), { noSymbol: true }), '', '', '', ''],
          actions: [
            { icon: 'report', title: 'گردش حساب', variant: 'soft', onClick: r => showStatement(r) },
            { icon: 'invoice', title: 'اسناد', onClick: r => navigate(r.type === 'supplier' ? 'purchase' : 'sale', { party: r.id }) },
            { icon: 'cash', title: 'ثبت دریافت/پرداخت', onClick: r => navigate('finance', { party: r.id, new: r.type === 'supplier' ? 'payment' : 'receipt' }) },
          ],
        });

        // سن مطالبات
        const aging = agingReport({ type: type === 'supplier' ? 'supplier' : 'customer' });
        if (aging.length) {
          tbl(container, [
            { key: 'name', label: 'طرف حساب', align: 'left', value: r => `<b>${E(r.name)}</b>` },
            { key: 'total', label: 'جمع اسناد', align: 'right', width: '128px', value: r => money(r.total, { noSymbol: true }) },
            { key: 'paid', label: 'تسویه‌شده', align: 'right', width: '128px', value: r => money(r.paid, { noSymbol: true }) },
            { key: 'balance', label: 'مانده', align: 'right', width: '132px', value: r => `<b>${money(r.balance, { noSymbol: true })}</b>` },
            { key: 'current', label: 'جاری', align: 'right', width: '112px', value: r => r.buckets.current ? money(r.buckets.current, { noSymbol: true }) : '—' },
            { key: 'd30', label: '۱-۳۰', align: 'right', width: '112px', value: r => r.buckets.d30 ? money(r.buckets.d30, { noSymbol: true }) : '—' },
            { key: 'd60', label: '۳۱-۶۰', align: 'right', width: '112px', value: r => r.buckets.d60 ? `<span style="color:var(--warning)">${money(r.buckets.d60, { noSymbol: true })}</span>` : '—' },
            { key: 'd90', label: '۶۱-۹۰', align: 'right', width: '112px', value: r => r.buckets.d90 ? `<span style="color:var(--danger)">${money(r.buckets.d90, { noSymbol: true })}</span>` : '—' },
            { key: 'over', label: '+۹۰', align: 'right', width: '112px', value: r => r.buckets.over ? `<b style="color:var(--danger)">${money(r.buckets.over, { noSymbol: true })}</b>` : '—' },
          ], aging, { title: 'سن مطالبات / بدهی‌ها', sortKey: 'balance', dense: true });
        }
        return { parties, receivable, payable };
      },
      printSpec: state => {
        const parties = partiesWithBalance({ type }).filter(p => !type || p.type === type || p.type === 'both');
        return {
          columns: [{ label: 'نام', align: 'left', value: r => E(r.name) }, { label: 'نوع', align: 'center', value: r => E({ customer: 'مشتری', supplier: 'تأمین‌کننده', both: 'هر دو' }[r.type]) }, { label: 'مانده', align: 'right', value: r => money(r.balance, { noSymbol: true }) }, { label: 'وضعیت', align: 'center', value: r => r.balance > 0 ? 'بدهکار' : r.balance < 0 ? 'بستانکار' : 'تسویه' }],
          rows: parties, totals: ['جمع', '', money(parties.reduce((a, p) => a + p.balance, 0), { noSymbol: true }), ''], sign: true,
        };
      },
      exportRows: state => (R.partiesWithBalance ? R.partiesWithBalance({ type }) : []).map(p => ({ 'کد': p.code, 'نام': p.name, 'نوع': p.type, 'تلفن': p.mobile || p.phone || '', 'مانده اولیه': p.balanceOpening, 'مانده فعلی': p.balance, 'سقف اعتبار': p.creditLimit })),
    },
  });

  function showStatement(party) {
    const rows = partyStatement(party.id, {});
    modal({
      title: `گردش حساب — ${E(party.name)}`, size: 'lg',
      content: h('div.dt-scroll', {
        style: 'max-height:60vh',
        html: `<table class="dt"><thead><tr><th class="c">تاریخ</th><th class="l">شرح</th><th class="n">بدهکار</th><th class="n">بستانکار</th><th class="n">مانده</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td class="c num">${L(E(r.date))}</td><td class="l">${E(r.title)}</td>
        <td class="n num">${r.debit ? money(r.debit, { noSymbol: true }) : '—'}</td>
        <td class="n num">${r.credit ? money(r.credit, { noSymbol: true }) : '—'}</td>
        <td class="n num b" style="color:${r.balance > 0 ? 'var(--danger)' : 'var(--success)'}">${money(r.balance, { noSymbol: true })}</td></tr>`).join('')}</tbody></table>`,
      }),
      footer: [btn('بستن', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() })],
    });
  }
}

/* ================================================================== */
/*                        عملکرد کالاها                               */
/* ================================================================== */

export function productsReportView(params = {}) {
  return reportShell({
    title: 'عملکرد کالاها و مشتریان', icon: 'tag',
    subtitle: 'پرفروش‌ترین و سودآورترین کالاها، مشتریان برتر',
    breadcrumb: ['گزارش‌ها', 'عملکرد کالاها'],
    builder: {
      render(container, state) {
        const perf = R.productPerformance({ from: state.from, to: state.to, limit: 100 });
        const cust = R.customerPerformance({ from: state.from, to: state.to, limit: 100 });
        container.appendChild(statGrid([
          kpi({ title: 'کالاهای فروخته‌شده', value: L(perf.rows.length), sub: 'در بازه انتخابی', icon: 'tag', color: 'primary' }),
          kpi({ title: 'بیشترین فروش', value: perf.top[0] ? E(perf.top[0].name).slice(0, 22) : '—', sub: perf.top[0] ? money(perf.top[0].net) : '', icon: 'star', color: 'success' }),
          kpi({ title: 'بیشترین سود', value: perf.topProfit[0] ? E(perf.topProfit[0].name).slice(0, 22) : '—', sub: perf.topProfit[0] ? money(perf.topProfit[0].profit) : '', icon: 'chart', color: 'info' }),
          kpi({ title: 'مشتریان فعال', value: L(cust.rows.length), sub: cust.top[0] ? 'برتر: ' + cust.top[0].name : '', icon: 'users', color: 'warning' }),
        ], 4));

        container.appendChild(card('۱۰ کالای پرفروش (بر اساس مبلغ)', h('div', { html: hbarChart(perf.top.map(p => ({ label: p.name, value: p.net })), { max: 10 }) })));
        container.appendChild(card('۱۰ کالای سودآور', h('div', { html: hbarChart(perf.topProfit.map(p => ({ label: p.name, value: Math.max(0, p.profit), color: '#0ca678' })), { max: 10 }) })));

        tbl(container, [
          { key: 'name', label: 'کالا', align: 'left', value: r => `<b>${E(r.name)}</b>` },
          { key: 'count', label: 'دفعات', align: 'center', width: '84px', value: r => L(r.count) },
          { key: 'qty', label: 'مقدار', align: 'right', width: '92px', value: r => qtyFmt(r.qty) },
          { key: 'net', label: 'فروش خالص', align: 'right', width: '132px', value: r => `<b>${money(r.net, { noSymbol: true })}</b>` },
          { key: 'discount', label: 'تخفیف', align: 'right', width: '112px', value: r => money(r.discount, { noSymbol: true }) },
          { key: 'cost', label: 'بهای تمام‌شده', align: 'right', width: '128px', value: r => money(r.cost, { noSymbol: true }) },
          { key: 'profit', label: 'سود', align: 'right', width: '128px', value: r => `<b style="color:${r.profit >= 0 ? 'var(--success)' : 'var(--danger)'}">${money(r.profit, { noSymbol: true })}</b>` },
          { key: 'margin', label: 'حاشیه', align: 'center', width: '92px', value: r => `<span class="badge b-${r.margin > 30 ? 'success' : r.margin > 10 ? 'warning' : 'danger'}">${L(Math.round(r.margin))}٪</span>` },
          { key: 'stock', label: 'موجودی فعلی', align: 'right', width: '108px', value: r => qtyFmt(r.stock) },
        ], perf.rows, { title: 'عملکرد کالاها', sortKey: 'net' });

        tbl(container, [
          { key: 'name', label: 'مشتری', align: 'left', value: r => `<b>${E(r.name)}</b>` },
          { key: 'count', label: 'تعداد فاکتور', align: 'center', width: '108px', value: r => L(r.count) },
          { key: 'qty', label: 'مقدار', align: 'right', width: '92px', value: r => qtyFmt(r.qty) },
          { key: 'net', label: 'فروش خالص', align: 'right', width: '132px', value: r => money(r.net, { noSymbol: true }) },
          { key: 'vat', label: 'مالیات', align: 'right', width: '112px', value: r => money(r.vat, { noSymbol: true }) },
          { key: 'discount', label: 'تخفیف', align: 'right', width: '112px', value: r => money(r.discount, { noSymbol: true }) },
          { key: 'avg', label: 'میانگین فاکتور', align: 'right', width: '128px', value: r => money(r.avg, { noSymbol: true }) },
          { key: 'balance', label: 'مانده حساب', align: 'right', width: '128px', value: r => `<b style="color:${r.balance > 0 ? 'var(--danger)' : 'var(--success)'}">${money(r.balance, { noSymbol: true })}</b>` },
          { key: 'lastDate', label: 'آخرین خرید', align: 'center', width: '104px', value: r => r.lastDate ? `<span class="num">${L(r.lastDate)}</span>` : '—' },
        ], cust.rows, { title: 'عملکرد مشتریان', sortKey: 'net' });
        return { perf, cust };
      },
      exportRows: state => R.productPerformance({ from: state.from, to: state.to, limit: 1e6 }).rows.map(r => ({ 'کالا': r.name, 'دفعات': r.count, 'مقدار': r.qty, 'فروش خالص': r.net, 'بهای تمام‌شده': r.cost, 'سود': r.profit, 'حاشیه': Math.round(r.margin), 'موجودی': r.stock })),
    },
  });
}

/* ================================================================== */
/*                          گزارش مالیات                              */
/* ================================================================== */

export function vatReportView(params = {}) {
  return reportShell({
    title: 'گزارش مالیات بر ارزش افزوده', icon: 'percent',
    subtitle: 'مالیات فروش، مالیات خرید (اعتبار مالیاتی) و مانده قابل پرداخت',
    breadcrumb: ['گزارش‌ها', 'گزارش مالیات'],
    builder: {
      render(container, state) {
        const v = vatSummary({ from: state.from, to: state.to });
        container.appendChild(statGrid([
          kpi({ title: 'مالیات فروش', value: money(v.salesVat), sub: `ماخذ: ${money(v.salesBase)}`, icon: 'cart', color: 'danger' }),
          kpi({ title: 'مالیات خرید (اعتبار)', value: money(v.purchaseVat), sub: `ماخذ: ${money(v.purchaseBase)}`, icon: 'truck', color: 'success' }),
          kpi({ title: 'قابل پرداخت', value: money(v.payable), sub: v.payable > 0 ? 'بدهی به سازمان امور مالیاتی' : 'قابل استرداد', icon: 'wallet', color: v.payable > 0 ? 'warning' : 'info' }),
          kpi({ title: 'نرخ مؤثر', value: percent(v.salesBase ? (v.salesVat / v.salesBase) * 100 : 0, 1), sub: 'میانگین نرخ مالیات فروش', icon: 'percent', color: 'primary' }),
        ], 4));

        // گزارش تفصیلی مالیات از tax-reports.js (ماژول قبلاً سرگردان)
        const taxDetail = vatReport({ from: state.from, to: state.to });
        const quarterly = quarterlyTransactions({ from: state.from, to: state.to });
        container.appendChild(statGrid([
          kpi({ title: 'فروش خالص (فاکتورها)', value: money(taxDetail.netSales), sub: `فروش: ${money(taxDetail.totalSales)} — مرجوعی: ${money(taxDetail.totalReturns)}`, icon: 'cart', color: 'primary' }),
          kpi({ title: 'مالیات کل (صورتحساب)', value: money(taxDetail.totalVat), sub: `${taxDetail.summary.salesCount} فروش، ${taxDetail.summary.returnCount} مرجوعی`, icon: 'percent', color: 'warning' }),
          kpi({ title: 'معاملات فصلی — فروش', value: money(quarterly.sales.total), sub: `${quarterly.sales.count} سند`, icon: 'cart', color: 'success' }),
          kpi({ title: 'معاملات فصلی — خرید', value: money(quarterly.purchases.total), sub: `${quarterly.purchases.count} سند`, icon: 'truck', color: 'info' }),
        ], 4));

        // تفکیک ماهانه
        const months = monthlyVat(state.from, state.to);
        container.appendChild(card('روند ماهانه مالیات', h('div', {
          html: barChart(months.map(m => m.label), [
            { label: 'مالیات فروش', data: months.map(m => m.sales), color: '#e03131' },
            { label: 'مالیات خرید', data: months.map(m => m.purchase), color: '#0ca678' },
          ], { height: 260 }),
        })));

        // تفکیک اسناد
        const docs = query.where('documents', d => d.status === 'confirmed' && toNumber(d.calc.totalVat) !== 0)
          .filter(d => (!state.from || d.date >= state.from) && (!state.to || d.date <= state.to))
          .sort((a, b) => String(b.date).localeCompare(String(a.date)));
        tbl(container, [
          { key: 'docNumber', label: 'شماره سند', align: 'center', width: '126px', value: r => `<span class="num">${L(E(r.docNumber))}</span>` },
          { key: 'date', label: 'تاریخ', align: 'center', width: '98px', value: r => `<span class="num">${L(r.date)}</span>` },
          { key: 'type', label: 'نوع', align: 'center', width: '126px', value: r => E((DOC_TYPES[r.type] || {}).label || r.type) },
          { key: 'party', label: 'طرف حساب', align: 'left', value: r => E(repo.partyName(r.partyId)) },
          { key: 'net', label: 'ماخذ مالیات', align: 'right', width: '132px', value: r => money(r.calc.totalNet, { noSymbol: true }) },
          { key: 'rate', label: 'نرخ مؤثر', align: 'center', width: '96px', value: r => L(Math.round((toNumber(r.calc.totalVat) / (toNumber(r.calc.totalNet) || 1)) * 100)) + '٪' },
          { key: 'vat', label: 'مالیات', align: 'right', width: '128px', value: r => `<b>${money(r.calc.totalVat, { noSymbol: true })}</b>` },
        ], docs, {
          title: 'اسناد دارای مالیات', dense: true, sortKey: 'date',
          summary: ['', '', '', '', money(docs.reduce((a, d) => a + toNumber(d.calc.totalNet), 0), { noSymbol: true }), '', money(docs.reduce((a, d) => a + toNumber(d.calc.totalVat), 0), { noSymbol: true })],
          onRowClick: r => navigate('doc-form', { type: r.type, view: r.id }),
        });
        return v;
      },
      exportRows: state => {
        const v = vatSummary({ from: state.from, to: state.to });
        return [{ 'مالیات فروش': v.salesVat, 'ماخذ فروش': v.salesBase, 'مالیات خرید': v.purchaseVat, 'ماخذ خرید': v.purchaseBase, 'قابل پرداخت': v.payable }];
      },
    },
  });
}

function monthlyVat(from, to) {
  const keys = [];
  const docs = query.where('documents', d => d.status === 'confirmed' && (!from || d.date >= from) && (!to || d.date <= to));
  const map = new Map();
  for (const d of docs) {
    const k = String(d.date).slice(0, 7);
    if (!map.has(k)) map.set(k, { key: k, sales: 0, purchase: 0 });
    const g = map.get(k);
    if (d.type === 'sale') g.sales += toNumber(d.calc.totalVat);
    else if (d.type === 'sale_return') g.sales -= toNumber(d.calc.totalVat);
    else if (d.type === 'purchase') g.purchase += toNumber(d.calc.totalVat);
    else if (d.type === 'purchase_return') g.purchase -= toNumber(d.calc.totalVat);
  }
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key)).map(g => ({ ...g, label: jMonthLabel(g.key), sales: round(g.sales), purchase: round(g.purchase) }));
}

/* ================================================================== */
/*                          گردش نقدی                                 */
/* ================================================================== */

export function cashReportView(params = {}) {
  return reportShell({
    title: 'گزارش گردش نقدی و حساب‌ها', icon: 'cash',
    subtitle: 'مانده حساب‌های نقدی و بانکی، ورودی و خروجی وجوه',
    breadcrumb: ['گزارش‌ها', 'گردش نقدی'],
    builder: {
      render(container, state) {
        const cf = cashFlow({ from: state.from, to: state.to });
        const accs = accountsSummary();
        container.appendChild(statGrid([
          kpi({ title: 'جمع ورودی', value: money(cf.inflow), sub: `${L(cf.count)} تراکنش`, icon: 'download', color: 'success' }),
          kpi({ title: 'جمع خروجی', value: money(cf.outflow), sub: 'پرداخت‌ها و هزینه‌ها', icon: 'upload', color: 'danger' }),
          kpi({ title: 'جریان خالص نقد', value: money(cf.net), sub: cf.net >= 0 ? 'ورودی بیش از خروجی' : 'خروجی بیش از ورودی', icon: cf.net >= 0 ? 'arrowUp' : 'arrowDown', color: cf.net >= 0 ? 'success' : 'danger' }),
          kpi({ title: 'جمع مانده حساب‌ها', value: money(accs.reduce((a, x) => a + x.balance, 0)), sub: `${L(accs.length)} حساب`, icon: 'wallet', color: 'primary' }),
        ], 4));

        container.appendChild(card('ترکیب هزینه‌ها', cf.byCategory.length
          ? h('div.grid-2', {}, [
            h('div', { html: donutChart(cf.byCategory.map(c => ({ label: c.label, value: c.value, color: '#e8590c' })), { centerText: money(cf.byCategory.reduce((a, b) => a + b.value, 0), { noSymbol: true }), centerSub: 'جمع هزینه' }) }),
            h('div', { html: hbarChart(cf.byCategory.map(c => ({ label: c.label, value: c.value, color: '#e8590c' })), { max: 8 }) }),
          ])
          : emptyState('هزینه‌ای در این بازه ثبت نشده است')));

        tbl(container, [
          { key: 'name', label: 'حساب', align: 'left', value: r => `<b>${E(r.name)}</b>${r.isDefault ? ' <span class="badge b-primary">پیش‌فرض</span>' : ''}` },
          { key: 'type', label: 'نوع', align: 'center', width: '124px', value: r => E({ cash: 'صندوق', bank: 'بانک', card: 'کارت', pos: 'کارتخوان', other: 'سایر' }[r.type] || r.type) },
          { key: 'bank', label: 'بانک', align: 'left', width: '110px', value: r => E(r.bank || '—') },
          { key: 'accountNo', label: 'شماره', align: 'center', width: '168px', value: r => `<span class="num small" dir="ltr">${L(E(r.accountNo || '—'))}</span>` },
          { key: 'openingBalance', label: 'موجودی اولیه', align: 'right', width: '132px', value: r => money(r.openingBalance, { noSymbol: true }) },
          { key: 'balance', label: 'مانده فعلی', align: 'right', width: '140px', value: r => `<b class="num" style="color:${r.balance >= 0 ? 'var(--success)' : 'var(--danger)'}">${money(r.balance, { noSymbol: true })}</b>` },
        ], accs, {
          title: 'مانده حساب‌ها', sortKey: 'balance',
          summary: ['', '', '', '', money(accs.reduce((a, x) => a + toNumber(x.openingBalance), 0), { noSymbol: true }), money(accs.reduce((a, x) => a + x.balance, 0), { noSymbol: true })],
          onRowClick: r => navigate('finance', { account: r.id }),
        });

        // گردش تفصیلی
        const fins = query.all('finance').filter(f => (!state.from || f.date >= state.from) && (!state.to || f.date <= state.to)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
        tbl(container, [
          { key: 'date', label: 'تاریخ', align: 'center', width: '98px', value: r => `<span class="num">${L(r.date)}</span>` },
          { key: 'type', label: 'نوع', align: 'center', width: '126px', value: r => `<span class="badge b-${{ receipt: 'success', payment: 'primary', expense: 'danger', income: 'info' }[r.type] || 'muted'}">${E({ receipt: 'دریافت', payment: 'پرداخت', expense: 'هزینه', income: 'درآمد' }[r.type] || r.type)}</span>` },
          { key: 'party', label: 'طرف حساب', align: 'left', value: r => E(r.partyId ? repo.partyName(r.partyId) : '—') },
          { key: 'account', label: 'حساب', align: 'left', width: '132px', value: r => E(r.accountId ? repo.accountName(r.accountId) : '—') },
          { key: 'category', label: 'دسته', align: 'left', width: '140px', value: r => E((EXPENSE_CATEGORIES.find(c => c.id === r.category) || {}).label || r.category || '—') },
          { key: 'in', label: 'ورودی', align: 'right', width: '128px', value: r => ['receipt', 'income'].includes(r.type) ? `<b style="color:var(--success)" class="num">${money(r.amount, { noSymbol: true })}</b>` : '—' },
          { key: 'out', label: 'خروجی', align: 'right', width: '128px', value: r => ['payment', 'expense'].includes(r.type) ? `<b style="color:var(--danger)" class="num">${money(r.amount, { noSymbol: true })}</b>` : '—' },
          { key: 'note', label: 'شرح', align: 'left', value: r => `<span class="small">${E(r.note || r.reference || '—')}</span>` },
        ], fins, {
          title: 'گردش وجوه نقد', dense: true, sortKey: 'date', pageSize: 30,
          summary: ['', '', '', '', '', money(cf.inflow, { noSymbol: true }), money(cf.outflow, { noSymbol: true }), ''],
        });
        return { cf, accs };
      },
      exportRows: state => cashFlow({ from: state.from, to: state.to }).byCategory.map(c => ({ 'دسته هزینه': c.label, 'مبلغ': c.value })),
    },
  });
}

/* ================================================================== */
/*                          گزارش تولید                               */
/* ================================================================== */

export function productionReportView(params = {}) {
  return reportShell({
    title: 'گزارش تولید و بهای تمام‌شده', icon: 'factory',
    subtitle: 'برگه‌های تولید، مصرف مواد، دستمزد و سربار',
    breadcrumb: ['گزارش‌ها', 'گزارش تولید'],
    builder: {
      render(container, state) {
        const rep = R.productionReport({ from: state.from, to: state.to });
        container.appendChild(statGrid([
          kpi({ title: 'برگه‌های تولید', value: L(rep.totals.count), sub: 'در بازه انتخابی', icon: 'factory', color: 'primary' }),
          kpi({ title: 'بهای تمام‌شده کل', value: money(rep.totals.totalCost), sub: 'مواد + دستمزد + سربار', icon: 'wallet', color: 'info' }),
          kpi({ title: 'واحدهای تولیدشده', value: qtyFmt(rep.totals.outputQty), sub: `ضایعات: ${qtyFmt(rep.totals.scrap)}`, icon: 'box', color: 'success' }),
          kpi({ title: 'سهم مواد از بها', value: percent(rep.totals.totalCost ? (rep.totals.materialCost / rep.totals.totalCost) * 100 : 0, 1), sub: `دستمزد و سربار: ${money(rep.totals.labor + rep.totals.overhead)}`, icon: 'percent', color: 'warning' }),
        ], 4));

        if (rep.materials.length) {
          container.appendChild(card('مصرف مواد اولیه', h('div', { html: hbarChart(rep.materials.slice(0, 10).map(m => ({ label: m.name, value: m.amount, color: '#7048e8' })), { max: 10 }) })));
        }

        tbl(container, [
          { key: 'orderNumber', label: 'شماره برگه', align: 'center', width: '126px', value: r => `<span class="num">${L(E(r.orderNumber))}</span>` },
          { key: 'date', label: 'تاریخ', align: 'center', width: '98px', value: r => `<span class="num">${L(r.date)}</span>` },
          { key: 'product', label: 'محصول', align: 'left', value: r => `<b>${E(r.product)}</b>${r.batchNo ? `<div class="small mut num">${L(E(r.batchNo))}</div>` : ''}` },
          { key: 'qty', label: 'تعداد', align: 'right', width: '82px', value: r => qtyFmt(r.qty) },
          { key: 'scrap', label: 'ضایعات', align: 'right', width: '82px', value: r => r.scrap ? `<span style="color:var(--danger)">${qtyFmt(r.scrap)}</span>` : '—' },
          { key: 'materialCost', label: 'بهای مواد', align: 'right', width: '124px', value: r => money(r.materialCost, { noSymbol: true }) },
          { key: 'labor', label: 'دستمزد', align: 'right', width: '110px', value: r => money(r.labor, { noSymbol: true }) },
          { key: 'overhead', label: 'سربار', align: 'right', width: '110px', value: r => money(r.overhead, { noSymbol: true }) },
          { key: 'totalCost', label: 'بهای تمام‌شده', align: 'right', width: '132px', value: r => `<b>${money(r.totalCost, { noSymbol: true })}</b>` },
          { key: 'unitCost', label: 'بهای هر واحد', align: 'right', width: '124px', value: r => money(r.unitCost, { noSymbol: true }) },
        ], rep.rows, {
          title: 'برگه‌های تولید', sortKey: 'date',
          summary: ['', '', '', qtyFmt(rep.totals.outputQty + rep.totals.scrap), qtyFmt(rep.totals.scrap), money(rep.totals.materialCost, { noSymbol: true }), money(rep.totals.labor, { noSymbol: true }), money(rep.totals.overhead, { noSymbol: true }), money(rep.totals.totalCost, { noSymbol: true }), ''],
          onRowClick: r => navigate('production'),
        });

        if (rep.materials.length) {
          tbl(container, [
            { key: 'name', label: 'ماده اولیه', align: 'left', value: r => `<b>${E(r.name)}</b>` },
            { key: 'qty', label: 'مقدار مصرفی', align: 'right', width: '120px', value: r => qtyFmt(r.qty) },
            { key: 'amount', label: 'بهای مصرفی', align: 'right', width: '140px', value: r => `<b>${money(r.amount, { noSymbol: true })}</b>` },
            { key: 'stock', label: 'موجودی فعلی', align: 'right', width: '120px', value: r => qtyFmt(getStock(r.productId).qty) },
          ], rep.materials, { title: 'خلاصه مصرف مواد', sortKey: 'amount' });
        }
        return rep;
      },
      exportRows: state => R.productionReport({ from: state.from, to: state.to }).rows,
    },
  });
}

/* ---------- ابزار ---------- */
function selectOf(optionsList, value, onChange) {
  const s = h('select.inp');
  optionsList.forEach(o => { const op = h('option', { value: o.id, text: o.label }); if (String(o.id) === String(value)) op.selected = true; s.appendChild(op); });
  s.addEventListener('change', () => onChange(s.value));
  return s;
}


/* ================================================================== */
/*                     گزارش مقایسه‌ای دو دوره                        */
/* ================================================================== */

export function compareView(params = {}) {
  const page = h('div.page');
  const now = new Date();
  const mr = monthRange(now);
  const pm = R.previousMonthRange(now);
  const state = { aFrom: mr.from, aTo: mr.to, bFrom: pm.from, bTo: pm.to };

  const dlt = (a, b) => {
    const d = round(toNumber(a) - toNumber(b));
    const pct = b ? (d / Math.abs(b)) * 100 : (a ? 100 : 0);
    return { d, pct };
  };
  const trendHTML = (a, b) => {
    const { d, pct } = dlt(a, b);
    const cls = d > 0 ? 'up' : d < 0 ? 'down' : 'flat';
    return `<span class="trend ${cls}">${d > 0 ? '▲' : d < 0 ? '▼' : '•'} ${L(Math.abs(Math.round(pct * 10) / 10))}٪</span>`;
  };

  function metrics(from, to) {
    const p = R.profitAndLoss({ from, to });
    const s = R.salesReport({ from, to });
    const pu = R.purchaseReport({ from, to });
    return {
      saleCount: p.saleCount, netSales: p.netSales, discount: p.salesDiscount, returns: p.salesReturns,
      cogs: p.cogs, grossProfit: p.grossProfit, expenses: p.totalExpenses, netProfit: p.netProfit,
      vat: round(s.totals.vat), qty: s.totals.qty,
      purchaseCount: (pu.totals && pu.totals.count) || 0, purchaseNet: (pu.totals && pu.totals.net) || 0,
      grossMargin: p.grossMargin, netMargin: p.netMargin,
    };
  }

  function specRows() {
    const A = metrics(state.aFrom, state.aTo);
    const B = metrics(state.bFrom, state.bTo);
    return {
      A, B,
      rows: [
        { label: 'تعداد فاکتور فروش', a: A.saleCount, b: B.saleCount, count: true },
        { label: 'فروش خالص', a: A.netSales, b: B.netSales },
        { label: 'برگشت از فروش', a: A.returns, b: B.returns },
        { label: 'تخفیفات', a: A.discount, b: B.discount },
        { label: 'بهای تمام‌شده', a: A.cogs, b: B.cogs },
        { label: 'سود ناخالص', a: A.grossProfit, b: B.grossProfit },
        { label: 'هزینه‌های دوره', a: A.expenses, b: B.expenses },
        { label: 'مالیات ارزش افزوده فروش', a: A.vat, b: B.vat },
        { label: 'سود (زیان) خالص', a: A.netProfit, b: B.netProfit },
        { label: 'حاشیه سود ناخالص ٪', a: round(A.grossMargin, 1), b: round(B.grossMargin, 1), plain: true },
        { label: 'تعداد سند خرید', a: A.purchaseCount, b: A.purchaseCount !== undefined ? B.purchaseCount : 0, count: true },
        { label: 'خرید خالص', a: A.purchaseNet, b: B.purchaseNet },
      ],
    };
  }

  function mkDp(key, label) {
    const dp = datePicker({ value: state[key] });
    dp.querySelector('input').addEventListener('change', () => {
      const v = dp.dataset.dateValue;
      if (v) { state[key] = v; render(); }
    });
    return [h('label', { text: label }), dp];
  }

  function render() {
    page.innerHTML = '';
    page.appendChild(pageHeader('گزارش مقایسه‌ای دو دوره', {
      icon: 'chart', subtitle: 'مقایسه شاخص‌های فروش، خرید و سود بین دو بازه دلخواه',
      breadcrumb: ['گزارش‌ها', 'مقایسه دوره‌ها'],
    }));

    const presets = h('div.btn-group');
    const setPreset = (af, at, bf, bt) => { state.aFrom = af; state.aTo = at; state.bFrom = bf; state.bTo = bt; render(); };
    [
      ['ماه جاری vs قبل', () => { const m = monthRange(now), p = R.previousMonthRange(now); return [m.from, m.to, p.from, p.to]; }],
      ['امسال vs پارسال', () => { const y = yearRange(now); const jy = +String(y.from).slice(0, 4); return [y.from, y.to, `${jy - 1}/01/01`, `${jy - 1}/12/29`]; }],
      ['۹۰ روز اخیر vs ۹۰ روز قبل', () => { const t = jFormat(now); return [addDays(t, -90), t, addDays(t, -180), addDays(t, -91)]; }],
    ].forEach(([label, f]) => presets.appendChild(btn(label, { size: 'sm', variant: 'ghost', onClick: () => setPreset(...f()) })));

    page.appendChild(toolbar([
      h('div.date-filter', {}, [...mkDp('aFrom', 'دوره الف — از'), ...mkDp('aTo', 'تا'), ...mkDp('bFrom', 'دوره ب — از'), ...mkDp('bTo', 'تا'), presets]),
      { type: 'spacer' },
      {
        type: 'group', items: [
          { label: 'چاپ', icon: 'print', variant: 'ghost', size: 'sm', onClick: () => doPrint() },
          { label: 'CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('csv') },
          { label: 'اکسل', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('xlsx') },
        ],
      },
    ]));

    const { A, B, rows } = specRows();

    page.appendChild(statGrid([
      kpi({ title: 'فروش خالص (الف)', value: money(A.netSales), sub: `دوره ب: ${money(B.netSales, { noSymbol: true })}`, trend: dlt(A.netSales, B.netSales).pct, icon: 'cart', color: 'primary' }),
      kpi({ title: 'سود خالص (الف)', value: money(A.netProfit), sub: `دوره ب: ${money(B.netProfit, { noSymbol: true })}`, trend: dlt(A.netProfit, B.netProfit).pct, icon: A.netProfit >= 0 ? 'arrowUp' : 'arrowDown', color: A.netProfit >= 0 ? 'success' : 'danger' }),
      kpi({ title: 'بهای تمام‌شده (الف)', value: money(A.cogs), sub: `دوره ب: ${money(B.cogs, { noSymbol: true })}`, trend: dlt(A.cogs, B.cogs).pct, icon: 'box', color: 'warning' }),
      kpi({ title: 'فاکتورهای فروش (الف)', value: L(A.saleCount), sub: `دوره ب: ${L(B.saleCount)} سند`, trend: dlt(A.saleCount, B.saleCount).pct, icon: 'file', color: 'info' }),
    ], 4));

    /* جدول ردیف‌به‌ردیف */
    const body = rows.map(r => {
      const { d } = dlt(r.a, r.b);
      const fv = v => r.plain ? L(v) + '٪' : r.count ? L(v) : money(v, { noSymbol: true });
      return `<tr>
        <td class="l">${E(r.label)}</td>
        <td class="n num">${fv(r.a)}</td>
        <td class="n num">${fv(r.b)}</td>
        <td class="n num" style="color:${d > 0 ? 'var(--success)' : d < 0 ? 'var(--danger)' : 'inherit'}">${r.plain || r.count ? L(Math.abs(d)) + (r.plain ? '٪' : '') : money(Math.abs(d), { noSymbol: true })}</td>
        <td class="n">${trendHTML(r.a, r.b)}</td>
      </tr>`;
    }).join('');
    page.appendChild(card(`مقایسه ردیف‌به‌ردیف — الف: ${state.aFrom} تا ${state.aTo} • ب: ${state.bFrom} تا ${state.bTo}`, h('table.dt', {
      html: `<thead><tr><th class="l">شرح</th><th class="n">دوره الف</th><th class="n">دوره ب</th><th class="n">تغییر</th><th class="n">درصد تغییر</th></tr></thead><tbody>${body}</tbody>`,
    })));

    /* نمودار گروهی دسته‌بندی‌ها */
    const catA = R.salesByCategory({ from: state.aFrom, to: state.aTo });
    const catB = R.salesByCategory({ from: state.bFrom, to: state.bTo });
    const catMap = new Map();
    catA.forEach(c => catMap.set(c.label, { a: c.value, b: 0 }));
    catB.forEach(c => catMap.set(c.label, { a: (catMap.get(c.label) || { a: 0 }).a, b: c.value }));
    const cats = [...catMap.entries()].map(([label, v]) => ({ label, ...v }))
      .sort((x, y) => (y.a + y.b) - (x.a + x.b)).slice(0, 10);

    const row2 = h('div.grid-2');
    row2.appendChild(card('فروش دسته‌بندی‌ها در دو دوره', cats.length
      ? h('div', { html: barChart(cats.map(c => c.label), [
          { label: 'دوره الف', data: cats.map(c => c.a), color: '#2f6df6' },
          { label: 'دوره ب', data: cats.map(c => c.b), color: '#adb5bd' },
        ], { height: 270 }) })
      : emptyState('فروشی در این دوره‌ها ثبت نشده است')));

    /* نمودار ماهانه هر دو دوره */
    const mA = R.salesReport({ from: state.aFrom, to: state.aTo, groupBy: 'month' }).rows;
    const mB = R.salesReport({ from: state.bFrom, to: state.bTo, groupBy: 'month' }).rows;
    const keys = [...new Set([...mA.map(r => r.key), ...mB.map(r => r.key)])].sort();
    const get = (arr, k) => { const f = arr.find(r => r.key === k); return f ? f.net : 0; };
    row2.appendChild(card('فروش ماهانه دو دوره', keys.length
      ? h('div', { html: barChart(keys.map(k => jMonthLabel(k)), [
          { label: 'دوره الف', data: keys.map(k => get(mA, k)), color: '#0ca678' },
          { label: 'دوره ب', data: keys.map(k => get(mB, k)), color: '#ced4da' },
        ], { height: 270 }) })
      : emptyState('داده ماهانه‌ای نیست')));
    page.appendChild(row2);
  }

  function doExport(kind) {
    const { rows } = specRows();
    const out = rows.map(r => ({
      'شرح': r.label,
      'دوره الف': r.a, 'دوره ب': r.b,
      'تغییر': round(r.a - r.b),
      'درصد تغییر': r.b ? round((r.a - r.b) / Math.abs(r.b) * 100, 1) : '',
    }));
    const cols = Object.keys(out[0]).map(k => ({ key: k, label: k }));
    try {
      if (kind === 'xlsx') exportRowsToXLSX(out, cols, 'مقایسه دوره‌ها');
      else exportRowsCSV(out, cols, `compare-${state.aFrom}_${state.bFrom}.csv`);
      notify.success('خروجی دانلود شد');
    } catch (e) { notify.error(e.message); }
  }

  function doPrint() {
    const { rows } = specRows();
    import('../services/print.js').then(({ printReport }) => printReport({
      title: 'گزارش مقایسه‌ای دو دوره',
      subtitle: `الف: ${state.aFrom} تا ${state.aTo} • ب: ${state.bFrom} تا ${state.bTo}`,
      columns: [
        { label: 'شرح', align: 'left', value: r => E(r.label) },
        { label: 'دوره الف', align: 'right', value: r => r.plain ? L(r.a) + '٪' : r.count ? L(r.a) : money(r.a, { noSymbol: true }) },
        { label: 'دوره ب', align: 'right', value: r => r.plain ? L(r.b) + '٪' : r.count ? L(r.b) : money(r.b, { noSymbol: true }) },
        { label: 'تغییر', align: 'right', value: r => r.plain || r.count ? L(round(r.a - r.b)) : money(round(r.a - r.b), { noSymbol: true }) },
      ],
      rows,
    }));
  }

  render();
  return page;
}
