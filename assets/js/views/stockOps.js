/**
 * فاکتوریار — عملیات دستی انبار: رسید، حواله، انتقال بین انبارها
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, settings, log } from '../data/db.js';
import { money, qty as qtyFmt, toNumber, round } from '../utils/numbers.js';
import { jFormat } from '../utils/jalaali.js';
import { pageHeader, card, tabs, btn, formBuilder, modal, notify, datePicker, dataTable, badge, emptyState, L, confirmDialog } from '../ui/components.js';
import { manualMovement, transferStock, getStock } from '../domain/inventory.js';
import { MOVEMENT_TYPES } from '../data/defaults.js';
import { navigate } from '../router.js';

const E = escapeHtml;

export default async function stockOpsView(params = {}) {
  let active = params.tab || 'receipt';
  const page = h('div.page');

  page.appendChild(pageHeader('رسید و حواله انبار', {
    icon: 'swap',
    subtitle: 'ثبت ورود و خروج دستی کالا و انتقال بین انبارها (بدون فاکتور)',
    breadcrumb: ['انبار و موجودی', 'رسید / حواله / انتقال'],
    actions: [
      btn('انبارگردانی', { icon: 'check', variant: 'soft', onClick: () => navigate('stocktake') }),
      btn('گردش انبار', { icon: 'history', variant: 'outline', onClick: () => navigate('movements') }),
    ],
  }));

  const tabsEl = tabs([
    { key: 'receipt', label: 'رسید انبار (ورود)', icon: 'download' },
    { key: 'issue', label: 'حواله انبار (خروج)', icon: 'upload' },
    { key: 'transfer', label: 'انتقال بین انبارها', icon: 'swap' },
    { key: 'list', label: 'عملیات‌های ثبت‌شده', icon: 'list' },
  ], active, key => { active = key; render(); });
  page.appendChild(tabsEl);

  const holder = h('div');
  page.appendChild(holder);

  function render() {
    holder.innerHTML = '';
    if (active === 'receipt') holder.appendChild(receiptForm());
    else if (active === 'issue') holder.appendChild(issueForm());
    else if (active === 'transfer') holder.appendChild(transferForm());
    else holder.appendChild(listPanel());
  }

  /* ---------- رسید ---------- */
  function receiptForm() {
    return movementForm({
      title: 'رسید انبار — ورود کالا',
      icon: 'download',
      type: 'receipt',
      hint: 'برای ورود کالا بدون فاکتور خرید (برگشت از مشتری، موجودی یافت‌شده، تولید کارگاهی و…) استفاده می‌شود. بهای واردشده در میانگین بهای کالا تأثیر می‌گذارد.',
      fields: [
        { name: 'date', label: 'تاریخ', type: 'date', required: true },
        { name: 'warehouseId', label: 'انبار مقصد', type: 'select', options: repo.warehouses().map(w => ({ id: w.id, label: w.name })), valueKey: 'id', labelKey: 'label', required: true },
        { name: 'productId', label: 'کالا', type: 'select', options: productOptions(), valueKey: 'id', labelKey: 'label', required: true, full: true },
        { name: 'qty', label: 'مقدار ورود', type: 'number', required: true, localized: false },
        { name: 'unitCost', label: 'بهای هر واحد', type: 'number', money: true },
        { name: 'note', label: 'شرح', type: 'textarea', full: true, rows: 2 },
      ],
      onSubmit: (v) => {
        const m = manualMovement({ type: 'receipt', date: v.date, productId: v.productId, warehouseId: v.warehouseId, qty: Math.abs(toNumber(v.qty)), unitCost: toNumber(v.unitCost), note: v.note });
        log('رسید انبار', 'movements', m.id, `${(repo.product(v.productId) || {}).name} — ${qtyFmt(m.qty)}`);
        notify.success(`رسید ثبت شد — موجودی جدید: ${qtyFmt(getStock(v.productId, v.warehouseId).qty)}`);
        return m;
      },
      defaultProduct: params.product || '',
    });
  }

  /* ---------- حواله ---------- */
  function issueForm() {
    return movementForm({
      title: 'حواله انبار — خروج کالا',
      icon: 'upload',
      type: 'issue',
      hint: 'خروج کالا بدون فاکتور فروش (مصرف داخلی، نمونه، اهدا، ضایاعت و…). بهای خروج بر اساس میانگین موزون محاسبه می‌شود.',
      fields: [
        { name: 'date', label: 'تاریخ', type: 'date', required: true },
        { name: 'warehouseId', label: 'انبار مبدأ', type: 'select', options: repo.warehouses().map(w => ({ id: w.id, label: w.name })), valueKey: 'id', labelKey: 'label', required: true },
        { name: 'productId', label: 'کالا', type: 'select', options: productOptions(), valueKey: 'id', labelKey: 'label', required: true, full: true },
        { name: 'qty', label: 'مقدار خروج', type: 'number', required: true, localized: false },
        { name: 'note', label: 'شرح / علت خروج', type: 'textarea', full: true, rows: 2 },
      ],
      onSubmit: (v) => {
        const stock = getStock(v.productId, v.warehouseId);
        if (toNumber(v.qty) > stock.qty) {
          if (!confirm(`موجودی انبار ${qtyFmt(stock.qty)} است و مقدار درخواستی ${qtyFmt(v.qty)}.\n\nادامه می‌دهید؟ (موجودی منفی ثبت می‌شود)`)) throw new Error('cancel');
        }
        const m = manualMovement({ type: 'issue', date: v.date, productId: v.productId, warehouseId: v.warehouseId, qty: -Math.abs(toNumber(v.qty)), note: v.note });
        log('حواله انبار', 'movements', m.id, `${(repo.product(v.productId) || {}).name} — ${qtyFmt(m.qty)}`);
        notify.success(`حواله ثبت شد — موجودی جدید: ${qtyFmt(getStock(v.productId, v.warehouseId).qty)}`);
        return m;
      },
      defaultProduct: params.product || '',
    });
  }

  /* ---------- انتقال ---------- */
  function transferForm() {
    const warehouses = repo.warehouses();
    const fields = [
      { name: 'date', label: 'تاریخ', type: 'date', required: true },
      { name: 'productId', label: 'کالا', type: 'select', options: productOptions(), valueKey: 'id', labelKey: 'label', required: true, full: true },
      { name: 'from', label: 'از انبار', type: 'select', options: warehouses.map(w => ({ id: w.id, label: w.name })), valueKey: 'id', labelKey: 'label', required: true },
      { name: 'to', label: 'به انبار', type: 'select', options: warehouses.map(w => ({ id: w.id, label: w.name })), valueKey: 'id', labelKey: 'label', required: true },
      { name: 'qty', label: 'مقدار', type: 'number', required: true, localized: false },
      { name: 'note', label: 'شرح', type: 'textarea', full: true, rows: 2 },
    ];
    const fb = formBuilder(fields, { date: jFormat(new Date()), from: warehouses[0]?.id || '', to: warehouses[1]?.id || warehouses[0]?.id || '' }, { columns: 2 });
    const info = h('div', { style: 'margin-top:12px' });
    function upd() {
      const v = fb.getValues();
      if (!v.productId) { info.innerHTML = ''; return; }
      const s = getStock(v.productId, v.from);
      info.innerHTML = `<div class="tip-box">${icon('box', 17)}<div>موجودی در انبار مبدأ (<b>${E(repo.warehouseName(v.from))}</b>): <b>${qtyFmt(s.qty)}</b> — بهای میانگین: <b>${money(s.cost)}</b>${toNumber(v.qty) > s.qty ? '<br><span style="color:var(--danger)">⚠ مقدار درخواستی بیش از موجودی است</span>' : ''}</div></div>`;
    }
    Object.values(fb.refs).forEach(r => { const t = r.tagName === 'DIV' ? r.querySelector('input,select') : r; t && t.addEventListener('change', upd); });
    setTimeout(upd, 60);

    return card('انتقال بین انبارها', h('div', {}, [
      h('div.tip-box', { html: `${icon('swap', 17)}<div>انتقال کالا بین دو انبار؛ بها (میانگین موزون) بدون تغییر به انبار مقصد منتقل می‌شود و دو گردش «انتقال خروج» و «انتقال ورود» ثبت می‌گردد.</div>`, style: 'margin-bottom:14px' }),
      fb.root, info,
    ]), {
      actions: [btn('ثبت انتقال', {
        icon: 'swap', variant: 'primary',
        onClick: () => {
          const errs = fb.validate();
          if (errs) { notify.error(errs[0].msg); return; }
          const v = fb.getValues();
          if (v.from === v.to) { notify.error('انبار مبدأ و مقصد یکی است'); return; }
          try {
            transferStock({ date: v.date, productId: v.productId, fromWarehouseId: v.from, toWarehouseId: v.to, qty: Math.abs(toNumber(v.qty)), note: v.note });
            log('انتقال بین انبارها', 'movements', v.productId, `${qtyFmt(v.qty)} از ${repo.warehouseName(v.from)} به ${repo.warehouseName(v.to)}`);
            notify.success('انتقال با موفقیت ثبت شد');
            upd();
          } catch (e) { if (e.message !== 'cancel') notify.error(e.message); }
        },
      })],
    });
  }

  /* ---------- فرم عمومی رسید/حواله ---------- */
  function movementForm(cfg) {
    const fb = formBuilder(cfg.fields, { date: jFormat(new Date()), warehouseId: repo.defaultWarehouseId(), productId: cfg.defaultProduct, qty: 1 }, { columns: 2 });
    const info = h('div', { style: 'margin-top:12px' });
    function upd() {
      const v = fb.getValues();
      if (!v.productId) { info.innerHTML = ''; return; }
      const p = repo.product(v.productId);
      const s = getStock(v.productId, v.warehouseId);
      info.innerHTML = `<div class="tip-box">${icon('box', 17)}<div>
        <b>${E(p ? p.name : '')}</b> — واحد: ${E(p ? p.unit : '')}<br>
        موجودی فعلی در <b>${E(repo.warehouseName(v.warehouseId))}</b>: <b>${qtyFmt(s.qty)}</b>
        • بهای میانگین: <b>${money(s.cost)}</b> • ارزش: <b>${money(s.value)}</b>
      </div></div>`;
    }
    Object.values(fb.refs).forEach(r => { const t = r.tagName === 'DIV' ? r.querySelector('input,select') : r; t && t.addEventListener('change', upd); });
    setTimeout(upd, 60);

    return card(cfg.title, h('div', {}, [
      h('div.tip-box', { html: `${icon(cfg.icon, 17)}<div>${E(cfg.hint)}</div>`, style: 'margin-bottom:14px' }),
      fb.root, info,
    ]), {
      actions: [
        btn('ثبت و ادامه', {
          icon: 'save', variant: 'primary',
          onClick: () => {
            const errs = fb.validate();
            if (errs) { notify.error(errs[0].msg); return; }
            try {
              cfg.onSubmit(fb.getValues());
              const keep = fb.getValues();
              fb.setValues({ qty: '', note: '' });
              upd();
            } catch (e) { if (e.message !== 'cancel') notify.error(e.message); }
          },
        }),
        btn('چاپ برگه', {
          icon: 'print', variant: 'outline',
          onClick: () => {
            const errs = fb.validate();
            if (errs) { notify.error(errs[0].msg); return; }
            try {
              const m = cfg.onSubmit(fb.getValues());
              import('../services/print.js').then(({ printStockMovement }) => printStockMovement(m.id));
            } catch (e) { if (e.message !== 'cancel') notify.error(e.message); }
          },
        }),
      ],
    });
  }

  /* ---------- فهرست عملیات‌های دستی ---------- */
  function listPanel() {
    const rows = query.where('movements', m => ['receipt', 'issue', 'transfer_in', 'transfer_out', 'adjustment', 'opening'].includes(m.type))
      .sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))
      .map(m => ({ ...m, typeLabel: (MOVEMENT_TYPES[m.type] || {}).label || m.type }));
    const t = dataTable({
      columns: [
        { key: 'date', label: 'تاریخ', align: 'center', width: '98px', value: r => `<span class="num">${L(r.date)}</span>` },
        { key: 'typeLabel', label: 'نوع', align: 'center', width: '136px', value: r => `<span class="badge b-${r.type.includes('transfer') ? 'info' : r.type === 'receipt' || r.type === 'opening' ? 'success' : 'warning'}">${E(r.typeLabel)}</span>` },
        { key: 'product', label: 'کالا', align: 'left', value: r => { const p = repo.product(r.productId); return p ? E(p.name) : '—'; } },
        { key: 'warehouse', label: 'انبار', align: 'center', width: '130px', value: r => E(repo.warehouseName(r.warehouseId)) },
        { key: 'qty', label: 'مقدار', align: 'right', width: '96px', value: r => `<b class="num" style="color:${toNumber(r.qty) > 0 ? 'var(--success)' : 'var(--danger)'}">${qtyFmt(r.qty)}</b>` },
        { key: 'amount', label: 'مبلغ', align: 'right', width: '126px', value: r => money(r.amount, { noSymbol: true }) },
        { key: 'note', label: 'شرح', align: 'left', value: r => E(r.note || '—') },
      ],
      rows, pageSize: 20, dense: true, empty: 'عملیات دستی ثبت نشده است',
      actions: [{
        icon: 'print', title: 'چاپ', onClick: async r => { const { printStockMovement } = await import('../services/print.js'); printStockMovement(r.id); },
      }],
    });
    return card('عملیات‌های دستی انبار', t.el, {
      actions: [btn('گردش کامل انبار', { icon: 'history', size: 'sm', variant: 'ghost', onClick: () => navigate('movements') })],
    });
  }

  function productOptions() {
    return repo.activeProducts().map(p => ({ id: p.id, label: `${p.code || ''} — ${p.name}` }));
  }

  render();
  return page;
}
