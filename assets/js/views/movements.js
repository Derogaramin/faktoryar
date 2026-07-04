/**
 * فاکتوریار — نمای گردش انبار و کاردکس کالا
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query } from '../data/db.js';
import { money, qty as qtyFmt, toNumber, round } from '../utils/numbers.js';
import { jFormat, monthRange, jalaliToDate } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, badge, datePicker, modal, notify, emptyState, L, tabs } from '../ui/components.js';
import { kardex, movements as getMovements, getStock } from '../domain/inventory.js';
import { MOVEMENT_TYPES } from '../data/defaults.js';
import { exportRowsCSV, exportRowsXML, exportRowsToXLSX } from '../services/io.js';
import { navigate } from '../router.js';

const E = escapeHtml;
const typeColors = {
  purchase: 'success', sale: 'primary', sale_return: 'warning', purchase_return: 'warning',
  production_in: 'info', production_out: 'purple', receipt: 'success', issue: 'warning',
  transfer_in: 'info', transfer_out: 'warning', adjustment: 'danger', opening: 'muted', cancelled: 'muted',
};

export default async function movementsView(params = {}) {
  const state = {
    product: params.product || '', warehouse: params.warehouse || '',
    type: params.type || '', from: params.from || '', to: params.to || '',
  };
  const page = h('div.page');

  function data() {
    if (state.product) return kardex(state.product, { warehouseId: state.warehouse, from: state.from, to: state.to });
    return getMovements({ productId: state.product, warehouseId: state.warehouse, type: state.type, from: state.from, to: state.to })
      .map(m => ({
        ...m,
        typeLabel: (MOVEMENT_TYPES[m.type] || {}).label || m.type,
        in: toNumber(m.qty) > 0 ? toNumber(m.qty) : 0,
        out: toNumber(m.qty) < 0 ? Math.abs(toNumber(m.qty)) : 0,
      })).reverse();
  }

  const columns = [
    { key: 'date', label: 'تاریخ', align: 'center', width: '98px', value: r => `<span class="num">${L(r.date)}</span>` },
    { key: 'typeLabel', label: 'نوع گردش', align: 'center', width: '136px', value: r => `<span class="badge b-${typeColors[r.type] || 'muted'}">${E(r.typeLabel)}</span>` },
    {
      key: 'product', label: 'کالا', align: 'left',
      value: r => {
        const p = repo.product(r.productId);
        return p ? `<b>${E(p.name)}</b><div class="small mut num">${L(E(p.code || ''))}</div>` : '<span class="mut">—</span>';
      },
    },
    { key: 'warehouse', label: 'انبار', align: 'center', width: '128px', value: r => E(repo.warehouseName(r.warehouseId)) },
    { key: 'in', label: 'ورود', align: 'right', width: '92px', value: r => r.in ? `<b style="color:var(--success)" class="num">${qtyFmt(r.in)}</b>` : '<span class="mut">—</span>' },
    { key: 'out', label: 'خروج', align: 'right', width: '92px', value: r => r.out ? `<b style="color:var(--danger)" class="num">${qtyFmt(r.out)}</b>` : '<span class="mut">—</span>' },
    { key: 'unitCost', label: 'بهای واحد', align: 'right', width: '116px', value: r => money(r.unitCost, { noSymbol: true }) },
    { key: 'amount', label: 'مبلغ', align: 'right', width: '126px', value: r => money(r.amount, { noSymbol: true }) },
    { key: 'balanceQty', label: 'مانده تعداد', align: 'right', width: '104px', value: r => `<b class="num">${qtyFmt(r.balanceQty)}</b>` },
    { key: 'refNumber', label: 'مرجع', align: 'center', width: '126px', value: r => r.refNumber ? `<span class="num small">${L(E(r.refNumber))}</span>` : `<span class="small mut">${E((r.note || '').slice(0, 26))}</span>` },
  ];

  function summary() {
    const d = data();
    return [
      '', '', '', '',
      qtyFmt(d.reduce((a, r) => a + toNumber(r.in), 0)),
      qtyFmt(d.reduce((a, r) => a + toNumber(r.out), 0)),
      '', money(d.reduce((a, r) => a + toNumber(r.amount), 0), { noSymbol: true }),
      '', ``,
    ];
  }

  function exportRows() {
    return data().map(r => {
      const p = repo.product(r.productId) || {};
      return {
        'تاریخ': r.date, 'نوع گردش': r.typeLabel, 'کد کالا': p.code || '', 'نام کالا': p.name || '',
        'انبار': repo.warehouseName(r.warehouseId), 'ورود': r.in || 0, 'خروج': r.out || 0,
        'بهای واحد': r.unitCost, 'مبلغ': r.amount, 'مانده تعداد': r.balanceQty, 'مانده بها': r.balanceCost,
        'مرجع': r.refNumber || '', 'شرح': r.note || '',
      };
    });
  }

  function doExport(kind) {
    const rows = exportRows();
    const cols = Object.keys(rows[0] || {}).map(k => ({ key: k, label: k }));
    try {
      if (kind === 'csv') exportRowsCSV(rows, cols, 'movements.csv');
      else if (kind === 'xlsx') exportRowsToXLSX(rows, cols, 'گردش انبار');
      else exportRowsXML(rows, 'گردش انبار');
      notify.success('خروجی دانلود شد');
    } catch (e) { notify.error(e.message); }
  }

  function printKardex() {
    import('../services/print.js').then(({ printReport }) => {
      const p = state.product ? repo.product(state.product) : null;
      const d = data();
      printReport({
        title: p ? `کاردکس کالا — ${p.name}` : 'گزارش گردش انبار',
        subtitle: `بازه: ${state.from || 'ابتدا'} تا ${state.to || 'اکنون'}${state.warehouse ? ' — انبار: ' + repo.warehouseName(state.warehouse) : ''}`,
        info: p ? [['کد کالا', L(E(p.code))], ['واحد', E(p.unit)], ['موجودی فعلی', qtyFmt(getStock(p.id).qty)]] : [],
        columns: [
          { label: 'تاریخ', align: 'center', value: r => L(r.date) },
          { label: 'نوع', align: 'center', value: r => E(r.typeLabel) },
          ...(p ? [] : [{ label: 'کالا', align: 'left', value: r => E((repo.product(r.productId) || {}).name || '') }]),
          { label: 'انبار', align: 'center', value: r => E(repo.warehouseName(r.warehouseId)) },
          { label: 'ورود', align: 'right', value: r => r.in ? qtyFmt(r.in) : '—' },
          { label: 'خروج', align: 'right', value: r => r.out ? qtyFmt(r.out) : '—' },
          { label: 'بهای واحد', align: 'right', value: r => money(r.unitCost, { noSymbol: true }) },
          { label: 'مانده', align: 'right', value: r => qtyFmt(r.balanceQty) },
          { label: 'مرجع', align: 'center', value: r => L(E(r.refNumber || '')) },
        ],
        rows: d,
        totals: ['جمع', '', '', qtyFmt(d.reduce((a, r) => a + toNumber(r.in), 0)), qtyFmt(d.reduce((a, r) => a + toNumber(r.out), 0)), '', '', ''],
        sign: true,
      });
    });
  }

  function render() {
    page.innerHTML = '';
    const product = state.product ? repo.product(state.product) : null;
    page.appendChild(pageHeader(product ? `کاردکس — ${product.name}` : 'گردش انبار', {
      icon: 'history',
      subtitle: product
        ? `موجودی فعلی: ${qtyFmt(getStock(product.id).qty)} ${E(product.unit || '')} — بهای میانگین: ${money(getStock(product.id).cost)}`
        : 'فهرست کامل ورود و خروج کالا در همه انبارها',
      breadcrumb: ['انبار و موجودی', product ? 'کاردکس کالا' : 'گردش انبار'],
      actions: [
        product ? btn('همه گردش‌ها', { icon: 'list', variant: 'ghost', onClick: () => { state.product = ''; render(); } }) : null,
        btn('چاپ', { icon: 'print', variant: 'outline', onClick: printKardex }),
        btn('رسید / حواله', { icon: 'plus', variant: 'primary', onClick: () => navigate('stock-ops') }),
      ].filter(Boolean),
    }));

    const fromDp = datePicker({ value: state.from });
    const toDp = datePicker({ value: state.to });
    fromDp.querySelector('input').placeholder = 'از تاریخ';
    toDp.querySelector('input').placeholder = 'تا تاریخ';
    fromDp.querySelector('input').addEventListener('change', () => { state.from = fromDp.dataset.dateValue; renderTable(); });
    toDp.querySelector('input').addEventListener('change', () => { state.to = toDp.dataset.dateValue; renderTable(); });

    page.appendChild(toolbar([
      {
        type: 'select', label: 'کالا', valueKey: 'id', labelKey: 'label', value: state.product, placeholder: 'همه کالاها',
        options: repo.products().map(p => ({ id: p.id, label: `${p.code} — ${p.name}` })),
        onChange: v => { state.product = v; render(); },
      },
      {
        type: 'select', label: 'انبار', value: state.warehouse, placeholder: 'همه انبارها',
        options: repo.warehouses().map(w => ({ id: w.id, label: w.name })),
        onChange: v => { state.warehouse = v; renderTable(); },
      },
      {
        type: 'select', label: 'نوع گردش', value: state.type, placeholder: 'همه',
        options: Object.entries(MOVEMENT_TYPES).map(([id, m]) => ({ id, label: m.label })),
        onChange: v => { state.type = v; renderTable(); },
      },
      h('div.date-filter', {}, [h('label', { text: 'از' }), fromDp, h('label', { text: 'تا' }), toDp]),
      {
        type: 'group', items: [
          { label: 'این ماه', variant: 'ghost', size: 'sm', onClick: () => { const r = monthRange(new Date()); state.from = r.from; state.to = r.to; render(); } },
          { label: 'همه', variant: 'ghost', size: 'sm', onClick: () => { state.from = ''; state.to = ''; render(); } },
        ],
      },
      { type: 'spacer' },
      {
        type: 'group', items: [
          { label: 'CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('csv') },
          { label: 'اکسل', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('xlsx') },
        ],
      },
    ]));

    const c = card(null, h('div#mv-table'));
    page.appendChild(c);
    renderTable();

    function renderTable() {
      const holder = page.querySelector('#mv-table');
      if (!holder) return;
      const t = dataTable({
        columns, rows: data(), pageSize: 30, sortKey: null, dense: true,
        empty: 'گردشی با این فیلترها ثبت نشده است',
        actions: [{
          icon: 'print', title: 'چاپ رسید/حواله', onClick: async r => {
            const { printStockMovement } = await import('../services/print.js');
            printStockMovement(r.id);
          },
        }],
        summary: summary(),
      });
      holder.innerHTML = '';
      holder.appendChild(t.el);
    }
  }

  render();
  return page;
}
