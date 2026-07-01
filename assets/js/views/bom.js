/**
 * فاکتوریار — فرمول تولید (BOM): پوشش، بهای مواد و حاشیه سود محصولات
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, cmd, log, touch, emit } from '../data/db.js';
import { money, qty as qtyFmt, toNumber, round, percent } from '../utils/numbers.js';
import { pageHeader, card, toolbar, dataTable, btn, badge, modal, notify, emptyState, statGrid, kpi, L, confirmDialog } from '../ui/components.js';
import { getStock, unitCost } from '../domain/inventory.js';
import { previewCost } from '../domain/production.js';
import { navigate } from '../router.js';

const E = escapeHtml;

export default async function bomView(params = {}) {
  const page = h('div.page');
  const state = { q: params.q || '', onlyWithBom: params.only !== '0' };

  page.appendChild(pageHeader('فرمول تولید (BOM)', {
    icon: 'grid',
    subtitle: 'تعریف مواد اولیه لازم برای هر محصول و تحلیل بهای تمام‌شده',
    breadcrumb: ['تولید', 'فرمول تولید'],
    actions: [
      btn('برگه تولید جدید', { icon: 'factory', variant: 'primary', onClick: () => navigate('production', { new: 1 }) }),
      btn('فهرست کالاها', { icon: 'tag', variant: 'outline', onClick: () => navigate('products') }),
    ],
  }));

  function rows() {
    let list = repo.activeProducts().filter(p => p.type !== 'consumable');
    if (state.q) {
      const q = state.q.toLowerCase();
      list = list.filter(p => (p.name || '').toLowerCase().includes(q) || (p.code || '').includes(q));
    }
    return list.map(p => {
      const bom = p.bom || [];
      let materialCost = 0, shortages = 0;
      for (const b of bom) {
        const mat = repo.product(b.productId);
        const q = toNumber(b.qty) + toNumber(b.waste || 0);
        materialCost += q * unitCost(b.productId);
        if (getStock(b.productId).qty < q) shortages++;
      }
      const labor = toNumber(p.stdLabor || 0);
      const overhead = toNumber(p.stdOverhead || 0);
      const totalCost = round(materialCost + labor + overhead);
      const sale = toNumber(p.salePrice);
      return {
        ...p, bomCount: bom.length, materialCost: round(materialCost), labor, overhead,
        totalCost, profit: round(sale - totalCost), margin: sale ? ((sale - totalCost) / sale) * 100 : 0,
        shortages, stock: getStock(p.id).qty, hasBom: bom.length > 0,
      };
    }).filter(r => (state.onlyWithBom ? r.hasBom : true))
      .sort((a, b) => Number(b.hasBom) - Number(a.hasBom) || b.margin - a.margin);
  }

  const data = rows();
  const withBom = data.filter(r => r.hasBom).length;

  page.appendChild(statGrid([
    kpi({ title: 'محصولات دارای فرمول', value: `${L(withBom)} از ${L(data.length)}`, sub: 'پوشش فرمول تولید', icon: 'grid', color: 'primary' }),
    kpi({ title: 'میانگین حاشیه سود', value: percent(withBom ? data.filter(r => r.hasBom).reduce((a, r) => a + r.margin, 0) / withBom : 0, 1), sub: 'بر اساس بهای مواد جاری', icon: 'percent', color: 'success' }),
    kpi({ title: 'محصولات با کمبود مواد', value: L(data.filter(r => r.shortages > 0).length), sub: 'نیازمند تأمین مواد اولیه', icon: 'alert', color: 'warning' }),
    kpi({ title: 'فاقد فرمول تولید', value: L(data.length - withBom), sub: 'برای تولید، فرمول تعریف کنید', icon: 'info', color: 'info' }),
  ], 4));

  page.appendChild(toolbar([
    { type: 'search', placeholder: 'جست‌وجوی محصول…', value: state.q, onInput: v => { state.q = v; render(); } },
    {
      type: 'group', items: [
        { label: 'فقط دارای فرمول', icon: 'grid', variant: state.onlyWithBom ? 'primary' : 'ghost', size: 'sm', onClick: () => { state.onlyWithBom = !state.onlyWithBom; render(); } },
      ],
    },
  ]));

  const table = dataTable({
    columns: [
      { key: 'code', label: 'کد', align: 'center', width: '96px', value: r => `<span class="num">${L(E(r.code || '—'))}</span>` },
      { key: 'name', label: 'محصول', align: 'left', value: r => `<b>${E(r.name)}</b><div class="small mut">${E((repo.category(r.categoryId) || {}).name || '')}</div>` },
      { key: 'stock', label: 'موجودی', align: 'right', width: '92px', value: r => qtyFmt(r.stock) },
      { key: 'bomCount', label: 'مواد فرمول', align: 'center', width: '96px', value: r => r.bomCount ? `<span class="badge b-primary">${L(r.bomCount)} قلم</span>` : '<span class="badge b-muted">ندارد</span>' },
      { key: 'materialCost', label: 'بهای مواد', align: 'right', width: '124px', value: r => r.hasBom ? money(r.materialCost, { noSymbol: true }) : '<span class="mut">—</span>' },
      { key: 'totalCost', label: 'بهای تمام‌شده', align: 'right', width: '132px', value: r => r.hasBom ? `<b>${money(r.totalCost, { noSymbol: true })}</b>` : '<span class="mut">—</span>' },
      { key: 'salePrice', label: 'قیمت فروش', align: 'right', width: '124px', value: r => r.salePrice ? money(r.salePrice, { noSymbol: true }) : '<span class="mut">—</span>' },
      { key: 'profit', label: 'سود هر واحد', align: 'right', width: '128px', value: r => r.hasBom && r.salePrice ? `<b style="color:${r.profit >= 0 ? 'var(--success)' : 'var(--danger)'}">${money(r.profit, { noSymbol: true })}</b>` : '<span class="mut">—</span>' },
      { key: 'margin', label: 'حاشیه سود', align: 'center', width: '100px', value: r => r.hasBom && r.salePrice ? `<span class="badge b-${r.margin > 30 ? 'success' : r.margin > 10 ? 'warning' : 'danger'}">${L(Math.round(r.margin))}٪</span>` : '<span class="mut">—</span>' },
      { key: 'shortages', label: 'وضعیت مواد', align: 'center', width: '110px', value: r => r.shortages ? `<span class="badge b-danger">${L(r.shortages)} کمبود</span>` : r.hasBom ? '<span class="badge b-success">کافی</span>' : '<span class="mut">—</span>' },
    ],
    rows: data, pageSize: 25, sortKey: 'margin', sortDir: -1,
    empty: 'محصولی یافت نشد',
    onRowClick: r => openBom(r),
    actions: [
      { icon: 'grid', title: 'ویرایش فرمول تولید', variant: 'soft', onClick: r => openBom(r) },
      { icon: 'factory', title: 'صدور برگه تولید', onClick: r => navigate('production', { new: 1, product: r.id }) },
      { icon: 'box', title: 'کاردکس', onClick: r => navigate('movements', { product: r.id }) },
    ],
  });

  const tableCard = card(null, table.el);

  function openBom(product) {
    const materials = repo.activeProducts().filter(p => p.id !== product.id);
    let bom = JSON.parse(JSON.stringify(product.bom || []));
    const listEl = h('div.sub-rows');

    function draw() {
      listEl.innerHTML = '';
      if (!bom.length) listEl.appendChild(h('div.empty-sm', { text: 'ماده‌ای اضافه نشده است — برای تولید این محصول حداقل یک ماده لازم است.' }));
      bom.forEach((b, i) => {
        const sel = h('select.inp');
        sel.appendChild(h('option', { value: '', text: '— انتخاب ماده / قطعه —' }));
        materials.forEach(p => {
          const o = h('option', { value: p.id, text: `${p.code || ''} — ${p.name}` });
          if (p.id === b.productId) o.selected = true;
          sel.appendChild(o);
        });
        sel.addEventListener('change', () => { bom[i].productId = sel.value; draw(); });
        const qtyInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: String(b.qty ?? ''), placeholder: 'مقدار' });
        qtyInp.addEventListener('input', () => { bom[i].qty = toNumber(qtyInp.value); updCost(); });
        const wasteInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: String(b.waste ?? ''), placeholder: 'ضایابت' });
        wasteInp.addEventListener('input', () => { bom[i].waste = toNumber(wasteInp.value); updCost(); });
        const del = h('button.act-btn.danger', { type: 'button', title: 'حذف', html: icon('trash', 16) });
        del.addEventListener('click', () => { bom.splice(i, 1); draw(); });
        const p = repo.product(b.productId);
        const stock = b.productId ? getStock(b.productId) : { qty: 0 };
        listEl.appendChild(h('div.sub-row', { style: 'grid-template-columns:1fr 84px 84px 34px' }, [sel, qtyInp, wasteInp, del]));
        if (p) {
          listEl.appendChild(h('div.small.mut', { style: 'margin:-4px 0 6px;padding-inline-start:4px', html: `واحد: ${E(p.unit || '—')} • بهای جاری: ${money(unitCost(b.productId))} • موجودی: ${qtyFmt(stock.qty)} • بهای این ماده: <b>${money(round((toNumber(b.qty) + toNumber(b.waste)) * unitCost(b.productId)))}</b>` }));
        }
      });
      updCost();
    }

    const costBox = h('div.status-tiles', { style: 'margin-top:12px' });
    function updCost() {
      const total = bom.reduce((a, b) => a + (toNumber(b.qty) + toNumber(b.waste)) * unitCost(b.productId), 0);
      const labor = toNumber(product.stdLabor || 0);
      const overhead = toNumber(product.stdOverhead || 0);
      const all = round(total + labor + overhead);
      const sale = toNumber(product.salePrice);
      costBox.innerHTML = `
        <div class="status-tile"><span>بهای مواد (هر واحد)</span><b>${money(round(total))}</b></div>
        <div class="status-tile"><span>دستمزد استاندارد</span><b>${money(labor)}</b></div>
        <div class="status-tile"><span>سربار استاندارد</span><b>${money(overhead)}</b></div>
        <div class="status-tile"><span>بهای تمام‌شده</span><b style="color:var(--primary)">${money(all)}</b></div>
        <div class="status-tile"><span>قیمت فروش</span><b>${money(sale)}</b></div>
        <div class="status-tile"><span>سود / حاشیه</span><b style="color:${sale - all >= 0 ? 'var(--success)' : 'var(--danger)'}">${money(round(sale - all))} ${sale ? '(' + L(Math.round(((sale - all) / sale) * 100)) + '٪)' : ''}</b></div>`;
    }

    const stdFields = formBuilder([
      { name: 'stdLabor', label: 'دستمزد استاندارد هر واحد', type: 'number', money: true },
      { name: 'stdOverhead', label: 'سربار استاندارد هر واحد', type: 'number', money: true },
    ], { stdLabor: toNumber(product.stdLabor), stdOverhead: toNumber(product.stdOverhead) }, { columns: 2 });
    Object.values(stdFields.refs).forEach(inp => inp.addEventListener('input', () => {
      const v = stdFields.getValues();
      product.__std = v;
      updCostWith(v);
    }));

    function updCostWith(v) {
      const total = bom.reduce((a, b) => a + (toNumber(b.qty) + toNumber(b.waste)) * unitCost(b.productId), 0);
      const labor = toNumber(v.stdLabor), overhead = toNumber(v.stdOverhead);
      const all = round(total + labor + overhead);
      const sale = toNumber(product.salePrice);
      costBox.innerHTML = `
        <div class="status-tile"><span>بهای مواد (هر واحد)</span><b>${money(round(total))}</b></div>
        <div class="status-tile"><span>دستمزد استاندارد</span><b>${money(labor)}</b></div>
        <div class="status-tile"><span>سربار استاندارد</span><b>${money(overhead)}</b></div>
        <div class="status-tile"><span>بهای تمام‌شده</span><b style="color:var(--primary)">${money(all)}</b></div>
        <div class="status-tile"><span>قیمت فروش</span><b>${money(sale)}</b></div>
        <div class="status-tile"><span>سود / حاشیه</span><b style="color:${sale - all >= 0 ? 'var(--success)' : 'var(--danger)'}">${money(round(sale - all))} ${sale ? '(' + L(Math.round(((sale - all) / sale) * 100)) + '٪)' : ''}</b></div>`;
    }

    draw();
    const m = modal({
      title: `فرمول تولید — ${E(product.name)}`, size: 'lg',
      content: h('div', {}, [
        h('div.tip-box', { html: `${icon('info', 17)}<div>مقادیر بر اساس <b>یک واحد</b> محصول وارد می‌شوند؛ در برگه تولید به‌صورت خودکار در تعداد ضرب می‌شوند. «ضایابت» به مقدار مصرفی اضافه می‌گردد.</div>`, style: 'margin-bottom:12px' }),
        h('div.sub-form', {}, [
          h('div.sub-form-title', { html: icon('grid', 15) + '<span>مواد و قطعات</span>' }),
          h('div.sub-row', { style: 'grid-template-columns:1fr 84px 84px 34px;font-size:.72rem;color:var(--muted)', html: '<span>ماده / قطعه</span><span>مقدار</span><span>ضایابت</span><span></span>' }),
          listEl,
          btn('افزودن ماده', { icon: 'plus', size: 'sm', variant: 'soft', onClick: () => { bom.push({ productId: '', qty: 1, waste: 0 }); draw(); } }),
        ]),
        h('div', { style: 'margin-top:14px' }, [h('h4', { text: 'بهای استاندارد' }), stdFields.root]),
        costBox,
      ]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('حذف فرمول', {
          icon: 'trash', variant: 'ghost', show: bom.length > 0,
          onClick: async () => {
            const ok = await confirmDialog({ title: 'حذف فرمول', message: 'فرمول تولید این محصول پاک شود؟', danger: true, confirmText: 'حذف' });
            if (!ok) return;
            cmd.update('products', product.id, { bom: [] });
            log('حذف BOM', 'products', product.id, product.name);
            notify.success('فرمول حذف شد'); m.close(); render();
          },
        }),
        btn('ذخیره فرمول', {
          icon: 'save', variant: 'primary',
          onClick: () => {
            const clean = bom.filter(b => b.productId && toNumber(b.qty) > 0)
              .map(b => ({ productId: b.productId, qty: toNumber(b.qty), waste: toNumber(b.waste) }));
            const std = stdFields.getValues();
            cmd.update('products', product.id, { bom: clean, stdLabor: toNumber(std.stdLabor), stdOverhead: toNumber(std.stdOverhead) });
            log('ذخیره فرمول تولید', 'products', product.id, `${product.name} — ${clean.length} ماده`);
            notify.success('فرمول تولید ذخیره شد');
            m.close(); render();
          },
        }),
      ],
    });
  }

  function render() {
    const idx = page.children.length;
    // بازسازی ساده: فقط جدول را جایگزین می‌کنیم
    const old = page.querySelector('#bom-table-card');
    const newData = rows();
    const t = dataTable({
      columns: [
        { key: 'code', label: 'کد', align: 'center', width: '96px', value: r => `<span class="num">${L(E(r.code || '—'))}</span>` },
        { key: 'name', label: 'محصول', align: 'left', value: r => `<b>${E(r.name)}</b><div class="small mut">${E((repo.category(r.categoryId) || {}).name || '')}</div>` },
        { key: 'stock', label: 'موجودی', align: 'right', width: '92px', value: r => qtyFmt(r.stock) },
        { key: 'bomCount', label: 'مواد فرمول', align: 'center', width: '96px', value: r => r.bomCount ? `<span class="badge b-primary">${L(r.bomCount)} قلم</span>` : '<span class="badge b-muted">ندارد</span>' },
        { key: 'materialCost', label: 'بهای مواد', align: 'right', width: '124px', value: r => r.hasBom ? money(r.materialCost, { noSymbol: true }) : '<span class="mut">—</span>' },
        { key: 'totalCost', label: 'بهای تمام‌شده', align: 'right', width: '132px', value: r => r.hasBom ? `<b>${money(r.totalCost, { noSymbol: true })}</b>` : '<span class="mut">—</span>' },
        { key: 'salePrice', label: 'قیمت فروش', align: 'right', width: '124px', value: r => r.salePrice ? money(r.salePrice, { noSymbol: true }) : '<span class="mut">—</span>' },
        { key: 'profit', label: 'سود هر واحد', align: 'right', width: '128px', value: r => r.hasBom && r.salePrice ? `<b style="color:${r.profit >= 0 ? 'var(--success)' : 'var(--danger)'}">${money(r.profit, { noSymbol: true })}</b>` : '<span class="mut">—</span>' },
        { key: 'margin', label: 'حاشیه سود', align: 'center', width: '100px', value: r => r.hasBom && r.salePrice ? `<span class="badge b-${r.margin > 30 ? 'success' : r.margin > 10 ? 'warning' : 'danger'}">${L(Math.round(r.margin))}٪</span>` : '<span class="mut">—</span>' },
        { key: 'shortages', label: 'وضعیت مواد', align: 'center', width: '110px', value: r => r.shortages ? `<span class="badge b-danger">${L(r.shortages)} کمبود</span>` : r.hasBom ? '<span class="badge b-success">کافی</span>' : '<span class="mut">—</span>' },
      ],
      rows: newData, pageSize: 25, sortKey: 'margin', sortDir: -1,
      empty: 'محصولی یافت نشد',
      onRowClick: r => openBom(r),
      actions: [
        { icon: 'grid', title: 'ویرایش فرمول تولید', variant: 'soft', onClick: r => openBom(r) },
        { icon: 'factory', title: 'صدور برگه تولید', onClick: r => navigate('production', { new: 1, product: r.id }) },
      ],
    });
    const nc = card(null, t.el);
    nc.id = 'bom-table-card';
    if (old) old.replaceWith(nc);
    else page.appendChild(nc);
  }

  tableCard.id = 'bom-table-card';
  page.appendChild(tableCard);
  return page;
}
