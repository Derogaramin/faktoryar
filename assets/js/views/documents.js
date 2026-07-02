/**
 * فاکتوریار — نمای فهرست اسناد (فاکتور فروش/خرید، مرجوعی، پیش‌فاکتور)
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, settings, log } from '../data/db.js';
import { money, num, qty as qtyFmt, toFa, getNumberSettings, percent } from '../utils/numbers.js';
import { jFormat, monthRange, yearRange, addDays } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, iconBtn, badge, statusBadge, confirmDialog, notify, datePicker, L, tabs } from '../ui/components.js';
import { listDocs, confirmDoc, cancelDoc, deleteDoc, duplicateDoc, convertProforma } from '../domain/documents.js';
import { DOC_TYPES, PAYMENT_METHODS } from '../data/defaults.js';
import { navigate } from '../router.js';
import { exportRowsCSV, exportRowsXML, exportRowsToXLSX } from '../services/io.js';
import { printReport, invoiceHTML, preview } from '../services/print.js';
import { getStock } from '../domain/inventory.js';

const E = escapeHtml;

const COLUMNS = [
  { key: 'docNumber', label: 'شماره', align: 'center', width: '112px', value: r => `<b class="num">${L(r.docNumber)}</b>` },
  { key: 'date', label: 'تاریخ', align: 'center', width: '96px', value: r => `<span class="num">${L(r.date)}</span>` },
  { key: 'partyName', label: 'طرف حساب', align: 'left', value: r => E(r.partyName) },
  { key: 'itemsCount', label: 'اقلام', align: 'center', width: '62px', value: r => L((r.items || []).length) },
  { key: 'sumGross', label: 'جمع کل', align: 'right', width: '118px', value: r => `<span class="num">${money(r.calc.sumGross, { noSymbol: true })}</span>` },
  { key: 'discount', label: 'تخفیف', align: 'right', width: '100px', value: r => r.calc.totalDiscount ? `<span class="num" style="color:var(--warning)">${money(r.calc.totalDiscount, { noSymbol: true })}</span>` : '<span class="mut">—</span>' },
  { key: 'vat', label: 'مالیات', align: 'right', width: '100px', value: r => r.calc.totalVat ? `<span class="num">${money(r.calc.totalVat, { noSymbol: true })}</span>` : '<span class="mut">—</span>' },
  { key: 'total', label: 'مبلغ سند', align: 'right', width: '128px', value: r => `<b class="num">${money(r.calc.total, { noSymbol: true })}</b>` },
  { key: 'balance', label: 'مانده', align: 'right', width: '110px', value: r => r.calc.balance > 0 ? `<span class="num" style="color:var(--danger)">${money(r.calc.balance, { noSymbol: true })}</span>` : `<span class="num mut">تسویه</span>` },
  { key: 'status', label: 'وضعیت', align: 'center', width: '92px', value: r => statusEl(r.status) },
];

function statusEl(status) {
  const map = { confirmed: ['تأییدشده', 'success'], draft: ['پیش‌نویس', 'warning'], cancelled: ['باطل', 'danger'] };
  const [t, k] = map[status] || [status, 'muted'];
  return `<span class="badge b-${k}">${t}</span>`;
}

export async function documentsView(params = {}, routeKey = '') {
  const type = routeKey || params.type || 'sale';
  const meta = DOC_TYPES[type] || DOC_TYPES.sale;
  const st = settings();

  const state = {
    q: params.q || '',
    status: params.status || '',
    partyId: params.party || '',
    from: params.from || '',
    to: params.to || '',
    page: 1,
    limit: 15,
  };

  const page = h('div.page');

  function header() {
    return pageHeader(meta.label + '‌ها', {
      icon: meta.icon,
      subtitle: `فهرست ${meta.label}‌های ثبت‌شده — جمع کل: ${money(summary().total)}`,
      breadcrumb: [type.includes('sale') || type === 'proforma' ? 'فروش و مشتریان' : 'خرید و تأمین', meta.label + '‌ها'],
      actions: [
        btn('صدور ' + meta.label, { icon: 'plus', variant: 'primary', onClick: () => navigate('doc-form', { type, new: 1 }) }),
        btn('چاپ فهرست', { icon: 'print', variant: 'outline', onClick: () => printList() }),
      ],
    });
  }

  function summary() {
    const all = listDocs({ ...state, page: 1, limit: 1e9 });
    return all.items.reduce((a, d) => ({
      count: a.count + 1,
      gross: a.gross + d.calc.sumGross,
      discount: a.discount + d.calc.totalDiscount,
      vat: a.vat + d.calc.totalVat,
      total: a.total + d.calc.total,
      balance: a.balance + Math.max(0, d.calc.balance),
    }), { count: 0, gross: 0, discount: 0, vat: 0, total: 0, balance: 0 });
  }

  function toolbarEl() {
    const parties = repo.parties(meta.party === 'supplier' ? 'supplier' : 'customer');
    const fromDp = datePicker({ value: state.from });
    const toDp = datePicker({ value: state.to });
    fromDp.querySelector('input').addEventListener('change', () => { state.from = fromDp.dataset.dateValue; state.page = 1; refreshTable(); });
    toDp.querySelector('input').addEventListener('change', () => { state.to = toDp.dataset.dateValue; state.page = 1; refreshTable(); });

    const presets = h('div.btn-group');
    [
      { label: 'امروز', f: () => { const t = jFormat(new Date()); return { from: t, to: t }; } },
      { label: 'این ماه', f: () => { const r = monthRange(new Date()); return { from: r.from, to: r.to }; } },
      { label: 'امسال', f: () => { const r = yearRange(new Date()); return { from: r.from, to: r.to }; } },
      { label: 'همه', f: () => ({ from: '', to: '' }) },
    ].forEach(p => {
      presets.appendChild(btn(p.label, {
        size: 'sm', variant: 'ghost',
        onClick: () => {
          const r = p.f();
          state.from = r.from; state.to = r.to; state.page = 1;
          fromDp.dataset.dateValue = r.from; fromDp.querySelector('input').value = r.from;
          toDp.dataset.dateValue = r.to; toDp.querySelector('input').value = r.to;
          refreshTable(); refreshHeader();
        },
      }));
    });

    return toolbar([
      { type: 'search', placeholder: 'جست‌وجو: شماره سند، نام طرف حساب، کالا…', value: state.q, onInput: v => { state.q = v; state.page = 1; refreshTable(); refreshHeader(); } },
      {
        type: 'select', label: 'وضعیت', value: state.status, placeholder: 'همه',
        options: [{ id: 'confirmed', label: 'تأییدشده' }, { id: 'draft', label: 'پیش‌نویس' }, { id: 'cancelled', label: 'باطل‌شده' }],
        onChange: v => { state.status = v; state.page = 1; refreshTable(); refreshHeader(); },
      },
      {
        type: 'select', label: 'طرف حساب', value: state.partyId, placeholder: 'همه', valueKey: 'id', labelKey: 'name',
        options: parties, onChange: v => { state.partyId = v; state.page = 1; refreshTable(); refreshHeader(); },
      },
      h('div.date-filter', {}, [h('label', { text: 'از' }), fromDp, h('label', { text: 'تا' }), toDp, presets]),
      { type: 'spacer' },
      {
        type: 'group', items: [
          { label: 'CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => exportList('csv') },
          { label: 'اکسل', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => exportList('xlsx') },
          { label: 'XML', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => exportList('xml') },
        ],
      },
    ]);
  }

  function exportRows() {
    return listDocs({ ...state, page: 1, limit: 1e9 }).items.map(d => ({
      شماره: d.docNumber, نوع: d.typeName, وضعیت: d.statusLabel, تاریخ: d.date, 'تاریخ میلادی': '',
      'طرف حساب': d.partyName, انبار: d.warehouseName, 'تعداد اقلام': (d.items || []).length,
      'جمع مقدار': d.calc.totalQty, 'جمع کل': d.calc.sumGross, تخفیف: d.calc.totalDiscount,
      'جمع خالص': d.calc.totalNet, مالیات: d.calc.totalVat, 'مبلغ قابل پرداخت': d.calc.total,
      'پرداخت‌شده': d.calc.paid, مانده: d.calc.balance, 'روش تسویه': (PAYMENT_METHODS.find(m => m.id === d.paymentMethod) || {}).label || d.paymentMethod,
      توضیحات: d.note || '',
    }));
  }

  function exportList(kind) {
    const rows = exportRows();
    const cols = Object.keys(rows[0] || {}).map(k => ({ key: k, label: k }));
    try {
      if (kind === 'csv') exportRowsCSV(rows, cols, `${type}-list.csv`);
      else if (kind === 'xlsx') exportRowsToXLSX(rows, cols, meta.label + 'ها');
      else exportRowsXML(rows, meta.label + 'ها');
      notify.success('فایل خروجی دانلود شد');
    } catch (e) { notify.error(e.message); }
  }

  function printList() {
    const res = listDocs({ ...state, page: 1, limit: 1e9 });
    printReport({
      title: meta.label + '‌ها',
      subtitle: `بازه: ${state.from || 'ابتدا'} تا ${state.to || 'اکنون'} — ${L(res.items.length)} سند`,
      info: [['نام شرکت', E(st.company.name)], ['تهیه‌شده در', L(jFormat(new Date(), true))]],
      columns: [
        { label: 'شماره', align: 'center', value: r => L(E(r.docNumber)) },
        { label: 'تاریخ', align: 'center', value: r => L(E(r.date)) },
        { label: 'طرف حساب', align: 'left', value: r => E(r.partyName) },
        { label: 'جمع کل', align: 'right', value: r => money(r.calc.sumGross, { noSymbol: true }) },
        { label: 'تخفیف', align: 'right', value: r => money(r.calc.totalDiscount, { noSymbol: true }) },
        { label: 'مالیات', align: 'right', value: r => money(r.calc.totalVat, { noSymbol: true }) },
        { label: 'مبلغ سند', align: 'right', value: r => money(r.calc.total, { noSymbol: true }) },
        { label: 'مانده', align: 'right', value: r => money(r.calc.balance, { noSymbol: true }) },
        { label: 'وضعیت', align: 'center', value: r => E(r.statusLabel) },
      ],
      rows: res.items,
      totals: ['جمع', '', '', money(res.items.reduce((a, r) => a + r.calc.sumGross, 0), { noSymbol: true }),
        money(res.items.reduce((a, r) => a + r.calc.totalDiscount, 0), { noSymbol: true }),
        money(res.items.reduce((a, r) => a + r.calc.totalVat, 0), { noSymbol: true }),
        money(res.items.reduce((a, r) => a + r.calc.total, 0), { noSymbol: true }),
        money(res.items.reduce((a, r) => a + Math.max(0, r.calc.balance), 0), { noSymbol: true }), ''],
      sign: true,
    });
  }

  function rowActions(r) {
    const acts = [];
    acts.push({ icon: 'eye', title: 'مشاهده', variant: 'soft', onClick: () => navigate('doc-form', { type, view: r.id }) });
    acts.push({ icon: 'print', title: 'چاپ / PDF', onClick: async () => { const { printInvoice } = await import('../services/print.js'); printInvoice(r.id); } });
    if (r.status === 'draft') {
      acts.push({
        icon: 'check', title: 'تأیید و قطعی‌سازی', variant: 'success',
        onClick: async () => {
          const ok = await confirmDialog({ title: 'تأیید سند', message: `سند ${r.docNumber} تأیید و در انبار و حساب‌ها ثبت شود؟`, confirmText: 'تأیید سند' });
          if (!ok) return;
          try { confirmDoc(r.id); notify.success('سند تأیید و ثبت شد'); refreshTable(); refreshHeader(); }
          catch (e) { notify.error(e.message); }
        },
      });
      acts.push({ icon: 'edit', title: 'ویرایش', onClick: () => navigate('doc-form', { type, edit: r.id }) });
    }
    if (r.status === 'confirmed') {
      acts.push({
        icon: 'x', title: 'باطل‌سازی', variant: 'danger',
        onClick: async () => {
          const ok = await confirmDialog({ title: 'باطل‌سازی سند', message: `سند ${r.docNumber} باطل شود؟ اثرات انباری و مالی آن برگشت می‌خورد.`, confirmText: 'باطل‌سازی', danger: true });
          if (!ok) return;
          cancelDoc(r.id, 'باطل‌سازی توسط کاربر');
          notify.warn('سند باطل شد');
          refreshTable(); refreshHeader();
        },
      });
    }
    if (r.status === 'cancelled') {
      acts.push({
        icon: 'refresh', title: 'بازگردانی به پیش‌نویس', variant: 'success',
        onClick: async () => {
          const { restoreDoc } = await import('../domain/documents.js');
          restoreDoc(r.id); notify.success('به پیش‌نویس بازگشت'); refreshTable(); refreshHeader();
        },
      });
    }
    acts.push({
      icon: 'copy', title: 'کپی سند', onClick: async () => {
        try {
          const c = duplicateDoc(r.id);
          notify.success('کپی ایجاد شد: ' + c.docNumber);
          refreshTable(); refreshHeader();
        } catch (e) { notify.error(e.message); }
      },
    });
    if (type === 'proforma' && r.status !== 'cancelled') {
      acts.push({
        icon: 'invoice', title: 'تبدیل به فاکتور فروش', variant: 'success',
        onClick: async () => {
          const ok = await confirmDialog({ title: 'تبدیل پیش‌فاکتور', message: 'این پیش‌فاکتور به فاکتور فروش تبدیل شود؟', confirmText: 'تبدیل' });
          if (!ok) return;
          const d = convertProforma(r.id);
          notify.success('فاکتور فروش ایجاد شد: ' + d.docNumber);
          navigate('doc-form', { type: 'sale', view: d.id });
        },
      });
    }
    acts.push({
      icon: 'trash', title: 'حذف', variant: 'danger',
      onClick: async () => {
        const ok = await confirmDialog({ title: 'حذف سند', message: `سند ${r.docNumber} برای همیشه حذف شود؟`, confirmText: 'حذف', danger: true, details: 'این عمل قابل بازگشت نیست. برای حفظ تاریخچه، «باطل‌سازی» توصیه می‌شود.' });
        if (!ok) return;
        try { deleteDoc(r.id, true); notify.success('حذف شد'); refreshTable(); refreshHeader(); }
        catch (e) { notify.error(e.message); }
      },
    });
    return acts;
  }

  function buildTable() {
    const res = listDocs({ ...state, page: 1, limit: 1e9 });
    const rows = res.items;
    const sum = summary();
    const cols = [...COLUMNS];
    return dataTable({
      columns: cols,
      rows,
      pageSize: state.limit,
      empty: `هیچ ${meta.label}ی با این فیلترها یافت نشد`,
      sortKey: 'date', sortDir: -1,
      onRowClick: r => navigate('doc-form', { type, view: r.id }),
      actions: rowActions,
      summary: [
        `جمع (${L(res.total)} سند)`, '', '', '',
        money(sum.gross, { noSymbol: true }), money(sum.discount, { noSymbol: true }),
        money(sum.vat, { noSymbol: true }), money(sum.total, { noSymbol: true }), money(sum.balance, { noSymbol: true }), '',
      ],
    });
  }

  let tableRef = null, headEl = null;
  function refreshTable() {
    const holder = page.querySelector('#docs-table');
    if (!holder) return;
    tableRef = buildTable();
    holder.innerHTML = '';
    holder.appendChild(tableRef.el);
  }

  function refreshHeader() {
    const newHead = header();
    if (headEl && headEl.parentNode) headEl.replaceWith(newHead);
    else page.prepend(newHead);
    headEl = newHead;
  }

  page.appendChild(header());
  headEl = page.firstChild;
  page.appendChild(toolbarEl());

  const cardEl = card(null, h('div#docs-table'));
  page.appendChild(cardEl);
  refreshTable();

  // راهنما
  page.appendChild(h('div.tip-box', {
    html: `${icon('info', 17)}<div>
      <b>راهنما:</b> برای صدور سند جدید روی «${E(meta.label)}» در بالا کلیک کنید یا کلید <span class="kbd">Ctrl+N</span> را بزنید.
      اسناد <b>پیش‌نویس</b> هیچ اثری بر موجودی و حساب‌ها ندارند؛ با «تأیید سند» گردش انبار و مالی ثبت می‌شود.
      برای حفظ تاریخچه، به‌جای حذف از <b>باطل‌سازی</b> استفاده کنید.
    </div>`,
  }));

  return page;
}
