/**
 * فاکتوریار — نمای موجودی انبار
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, settings } from '../data/db.js';
import { money, num, qty as qtyFmt, toNumber, round, percent } from '../utils/numbers.js';
import { pageHeader, card, toolbar, dataTable, btn, badge, statusBadge, modal, notify, datePicker, tabs, statGrid, kpi, L, emptyState } from '../ui/components.js';
import { inventoryList, getStock, totalInventoryValue, reorderList } from '../domain/inventory.js';
import { inventoryReport } from '../reports/index.js';
import { navigate } from '../router.js';
import { exportRowsCSV, exportRowsXML, exportRowsToXLSX } from '../services/io.js';
import { lineChart, hbarChart } from '../utils/charts.js';
import { PRODUCT_TYPES } from '../data/defaults.js';

const E = escapeHtml;

export async function inventoryView(params = {}) {
  const st = settings();
  const warehouses = repo.warehouses();
  const state = {
    q: params.q || '', warehouse: params.warehouse || '', category: '',
    low: params.low === '1', onlyStock: false, valuation: 'average', view: params.view || 'table',
  };

  const page = h('div.page');

  function rows() {
    return inventoryList({
      warehouseId: state.warehouse, categoryId: state.category, search: state.q,
      onlyLow: state.low, onlyStock: state.onlyStock,
    }).map(p => {
      const s = getStock(p.id, state.warehouse);
      const cost = state.valuation === 'fixed' ? toNumber(p.purchasePrice) : s.cost;
      return { ...p, unitCost: cost, value: round(s.qty * cost), byWarehouse: s.byWarehouse || {} };
    });
  }

  function summaryCards() {
    const all = rows();
    const totalValue = all.reduce((a, r) => a + toNumber(r.value), 0);
    const potential = all.reduce((a, r) => a + toNumber(r.qty) * toNumber(r.salePrice), 0);
    const lowCount = all.filter(r => ['low', 'critical', 'out'].includes(r.status)).length;
    return statGrid([
      kpi({ title: 'ارزش موجودی (بهای تمام‌شده)', value: money(totalValue), sub: `${L(all.length)} قلم کالا`, icon: 'box', color: 'primary' }),
      kpi({ title: 'ارزش فروش بالقوه', value: money(potential), sub: `سود بالقوه: ${money(potential - totalValue)}`, icon: 'chart', color: 'success' }),
      kpi({ title: 'اقلام نیازمند سفارش', value: L(lowCount), sub: lowCount ? 'برای مشاهده فهرست کلیک کنید' : 'همه موجودی‌ها کافی است', icon: 'alert', color: lowCount ? 'warning' : 'success', onClick: () => { state.low = !state.low; render(); } }),
      kpi({ title: 'اقلام ناموجود', value: L(all.filter(r => r.status === 'out').length), sub: 'نیازمند تأمین فوری', icon: 'alert', color: 'danger' }),
    ], 4);
  }

  const columns = [
    { key: 'code', label: 'کد', align: 'center', width: '96px', value: r => `<span class="num">${L(E(r.code || '—'))}</span>` },
    { key: 'name', label: 'نام کالا', align: 'left', value: r => `<b>${E(r.name)}</b><div class="small mut">${E((repo.category(r.categoryId) || {}).name || '')} • ${E(PRODUCT_TYPES[r.type] || r.type)}</div>` },
    { key: 'unit', label: 'واحد', align: 'center', width: '74px', value: r => E(r.unit || '—') },
    { key: 'qty', label: 'موجودی', align: 'right', width: '108px', value: r => `<b class="num">${qtyFmt(r.qty)}</b>` },
    { key: 'unitCost', label: 'بهای واحد', align: 'right', width: '120px', value: r => money(r.unitCost, { noSymbol: true }) },
    { key: 'value', label: 'ارزش موجودی', align: 'right', width: '136px', value: r => `<b>${money(r.value, { noSymbol: true })}</b>` },
    { key: 'salePrice', label: 'قیمت فروش', align: 'right', width: '120px', value: r => r.salePrice ? money(r.salePrice, { noSymbol: true }) : '<span class="mut">—</span>' },
    { key: 'potentialProfit', label: 'سود بالقوه', align: 'right', width: '126px', value: r => r.salePrice ? money(round(toNumber(r.qty) * (toNumber(r.salePrice) - toNumber(r.unitCost))), { noSymbol: true }) : '—' },
    { key: 'reorderPoint', label: 'نقطه سفارش', align: 'center', width: '96px', value: r => r.reorderPoint ? qtyFmt(r.reorderPoint) : '<span class="mut">—</span>' },
    { key: 'status', label: 'وضعیت', align: 'center', width: '104px', value: r => statusBadge(r.status) },
  ];

  function buildTable() {
    const data = rows();
    return dataTable({
      columns, rows: data, pageSize: 25, sortKey: 'value', sortDir: -1,
      empty: 'کالایی با این فیلترها یافت نشد',
      onRowClick: r => showDetail(r),
      actions: [
        { icon: 'history', title: 'کاردکس کالا', variant: 'soft', onClick: r => navigate('movements', { product: r.id }) },
        { icon: 'download', title: 'رسید انبار', onClick: r => navigate('stock-ops', { tab: 'receipt', product: r.id }) },
        { icon: 'upload', title: 'حواله انبار', onClick: r => navigate('stock-ops', { tab: 'issue', product: r.id }) },
        { icon: 'edit', title: 'ویرایش کالا', onClick: r => navigate('products', { edit: r.id }) },
      ],
      summary: [
        '', '', '',
        qtyFmt(data.reduce((a, r) => a + toNumber(r.qty), 0)),
        '',
        money(data.reduce((a, r) => a + toNumber(r.value), 0), { noSymbol: true }),
        '', money(data.reduce((a, r) => a + (r.salePrice ? toNumber(r.qty) * (toNumber(r.salePrice) - toNumber(r.unitCost)) : 0), 0), { noSymbol: true }),
        '', '',
      ],
    });
  }

  function showDetail(p) {
    const s = getStock(p.id);
    const byWh = Object.entries(s.byWarehouse || {});
    const recent = query.where('movements', m => m.productId === p.id).slice(-12).reverse();
    modal({
      title: `${E(p.name)} — وضعیت موجودی`, size: 'lg',
      content: h('div', {}, [
        h('div.kv-list', {
          html: [
            kv('کد کالا', L(E(p.code || '—'))),
            kv('بارکد', `<span dir="ltr">${L(E(p.barcode || '—'))}</span>`),
            kv('دسته‌بندی', E((repo.category(p.categoryId) || {}).name || '—')),
            kv('نوع', E(PRODUCT_TYPES[p.type] || p.type)),
            kv('موجودی کل', `${qtyFmt(s.qty)} ${E(p.unit || '')}`),
            kv('بهای میانگین', money(s.cost)),
            kv('ارزش موجودی', money(s.value)),
            kv('قیمت فروش', money(p.salePrice)),
            kv('سود هر واحد', money(toNumber(p.salePrice) - s.cost)),
            kv('حاشیه سود', percent(toNumber(p.salePrice) ? ((toNumber(p.salePrice) - s.cost) / toNumber(p.salePrice)) * 100 : 0, 1)),
            kv('نقطه سفارش', p.reorderPoint ? qtyFmt(p.reorderPoint) : '—'),
            kv('حداقل موجودی', p.minStock ? qtyFmt(p.minStock) : '—'),
          ].map(([k, v]) => `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`).join(''),
        }),
        h('h4', { text: 'تفکیک انبارها', style: 'margin:16px 0 8px' }),
        byWh.length ? h('table.dt', {
          html: `<thead><tr><th class="l">انبار</th><th class="n">موجودی</th><th class="n">بهای واحد</th><th class="n">ارزش</th></tr></thead>
          <tbody>${byWh.map(([w, v]) => `<tr><td class="l">${E(repo.warehouseName(w))}</td><td class="n num">${qtyFmt(v.qty)}</td><td class="n num">${money(v.cost, { noSymbol: true })}</td><td class="n num">${money(v.value, { noSymbol: true })}</td></tr>`).join('')}</tbody>`,
        }) : emptyState('گردشی ثبت نشده است'),
        h('h4', { text: 'آخرین گردش‌ها', style: 'margin:16px 0 8px' }),
        recent.length ? h('div.dt-scroll', {
          style: 'max-height:230px',
          html: `<table class="dt"><thead><tr><th class="c">تاریخ</th><th class="c">نوع</th><th class="c">انبار</th><th class="n">ورود</th><th class="n">خروج</th><th class="n">مانده</th><th class="l">مرجع</th></tr></thead>
          <tbody>${recent.map(m => `<tr><td class="c num">${L(m.date)}</td><td class="c">${E(m.type)}</td><td class="c">${E(repo.warehouseName(m.warehouseId))}</td>
            <td class="n num">${toNumber(m.qty) > 0 ? qtyFmt(m.qty) : '—'}</td>
            <td class="n num">${toNumber(m.qty) < 0 ? qtyFmt(Math.abs(toNumber(m.qty))) : '—'}</td>
            <td class="n num b">${qtyFmt(m.balanceQty)}</td>
            <td class="l small">${E(m.refNumber || m.note || '—')}</td></tr>`).join('')}</tbody></table>`,
        }) : emptyState('گردشی ثبت نشده است'),
      ]),
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() }),
        btn('کاردکس کامل', { icon: 'history', variant: 'soft', onClick: () => { document.querySelector('.modal-backdrop')?.remove(); navigate('movements', { product: p.id }); } }),
        btn('ویرایش کالا', { icon: 'edit', variant: 'primary', onClick: () => { document.querySelector('.modal-backdrop')?.remove(); navigate('products', { edit: p.id }); } }),
      ],
    });
  }

  function exportRows() {
    return rows().map(r => ({
      'کد کالا': r.code, 'نام کالا': r.name, 'دسته‌بندی': (repo.category(r.categoryId) || {}).name || '',
      'واحد': r.unit, 'نوع': PRODUCT_TYPES[r.type] || r.type, 'موجودی': r.qty,
      'بهای واحد': r.unitCost, 'ارزش موجودی': r.value, 'قیمت فروش': r.salePrice,
      'سود بالقوه': round(toNumber(r.qty) * (toNumber(r.salePrice) - toNumber(r.unitCost))),
      'نقطه سفارش': r.reorderPoint, 'حداقل موجودی': r.minStock, 'وضعیت': r.statusLabel,
    }));
  }

  function doExport(kind) {
    const rws = exportRows();
    const cols = Object.keys(rws[0]).map(k => ({ key: k, label: k }));
    try {
      if (kind === 'csv') exportRowsCSV(rws, cols, 'inventory.csv');
      else if (kind === 'xlsx') exportRowsToXLSX(rws, cols, 'موجودی انبار');
      else exportRowsXML(rws, 'گزارش موجودی انبار');
      notify.success('خروجی دانلود شد');
    } catch (e) { notify.error(e.message); }
  }

  function printInventory() {
    import('../services/print.js').then(({ printReport }) => {
      const data = rows();
      printReport({
        title: 'گزارش موجودی و ارزش انبار',
        subtitle: `انبار: ${state.warehouse ? repo.warehouseName(state.warehouse) : 'همه انبارها'} — روش بهایابی: ${state.valuation === 'fixed' ? 'بهای ثابت' : 'میانگین موزون'}`,
        columns: [
          { label: 'کد', align: 'center', value: r => L(E(r.code)) },
          { label: 'نام کالا', align: 'left', value: r => E(r.name) },
          { label: 'واحد', align: 'center', value: r => E(r.unit) },
          { label: 'موجودی', align: 'right', value: r => qtyFmt(r.qty) },
          { label: 'بهای واحد', align: 'right', value: r => money(r.unitCost, { noSymbol: true }) },
          { label: 'ارزش موجودی', align: 'right', value: r => money(r.value, { noSymbol: true }) },
          { label: 'وضعیت', align: 'center', value: r => E(r.statusLabel) },
        ],
        rows: data,
        totals: ['جمع', '', '', qtyFmt(data.reduce((a, r) => a + toNumber(r.qty), 0)), '', money(data.reduce((a, r) => a + toNumber(r.value), 0), { noSymbol: true }), ''],
        sign: true,
      });
    });
  }

  let tableRef;
  function render() {
    page.innerHTML = '';
    page.appendChild(pageHeader('موجودی انبار', {
      icon: 'box',
      subtitle: 'موجودی لحظه‌ای کالاها با بهای تمام‌شده و ارزش‌گذاری انبار',
      breadcrumb: ['انبار و موجودی', 'موجودی کالا'],
      actions: [
        btn('رسید / حواله', { icon: 'swap', variant: 'primary', onClick: () => navigate('stock-ops') }),
        btn('انبارگردانی', { icon: 'check', variant: 'soft', onClick: () => navigate('stocktake') }),
        btn('چاپ گزارش', { icon: 'print', variant: 'outline', onClick: printInventory }),
      ],
    }));
    page.appendChild(summaryCards());
    page.appendChild(toolbar([
      { type: 'search', placeholder: 'جست‌وجوی کالا…', value: state.q, onInput: v => { state.q = v; refreshTable(); } },
      { type: 'select', label: 'انبار', options: warehouses.map(w => ({ id: w.id, label: w.name })), value: state.warehouse, placeholder: 'همه انبارها', onChange: v => { state.warehouse = v; render(); } },
      { type: 'select', label: 'دسته‌بندی', options: repo.categories().map(c => ({ id: c.id, label: c.name })), value: state.category, placeholder: 'همه', onChange: v => { state.category = v; refreshTable(); } },
      { type: 'select', label: 'بهایابی', options: [{ id: 'average', label: 'میانگین موزون' }, { id: 'fixed', label: 'بهای ثابت (قیمت خرید)' }], value: state.valuation, onChange: v => { state.valuation = v; render(); } },
      {
        type: 'group', items: [
          { label: 'فقط رو به اتمام', icon: 'alert', variant: state.low ? 'primary' : 'ghost', size: 'sm', onClick: () => { state.low = !state.low; render(); } },
          { label: 'فقط دارای موجودی', icon: 'box', variant: state.onlyStock ? 'primary' : 'ghost', size: 'sm', onClick: () => { state.onlyStock = !state.onlyStock; refreshTable(); } },
        ],
      },
      { type: 'spacer' },
      {
        type: 'group', items: [
          { label: 'CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('csv') },
          { label: 'اکسل', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('xlsx') },
          { label: 'XML', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('xml') },
        ],
      },
    ]));

    const c = card(null, h('div#inv-table'));
    page.appendChild(c);
    tableRef = buildTable();
    c.querySelector('#inv-table').appendChild(tableRef.el);

    // نمودار ارزش موجودی بر اساس دسته
    const rep = inventoryReport({ warehouseId: state.warehouse, valuation: state.valuation });
    if (rep.byCategory.length) {
      page.appendChild(card('ارزش موجودی بر اساس دسته‌بندی',
        h('div', { html: hbarChart(rep.byCategory.map(c => ({ label: c.label, value: c.value })), { max: 8 }) })));
    }
  }

  function refreshTable() {
    const holder = page.querySelector('#inv-table');
    if (!holder) return render();
    tableRef = buildTable();
    holder.innerHTML = '';
    holder.appendChild(tableRef.el);
  }

  render();
  return page;
}

function kv(k, v) { return `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`; }
