/**
 * فاکتوریار — تعاریف پایه: کالاها، دسته‌بندی‌ها، طرف‌های حساب، انبارها، حساب‌های مالی
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { query, cmd, repo, settings, setSettings, log, touch, emit } from '../data/db.js';
import { money, num, qty as qtyFmt, toNumber, round } from '../utils/numbers.js';
import { pageHeader, card, toolbar, dataTable, btn, iconBtn, badge, statusBadge, modal, formBuilder, confirmDialog, notify, L } from '../ui/components.js';
import { crudManager } from '../ui/crud.js';
import { getStock, inventoryList } from '../domain/inventory.js';
import { partyBalance, partyStatement, accountBalance, defaultAccountId } from '../domain/finance.js';
import { UNITS, PRODUCT_TYPES, PARTY_TYPES, ACCOUNT_TYPES } from '../data/defaults.js';
import { navigate } from '../router.js';
import { isValidNationalId, isValidEmail } from '../utils/helpers.js';
import { variantEditor, variantsCell } from '../ui/variantEditor.js';
import { normalizeProductVariants, variantSummary, expandProductForSale, variantSuffix } from '../domain/variants.js';

const E = escapeHtml;
const unitOptions = UNITS.map(u => ({ id: u, label: u }));
const catOptions = () => repo.categories().map(c => ({ id: c.id, label: (c.parentId ? '↳ ' : '') + c.name }));

/* ================================================================== */
/*                              کالاها                                */
/* ================================================================== */

/**
 * کنترل یکتایی بارکد و SKU تنوع‌ها در کل پایگاه داده
 * (یک بارکد تکراری باعث می‌شود اسکنر کالای اشتباه را به فاکتور بیاورد)
 * @returns {string} پیام خطا یا رشته خالی
 */
function findVariantCodeClash(data, selfId = '') {
  const own = new Set();
  for (const v of (data.variants || [])) {
    const bc = String(v.barcode || '').trim();
    const sku = String(v.sku || '').trim().toLowerCase();
    if (bc) {
      if (own.has('b:' + bc)) return `بارکد «${bc}» در دو تنوع از همین کالا تکراری است`;
      own.add('b:' + bc);
      const other = query.first('products', x => x.id !== selfId && (
        String(x.barcode || '').trim() === bc ||
        (x.variants || []).some(y => String(y.barcode || '').trim() === bc)
      ));
      if (other) return `بارکد «${bc}» پیش‌تر برای «${other.name}» ثبت شده است`;
    }
    if (sku) {
      if (own.has('s:' + sku)) return `کد تنوع (SKU) «${v.sku}» در دو تنوع تکراری است`;
      own.add('s:' + sku);
      const other = query.first('products', x => x.id !== selfId && (x.variants || []).some(y => String(y.sku || '').trim().toLowerCase() === sku));
      if (other) return `کد تنوع «${v.sku}» پیش‌تر برای «${other.name}» ثبت شده است`;
    }
  }
  return '';
}

export async function productsView(params = {}) {
  const st = settings();
  const state = { q: params.q || '', cat: params.cat || '', type: '', low: params.low === '1', view: 'table' };

  const columns = [
    { key: 'code', label: 'کد', align: 'center', width: '96px', value: r => `<span class="num">${L(E(r.code || '—'))}</span>` },
    {
      key: 'name', label: 'نام کالا / خدمت', align: 'left',
      value: r => `<b>${E(r.name)}</b>${r.barcode ? `<div class="small mut num" dir="ltr">${E(r.barcode)}</div>` : ''}`,
    },
    { key: 'category', label: 'دسته‌بندی', align: 'left', width: '128px', value: r => r.categoryName ? `<span class="badge b-muted">${E(r.categoryName)}</span>` : '<span class="mut">—</span>' },
    { key: 'type', label: 'نوع', align: 'center', width: '104px', value: r => `<span class="badge b-${r.type === 'product' ? 'primary' : r.type === 'service' ? 'info' : 'warning'}">${E(PRODUCT_TYPES[r.type] || r.type)}</span>` },
    { key: 'unit', label: 'واحد', align: 'center', width: '74px', value: r => E(r.unit || '—') },
    { key: 'purchasePrice', label: 'قیمت خرید', align: 'right', width: '112px', value: r => r.purchasePrice ? money(r.purchasePrice, { noSymbol: true }) : '<span class="mut">—</span>' },
    { key: 'variants', label: 'تنوع', align: 'center', width: '112px', value: r => variantsCell(r) },
    { key: 'salePrice', label: 'قیمت فروش', align: 'right', width: '118px', value: r => {
        const sm = variantSummary(r);
        if (sm.total && sm.minPrice !== sm.maxPrice) return `<b>${money(sm.minPrice, { noSymbol: true })}</b><small class="mut">–${money(sm.maxPrice, { noSymbol: true })}</small>`;
        const pr = sm.total ? sm.minPrice : toNumber(r.salePrice);
        return pr ? `<b>${money(pr, { noSymbol: true })}</b>` : '<span class="mut">—</span>';
      } },
    {
      key: 'margin', label: 'حاشیه سود', align: 'center', width: '92px',
      value: r => {
        if (!toNumber(r.salePrice)) return '<span class="mut">—</span>';
        const m = ((toNumber(r.salePrice) - toNumber(r.purchasePrice)) / toNumber(r.salePrice)) * 100;
        return `<span class="badge b-${m > 30 ? 'success' : m > 10 ? 'warning' : 'danger'}">${L(Math.round(m))}٪</span>`;
      },
    },
    { key: 'stock', label: 'موجودی', align: 'right', width: '104px', value: r => r.type === 'service' ? '<span class="mut">خدمت</span>' : `<b class="num">${qtyFmt(r.stock)}</b> <small class="mut">${E(r.unit || '')}</small>` },
    { key: 'value', label: 'ارزش موجودی', align: 'right', width: '124px', value: r => r.type === 'service' ? '—' : money(r.value, { noSymbol: true }) },
    { key: 'status', label: 'وضعیت', align: 'center', width: '96px', value: r => r.type === 'service' ? '<span class="mut">—</span>' : statusBadge(r.status) },
    { key: 'active', label: 'فعال', align: 'center', width: '70px', value: r => r.active === false ? '<span class="badge b-muted">غیرفعال</span>' : '<span class="badge b-success">فعال</span>' },
  ];

  function rows() {
    let list = inventoryList({ categoryId: state.cat, search: state.q, onlyLow: state.low });
    list = list.map(p => ({ ...p, categoryName: (repo.category(p.categoryId) || {}).name || '' }));
    if (state.type) list = list.filter(p => p.type === state.type);
    // خدمات هم نمایش داده شوند
    if (!state.type || state.type === 'service') {
      const services = query.where('products', p => p.type === 'service')
        .filter(p => !state.cat || p.categoryId === state.cat)
        .filter(p => !state.q || (p.name || '').toLowerCase().includes(state.q.toLowerCase()) || (p.code || '').includes(state.q))
        .map(p => ({ ...p, stock: 0, value: 0, status: 'ok', categoryName: (repo.category(p.categoryId) || {}).name || '' }));
      if (!state.low) list = [...list, ...services];
    }
    return list;
  }

  const page = h('div.page');

  function header() {
    const all = rows();
    return pageHeader('کالاها و خدمات', {
      icon: 'tag',
      subtitle: `${L(all.length)} قلم — ارزش موجودی: ${money(all.reduce((a, r) => a + toNumber(r.value), 0))}`,
      breadcrumb: ['تعاریف پایه', 'کالاها و خدمات'],
      actions: [
        btn('کالای جدید', { icon: 'plus', variant: 'primary', onClick: () => openForm(null) }),
        btn('چاپ برچسب کالا', { icon: 'tag', variant: 'soft', onClick: () => printLabels(rows().map(r => r.id)) }),
        btn('ورود از CSV/اکسل', { icon: 'upload', variant: 'soft', onClick: () => importWizard('products') }),
        btn('گزارش موجودی', { icon: 'report', variant: 'outline', onClick: () => navigate('report-inventory') }),
      ],
    });
  }

  function toolbarEl() {
    return toolbar([
      { type: 'search', placeholder: 'جست‌وجوی نام، کد یا بارکد…', value: state.q, onInput: v => { state.q = v; refresh(); } },
      { type: 'select', label: 'دسته‌بندی', options: catOptions(), value: state.cat, placeholder: 'همه', onChange: v => { state.cat = v; refresh(); } },
      {
        type: 'select', label: 'نوع', options: Object.entries(PRODUCT_TYPES).map(([id, label]) => ({ id, label })),
        value: state.type, placeholder: 'همه', onChange: v => { state.type = v; refresh(); },
      },
      {
        type: 'group', items: [
          { label: 'فقط رو به اتمام', icon: 'alert', variant: state.low ? 'primary' : 'ghost', size: 'sm', onClick: () => { state.low = !state.low; render(); } },
        ],
      },
      { type: 'spacer' },
      { type: 'label', html: `<span class="tb-count">${L(rows().length)} قلم</span>` },
    ]);
  }

  let tableRef = null;
  function buildTable() {
    const data = rows();
    return dataTable({
      columns, rows: data, pageSize: 20, sortKey: 'name', sortDir: 1,
      empty: 'کالایی یافت نشد — اولین کالای خود را اضافه کنید',
      onRowClick: r => openForm(r),
      selectable: true,
      actions: [
        { icon: 'edit', title: 'ویرایش', variant: 'soft', onClick: r => openForm(r) },
        { icon: 'box', title: 'کاردکس گردش کالا', onClick: r => navigate('movements', { product: r.id }) },
        { icon: 'grid', title: 'فرمول تولید (BOM)', show: r => r.type !== 'service', onClick: r => openBom(r) },
        { icon: 'cart', title: 'فروش سریع این کالا', onClick: r => navigate('doc-form', { type: 'sale', new: 1, product: r.id }) },
        { icon: 'tag', title: 'چاپ برچسب کالا', onClick: r => printLabels([r.id]) },
        {
          icon: 'eye', title: (r) => (r.active === false ? 'فعال‌سازی' : 'غیرفعال‌سازی'), variant: 'ghost',
          onClick: r => { cmd.update('products', r.id, { active: r.active === false }); log('تغییر وضعیت کالا', 'products', r.id, r.name); notify.success(r.active === false ? 'غیرفعال شد' : 'فعال شد'); refresh(); },
        },
        {
          icon: 'trash', title: 'حذف', variant: 'danger',
          onClick: async r => {
            const hasTx = query.exists('movements', m => m.productId === r.id) || query.exists('documents', d => (d.items || []).some(i => i.productId === r.id));
            if (hasTx) { notify.error('این کالا تراکنش دارد؛ به‌جای حذف، آن را «غیرفعال» کنید.'); return; }
            const ok = await confirmDialog({ title: 'حذف کالا', message: `«${r.name}» حذف شود؟`, danger: true, confirmText: 'حذف' });
            if (!ok) return;
            cmd.remove('products', r.id); log('حذف کالا', 'products', r.id, r.name);
            notify.success('حذف شد'); refresh();
          },
        },
      ],
      bulkActions: [{
        label: 'چاپ برچسب انتخاب‌شده‌ها', icon: 'tag', variant: 'soft',
        onClick: (ids, done) => { printLabels(ids); done(); },
      }, {
        label: 'غیرفعال‌سازی انتخاب‌شده‌ها', icon: 'eye', variant: 'soft',
        onClick: (ids, done) => { ids.forEach(id => cmd.update('products', id, { active: false }, { silent: true })); touch(true); emit('change:products', {}); done(); refresh(); notify.success('انجام شد'); },
      }],
      summary: [
        '', '', '', '', '',
        '', '',
        '',
        qtyFmt(data.reduce((a, p) => a + toNumber(p.stock || 0), 0)),
        money(data.reduce((a, p) => a + toNumber(p.value || 0), 0), { noSymbol: true }),
        '', '',
      ],
    });
  }

  function openForm(record) {
    const isNew = !record || !record.id;
    // ردیف‌های جدول موجودی «نما-داده» هستند (variants/images در آن‌ها حذف شده تا سبک بمانند)؛
    // برای ویرایش باید رکورد کامل از مخزن خوانده شود.
    const p = isNew ? (record || {}) : (repo.product(record.id) || record);
    const fields = [
      { type: 'section', label: 'مشخصات اصلی' },
      { name: 'code', label: 'کد کالا', required: true, placeholder: 'مثلاً FG-4001' },
      { name: 'name', label: 'نام کالا / خدمت', required: true, full: true, placeholder: 'نام کامل و دقیق' },
      { name: 'barcode', label: 'بارکد کالا', placeholder: 'برای اسکنر بارکد' },
      { name: 'weight', label: `وزن هر ${p.unit || 'واحد'} (کیلوگرم)`, type: 'number', placeholder: 'برای باسکول و حمل' },
      { name: 'categoryId', label: 'دسته‌بندی', type: 'select', options: catOptions(), placeholder: '— انتخاب —' },
      { name: 'unit', label: 'واحد', type: 'select', options: unitOptions, valueKey: 'id', labelKey: 'label', placeholder: '—', onChange: (val) => {
        // به‌روزرسانی داینامیک برچسب فیلد وزن بر اساس واحد انتخاب‌شده
        const weightField = fb && fb.refs && fb.refs.weight ? fb.refs.weight.closest('.field') : null;
        if (weightField) {
          const lbl = weightField.querySelector('label');
          if (lbl) lbl.innerHTML = `وزن هر ${E(val || 'واحد')} (کیلوگرم) <span class="req"></span>`;
        }
      } },
      { name: 'type', label: 'نوع', type: 'select', options: Object.entries(PRODUCT_TYPES).map(([id, label]) => ({ id, label })), valueKey: 'id', labelKey: 'label' },
      { type: 'section', label: 'قیمت‌گذاری' },
      { name: 'purchasePrice', label: 'قیمت خرید (بهای تمام‌شده)', type: 'number', money: true },
      { name: 'salePrice', label: 'قیمت فروش', type: 'number', money: true, required: false },
      { name: 'taxRate', label: 'نرخ مالیات (٪)', type: 'number' },
      { name: 'discountable', label: 'تخفیف‌پذیر', type: 'switch', onLabel: 'بله' },
      { type: 'section', label: 'کنترل موجودی' },
      { name: 'minStock', label: 'حداقل موجودی (هشدار)', type: 'number' },
      { name: 'reorderPoint', label: 'نقطه سفارش', type: 'number' },
      { name: 'maxStock', label: 'حداکثر موجودی', type: 'number' },
      { name: 'active', label: 'وضعیت', type: 'switch', onLabel: 'فعال' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ];
    const values = {
      unit: st.inventory.unit || 'عدد', type: 'product', taxRate: st.tax.vatRate, active: true, discountable: true,
      purchasePrice: 0, salePrice: 0, minStock: 0, reorderPoint: 0, maxStock: 0, weight: 0,
      ...JSON.parse(JSON.stringify(p)),
    };
    if (isNew && !values.code) values.code = suggestCode();

    const fb = formBuilder(fields, values, { columns: 2 });
    const stockInfo = isNew ? '' : (() => {
      const s = getStock(p.id);
      const vs = normalizeProductVariants(p);
      const extra = vs.hasVariants
        ? `<div class="ve-stock-vars">${vs.variants.map(v => {
            const st = getStock(p.id, '', v.id);
            return `<span class="ve-stock-chip" title="${E(v.name)}"><b>${E(variantSuffix(v) || v.name)}</b> ${qtyFmt(st.qty)}</span>`;
          }).join('')}</div>`
        : '';
      return `<div class="tip-box">${icon('box', 17)}<div>موجودی فعلی: <b>${qtyFmt(s.qty)} ${E(p.unit || '')}</b> — بهای میانگین: <b>${money(s.cost)}</b> — ارزش: <b>${money(s.value)}</b>${extra}</div></div>`;
    })();

    // ویرایشگر تنوع‌ها (کالای متغیر)
    const ve = variantEditor({
      product: p,
      getProductValues: () => { const v = fb.getValues(); return { code: v.code || '', name: v.name || '', salePrice: toNumber(v.salePrice), purchasePrice: toNumber(v.purchasePrice), unit: v.unit || '' }; },
    });

    const m = modal({
      title: `${isNew ? 'کالای جدید' : 'ویرایش کالا — ' + E(p.name || '')}`,
      size: 'xl',
      content: h('div', {}, [stockInfo ? h('div', { html: stockInfo, style: 'margin-bottom:14px' }) : null, fb.root, ve.root]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        ...(isNew ? [] : [btn('فرمول تولید (BOM)', { icon: 'grid', variant: 'soft', onClick: () => { const id = p.id; m.close(); const rec = repo.product(id); if (rec) openBom(rec); } })]),
        btn(isNew ? 'افزودن کالا' : 'ذخیره تغییرات', {
          icon: 'save', variant: 'primary',
          onClick: () => {
            const errs = fb.validate();
            if (errs) { notify.error(errs[0].msg); return; }
            const data = fb.getValues();
            ['purchasePrice', 'salePrice', 'taxRate', 'minStock', 'reorderPoint', 'maxStock', 'weight'].forEach(k => data[k] = toNumber(data[k]));
            if (!data.unit) data.unit = st.inventory.unit || 'عدد';
            if (!data.type) data.type = 'product';
            const dupCode = query.first('products', x => String(x.code).toLowerCase() === String(data.code).toLowerCase() && x.id !== (p.id || ''));
            if (dupCode) { notify.error('کد کالا تکراری است: ' + dupCode.name); return; }

            // --- کالای متغیر: ادغام تنوع‌ها، ویژگی‌ها، گالری و سطوح قیمت ---
            const vErrs = ve.validate();
            if (vErrs.length) { notify.error(vErrs[0]); return; }
            Object.assign(data, ve.getValue());
            data.weight = toNumber(data.weight);
            // کنترل یکتایی بارکد/SKU تنوع‌ها در کل پایگاه داده
            const clash = findVariantCodeClash(data, p.id || '');
            if (clash) { notify.error(clash); return; }
            if (isNew) {
              cmd.add('products', data);
              log('افزودن کالا', 'products', data.id, data.name);
              notify.success('کالا افزوده شد');
            } else {
              cmd.update('products', p.id, data);
              log('ویرایش کالا', 'products', p.id, data.name);
              notify.success('ذخیره شد');
            }
            m.close();
            render();
          },
        }),
      ],
    });
  }

  async function printLabels(ids, copies = 2) {
    const { printProductLabels } = await import('../services/print.js');
    printLabels(ids, copies);
  }

  function suggestCode() {
    const list = query.all('products').map(p => p.code || '');
    let n = list.length + 1;
    let code = 'P-' + String(n).padStart(4, '0');
    while (list.includes(code)) { n++; code = 'P-' + String(n).padStart(4, '0'); }
    return code;
  }

  /* ---------- فرمول تولید ---------- */
  function openBom(product) {
    const products = repo.activeProducts().filter(p => p.id !== product.id);
    let bom = JSON.parse(JSON.stringify(product.bom || []));
    const listEl = h('div.sub-rows');

    function draw() {
      listEl.innerHTML = '';
      if (!bom.length) listEl.appendChild(h('div.empty-sm', { text: 'موادی اضافه نشده است' }));
      bom.forEach((b, i) => {
        const sel = h('select.inp');
        sel.appendChild(h('option', { value: '', text: '— انتخاب ماده —' }));
        products.forEach(p => {
          const o = h('option', { value: p.id, text: `${p.code} — ${p.name}` });
          if (p.id === b.productId) o.selected = true;
          sel.appendChild(o);
        });
        sel.addEventListener('change', () => { bom[i].productId = sel.value; const p = repo.product(sel.value); if (p) bom[i].unit = p.unit; });
        const qtyInp = h('input.inp', { type: 'text', value: String(b.qty ?? ''), inputmode: 'decimal', placeholder: 'مقدار' });
        qtyInp.addEventListener('input', () => bom[i].qty = toNumber(qtyInp.value));
        const wasteInp = h('input.inp', { type: 'text', value: String(b.waste ?? ''), inputmode: 'decimal', placeholder: 'ضایابت' });
        wasteInp.addEventListener('input', () => bom[i].waste = toNumber(wasteInp.value));
        const del = iconBtn('trash', 'حذف', () => { bom.splice(i, 1); draw(); }, 'danger');
        listEl.appendChild(h('div.sub-row', {}, [sel, qtyInp, wasteInp, del]));
      });
    }

    const preview = h('div', { style: 'margin-top:12px' });
    function updatePreview() {
      const qty = toNumber(qtyInput.value) || 1;
      const total = bom.reduce((a, b) => {
        const p = repo.product(b.productId);
        return a + (toNumber(b.qty) + toNumber(b.waste)) * qty * (p ? toNumber(p.purchasePrice) : 0);
      }, 0);
      preview.innerHTML = `<div class="tip-box">${icon('info', 17)}<div>بهای تقریبی مواد برای تولید <b>${qtyFmt(qty)}</b> واحد: <b>${money(total)}</b>${toNumber(product.salePrice) ? ` — سود تقریبی: <b>${money(toNumber(product.salePrice) * qty - total)}</b>` : ''}</div></div>`;
    }
    const qtyInput = h('input.inp', { type: 'text', value: '1', style: 'max-width:120px' });
    qtyInput.addEventListener('input', updatePreview);

    draw();
    const m = modal({
      title: `فرمول تولید — ${E(product.name)}`,
      size: 'lg',
      content: h('div', {}, [
        h('div.tip-box', { html: `${icon('info', 17)}<div>مواد اولیه لازم برای تولید <b>یک واحد</b> از این محصول را مشخص کنید. «ضایابت» به مقدار مصرفی هر واحد اضافه می‌شود.</div>` , style: 'margin-bottom:12px'}),
        h('div.sub-form', {}, [
          h('div.sub-form-title', { html: icon('grid', 15) + '<span>مواد اولیه</span>' }),
          h('div.sub-row', { style: 'grid-template-columns:1fr 88px 88px 34px;font-size:.72rem;color:var(--muted)', html: '<span>ماده / قطعه</span><span>مقدار</span><span>ضایابت</span><span></span>' }),
          listEl,
          btn('افزودن ماده', { icon: 'plus', size: 'sm', variant: 'soft', onClick: () => { bom.push({ productId: '', qty: 1, waste: 0 }); draw(); } }),
        ]),
        h('div', { style: 'display:flex;gap:9px;align-items:center;margin-top:12px' }, [h('label', { text: 'تعداد تولید برای پیش‌نمایش:' }), qtyInput]),
        preview,
      ]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ذخیره فرمول', {
          icon: 'save', variant: 'primary',
          onClick: () => {
            const clean = bom.filter(b => b.productId && toNumber(b.qty) > 0);
            cmd.update('products', product.id, { bom: clean });
            log('ویرایش BOM', 'products', product.id, product.name + ' — ' + clean.length + ' ماده');
            notify.success('فرمول تولید ذخیره شد');
            m.close();
            updatePreview();
          },
        }),
      ],
    });
    updatePreview();
  }

  function render() {
    page.innerHTML = '';
    page.appendChild(header());
    page.appendChild(toolbarEl());
    const c = card(null, h('div#p-table'));
    page.appendChild(c);
    tableRef = buildTable();
    c.querySelector('#p-table').appendChild(tableRef.el);
  }

  function refresh() { render(); }
  render();
  if (params.edit) {
    const rec = repo.product(params.edit);
    if (rec) setTimeout(() => openForm(rec), 120);
  } else if (params.new) {
    // بازکردن فرم کالای جدید (مثلاً از «بارکد ناشناخته» در فاکتور)
    const seedRec = params.barcode ? { barcode: String(params.barcode) } : {};
    setTimeout(() => openForm(seedRec), 120);
  }
  return page;
}

/* ================================================================== */
/*                            دسته‌بندی‌ها                             */
/* ================================================================== */

export async function categoriesView() {
  const columns = [
    { key: 'name', label: 'نام دسته‌بندی', align: 'left', value: r => `<b>${E(r.name)}</b>` },
    { key: 'parent', label: 'دسته والد', align: 'left', width: '160px', value: r => r.parentId ? E((repo.category(r.parentId) || {}).name || '—') : '<span class="mut">—</span>' },
    { key: 'products', label: 'تعداد کالا', align: 'center', width: '100px', value: r => L(query.where('products', p => p.categoryId === r.id).length) },
    { key: 'value', label: 'ارزش موجودی', align: 'right', width: '140px', value: r => money(inventoryList({ categoryId: r.id }).reduce((a, p) => a + toNumber(p.value), 0), { noSymbol: true }) },
    { key: 'note', label: 'توضیحات', align: 'left', value: r => E(r.note || '—') },
  ];

  return crudManager({
    entity: 'categories', label: 'دسته‌بندی', labelPlural: 'دسته‌بندی‌ها', icon: 'grid',
    subtitle: 'طبقه‌بندی کالاها برای گزارش‌گیری دقیق‌تر',
    columns, pageSize: 25, defaultSort: 'name', sortDir: 1,
    searchFields: ['name', 'note'],
    fields: (v, isNew) => [
      { name: 'name', label: 'نام دسته‌بندی', required: true, full: true },
      { name: 'parentId', label: 'دسته والد', type: 'select', options: query.all('categories').filter(c => c.id !== (v && v.id)).map(c => ({ id: c.id, label: c.name })), placeholder: '— بدون والد —' },
      { name: 'color', label: 'رنگ (اختیاری)', placeholder: '#2f6df6' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ],
    beforeDelete: (r) => query.exists('products', p => p.categoryId === r.id) ? 'این دسته دارای کالا است؛ ابتدا کالاها را منتقل کنید.' : '',
    emptyText: 'دسته‌بندی‌ای تعریف نشده است',
  }).render();
}

/* ================================================================== */
/*                           طرف‌های حساب                              */
/* ================================================================== */

export async function partiesView(params = {}, type = '') {
  const columns = [
    { key: 'code', label: 'کد', align: 'center', width: '86px', value: r => `<span class="num">${L(E(r.code || '—'))}</span>` },
    { key: 'name', label: 'نام', align: 'left', value: r => `<b>${E(r.name)}</b>${r.nationalId ? `<div class="small mut num" dir="ltr">${L(E(r.nationalId))}</div>` : ''}` },
    { key: 'type', label: 'نوع', align: 'center', width: '124px', value: r => `<span class="badge b-${r.type === 'customer' ? 'primary' : r.type === 'supplier' ? 'success' : 'info'}">${E(PARTY_TYPES[r.type] || r.type)}</span>` },
    { key: 'contact', label: 'تماس', align: 'center', width: '140px', value: r => `<span class="num small" dir="ltr">${L(E(r.mobile || r.phone || '—'))}</span>` },
    { key: 'docs', label: 'اسناد', align: 'center', width: '76px', value: r => L(query.where('documents', d => d.partyId === r.id && d.status === 'confirmed').length) },
    { key: 'balance', label: 'مانده حساب', align: 'right', width: '134px', value: r => `<b class="num" style="color:${r.balance > 0 ? 'var(--danger)' : r.balance < 0 ? 'var(--success)' : 'var(--muted)'}">${money(r.balance, { noSymbol: true })}</b><div class="small mut">${r.balance > 0 ? 'بدهکار' : r.balance < 0 ? 'بستانکار' : 'تسویه'}</div>` },
    { key: 'creditLimit', label: 'سقف اعتبار', align: 'right', width: '118px', value: r => r.creditLimit ? `${money(r.creditLimit, { noSymbol: true })}${r.overLimit ? ' <span class="badge b-danger">عبور</span>' : ''}` : '<span class="mut">—</span>' },
    { key: 'lastDoc', label: 'آخرین سند', align: 'center', width: '110px', value: r => r.lastDoc ? `<span class="num small">${L(r.lastDoc.date)}</span>` : '<span class="mut">—</span>' },
  ];

  const mgr = crudManager({
    entity: 'parties',
    label: 'طرف حساب', labelPlural: type === 'customer' ? 'مشتریان' : type === 'supplier' ? 'تأمین‌کنندگان' : 'طرف‌های حساب',
    icon: type === 'supplier' ? 'building' : 'users',
    subtitle: type === 'customer' ? 'مشتریانی که به آن‌ها فروش دارید' : type === 'supplier' ? 'تأمین‌کنندگانی که از آن‌ها خرید می‌کنید' : 'مشتریان، تأمین‌کنندگان و اشخاص',
    columns, pageSize: 20, defaultSort: 'name', sortDir: 1,
    searchFields: ['name', 'code', 'mobile', 'phone', 'nationalId'],
    exportKey: 'parties',
    transform: r => ({ ...r, balance: partyBalance(r.id), lastDoc: lastDocOf(r.id), overLimit: toNumber(r.creditLimit) > 0 && partyBalance(r.id) > toNumber(r.creditLimit) }),
    filterOptions: type ? null : { label: 'نوع', options: Object.entries(PARTY_TYPES).map(([id, label]) => ({ id, label })) },
    filterFn: (r, f) => r.type === f,
    fields: (v, isNew) => [
      { type: 'section', label: 'مشخصات' },
      { name: 'code', label: 'کد', required: true },
      { name: 'name', label: 'نام شخص / شرکت', required: true },
      { name: 'type', label: 'نوع', type: 'select', options: Object.entries(PARTY_TYPES).map(([id, label]) => ({ id, label })), valueKey: 'id', labelKey: 'label', required: true },
      { name: 'nationalId', label: 'شناسه ملی / کد ملی', validate: (v) => v && !isValidNationalId(v) ? 'شناسه ملی ۱۰ رقمی و معتبر نیست' : '' },
      { type: 'section', label: 'اطلاعات تماس' },
      { name: 'economicCode', label: 'کد اقتصادی' },
      { name: 'phone', label: 'تلفن ثابت' },
      { name: 'mobile', label: 'موبایل' },
      { name: 'email', label: 'ایمیل', validate: v => v && !isValidEmail(v) ? 'ایمیل معتبر نیست' : '' },
      { name: 'postalCode', label: 'کد پستی' },
      { name: 'address', label: 'نشانی', type: 'textarea', full: true, rows: 2 },
      { type: 'section', label: 'حساب' },
      { name: 'creditLimit', label: 'سقف اعتبار', type: 'number', money: true, hint: 'صفر = بدون محدودیت' },
      { name: 'balanceOpening', label: 'مانده ابتدای دوره', type: 'number', money: true },
      { name: 'balanceSign', label: 'جهت مانده', type: 'select', options: [{ id: 'debit', label: 'بدهکار (از ما طلبکار نیست)' }, { id: 'credit', label: 'بستانکار (ما بدهکاریم)' }], valueKey: 'id', labelKey: 'label' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ],
    defaults: () => ({ type: type || 'customer', balanceSign: 'debit', code: suggestPartyCode() }),
    beforeDelete: r => {
      const has = query.exists('documents', d => d.partyId === r.id) || query.exists('finance', f => f.partyId === r.id);
      return has ? 'این طرف حساب تراکنش دارد؛ قابل حذف نیست (می‌توانید غیرفعال کنید).' : '';
    },
    rowActions: [
      { icon: 'report', title: 'گردش حساب', variant: 'soft', onClick: r => showStatement(r) },
      { icon: 'invoice', title: 'اسناد', onClick: r => showPartyDocs(r) },
      { icon: 'cart', title: 'صدور فاکتور فروش', show: r => r.type !== 'supplier', onClick: r => navigate('doc-form', { type: 'sale', new: 1, party: r.id }) },
      { icon: 'cash', title: 'ثبت دریافت/پرداخت', onClick: r => navigate('finance', { party: r.id, new: r.type === 'supplier' ? 'payment' : 'receipt' }) },
    ],
    summary: (rows) => {
      const rec = rows.filter(r => r.balance > 0).reduce((a, r) => a + r.balance, 0);
      const pay = rows.filter(r => r.balance < 0).reduce((a, r) => a - r.balance, 0);
      return ['', '', '', '', L(rows.length), `مانده: ${money(rows.reduce((a, r) => a + r.balance, 0), { noSymbol: true })}`, '', ''];
    },
  });

  const page = mgr.render();
  if (params && params.edit) {
    const rec = query.find('parties', params.edit);
    if (rec) setTimeout(() => mgr.openForm(rec), 120);
  }
  return page;

  function showStatement(party) {
    const rows = partyStatement(party.id, {});
    const body = h('div.dt-wrap', {
      html: `<div class="dt-scroll" style="max-height:56vh"><table class="dt">
        <thead><tr><th class="c">تاریخ</th><th class="l">شرح</th><th class="n">بدهکار</th><th class="n">بستانکار</th><th class="n">مانده</th></tr></thead>
        <tbody>${rows.map(r => `<tr>
          <td class="c num">${L(E(r.date))}</td><td class="l">${E(r.title)}</td>
          <td class="n num">${r.debit ? money(r.debit, { noSymbol: true }) : '—'}</td>
          <td class="n num">${r.credit ? money(r.credit, { noSymbol: true }) : '—'}</td>
          <td class="n num b" style="color:${r.balance > 0 ? 'var(--danger)' : 'var(--success)'}">${money(r.balance, { noSymbol: true })}</td></tr>`).join('')}</tbody>
      </table></div>`,
    });
    modal({
      title: `گردش حساب — ${E(party.name)}`, size: 'lg', content: body,
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() }),
        btn('گزارش کامل', { icon: 'report', variant: 'primary', onClick: () => { document.querySelector('.modal-backdrop')?.remove(); navigate('report-accounts', { party: party.id }); } }),
      ],
    });
  }

  function showPartyDocs(party) {
    navigate(party.type === 'supplier' ? 'purchase' : 'sale', { party: party.id });
  }
}

function lastDocOf(partyId) {
  const docs = query.where('documents', d => d.partyId === partyId && d.status === 'confirmed')
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return docs[0] ? { date: docs[0].date, number: docs[0].docNumber } : null;
}

function suggestPartyCode() {
  const n = query.count('parties') + 1;
  return 'P-' + String(n).padStart(4, '0');
}

export async function customersView(params) { return partiesView(params, 'customer'); }
export async function suppliersView(params) { return partiesView(params, 'supplier'); }

/* ================================================================== */
/*                              انبارها                               */
/* ================================================================== */

export async function warehousesView() {
  const columns = [
    { key: 'code', label: 'کد', align: 'center', width: '92px', value: r => `<span class="num">${L(E(r.code || '—'))}</span>` },
    { key: 'name', label: 'نام انبار', align: 'left', value: r => `<b>${E(r.name)}</b>${r.isDefault ? ' <span class="badge b-primary">پیش‌فرض</span>' : ''}` },
    { key: 'keeper', label: 'انباردار', align: 'left', width: '150px', value: r => E(r.keeper || '—') },
    { key: 'items', label: 'اقلام', align: 'center', width: '92px', value: r => L(new Set(query.where('movements', m => m.warehouseId === r.id).map(m => m.productId)).size) },
    { key: 'value', label: 'ارزش موجودی', align: 'right', width: '150px', value: r => money(inventoryList({ warehouseId: r.id }).reduce((a, p) => a + toNumber(p.value), 0), { noSymbol: true }) },
    { key: 'address', label: 'نشانی', align: 'left', value: r => E(r.address || '—') },
  ];
  return crudManager({
    entity: 'warehouses', label: 'انبار', labelPlural: 'انبارها', icon: 'warehouse',
    subtitle: 'محل‌های نگهداری کالا — امکان انتقال بین انبارها',
    columns, pageSize: 20, searchFields: ['name', 'code', 'keeper'],
    fields: () => [
      { name: 'code', label: 'کد انبار', required: true },
      { name: 'name', label: 'نام انبار', required: true },
      { name: 'keeper', label: 'انباردار' },
      { name: 'phone', label: 'تلفن انبار' },
      { name: 'address', label: 'نشانی', type: 'textarea', full: true, rows: 2 },
      { name: 'isDefault', label: 'انبار پیش‌فرض', type: 'switch', onLabel: 'بله', hint: 'انبار پیش‌فرض در فرم‌ها خودکار انتخاب می‌شود' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ],
    defaults: () => ({ code: 'WH-' + String(query.count('warehouses') + 1).padStart(2, '0') }),
    afterSave: (rec, isNew) => {
      if (rec.isDefault) {
        query.all('warehouses').forEach(w => { if (w.id !== rec.id && w.isDefault) cmd.update('warehouses', w.id, { isDefault: false }, { silent: true }); });
        setSettings({ inventory: { defaultWarehouseId: rec.id } });
      }
    },
    beforeDelete: r => query.exists('movements', m => m.warehouseId === r.id) ? 'این انبار گردش کالا دارد؛ قابل حذف نیست.' : '',
    rowActions: [{ icon: 'box', title: 'موجودی این انبار', onClick: r => navigate('inventory', { warehouse: r.id }) }],
  }).render();
}

/* ================================================================== */
/*                          حساب‌های مالی                              */
/* ================================================================== */

export async function accountsView() {
  const columns = [
    { key: 'name', label: 'نام حساب', align: 'left', value: r => `<b>${E(r.name)}</b>${r.isDefault ? ' <span class="badge b-primary">پیش‌فرض</span>' : ''}` },
    { key: 'type', label: 'نوع', align: 'center', width: '124px', value: r => `<span class="badge b-muted">${E(ACCOUNT_TYPES[r.type] || r.type)}</span>` },
    { key: 'bank', label: 'بانک', align: 'left', width: '110px', value: r => E(r.bank || '—') },
    { key: 'accountNo', label: 'شماره حساب / کارت', align: 'center', width: '170px', value: r => `<span class="num small" dir="ltr">${L(E(r.accountNo || '—'))}</span>` },
    { key: 'openingBalance', label: 'موجودی اولیه', align: 'right', width: '134px', value: r => money(r.openingBalance, { noSymbol: true }) },
    { key: 'in', label: 'واریزی‌ها', align: 'right', width: '130px', value: r => money(r.in, { noSymbol: true }) },
    { key: 'out', label: 'برداشت‌ها', align: 'right', width: '130px', value: r => money(r.out, { noSymbol: true }) },
    { key: 'balance', label: 'مانده', align: 'right', width: '140px', value: r => `<b class="num" style="color:${r.balance >= 0 ? 'var(--success)' : 'var(--danger)'}">${money(r.balance, { noSymbol: true })}</b>` },
  ];

  return crudManager({
    entity: 'accounts', label: 'حساب مالی', labelPlural: 'صندوق و بانک', icon: 'wallet',
    subtitle: 'حساب‌های نقدی، بانکی و کارتخوان — مانده‌ها به‌صورت خودکار محاسبه می‌شود',
    columns, pageSize: 20, searchFields: ['name', 'bank', 'accountNo'],
    transform: r => {
      const def = defaultAccountId();
      const fins = query.where('finance', f => (f.accountId || (f.accountId === '' ? def : '')) === r.id);
      const inSum = fins.filter(f => f.type === 'receipt' || f.type === 'income').reduce((a, f) => a + toNumber(f.amount), 0);
      const outSum = fins.filter(f => f.type === 'payment' || f.type === 'expense').reduce((a, f) => a + toNumber(f.amount), 0);
      return { ...r, in: round(inSum), out: round(outSum), balance: accountBalance(r.id) };
    },
    fields: () => [
      { name: 'name', label: 'نام حساب', required: true, full: true },
      { name: 'type', label: 'نوع حساب', type: 'select', options: Object.entries(ACCOUNT_TYPES).map(([id, label]) => ({ id, label })), valueKey: 'id', labelKey: 'label', required: true },
      { name: 'bank', label: 'نام بانک' },
      { name: 'accountNo', label: 'شماره حساب / کارت' },
      { name: 'openingBalance', label: 'موجودی اولیه', type: 'number', money: true },
      { name: 'isDefault', label: 'حساب پیش‌فرض', type: 'switch', onLabel: 'بله' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ],
    defaults: () => ({ type: 'bank', openingBalance: 0 }),
    afterSave: rec => {
      if (rec.isDefault) query.all('accounts').forEach(a => { if (a.id !== rec.id && a.isDefault) cmd.update('accounts', a.id, { isDefault: false }, { silent: true }); });
    },
    beforeDelete: r => query.exists('finance', f => f.accountId === r.id) ? 'این حساب تراکنش دارد؛ قابل حذف نیست.' : '',
    rowActions: [{ icon: 'cash', title: 'گردش حساب', onClick: r => navigate('finance', { account: r.id }) }],
    summary: rows => ['', '', '', '', money(rows.reduce((a, r) => a + toNumber(r.openingBalance), 0), { noSymbol: true }), money(rows.reduce((a, r) => a + r.in, 0), { noSymbol: true }), money(rows.reduce((a, r) => a + r.out, 0), { noSymbol: true }), money(rows.reduce((a, r) => a + r.balance, 0), { noSymbol: true })],
  }).render();
}

/* ================================================================== */
/*                        دستیار ورود داده                             */
/* ================================================================== */

export async function importWizard(entity) {
  const io = await import('../services/io.js');
  const { pickFile } = await import('../utils/files.js');
  let file;
  try { file = await pickFile('.csv,.xlsx,.xls,text/csv'); } catch { return; }
  if (!file) return;

  let text = file.content;
  if (/\.(xlsx|xls)$/i.test(file.name) && typeof XLSX !== 'undefined') {
    const wb = XLSX.read(new Uint8Array(await file.file.arrayBuffer()), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    text = XLSX.utils.sheet_to_csv(ws);
  }

  const headers = io.csvHeaders(text);
  if (!headers.length) { notify.error('فایل قابل خواندن نیست'); return; }

  const t = io.TABLES[entity];
  const fields = t.columns.filter(c => c.key !== 'stock' && c.key !== 'category');
  const mapping = io.suggestMapping(headers, entity);

  const mapFields = fields.map(f => ({
    name: f.key, label: f.label, type: 'select',
    options: headers.map(hh => ({ id: hh, label: hh })),
    valueKey: 'id', labelKey: 'label', placeholder: '— نادیده —',
  }));
  const fb = formBuilder(mapFields, mapping, { columns: 2 });

  const modeSel = h('select.inp');
  [['upsert', 'افزودن یا به‌روزرسانی (بر اساس کد)'], ['skip', 'فقط افزودن موارد جدید'], ['update', 'فقط به‌روزرسانی موارد موجود']].forEach(([v, l]) => modeSel.appendChild(h('option', { value: v, text: l })));

  const result = h('div');
  const m = modal({
    title: `ورود داده — ${t.label}`, size: 'lg',
    content: h('div', {}, [
      h('div.tip-box', { html: `${icon('upload', 17)}<div>ستون‌های فایل <b>${E(file.name)}</b> را به فیلدهای سامانه نگاشت کنید. نگاشت خودکار بر اساس نام ستون‌ها انجام شده است.</div>`, style: 'margin-bottom:13px' }),
      h('div.field', { style: 'margin-bottom:13px' }, [h('label', { text: 'روش ورود' }), modeSel]),
      h('h4', { text: 'نگاشت ستون‌ها' }),
      fb.root,
      result,
    ]),
    footer: [
      btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
      btn('شروع ورود داده', {
        icon: 'upload', variant: 'primary',
        onClick: () => {
          try {
            const map = fb.getValues();
            const res = io.importCSVToEntity(text, entity, map, { mode: modeSel.value, keyField: 'code' });
            result.innerHTML = `<div class="tip-box" style="margin-top:14px">${icon('check', 17)}<div>
              <b>${L(res.added)}</b> رکورد جدید افزوده شد، <b>${L(res.updated)}</b> رکورد به‌روز شد.
              ${res.errors.length ? `<br><span style="color:var(--danger)">${L(res.errors.length)} خطا: ${E(res.errors.slice(0, 4).map(e => `ردیف ${e.row}: ${e.error}`).join(' | '))}</span>` : ''}
            </div></div>`;
            notify.success(`${res.added} رکورد وارد شد`);
            setTimeout(() => { m.close(); location.reload(); }, 1800);
          } catch (e) { notify.error(e.message); }
        },
      }),
    ],
  });
}
