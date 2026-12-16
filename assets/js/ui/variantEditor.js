/**
 * فاکتوریار — ویرایشگر «کالای متغیر» (ویژگی‌ها، تنوع‌ها، گالری تصاویر، سطوح قیمت)
 * ------------------------------------------------------------------
 * یک کامپوننت خودبسنده که داخل فرم کالا قرار می‌گیرد:
 *   const ve = variantEditor({ product });  → ve.root / ve.getValue() / ve.validate()
 * همه منطق دامنه در domain/variants.js است؛ اینجا فقط رابط کاربری.
 */
import { h, icon, escapeHtml, clear } from '../utils/dom.js';
import { money, num, toNumber } from '../utils/numbers.js';
import { btn, iconBtn, notify, modal, confirmDialog, L } from './components.js';
import { uid, debounce } from '../utils/helpers.js';
import {
  ATTRIBUTE_PRESETS, normalizeAttributes, normalizeVariant, generateVariants,
  comboKey, variantSuffix, variantPrice, autoSku, normalizeGallery,
  normalizePriceLevels, validateVariants, variantSummary, translit,
} from '../domain/variants.js';

const E = escapeHtml;

/**
 * @param {Object} opts
 * @param {Object} opts.product کالای در حال ویرایش (یا {} برای کالای جدید)
 * @param {Function} [opts.getProductValues] خواندن مقادیر جاری فرم اصلی (code/name/salePrice/unit)
 * @param {boolean} [opts.readonly]
 */
export function variantEditor(opts = {}) {
  const product = opts.product || {};
  const readonly = !!opts.readonly;
  const getBase = opts.getProductValues || (() => ({
    code: product.code || '', name: product.name || '',
    salePrice: toNumber(product.salePrice, 0), purchasePrice: toNumber(product.purchasePrice, 0),
    unit: product.unit || '',
  }));

  const state = {
    enabled: !!(product.trackVariants || (Array.isArray(product.variants) && product.variants.length)),
    attributes: normalizeAttributes(product.attributes),
    variants: (Array.isArray(product.variants) ? product.variants : []).map((v, i) => normalizeVariant(v, product, i)),
    images: normalizeGallery(product.images),
    priceLevels: normalizePriceLevels(product.priceLevels),
    defaultVariantId: product.defaultVariantId || '',
  };

  const root = h('div.variant-editor');

  /* ================= سربرگ‌ها ================= */
  let activeTab = 'variants';
  const tabsEl = h('div.ve-tabs');
  const bodyEl = h('div.ve-body');

  function drawTabs() {
    clear(tabsEl);
    const defs = [
      { key: 'variants', label: 'تنوع‌ها', icon: 'grid', count: state.variants.length },
      { key: 'attributes', label: 'ویژگی‌ها', icon: 'list', count: state.attributes.length },
      { key: 'gallery', label: 'گالری تصاویر', icon: 'image', count: state.images.length },
      { key: 'prices', label: 'سطوح قیمت', icon: 'tag', count: state.priceLevels.length },
    ];
    defs.forEach(t => {
      tabsEl.appendChild(h('button.ve-tab' + (activeTab === t.key ? '.active' : ''), {
        type: 'button',
        onclick: () => { activeTab = t.key; drawTabs(); drawBody(); },
        html: `${icon(t.icon, 15)}<span>${t.label}</span>${t.count ? `<i class="ve-cnt">${L(t.count)}</i>` : ''}`,
      }));
    });
  }

  function drawBody() {
    clear(bodyEl);
    if (!state.enabled) {
      bodyEl.appendChild(h('div.ve-off', {
        html: `<div class="ve-off-ic">${icon('grid', 26)}</div>
               <b>این کالا «متغیر» نیست</b>
               <p>برای کالاهایی که سایز، رنگ، بسته‌بندی یا وزن‌های مختلف دارند، تنوع را فعال کنید.
               هر تنوع می‌تواند قیمت، بارکد، SKU، وزن و تصویر جداگانه داشته باشد و موجودی‌اش جداگانه نگه داشته می‌شود.</p>`,
      }));
      return;
    }
    if (activeTab === 'variants') drawVariants();
    else if (activeTab === 'attributes') drawAttributes();
    else if (activeTab === 'gallery') drawGallery();
    else if (activeTab === 'prices') drawPriceLevels();
  }

  /* ================= تب: تنوع‌ها ================= */
  function drawVariants() {
    const box = h('div.ve-pane');

    // نوار ابزار
    const bar = h('div.ve-bar');
    if (!readonly) {
      bar.append(
        btn('ساخت خودکار از ویژگی‌ها', { icon: 'grid', variant: 'primary', size: 'sm', onClick: openGenerate }),
        btn('افزودن تنوع دستی', { icon: 'plus', variant: 'soft', size: 'sm', onClick: () => openVariantForm(null) }),
        btn('SKU خودکار برای همه', { icon: 'barcode', variant: 'soft', size: 'sm', onClick: applyAutoSku }),
        btn('همگام‌سازی قیمت از والد', { icon: 'sync', variant: 'ghost', size: 'sm', onClick: syncPricesFromParent }),
      );
    }
    const summ = variantSummary({ attributes: state.attributes, variants: state.variants, images: state.images, ...getBase() });
    if (summ.total) {
      bar.appendChild(h('div.ve-sum', {
        html: `<span class="bdg success">${L(summ.active)} فعال از ${L(summ.total)}</span> ${summ.minPrice !== summ.maxPrice
          ? `<span class="ve-range">بازه قیمت: <b>${money(summ.minPrice, { noSymbol: true })}</b> تا <b>${money(summ.maxPrice, { noSymbol: true })}</b></span>`
          : ''}`,
      }));
    }
    box.appendChild(bar);

    // مشکلات اعتبارسنجی
    const issues = validateVariants({ attributes: state.attributes, variants: state.variants, trackVariants: true });
    if (issues.length) {
      box.appendChild(h('div.ve-issues', {
        html: issues.map(i => `<div class="ve-issue ${i.level}">${icon(i.level === 'error' ? 'alert' : 'info', 14)}<span>${E(i.msg)}</span></div>`).join(''),
      }));
    }

    if (!state.variants.length) {
      box.appendChild(h('div.ve-empty', {
        html: `${icon('grid', 22)}<p>هنوز تنوعی تعریف نشده است.</p>
               <small>ابتدا در تب «ویژگی‌ها» مثلاً «رنگ» و «سایز» را با گزینه‌هایشان تعریف کنید، سپس «ساخت خودکار از ویژگی‌ها» را بزنید.</small>`,
      }));
      bodyEl.appendChild(box);
      return;
    }

    // جدول تنوع‌ها
    const wrap = h('div.ve-table-wrap');
    const table = h('table.ve-table');
    const attrCols = state.attributes;
    table.innerHTML = `<thead><tr>
      <th class="c-w-idx">#</th>
      ${attrCols.map(a => `<th>${E(a.label)}</th>`).join('')}
      <th>نام تنوع</th>
      <th>SKU</th>
      <th>بارکد</th>
      <th class="c-num">قیمت فروش</th>
      <th class="c-num">قیمت خرید</th>
      <th class="c-num">وزن</th>
      <th class="c-num">حداقل</th>
      <th class="c-ctr">تصویر</th>
      <th class="c-ctr">وضعیت</th>
      <th class="c-act">عملیات</th>
    </tr></thead>`;
    const tbody = h('tbody');
    state.variants.forEach((v, idx) => {
      const tr = h('tr' + (v.active === false ? '.ve-row-off' : ''));
      tr.appendChild(h('td.num', { text: L(idx + 1) }));
      for (const a of attrCols) {
        const val = (v.attrs || {})[a.key];
        tr.appendChild(h('td', { html: val ? `<span class="ve-attr${a.key === 'color' && v.colorHex ? '' : ''}"${v.colorHex && a.key === 'color' ? ` style="border-inline-start:3px solid ${E(v.colorHex)}"` : ''}>${E(String(val))}</span>` : '<span class="mut">—</span>' }));
      }
      tr.appendChild(h('td', { html: `<b>${E(v.name || '')}</b>${v.id === state.defaultVariantId ? ` ${icon('star', 12)}` : ''}` }));
      tr.appendChild(h('td.num', { html: v.sku ? `<span dir="ltr">${E(v.sku)}</span>` : '<span class="mut">—</span>' }));
      tr.appendChild(h('td.num', { html: v.barcode ? `<span dir="ltr">${E(v.barcode)}</span>` : '<span class="mut">—</span>' }));
      const sp = variantPrice(getBase(), v, 'sale');
      const pp = variantPrice(getBase(), v, 'purchase');
      tr.appendChild(h('td.num', { html: `<b>${money(sp, { noSymbol: true })}</b>${priceModeHint(v)}` }));
      tr.appendChild(h('td.num', { text: money(pp, { noSymbol: true }) }));
      tr.appendChild(h('td.num', { text: toNumber(v.weight) ? L(num(v.weight, 3)) : '—' }));
      tr.appendChild(h('td.num', { text: toNumber(v.minStock) ? L(toNumber(v.minStock)) : '—' }));
      tr.appendChild(h('td.c', { html: (v.images && v.images.length) ? `<img class="ve-thumb" src="${E(v.images[0])}" alt=""/>` : '<span class="mut">—</span>' }));
      tr.appendChild(h('td.c', { html: v.active === false ? '<span class="bdg danger">غیرفعال</span>' : '<span class="bdg success">فعال</span>' }));
      const act = h('td.act');
      if (!readonly) {
        act.append(
          iconBtn('edit', 'ویرایش تنوع', () => openVariantForm(v)),
          iconBtn(v.active === false ? 'check' : 'eyeOff', v.active === false ? 'فعال‌سازی' : 'غیرفعال‌سازی', () => {
            v.active = v.active === false; drawBody();
          }),
          iconBtn('trash', 'حذف تنوع', async () => {
            const yes = await confirmDialog({ title: 'حذف تنوع', message: `تنوع «${v.name || ''}» حذف شود؟`, danger: true, details: 'اگر برای این تنوع گردش انبار ثبت شده باشد، موجودی آن از بین نمی‌رود؛ فقط تعریف تنوع حذف می‌شود.' });
            if (!yes) return;
            state.variants = state.variants.filter(x => x.id !== v.id);
            if (state.defaultVariantId === v.id) state.defaultVariantId = state.variants[0] ? state.variants[0].id : '';
            drawBody(); drawTabs();
          }, 'danger'),
        );
      }
      tr.appendChild(act);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    box.appendChild(wrap);
    bodyEl.appendChild(box);
  }

  function priceModeHint(v) {
    if (v.priceMode === 'percent' && toNumber(v.salePercent)) return `<small class="ve-hint">${L(v.salePercent)}٪ نسبت به کالا</small>`;
    if (v.priceMode === 'delta' && toNumber(v.saleDelta)) return `<small class="ve-hint">${toNumber(v.saleDelta) > 0 ? '+' : ''}${money(v.saleDelta, { noSymbol: true })}</small>`;
    return '';
  }

  /* ---------- ساخت خودکار ماتریس ---------- */
  function openGenerate() {
    if (!state.attributes.length || !state.attributes.some(a => (a.options || []).length)) {
      notify.error('ابتدا در تب «ویژگی‌ها» حداقل یک ویژگی با گزینه تعریف کنید.');
      activeTab = 'attributes'; drawTabs(); drawBody();
      return;
    }
    const base = getBase();
    const preview = generateVariants(state.attributes, { existing: state.variants, base, keepRemoved: true });
    const addedCount = preview.variants.length - state.variants.length;
    const list = h('div.ve-gen-list');
    preview.variants.slice(0, 200).forEach(v => {
      const exists = state.variants.some(x => comboKey(x.attrs, state.attributes) === comboKey(v.attrs, state.attributes));
      list.appendChild(h('div.ve-gen-row', {
        html: `<span class="ve-gen-nm">${E(v.name)}</span>
               <span class="ve-gen-sku num" dir="ltr">${E(autoSku(base, v, state.attributes))}</span>
               ${exists ? '<span class="bdg muted">موجود</span>' : '<span class="bdg success">جدید</span>'}`,
      }));
    });
    const info = h('div.tip-box', {
      html: `${icon('info', 16)}<div>تعداد کل تنوع‌ها پس از ساخت: <b>${L(preview.variants.length)}</b>
             ${addedCount > 0 ? ` — <b>${L(addedCount)}</b> تنوع جدید اضافه می‌شود.` : ' — همه از قبل موجودند.'}
             <br>تنوع‌های موجود (با قیمت/بارکد دستی) <b>حفظ</b> می‌شوند.</div>`,
    });
    const m = modal({
      title: 'ساخت خودکار تنوع‌ها از ویژگی‌ها', size: 'lg',
      content: h('div', {}, [info, h('div', { style: 'max-height:52vh;overflow:auto;margin-top:10px' }, [list])]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ساخت و جایگزینی', {
          icon: 'check', variant: 'primary',
          onClick: () => {
            // SKU خودکار برای تنوع‌های تازه (بدون SKU)
            preview.variants.forEach(v => { if (!v.sku) v.sku = autoSku(base, v, state.attributes); });
            state.variants = preview.variants;
            if (!state.defaultVariantId && state.variants[0]) state.defaultVariantId = state.variants[0].id;
            m.close(); drawTabs(); drawBody();
            notify.success(`${L(preview.variants.length)} تنوع آماده شد`);
          },
        }),
      ],
    });
  }

  function applyAutoSku() {
    const base = getBase();
    let n = 0;
    state.variants.forEach(v => { if (!v.sku) { v.sku = autoSku(base, v, state.attributes); n++; } });
    drawBody();
    notify.success(n ? `SKU برای ${L(n)} تنوع ساخته شد` : 'همه تنوع‌ها SKU دارند');
  }

  function syncPricesFromParent() {
    const base = getBase();
    let n = 0;
    state.variants.forEach(v => {
      if (v.priceMode === 'absolute' && !toNumber(v.salePrice)) { v.salePrice = toNumber(base.salePrice, 0); n++; }
      if (!toNumber(v.purchasePrice)) v.purchasePrice = toNumber(base.purchasePrice, 0);
    });
    drawBody();
    notify.success(n ? `قیمت ${L(n)} تنوع از کالای والد گرفته شد` : 'همه تنوع‌ها قیمت دارند');
  }

  /* ---------- فرم یک تنوع ---------- */
  function openVariantForm(existing) {
    const isNew = !existing;
    const v = existing ? JSON.parse(JSON.stringify(existing)) : normalizeVariant({ attrs: {} }, getBase(), state.variants.length);
    if (isNew && !v.unit) v.unit = getBase().unit || '';

    const root = h('div.ve-form');
    const fields = h('div.ve-grid');

    // ویژگی‌ها
    if (state.attributes.length) {
      const attrBox = h('div.ve-attrs');
      attrBox.appendChild(h('div.ve-lbl', { html: `${icon('list', 14)}<span>ویژگی‌های این تنوع</span>` }));
      const grid = h('div.ve-attr-grid');
      state.attributes.forEach(a => {
        const w = h('label.ve-field');
        w.appendChild(h('span', { text: a.label + (a.required ? ' *' : '') }));
        let inp;
        if (a.type === 'select' && (a.options || []).length) {
          inp = h('select.inp');
          inp.appendChild(h('option', { value: '', text: '— انتخاب —' }));
          a.options.forEach(o => inp.appendChild(h('option', { value: o, text: o, selected: String((v.attrs || {})[a.key] || '') === o })));
        } else if (a.type === 'number') {
          inp = h('input.inp', { type: 'text', inputmode: 'decimal', value: String((v.attrs || {})[a.key] ?? '') });
        } else {
          inp = h('input.inp', { type: 'text', value: String((v.attrs || {})[a.key] ?? ''), list: 've-opt-' + a.key });
          const dl = h('datalist', { id: 've-opt-' + a.key });
          (a.options || []).forEach(o => dl.appendChild(h('option', { value: o })));
          inp.appendChild(dl);
        }
        inp.addEventListener('change', () => {
          v.attrs = v.attrs || {};
          v.attrs[a.key] = inp.value;
          nameInp.value = variantSuffix(v) || v.name || '';
          skuHint.textContent = autoSku(getBase(), v, state.attributes);
        });
        w.appendChild(inp);
        grid.appendChild(w);
      });
      attrBox.appendChild(grid);
      fields.appendChild(attrBox);
    }

    const nameInp = h('input.inp', { type: 'text', value: v.name || '' });
    const skuInp = h('input.inp', { type: 'text', value: v.sku || '', dir: 'ltr' });
    const skuHint = h('small.hint', { text: '' });
    const bcInp = h('input.inp', { type: 'text', value: v.barcode || '', dir: 'ltr' });
    const unitInp = h('input.inp', { type: 'text', value: v.unit || '' });
    const weightInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: v.weight ? String(v.weight) : '' });
    const minInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: v.minStock ? String(v.minStock) : '' });
    const rpInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: v.reorderPoint ? String(v.reorderPoint) : '' });
    const hexInp = h('input.inp', { type: 'color', value: v.colorHex || '#2f6df6' });
    const noteInp = h('textarea.inp', { rows: '2' });
    noteInp.value = v.note || '';

    // قیمت
    const modeSel = h('select.inp');
    [['absolute', 'قیمت مستقل (مطلق)'], ['delta', 'اختلاف ریالی نسبت به کالا'], ['percent', 'درصد نسبت به کالا']]
      .forEach(([id, lb]) => modeSel.appendChild(h('option', { value: id, text: lb, selected: (v.priceMode || 'absolute') === id })));
    const absInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: v.salePrice ? String(v.salePrice) : '' });
    const dltInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: v.saleDelta ? String(v.saleDelta) : '' });
    const pctInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: v.salePercent ? String(v.salePercent) : '' });
    const buyInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: v.purchasePrice ? String(v.purchasePrice) : '' });
    const livePrice = h('div.ve-live', { html: '' });

    function refreshPriceMode() {
      const m = modeSel.value;
      absInp.closest('.ve-field').style.display = m === 'absolute' ? '' : 'none';
      dltInp.closest('.ve-field').style.display = m === 'delta' ? '' : 'none';
      pctInp.closest('.ve-field').style.display = m === 'percent' ? '' : 'none';
      updateLive();
    }
    function updateLive() {
      const base = getBase();
      const draft = { ...v, priceMode: modeSel.value, salePrice: toNumber(absInp.value), saleDelta: toNumber(dltInp.value), salePercent: toNumber(pctInp.value) };
      const p = variantPrice(base, draft, 'sale');
      const bp = toNumber(base.salePrice, 0);
      const diff = p - bp;
      livePrice.innerHTML = `${icon('tag', 14)}<span>قیمت فروش نهایی: <b>${money(p)}</b></span>` +
        (bp ? `<small class="${diff >= 0 ? 'up' : 'down'}">${diff >= 0 ? '+' : ''}${money(diff, { noSymbol: true })} نسبت به کالا (${bp ? L(Math.round(diff / bp * 1000) / 10) : 0}٪)</small>` : '');
    }
    [modeSel, absInp, dltInp, pctInp].forEach(el => el.addEventListener('input', refreshPriceMode));
    [nameInp, skuInp].forEach(el => el.addEventListener('input', () => { skuHint.textContent = autoSku(getBase(), v, state.attributes); }));

    const f = (label, node, hint) => {
      const w = h('label.ve-field');
      w.appendChild(h('span', { text: label }));
      w.appendChild(node);
      if (hint) w.appendChild(h('small.hint', { html: hint }));
      return w;
    };

    fields.append(
      f('نام تنوع *', nameInp, 'مثلاً «قرمز / L» — در فاکتور پس از نام کالا چاپ می‌شود'),
      f('کد تنوع (SKU)', skuInp, `پیشنهاد خودکار: <b dir="ltr">${E(skuHint.textContent || autoSku(getBase(), v, state.attributes))}</b>`),
      f('بارکد تنوع', bcInp, 'برای اسکنر بارکد — باید یکتا باشد'),
      f('روش قیمت‌گذاری', modeSel),
      f('قیمت فروش', absInp),
      f('اختلاف ریالی (±)', dltInp, 'مثلاً ۵۰۰۰۰ یا -۲۰۰۰۰'),
      f('درصد (±٪)', pctInp, 'مثلاً ۱۰ یا -۱۵'),
      f('قیمت خرید/بهای تمام‌شده', buyInp),
      f('واحد', unitInp),
      f(`وزن هر ${v.unit || getBase().unit || 'واحد'} (کیلوگرم)`, weightInp, 'برای باسکول و محاسبه حمل'),
      f('حداقل موجودی (هشدار)', minInp),
      f('نقطه سفارش', rpInp),
      f('رنگ نمایشی', hexInp, 'برای نمایش در فهرست تنوع‌ها'),
    );
    fields.appendChild(h('div.ve-field.full', {}, [h('span', { text: 'توضیحات' }), noteInp]));
    fields.appendChild(h('div.ve-field.full', {}, [livePrice]));
    root.appendChild(fields);

    // تصویر تنوع
    const galBox = h('div.ve-var-imgs');
    galBox.appendChild(h('div.ve-lbl', { html: `${icon('image', 14)}<span>تصاویر این تنوع</span>` }));
    const thumbs = h('div.ve-thumbs');
    function drawThumbs() {
      clear(thumbs);
      (v.images || []).forEach((src, i) => {
        const t = h('div.ve-thumb-box', { html: `<img src="${E(src)}" alt="تصویر ${L(i + 1)}"/>` });
        if (!readonly) {
          t.appendChild(h('button.ve-thumb-del', { type: 'button', html: icon('close', 12), title: 'حذف',
            onclick: () => { v.images.splice(i, 1); drawThumbs(); } }));
        }
        thumbs.appendChild(t);
      });
      if (!readonly) {
        thumbs.appendChild(h('button.ve-thumb-add', { type: 'button', html: `${icon('plus', 16)}<span>افزودن</span>`, onclick: () => pickVariantImages(v, drawThumbs) }));
      }
    }
    drawThumbs();
    galBox.appendChild(thumbs);
    root.appendChild(galBox);

    refreshPriceMode();

    const m = modal({
      title: isNew ? 'تنوع جدید' : 'ویرایش تنوع — ' + (existing.name || ''),
      size: 'lg',
      content: root,
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn(isNew ? 'افزودن تنوع' : 'ذخیره تنوع', {
          icon: 'save', variant: 'primary',
          onClick: () => {
            const nm = nameInp.value.trim() || variantSuffix({ attrs: collectAttrs() });
            if (!nm) { notify.error('نام تنوع یا مقادیر ویژگی را وارد کنید'); return; }
            const merged = {
              ...v,
              name: nm,
              sku: skuInp.value.trim(),
              barcode: bcInp.value.trim(),
              unit: unitInp.value.trim() || getBase().unit || '',
              colorHex: hexInp.value && hexInp.value !== '#2f6df6' ? hexInp.value : (hexInp.value || ''),
              note: noteInp.value.trim(),
              priceMode: modeSel.value,
              salePrice: toNumber(absInp.value),
              saleDelta: toNumber(dltInp.value),
              salePercent: toNumber(pctInp.value),
              purchasePrice: toNumber(buyInp.value),
              weight: toNumber(weightInp.value),
              minStock: toNumber(minInp.value),
              reorderPoint: toNumber(rpInp.value),
              attrs: collectAttrs(),
            };
            // کنترل تکراری نبودن بارکد/SKU
            const bc = merged.barcode.toLowerCase();
            if (bc && state.variants.some(x => x.id !== merged.id && String(x.barcode || '').toLowerCase() === bc)) { notify.error('این بارکد برای تنوع دیگری ثبت شده است'); return; }
            const sk = merged.sku.toLowerCase();
            if (sk && state.variants.some(x => x.id !== merged.id && String(x.sku || '').toLowerCase() === sk)) { notify.error('این SKU برای تنوع دیگری ثبت شده است'); return; }

            if (isNew) {
              merged.id = uid('var_');
              merged.sort = state.variants.length;
              state.variants.push(normalizeVariant(merged, getBase(), state.variants.length));
              if (!state.defaultVariantId) state.defaultVariantId = merged.id;
            } else {
              const i = state.variants.findIndex(x => x.id === existing.id);
              if (i >= 0) state.variants[i] = normalizeVariant(merged, getBase(), i);
            }
            m.close(); drawTabs(); drawBody();
            notify.success(isNew ? 'تنوع افزوده شد' : 'تنوع ذخیره شد');
          },
        }),
      ],
    });

    function collectAttrs() {
      const out = {};
      fields.querySelectorAll('.ve-attr-grid .ve-field').forEach((w, i) => {
        const a = state.attributes[i];
        if (!a) return;
        const inp = w.querySelector('input,select');
        if (inp && inp.value !== '') out[a.key] = inp.value;
      });
      return out;
    }
  }

  /* ================= تب: ویژگی‌ها ================= */
  function drawAttributes() {
    const box = h('div.ve-pane');
    box.appendChild(h('div.ve-note', {
      html: `${icon('info', 15)}<span>ویژگی‌ها ستون‌های تنوع‌سازی‌اند (مثل رنگ، سایز، بسته‌بندی). برای هر ویژگی گزینه‌ها را وارد کنید تا بتوان تنوع‌ها را خودکار ساخت.</span>`,
    }));

    // الگوهای آماده
    const presetBar = h('div.ve-presets');
    presetBar.appendChild(h('span.ve-lbl', { text: 'افزودن سریع:' }));
    Object.values(ATTRIBUTE_PRESETS).forEach(p => {
      const used = state.attributes.some(a => a.key === p.key);
      presetBar.appendChild(h('button.ve-chip' + (used ? '.used' : ''), {
        type: 'button', disabled: readonly || used,
        onclick: () => { state.attributes.push(normalizeAttributes([{ key: p.key }])[0]); drawTabs(); drawBody(); },
        html: `${icon(p.icon || 'tag', 13)}<span>${p.label}</span>`,
      }));
    });
    box.appendChild(presetBar);

    const list = h('div.ve-attr-list');
    if (!state.attributes.length) {
      list.appendChild(h('div.ve-empty', { html: `${icon('list', 20)}<p>ویژگی‌ای تعریف نشده است.</p><small>از چیپ‌های بالا یک الگوی آماده اضافه کنید یا دستی بسازید.</small>` }));
    }
    state.attributes.forEach((a, i) => {
      const row = h('div.ve-attr-row');
      const keyInp = h('input.inp', { type: 'text', value: a.key, dir: 'ltr', placeholder: 'کلید (لاتین)' });
      const lblInp = h('input.inp', { type: 'text', value: a.label, placeholder: 'برچسب نمایشی' });
      const typeSel = h('select.inp');
      [['select', 'انتخابی'], ['text', 'متنی'], ['number', 'عددی']].forEach(([id, lb]) => typeSel.appendChild(h('option', { value: id, text: lb, selected: a.type === id })));
      const optInp = h('textarea.inp', { rows: '2', placeholder: 'گزینه‌ها — هر خط یکی (مثلاً: قرمز)' });
      optInp.value = (a.options || []).join('\n');
      const reqWrap = h('label.ve-check', { html: `<input type="checkbox" ${a.required ? 'checked' : ''}/><span>الزامی</span>` });

      const commit = debounce(() => {
        a.key = keyInp.value.trim() || a.key;
        a.label = lblInp.value.trim() || a.label;
        a.type = typeSel.value;
        a.options = optInp.value.split('\n').map(s => s.trim()).filter(Boolean);
        a.required = reqWrap.querySelector('input').checked;
        drawTabs();
      }, 350);
      [keyInp, lblInp, typeSel, optInp].forEach(el => el.addEventListener('input', commit));
      reqWrap.querySelector('input').addEventListener('change', commit);

      const usedCount = state.variants.filter(v => String((v.attrs || {})[a.key] ?? '').trim()).length;
      row.append(
        h('div.ve-attr-head', { html: `<b>${icon('list', 13)} ${E(a.label || a.key)}</b>${usedCount ? `<small>در ${L(usedCount)} تنوع استفاده شده</small>` : ''}` }),
        h('div.ve-attr-body', {}, [
          h('label.ve-field', {}, [h('span', { text: 'کلید' }), keyInp]),
          h('label.ve-field', {}, [h('span', { text: 'برچسب' }), lblInp]),
          h('label.ve-field', {}, [h('span', { text: 'نوع' }), typeSel]),
          h('label.ve-field.grow', {}, [h('span', { text: 'گزینه‌ها (هر خط یکی)' }), optInp]),
          reqWrap,
        ]),
      );
      if (!readonly) {
        row.appendChild(h('div.ve-attr-foot', {}, [
          btn('حذف ویژگی', {
            icon: 'trash', variant: 'ghost', size: 'sm',
            onClick: async () => {
              const msg = usedCount ? `این ویژگی در ${L(usedCount)} تنوع استفاده شده است. با حذف، مقدار آن از تنوع‌ها پاک نمی‌شود ولی ستون آن در جدول نمایش داده نمی‌شود. ادامه می‌دهید؟` : 'این ویژگی حذف شود؟';
              if (!await confirmDialog({ title: 'حذف ویژگی', message: msg, danger: true })) return;
              state.attributes.splice(i, 1); drawTabs(); drawBody();
            },
          }),
        ]));
      }
      list.appendChild(row);
    });
    box.appendChild(list);
    if (!readonly) {
      box.appendChild(h('div.ve-bar', {}, [
        btn('افزودن ویژگی دلخواه', { icon: 'plus', variant: 'soft', size: 'sm', onClick: () => { state.attributes.push(normalizeAttributes([{ key: 'attr_' + (state.attributes.length + 1), label: '', type: 'text', options: [] }])[0]); drawTabs(); drawBody(); } }),
      ]));
    }
    bodyEl.appendChild(box);
  }

  /* ================= تب: گالری ================= */
  function drawGallery() {
    const box = h('div.ve-pane');
    box.appendChild(h('div.ve-note', { html: `${icon('info', 15)}<span>تصاویر به‌صورت فشرده در حافظه همان دستگاه ذخیره می‌شوند (بدون نیاز به اینترنت). تصویر نخست، تصویر اصلی کالا است.</span>` }));
    const grid = h('div.ve-gallery');
    state.images.forEach((im, i) => {
      const cell = h('div.ve-gal-cell' + (i === 0 ? '.primary' : ''));
      cell.appendChild(h('img', { src: im.dataUrl, alt: im.alt || '' }));
      cell.appendChild(h('div.ve-gal-cap', { html: i === 0 ? `<span class="bdg primary">تصویر اصلی</span>` : `<span class="mut">${E(im.alt || '')}</span>` }));
      if (!readonly) {
        cell.appendChild(h('div.ve-gal-act', {}, [
          i !== 0 ? iconBtn('star', 'انتخاب به‌عنوان تصویر اصلی', () => { const [x] = state.images.splice(i, 1); state.images.unshift(x); drawBody(); }) : null,
          iconBtn('trash', 'حذف تصویر', () => { state.images.splice(i, 1); drawTabs(); drawBody(); }, 'danger'),
        ].filter(Boolean)));
      }
      grid.appendChild(cell);
    });
    if (!readonly) {
      grid.appendChild(h('button.ve-gal-add', {
        type: 'button',
        html: `${icon('upload', 20)}<span>افزودن تصویر</span><small>JPG/PNG — چندتایی</small>`,
        onclick: async () => {
          const added = await pickGalleryImages();
          if (added.length) { state.images.push(...added); drawTabs(); drawBody(); notify.success(`${L(added.length)} تصویر افزوده شد`); }
        },
      }));
    }
    if (!state.images.length && readonly) grid.appendChild(h('div.ve-empty', { html: `${icon('image', 20)}<p>تصویری ثبت نشده است.</p>` }));
    box.appendChild(grid);
    bodyEl.appendChild(box);
  }

  /* ================= تب: سطوح قیمت ================= */
  function drawPriceLevels() {
    const box = h('div.ve-pane');
    box.appendChild(h('div.ve-note', { html: `${icon('info', 15)}<span>سطوح قیمت برای مشتری‌های مختلف یا فروش پلکانی است (مثلاً عمده‌فروشی ۱۲٪ ارزان‌تر). مقدار منفی = تخفیف.</span>` }));
    const table = h('table.ve-table');
    table.innerHTML = `<thead><tr><th>عنوان سطح</th><th>نوع</th><th class="c-num">مقدار</th><th class="c-num">حداقل تعداد</th><th class="c-num">نمونه (کالا)</th><th class="c-ctr">فعال</th><th class="c-act">عملیات</th></tr></thead>`;
    const tbody = h('tbody');
    const base = getBase();
    state.priceLevels.forEach((lv, i) => {
      const sample = lv.mode === 'absolute' ? lv.value : toNumber(base.salePrice) * (1 + lv.value / 100);
      const tr = h('tr');
      tr.innerHTML = `<td><b>${E(lv.label)}</b></td>
        <td>${lv.mode === 'absolute' ? 'مبلغ ثابت' : 'درصد'}</td>
        <td class="num">${lv.mode === 'absolute' ? money(lv.value, { noSymbol: true }) : L(lv.value) + '٪'}</td>
        <td class="num">${toNumber(lv.minQty) ? L(lv.minQty) : '—'}</td>
        <td class="num">${money(Math.round(sample), { noSymbol: true })}</td>
        <td class="c">${lv.active === false ? '<span class="bdg muted">خاموش</span>' : '<span class="bdg success">روشن</span>'}</td>`;
      const act = h('td.act');
      if (!readonly) {
        act.append(
          iconBtn('edit', 'ویرایش', () => openLevelForm(lv, i)),
          iconBtn('trash', 'حذف', () => { state.priceLevels.splice(i, 1); drawTabs(); drawBody(); }, 'danger'),
        );
      }
      tr.appendChild(act);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    box.appendChild(h('div.ve-table-wrap', {}, [table]));
    if (!readonly) {
      box.appendChild(h('div.ve-bar', {}, [
        btn('افزودن سطح قیمت', { icon: 'plus', variant: 'soft', size: 'sm', onClick: () => openLevelForm(null, -1) }),
        btn('الگوی آماده (خرده/عمده/نمایندگی)', { icon: 'star', variant: 'ghost', size: 'sm', onClick: () => {
          state.priceLevels = normalizePriceLevels([
            { label: 'خرده‌فروشی', mode: 'percent', value: 0, minQty: 1 },
            { label: 'عمده‌فروشی', mode: 'percent', value: -12, minQty: 20 },
            { label: 'نمایندگی', mode: 'percent', value: -22, minQty: 100 },
          ]);
          drawTabs(); drawBody(); notify.success('الگوی سطوح قیمت افزوده شد');
        } }),
      ]));
    }
    bodyEl.appendChild(box);
  }

  function openLevelForm(existing, idx) {
    const lv = existing ? { ...existing } : { id: uid('pl_'), label: '', mode: 'percent', value: -10, minQty: 0, active: true };
    const lbl = h('input.inp', { type: 'text', value: lv.label, placeholder: 'مثلاً عمده‌فروشی' });
    const mode = h('select.inp');
    [['percent', 'درصد نسبت به قیمت کالا'], ['absolute', 'مبلغ ثابت']].forEach(([id, t]) => mode.appendChild(h('option', { value: id, text: t, selected: lv.mode === id })));
    const val = h('input.inp', { type: 'text', inputmode: 'decimal', value: String(lv.value) });
    const minQ = h('input.inp', { type: 'text', inputmode: 'decimal', value: String(lv.minQty || '') });
    const m = modal({
      title: existing ? 'ویرایش سطح قیمت' : 'سطح قیمت جدید', size: 'sm',
      content: h('div.ve-form', {}, [
        h('label.ve-field', {}, [h('span', { text: 'عنوان *' }), lbl]),
        h('label.ve-field', {}, [h('span', { text: 'نوع' }), mode]),
        h('label.ve-field', {}, [h('span', { text: 'مقدار (٪ یا مبلغ)' }), val, h('small.hint', { text: 'عدد منفی = تخفیف، مثبت = افزایش قیمت' })]),
        h('label.ve-field', {}, [h('span', { text: 'حداقل تعداد' }), minQ, h('small.hint', { text: 'برای فروش پلکانی؛ صفر = بدون شرط' })]),
      ]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ذخیره', { icon: 'save', variant: 'primary', onClick: () => {
          if (!lbl.value.trim()) { notify.error('عنوان سطح را وارد کنید'); return; }
          const rec = normalizePriceLevels([{ ...lv, label: lbl.value.trim(), mode: mode.value, value: toNumber(val.value), minQty: toNumber(minQ.value) }])[0];
          if (!rec) { notify.error('سطح قیمت معتبر نیست'); return; }
          if (existing && idx >= 0) state.priceLevels[idx] = rec; else state.priceLevels.push(rec);
          m.close(); drawTabs(); drawBody();
        } }),
      ],
    });
  }

  /* ================= انتخاب تصویر ================= */
  function fileInput(multiple = true) {
    const inp = h('input', { type: 'file', accept: 'image/*' });
    if (multiple) inp.multiple = true;
    inp.style.display = 'none';
    document.body.appendChild(inp);
    return inp;
  }

  async function readImages(files, maxSize) {
    const { compressImage } = await import('../utils/files.js');
    const out = [];
    for (const f of files) {
      if (!/^image\//.test(f.type || '')) continue;
      try {
        const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
        const small = await compressImage(dataUrl, maxSize, 0.82);
        out.push(small);
      } catch (e) { console.warn('خواندن تصویر ناموفق:', e); }
    }
    return out;
  }

  async function pickGalleryImages() {
    const inp = fileInput(true);
    return new Promise(resolve => {
      inp.addEventListener('change', async () => {
        const files = Array.from(inp.files || []);
        inp.remove();
        if (!files.length) return resolve([]);
        const list = await readImages(files, 640);
        resolve(normalizeGallery(list.map(d => ({ dataUrl: d }))));
      });
      inp.click();
    });
  }

  async function pickVariantImages(v, redraw) {
    const inp = fileInput(true);
    inp.addEventListener('change', async () => {
      const files = Array.from(inp.files || []);
      inp.remove();
      if (!files.length) return;
      const list = await readImages(files, 420);
      v.images = [...(v.images || []), ...list].slice(0, 6);
      redraw();
    });
    inp.click();
  }

  /* ================= سوییچ فعال‌سازی ================= */
  const enableWrap = h('label.ve-enable');
  const enableChk = h('input', { type: 'checkbox' });
  enableChk.checked = state.enabled;
  enableChk.disabled = readonly;
  enableChk.addEventListener('change', async () => {
    if (enableChk.checked) {
      state.enabled = true;
      if (!state.attributes.length) {
        // یک ویژگی آماده پیشنهاد بده
        state.attributes = normalizeAttributes([{ key: 'color' }]);
        notify.info('ویژگی «رنگ» به‌عنوان نمونه افزوده شد — می‌توانید تغییرش دهید.');
      }
      drawTabs(); drawBody();
    } else {
      const n = state.variants.length;
      if (n && !await confirmDialog({ title: 'غیرفعال‌کردن تنوع', message: `این کالا ${L(n)} تنوع دارد.`, danger: true, details: 'با غیرفعال‌کردن، تعریف تنوع‌ها پاک می‌شود و موجودی همه تنوع‌ها در سطح کالا تجمیع می‌گردد. گردش‌های انبار ثبت‌شده حذف نمی‌شوند.' })) {
        enableChk.checked = true; return;
      }
      state.enabled = false;
      state.variants = [];
      state.defaultVariantId = '';
      drawTabs(); drawBody();
    }
  });
  enableWrap.append(enableChk, h('span', { html: `<b>کالای متغیر</b> <small>دارای سایز، رنگ، بسته‌بندی، وزن یا قیمت‌های متفاوت</small>` }));

  root.append(enableWrap, tabsEl, bodyEl);
  drawTabs(); drawBody();

  return {
    root,
    /** مقدار نهایی برای ادغام در رکورد کالا */
    getValue() {
      if (!state.enabled) return { trackVariants: false, attributes: [], variants: [], defaultVariantId: '', images: state.images, priceLevels: state.priceLevels };
      const variants = state.variants.map((v, i) => normalizeVariant({ ...v, sort: i }, getBase(), i));
      return {
        trackVariants: true,
        attributes: normalizeAttributes(state.attributes),
        variants,
        defaultVariantId: state.defaultVariantId && variants.some(v => v.id === state.defaultVariantId) ? state.defaultVariantId : (variants[0] ? variants[0].id : ''),
        images: state.images,
        priceLevels: state.priceLevels,
      };
    },
    validate() {
      if (!state.enabled) return [];
      return validateVariants({ attributes: state.attributes, variants: state.variants, trackVariants: true })
        .filter(i => i.level === 'error').map(i => i.msg);
    },
    get enabled() { return state.enabled; },
    get state() { return state; },
  };
}

/** نمایش خلاصه تنوع‌ها در فهرست کالاها (خلاصه از پیش‌محاسبه‌شده هم پذیرفته می‌شود) */
export function variantsCell(product) {
  const s = (product && product.variantInfo) || variantSummary(product || {});
  if (!s.total) return '<span class="mut">—</span>';
  return `<span class="ve-mini" title="${L(s.total)} تنوع (${L(s.active)} فعال)">
    ${icon('grid', 13)}<b>${L(s.total)}</b>
    ${s.minPrice !== s.maxPrice ? `<small class="num">${money(s.minPrice, { noSymbol: true })}–${money(s.maxPrice, { noSymbol: true })}</small>` : ''}
  </span>`;
}
