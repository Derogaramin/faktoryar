/**
 * فاکتوریار — نمای تولید (برگه‌های تولید، بهای تمام‌شده)
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, cmd, settings, log } from '../data/db.js';
import { money, qty as qtyFmt, toNumber, round, percent } from '../utils/numbers.js';
import { jFormat } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, badge, statusBadge, modal, formBuilder, confirmDialog, notify, emptyState, tabs, statGrid, kpi, L } from '../ui/components.js';
import { listOrders, saveOrder, confirmOrder, cancelOrder, deleteOrder, previewCost, buildOrder, productionStats } from '../domain/production.js';
import { getStock, unitCost } from '../domain/inventory.js';
import { productionReport } from '../reports/index.js';
import { navigate } from '../router.js';
import { exportRowsCSV, exportRowsToXLSX } from '../services/io.js';

const E = escapeHtml;

export async function productionView(params = {}) {
  const page = h('div.page');
  const st = settings();
  const state = { q: params.q || '', status: params.status || '' };

  page.appendChild(pageHeader('برگه‌های تولید', {
    icon: 'factory',
    subtitle: 'ثبت تولید، مصرف مواد اولیه و محاسبه بهای تمام‌شده محصول',
    breadcrumb: ['تولید', 'برگه‌های تولید'],
    actions: [
      btn('برگه تولید جدید', { icon: 'plus', variant: 'primary', onClick: () => openForm(null) }),
      btn('فرمول‌های تولید', { icon: 'grid', variant: 'soft', onClick: () => navigate('bom') }),
      btn('گزارش تولید', { icon: 'report', variant: 'outline', onClick: () => navigate('report-production') }),
    ],
  }));

  const stats = productionStats({});
  page.appendChild(statGrid([
    kpi({ title: 'برگه‌های تولید', value: L(stats.count), sub: 'قطعی‌شده', icon: 'factory', color: 'primary' }),
    kpi({ title: 'بهای کل تولید', value: money(stats.totalCost), sub: 'مواد + دستمزد + سربار', icon: 'wallet', color: 'info' }),
    kpi({ title: 'واحدهای تولیدشده', value: qtyFmt(stats.totalOutput), sub: `ضایعات: ${qtyFmt(stats.scrap)}`, icon: 'box', color: 'success' }),
    kpi({ title: 'سربار و دستمزد', value: money(stats.labor + stats.overhead), sub: `دستمزد: ${money(stats.labor)}`, icon: 'percent', color: 'warning' }),
  ], 4));

  page.appendChild(toolbar([
    { type: 'search', placeholder: 'جست‌وجو: شماره برگه، محصول، سری ساخت…', value: state.q, onInput: v => { state.q = v; refresh(); } },
    {
      type: 'select', label: 'وضعیت', value: state.status, placeholder: 'همه',
      options: [{ id: 'confirmed', label: 'تأییدشده' }, { id: 'draft', label: 'پیش‌نویس' }, { id: 'cancelled', label: 'باطل‌شده' }],
      onChange: v => { state.status = v; refresh(); },
    },
    { type: 'spacer' },
    {
      type: 'group', items: [
        { label: 'CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('csv') },
        { label: 'اکسل', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('xlsx') },
      ],
    },
  ]));

  function rows() {
    return listOrders({ status: state.status, q: state.q });
  }

  function buildTable() {
    const data = rows();
    return dataTable({
      columns: [
        { key: 'orderNumber', label: 'شماره برگه', align: 'center', width: '130px', value: r => `<b class="num">${L(E(r.orderNumber))}</b>` },
        { key: 'date', label: 'تاریخ', align: 'center', width: '98px', value: r => `<span class="num">${L(r.date)}</span>` },
        { key: 'productName', label: 'محصول', align: 'left', value: r => `<b>${E(r.productName || (repo.product(r.productId) || {}).name || '—')}</b>${r.batchNo ? `<div class="small mut num">${L(E(r.batchNo))}</div>` : ''}` },
        { key: 'qty', label: 'تعداد', align: 'right', width: '86px', value: r => qtyFmt(r.qty) },
        { key: 'scrapQty', label: 'ضایعات', align: 'right', width: '84px', value: r => toNumber(r.scrapQty) ? `<span style="color:var(--danger)">${qtyFmt(r.scrapQty)}</span>` : '<span class="mut">—</span>' },
        { key: 'materialCost', label: 'بهای مواد', align: 'right', width: '120px', value: r => money(r.materialCost, { noSymbol: true }) },
        { key: 'labor', label: 'دستمزد', align: 'right', width: '110px', value: r => money(r.labor, { noSymbol: true }) },
        { key: 'overhead', label: 'سربار', align: 'right', width: '110px', value: r => money(toNumber(r.overhead) + toNumber(r.otherCost), { noSymbol: true }) },
        { key: 'totalCost', label: 'بهای تمام‌شده', align: 'right', width: '132px', value: r => `<b>${money(r.totalCost, { noSymbol: true })}</b>` },
        { key: 'unitCost', label: 'بهای هر واحد', align: 'right', width: '124px', value: r => money(r.unitCost, { noSymbol: true }) },
        { key: 'status', label: 'وضعیت', align: 'center', width: '100px', value: r => statusBadge(r.status) },
      ],
      rows: data, pageSize: 20, sortKey: 'date', sortDir: -1,
      empty: 'برگه تولیدی ثبت نشده است',
      onRowClick: r => showDetail(r),
      actions: [
        { icon: 'eye', title: 'مشاهده و چاپ', variant: 'soft', onClick: r => showDetail(r) },
        { icon: 'check', title: 'تأیید و ثبت', variant: 'success', show: r => r.status === 'draft', onClick: async r => { const ok = await confirmDialog({ title: 'تأیید برگه تولید', message: 'مواد مصرف و محصول به انبار اضافه شود؟', confirmText: 'تأیید' }); if (!ok) return; try { confirmOrder(r.id); notify.success('برگه تولید ثبت شد'); refresh(); } catch (e) { notify.error(e.message); } } },
        { icon: 'edit', title: 'ویرایش', show: r => r.status !== 'cancelled', onClick: r => openForm(r) },
        { icon: 'x', title: 'ابطال', variant: 'danger', show: r => r.status === 'confirmed', onClick: async r => { const ok = await confirmDialog({ title: 'ابطال برگه تولید', message: 'اثرات انباری برگشت می‌خورد. ادامه؟', danger: true, confirmText: 'ابطال' }); if (!ok) return; cancelOrder(r.id, 'ابطال توسط کاربر'); notify.warn('باطل شد'); refresh(); } },
        { icon: 'trash', title: 'حذف', variant: 'danger', show: r => r.status !== 'confirmed', onClick: async r => { const ok = await confirmDialog({ title: 'حذف برگه', message: 'برگه تولید حذف شود؟', danger: true, confirmText: 'حذف' }); if (!ok) return; deleteOrder(r.id); notify.success('حذف شد'); refresh(); } },
      ],
      summary: [
        '', '', '',
        qtyFmt(data.reduce((a, r) => a + toNumber(r.qty), 0)),
        qtyFmt(data.reduce((a, r) => a + toNumber(r.scrapQty), 0)),
        money(data.reduce((a, r) => a + toNumber(r.materialCost), 0), { noSymbol: true }),
        money(data.reduce((a, r) => a + toNumber(r.labor), 0), { noSymbol: true }),
        money(data.reduce((a, r) => a + toNumber(r.overhead) + toNumber(r.otherCost), 0), { noSymbol: true }),
        money(data.reduce((a, r) => a + toNumber(r.totalCost), 0), { noSymbol: true }),
        '', '',
      ],
    });
  }

  function doExport(kind) {
    const rws = rows().map(r => ({
      'شماره برگه': r.orderNumber, 'تاریخ': r.date, 'محصول': r.productName, 'تعداد': r.qty,
      'ضایعات': r.scrapQty, 'بهای مواد': r.materialCost, 'دستمزد': r.labor, 'سربار': toNumber(r.overhead) + toNumber(r.otherCost),
      'بهای تمام‌شده': r.totalCost, 'بهای هر واحد': r.unitCost, 'سری ساخت': r.batchNo || '', 'وضعیت': r.statusLabel,
    }));
    const cols = Object.keys(rws[0] || {}).map(k => ({ key: k, label: k }));
    try {
      if (kind === 'csv') exportRowsCSV(rws, cols, 'production.csv');
      else exportRowsToXLSX(rws, cols, 'برگه‌های تولید');
      notify.success('خروجی دانلود شد');
    } catch (e) { notify.error(e.message); }
  }

  function showDetail(order) {
    const mats = (order.materials || []).map(m => ({ ...m, product: repo.product(m.productId) || {} }));
    const cogs = toNumber(order.totalCost);
    const product = repo.product(order.productId) || {};
    const revenue = toNumber(product.salePrice) * toNumber(order.outputQty);
    modal({
      title: `برگه تولید ${E(order.orderNumber)}`, size: 'lg',
      content: h('div', {}, [
        h('div.kv-list', {
          html: [
            ['تاریخ', L(order.date)], ['محصول خروجی', E(order.productName || product.name || '—')],
            ['تعداد سفارش', qtyFmt(order.qty)], ['تحویل به انبار', E(repo.warehouseName(order.warehouseId))],
            ['انبار مصرف مواد', E(repo.warehouseName(order.sourceWarehouseId))], ['ضایعات', qtyFmt(order.scrapQty)],
            ['بهای مواد', money(order.materialCost)], ['دستمزد مستقیم', money(order.labor)],
            ['سربار', money(toNumber(order.overhead) + toNumber(order.otherCost))], ['بهای تمام‌شده', money(order.totalCost)],
            ['بهای هر واحد', money(order.unitCost)], ['سری ساخت', L(E(order.batchNo || '—'))],
            ['قیمت فروش محصول', money(product.salePrice)], ['سود تقریبی این برگه', money(round(revenue - cogs))],
          ].map(([k, v]) => `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`).join(''),
        }),
        h('h4', { text: 'مواد مصرفی', style: 'margin:16px 0 8px' }),
        h('div.dt-scroll', {
          style: 'max-height:34vh',
          html: `<table class="dt"><thead><tr><th class="c">کد</th><th class="l">شرح ماده</th><th class="c">واحد</th>
            <th class="n">مقدار</th><th class="n">بهای واحد</th><th class="n">مبلغ</th><th class="c">موجودی پس از مصرف</th></tr></thead>
            <tbody>${mats.map(m => `<tr><td class="c num">${L(E(m.product.code || ''))}</td><td class="l">${E(m.name || m.product.name || '')}</td>
              <td class="c">${E(m.unit || m.product.unit || '')}</td><td class="n num">${qtyFmt(m.qty)}</td>
              <td class="n num">${money(m.unitCost, { noSymbol: true })}</td><td class="n num b">${money(m.amount, { noSymbol: true })}</td>
              <td class="c num">${qtyFmt(getStock(m.productId, order.sourceWarehouseId).qty)}</td></tr>`).join('')}</tbody></table>`,
        }),
        order.note ? h('div.note-box', { style: 'margin-top:12px', html: `<b>توضیحات:</b> ${E(order.note)}` }) : null,
      ]),
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() }),
        btn('چاپ برگه تولید', { icon: 'print', variant: 'primary', onClick: async () => { const { printProduction } = await import('../services/print.js'); printProduction(order); } }),
      ],
    });
  }

  function openForm(record) {
    const isNew = !record;
    const products = repo.activeProducts().filter(p => p.type !== 'consumable');
    const o = record ? JSON.parse(JSON.stringify(record)) : {};
    const fields = [
      { type: 'section', label: 'مشخصات برگه' },
      { name: 'date', label: 'تاریخ', type: 'date', required: true },
      { name: 'productId', label: 'محصول خروجی', type: 'select', required: true, options: products.map(p => ({ id: p.id, label: `${p.code} — ${p.name}` })), valueKey: 'id', labelKey: 'label' },
      { name: 'qty', label: 'تعداد تولید', type: 'number', required: true, localized: false },
      { name: 'scrapQty', label: 'ضایعات', type: 'number', localized: false },
      { name: 'warehouseId', label: 'انبار دریافت محصول', type: 'select', options: repo.warehouses().map(w => ({ id: w.id, label: w.name })), valueKey: 'id', labelKey: 'label' },
      { name: 'sourceWarehouseId', label: 'انبار مصرف مواد', type: 'select', options: repo.warehouses().map(w => ({ id: w.id, label: w.name })), valueKey: 'id', labelKey: 'label' },
      { type: 'section', label: 'بها' },
      { name: 'labor', label: 'دستمزد مستقیم', type: 'number', money: true },
      { name: 'overhead', label: 'سربار تولید', type: 'number', money: true },
      { name: 'otherCost', label: 'سایر هزینه‌ها', type: 'number', money: true },
      { name: 'batchNo', label: 'سری ساخت (Batch)' },
      { name: 'operator', label: 'مسئول تولید' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ];
    const values = { date: jFormat(new Date()), qty: 1, labor: 0, overhead: 0, otherCost: 0, scrapQty: 0, warehouseId: repo.defaultWarehouseId(), sourceWarehouseId: repo.defaultWarehouseId(), ...o };
    if (params.product && isNew) values.productId = params.product;
    const fb = formBuilder(fields, values, { columns: 2 });

    // جدول مواد + پیش‌نمایش بها
    const matWrap = h('div', { style: 'margin-top:14px' });
    function updateMaterials() {
      const v = fb.getValues();
      const p = repo.product(v.productId);
      if (!p) { matWrap.innerHTML = ''; return; }
      const bom = (v.materials && v.materials.length) ? v.materials : (p.bom || []);
      const preview = previewCost({ ...v, materials: bom.map(b => ({ productId: b.productId, qty: toNumber(b.qty) * toNumber(v.qty) + toNumber(b.waste || 0) * toNumber(v.qty) })) });
      const rowsHtml = preview.materials.map(m => {
        const stock = getStock(m.productId, v.sourceWarehouseId);
        const short = stock.qty + 1e-6 < toNumber(m.qty);
        return `<tr${short ? ' class="danger-row"' : ''}>
          <td class="c num">${L(E((repo.product(m.productId) || {}).code || ''))}</td>
          <td class="l">${E(m.name)}</td><td class="c">${E(m.unit)}</td>
          <td class="n num">${qtyFmt(m.qty)}</td><td class="n num">${money(m.unitCost, { noSymbol: true })}</td>
          <td class="n num b">${money(m.amount, { noSymbol: true })}</td>
          <td class="c num ${short ? 'diff-neg' : ''}">${qtyFmt(stock.qty)}${short ? ' ⚠' : ''}</td></tr>`;
      }).join('');
      matWrap.innerHTML = `
        <div class="sub-form">
          <div class="sub-form-title">${icon('grid', 15)}<span>مواد اولیه (بر اساس فرمول تولید ${E(p.name)})</span></div>
          <div class="dt-scroll" style="max-height:32vh">
            <table class="dt"><thead><tr><th class="c">کد</th><th class="l">ماده</th><th class="c">واحد</th>
            <th class="n">مقدار</th><th class="n">بهای واحد</th><th class="n">مبلغ</th><th class="c">موجودی انبار</th></tr></thead>
            <tbody>${rowsHtml || '<tr><td colspan="7" class="c mut">فرمول تولیدی برای این محصول تعریف نشده است</td></tr>'}</tbody></table>
          </div>
          ${preview.shortages.length ? `<div class="tip-box" style="margin-top:10px;border-color:var(--danger);background:var(--danger-soft)">${icon('alert', 17)}<div>موجودی ${L(preview.shortages.length)} قلم ماده کافی نیست: ${E(preview.shortages.map(s => s.name).join('، '))}</div></div>` : ''}
          <div class="status-tiles" style="margin-top:12px">
            <div class="status-tile"><span>بهای مواد</span><b>${money(preview.materialCost)}</b></div>
            <div class="status-tile"><span>دستمزد + سربار</span><b>${money(toNumber(v.labor) + toNumber(v.overhead) + toNumber(v.otherCost))}</b></div>
            <div class="status-tile"><span>بهای تمام‌شده کل</span><b style="color:var(--primary)">${money(preview.totalCost)}</b></div>
            <div class="status-tile"><span>بهای هر واحد</span><b style="color:var(--success)">${money(preview.unitCost)}</b></div>
            <div class="status-tile"><span>خروجی خالص</span><b>${qtyFmt(preview.outputQty)} ${E(p.unit || '')}</b></div>
            ${toNumber(p.salePrice) ? `<div class="status-tile"><span>سود تقریبی</span><b style="color:var(--success)">${money(round(toNumber(p.salePrice) * preview.outputQty - preview.totalCost))}</b></div>` : ''}
          </div>
        </div>`;
    }
    Object.values(fb.refs).forEach(r => { const t = r.tagName === 'DIV' ? r.querySelector('input,select') : r; t && t.addEventListener('change', updateMaterials); t && t.addEventListener('input', updateMaterials); });
    setTimeout(updateMaterials, 80);

    const m = modal({
      title: isNew ? 'برگه تولید جدید' : `ویرایش برگه ${E(record.orderNumber)}`, size: 'xl',
      content: h('div', {}, [fb.root, matWrap]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ذخیره پیش‌نویس', {
          icon: 'save', variant: 'soft',
          onClick: () => {
            const errs = fb.validate(); if (errs) { notify.error(errs[0].msg); return; }
            try { saveOrder({ ...fb.getValues(), id: record?.id, orderNumber: record?.orderNumber }, { confirm: false }); notify.success('پیش‌نویس ذخیره شد'); m.close(); refresh(); }
            catch (e) { notify.error(e.message); }
          },
        }),
        btn('ثبت و تأیید تولید', {
          icon: 'check', variant: 'primary',
          onClick: () => {
            const errs = fb.validate(); if (errs) { notify.error(errs[0].msg); return; }
            const v = fb.getValues();
            const p = previewCost(v);
            if (p.shortages.length && !settings().inventory.blockOversell) {
              if (!confirm(`موجودی برخی مواد کافی نیست:\n${p.shortages.map(s => `• ${s.name}: موجودی ${qtyFmt(getStock(s.productId, v.sourceWarehouseId).qty)}، نیاز ${qtyFmt(s.qty)}`).join('\n')}\n\nادامه می‌دهید؟ (موجودی مواد منفی می‌شود)`)) return;
            }
            try {
              const res = saveOrder({ ...v, id: record?.id, orderNumber: record?.orderNumber }, { confirm: true });
              notify.success(`برگه تولید ${res.order.orderNumber} ثبت شد — بهای هر واحد: ${money(res.order.unitCost)}`);
              m.close(); refresh();
            } catch (e) { notify.error(e.message); }
          },
        }),
      ],
    });
  }

  const c = card(null, h('div#pr-table'));
  page.appendChild(c);
  function refresh() {
    const holder = page.querySelector('#pr-table');
    if (!holder) return;
    holder.innerHTML = '';
    holder.appendChild(buildTable().el);
  }
  refresh();

  if (params.new) setTimeout(() => openForm(null), 150);
  return page;
}
