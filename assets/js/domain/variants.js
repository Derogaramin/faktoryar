/**
 * فاکتوریار — دامنه «کالای متغیر» (تنوع‌ها / Variants)
 * ------------------------------------------------------------------
 * یک کالا می‌تواند چند «تنوع» داشته باشد: سایز، رنگ، بسته‌بندی، وزن، …
 * هر تنوع می‌تواند قیمت فروش/خرید، بارکد، SKU، وزن، واحد و تصویر جدا داشته باشد.
 *
 * اصول طراحی:
 *  1) سازگاری کامل با گذشته — کالای بدون تنوع دقیقاً مثل قبل رفتار می‌کند.
 *  2) این ماژول «خالص» است: هیچ دسترسی به DOM یا localStorage ندارد (قابل آزمون در Node).
 *  3) قیمت تنوع می‌تواند مطلق، اختلاف ریالی یا درصدی نسبت به کالای والد باشد.
 */
import { uid, compact } from '../utils/helpers.js';
import { toNumber, round } from '../utils/numbers.js';

/* ================= الگوهای آماده ویژگی‌ها ================= */

/** انواع ویژگی از پیش تعریف‌شده (برای ساخت سریع تنوع) */
export const ATTRIBUTE_PRESETS = {
  color: {
    key: 'color', label: 'رنگ', type: 'select', icon: 'palette',
    options: ['قرمز', 'آبی', 'سبز', 'زرد', 'مشکی', 'سفید', 'خاکستری', 'نارنجی', 'بنفش', 'قهوه‌ای', 'صورتی', 'سرمه‌ای', 'کرم', 'طلایی', 'نقره‌ای'],
  },
  size: {
    key: 'size', label: 'سایز', type: 'select', icon: 'ruler',
    options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'Free'],
  },
  packaging: {
    key: 'packaging', label: 'بسته‌بندی', type: 'select', icon: 'box',
    options: ['تکی', 'بسته ۲ عددی', 'بسته ۳ عددی', 'بسته ۶ عددی', 'بسته ۱۲ عددی', 'کارتن', 'جعبه', 'پالت', 'فله'],
  },
  weight: {
    key: 'weight', label: 'وزن', type: 'select', icon: 'scale',
    options: ['۱۰۰ گرم', '۲۵۰ گرم', '۵۰۰ گرم', '۹۰۰ گرم', '۱ کیلوگرم', '۲ کیلوگرم', '۵ کیلوگرم', '۱۰ کیلوگرم'],
  },
  volume: {
    key: 'volume', label: 'حجم/ظرفیت', type: 'select', icon: 'drop',
    options: ['۱۰۰ میلی‌لیتر', '۲۵۰ میلی‌لیتر', '۵۰۰ میلی‌لیتر', '۱ لیتر', '۲ لیتر', '۴ لیتر', '۲۰ لیتر'],
  },
  length: {
    key: 'length', label: 'طول/اندازه', type: 'select', icon: 'ruler',
    options: ['۱ متری', '۲ متری', '۳ متری', '۵ متری', '۱۰ متری', '۱۲ متری'],
  },
  quality: {
    key: 'quality', label: 'درجه کیفیت', type: 'select', icon: 'star',
    options: ['درجه ۱', 'درجه ۲', 'درجه ۳', 'ممتاز', 'صادراتی'],
  },
  flavor: {
    key: 'flavor', label: 'طعم/رایحه', type: 'select', icon: 'tag',
    options: ['ساده', 'وانیلی', 'شکلاتی', 'پرتقالی', 'لیمویی', 'نعنایی', 'توت‌فرنگی'],
  },
  model: { key: 'model', label: 'مدل', type: 'text', icon: 'grid', options: [] },
  voltage: { key: 'voltage', label: 'ولتاژ/توان', type: 'text', icon: 'bolt', options: [] },
};

/** کلیدهای عددی تنوع که در محاسبات انبار/حمل اثر دارند */
export const VARIANT_NUMERIC_FIELDS = ['weight', 'volume', 'salePrice', 'purchasePrice', 'minStock'];

/* ================= نرمال‌سازی ================= */

/**
 * نرمال‌سازی یک ویژگی
 * @param {Object} a {key,label,type,options[],required}
 */
export function normalizeAttribute(a = {}, i = 0) {
  const key = String(a.key || a.id || `attr_${i + 1}`).trim();
  const preset = ATTRIBUTE_PRESETS[key];
  return compact({
    key,
    label: String(a.label || (preset && preset.label) || key).trim(),
    type: ['select', 'text', 'number'].includes(a.type) ? a.type : (preset ? preset.type : 'text'),
    options: (Array.isArray(a.options) ? a.options : (preset ? preset.options : []))
      .map(o => (typeof o === 'string' ? o : String((o && (o.label || o.value)) || '')))
      .map(s => s.trim()).filter(Boolean),
    required: !!a.required,
    icon: a.icon || (preset && preset.icon) || 'tag',
    unit: a.unit || '',
  });
}

/** نرمال‌سازی فهرست ویژگی‌های کالا (کلید تکراری حذف می‌شود) */
export function normalizeAttributes(list) {
  const seen = new Set();
  const out = [];
  for (const [i, raw] of (Array.isArray(list) ? list : []).entries()) {
    // سطر خالی فرم (بدون کلید، بدون برچسب و بدون گزینه) یک ویژگی واقعی نیست
    if (raw && typeof raw === 'object' && !raw.key && !raw.id && !raw.label && !(Array.isArray(raw.options) && raw.options.length)) continue;
    const a = normalizeAttribute(raw, i);
    if (!a.key || seen.has(a.key)) continue;
    seen.add(a.key);
    out.push(a);
  }
  return out;
}

/**
 * نرمال‌سازی یک تنوع
 * @param {Object} v تنوع خام
 * @param {Object} product کالای والد (برای ارث‌بری قیمت/واحد)
 * @param {number} i شماره ترتیبی
 */
export function normalizeVariant(v = {}, product = null, i = 0) {
  const attrs = {};
  const rawAttrs = v.attrs && typeof v.attrs === 'object' ? v.attrs : {};
  for (const [k, val] of Object.entries(rawAttrs)) {
    if (val === null || val === undefined || val === '') continue;
    attrs[String(k)] = typeof val === 'object' ? String(val.label || val.value || '') : val;
  }
  const name = String(v.name || '').trim() || variantNameFromAttrs(attrs, product);
  return compact({
    id: String(v.id || uid('var_')),
    name,
    sku: String(v.sku || '').trim(),
    barcode: String(v.barcode || '').trim(),
    attrs,
    // قیمت: مطلق یا نسبی (delta/percent) — هر سه اختیاری‌اند
    priceMode: ['absolute', 'delta', 'percent'].includes(v.priceMode) ? v.priceMode : 'absolute',
    salePrice: toNumber(v.salePrice, 0),
    purchasePrice: toNumber(v.purchasePrice, 0),
    saleDelta: toNumber(v.saleDelta, 0),
    salePercent: toNumber(v.salePercent, 0),
    weight: toNumber(v.weight, 0),
    unit: String(v.unit || (product && product.unit) || '').trim(),
    minStock: toNumber(v.minStock, 0),
    reorderPoint: toNumber(v.reorderPoint, 0),
    images: Array.isArray(v.images) ? v.images.map(x => (typeof x === 'string' ? x : String((x && (x.dataUrl || x.url)) || ''))).filter(Boolean) : [],
    colorHex: String(v.colorHex || '').trim(),
    taxRate: v.taxRate === undefined || v.taxRate === '' ? null : toNumber(v.taxRate),
    discountable: v.discountable === undefined ? null : !!v.discountable,
    active: v.active === undefined ? true : !!v.active,
    sort: toNumber(v.sort, i),
    note: String(v.note || '').trim(),
  });
}

/** نرمال‌سازی کامل بخش تنوع یک کالا */
export function normalizeProductVariants(product = {}) {
  const attributes = normalizeAttributes(product.attributes);
  const variants = (Array.isArray(product.variants) ? product.variants : [])
    .map((v, i) => normalizeVariant(v, product, i))
    .sort((a, b) => toNumber(a.sort) - toNumber(b.sort) || String(a.name).localeCompare(String(b.name), 'fa'));
  const images = normalizeGallery(product.images);
  return {
    hasVariants: variants.length > 0,
    trackVariants: product.trackVariants === undefined ? variants.length > 0 : !!product.trackVariants,
    attributes,
    variants,
    images,
    defaultVariantId: product.defaultVariantId && variants.some(v => v.id === product.defaultVariantId)
      ? product.defaultVariantId
      : (variants[0] ? variants[0].id : ''),
  };
}

/** نرمال‌سازی گالری تصاویر (سطح کالا یا تنوع) */
export function normalizeGallery(list) {
  return (Array.isArray(list) ? list : [])
    .map((im, i) => (typeof im === 'string'
      ? { id: uid('img_'), dataUrl: im, alt: '', sort: i }
      : compact({
          id: String(im.id || uid('img_')),
          dataUrl: String(im.dataUrl || im.url || ''),
          alt: String(im.alt || im.name || ''),
          sort: toNumber(im.sort, i),
          isPrimary: !!im.isPrimary,
        })))
    .filter(x => x.dataUrl)
    .sort((a, b) => toNumber(a.sort) - toNumber(b.sort))
    .map((x, i) => ({ ...x, sort: i }));
}

/* ================= نام‌گذاری و برچسب ================= */

/** ساخت نام تنوع از روی ویژگی‌ها: «قرمز / L» */
export function variantNameFromAttrs(attrs = {}, product = null) {
  const order = product && Array.isArray(product.attributes)
    ? product.attributes.map(a => a.key || a.id).filter(Boolean)
    : [];
  const keys = order.length ? order : Object.keys(attrs || {});
  const parts = keys.map(k => attrs && attrs[k] !== undefined && attrs[k] !== null ? String(attrs[k]) : '')
    .filter(s => s.trim());
  return parts.join(' / ') || 'پیش‌فرض';
}

/** برچسب خوانا برای نمایش: «رنگ: قرمز — سایز: L» */
export function variantLabel(variant, product = null) {
  if (!variant) return '';
  const attrs = variant.attrs || {};
  const list = product && Array.isArray(product.attributes) ? product.attributes : [];
  const parts = [];
  const done = new Set();
  for (const a of list) {
    const k = a.key || a.id;
    if (k && attrs[k] !== undefined && attrs[k] !== '') { parts.push(`${a.label || k}: ${attrs[k]}`); done.add(k); }
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (done.has(k) || v === '' || v === null || v === undefined) continue;
    const preset = ATTRIBUTE_PRESETS[k];
    parts.push(`${(preset && preset.label) || k}: ${v}`);
  }
  return parts.join(' — ') || variant.name || '';
}

/** متن کوتاه برای ردیف فاکتور (پس از نام کالا) */
export function variantSuffix(variant) {
  if (!variant) return '';
  const vals = Object.values(variant.attrs || {}).filter(v => v !== '' && v !== null && v !== undefined).map(String);
  return vals.join(' / ');
}

/* ================= ساخت ماتریس تنوع ================= */

/**
 * ساخت ترکیب دکارتی ویژگی‌ها → فهرست تنوع‌های پیشنهادی
 * تنوع‌های موجود (بر اساس کلید ترکیب) حفظ و به‌روزرسانی می‌شوند.
 * @param {Array} attributes [{key,label,options[]}]
 * @param {Object} opts {existing:[], base:{salePrice,purchasePrice,unit}, keepRemoved:boolean}
 * @returns {{variants:Array, added:number, removed:Array}}
 */
export function generateVariants(attributes, opts = {}) {
  const attrs = normalizeAttributes(attributes).filter(a => (a.options || []).length > 0);
  const existing = Array.isArray(opts.existing) ? opts.existing : [];
  const base = opts.base || {};

  if (!attrs.length) {
    return { variants: existing.map((v, i) => normalizeVariant(v, base, i)), added: 0, removed: [] };
  }

  // ترکیب دکارتی
  let combos = [{}];
  for (const a of attrs) {
    const next = [];
    for (const c of combos) for (const o of a.options) next.push({ ...c, [a.key]: o });
    combos = next;
    if (combos.length > 5000) throw new Error('تعداد ترکیب‌ها بیش از حد زیاد است (بیش از ۵۰۰۰ تنوع)');
  }

  const byCombo = new Map(existing.map(v => [comboKey(v.attrs, attrs), v]));
  const out = [];
  let added = 0;
  combos.forEach((c, i) => {
    const k = comboKey(c, attrs);
    const prev = byCombo.get(k);
    if (prev) {
      out.push(normalizeVariant({ ...prev, attrs: c, sort: i }, base, i));
    } else {
      added++;
      out.push(normalizeVariant({
        attrs: c,
        name: variantNameFromAttrs(c, { attributes: attrs }),
        salePrice: toNumber(base.salePrice, 0),
        purchasePrice: toNumber(base.purchasePrice, 0),
        unit: base.unit || '',
        sort: i,
      }, base, i));
    }
  });

  const kept = new Set(out.map(v => comboKey(v.attrs, attrs)));
  const removed = opts.keepRemoved === false
    ? existing.filter(v => !kept.has(comboKey(v.attrs, attrs)))
    : [];

  return { variants: out, added, removed, attributes: attrs };
}

/** کلید یکتای یک ترکیب ویژگی (برای تطبیق تنوع موجود) */
export function comboKey(attrs = {}, attributes = null) {
  const keys = Array.isArray(attributes) && attributes.length
    ? attributes.map(a => a.key || a.id)
    : Object.keys(attrs || {}).sort();
  return keys.map(k => `${k}=${String((attrs || {})[k] ?? '').trim().toLowerCase()}`).join('|');
}

/* ================= یافتن تنوع ================= */

/** یافتن تنوع با شناسه */
export function findVariant(product, variantId) {
  if (!product || !variantId) return null;
  const list = Array.isArray(product.variants) ? product.variants : [];
  return list.find(v => v.id === variantId) || null;
}

/** نخستین تنوع فعال (یا null) */
export function defaultVariant(product) {
  const list = activeVariants(product);
  if (!list.length) return null;
  return list.find(v => v.id === product.defaultVariantId) || list[0];
}

/** تنوع‌های فعال */
export function activeVariants(product) {
  return (product && Array.isArray(product.variants) ? product.variants : []).filter(v => v.active !== false);
}

/** آیا کالا تنوع دارد؟ */
export function hasVariants(product) {
  return !!(product && Array.isArray(product.variants) && product.variants.length > 0);
}

/**
 * جست‌وجوی بارکد در کالاها و تنوع‌ها
 * @param {Array} products فهرست کالاها
 * @param {string} code بارکد/کد واردشده
 * @returns {{product:Object, variant:Object|null}|null}
 */
export function findByBarcode(products, code) {
  const c = String(code || '').trim();
  if (!c) return null;
  const lc = c.toLowerCase();
  for (const p of (products || [])) {
    if (Array.isArray(p.variants)) {
      const v = p.variants.find(x => String(x.barcode || '').trim() === c || String(x.sku || '').trim().toLowerCase() === lc);
      if (v) return { product: p, variant: v };
    }
    if (String(p.barcode || '').trim() === c || String(p.code || '').trim().toLowerCase() === lc) return { product: p, variant: null };
  }
  return null;
}

/* ================= قیمت‌گذاری ================= */

/**
 * قیمت مؤثر یک تنوع
 * @param {Object} product کالا
 * @param {string|Object} variantOrId تنوع یا شناسه آن
 * @param {'sale'|'purchase'} kind نوع قیمت
 * @returns {number}
 */
export function variantPrice(product, variantOrId, kind = 'sale') {
  const v = typeof variantOrId === 'string' ? findVariant(product, variantOrId) : variantOrId;
  const baseField = kind === 'purchase' ? 'purchasePrice' : 'salePrice';
  const base = toNumber(product && product[baseField], 0);
  if (!v) return base;
  const own = toNumber(v[baseField], 0);
  const mode = v.priceMode || 'absolute';
  if (mode === 'percent') return round(base * (1 + toNumber(v.salePercent, 0) / 100));
  if (mode === 'delta') return round(base + toNumber(v.saleDelta, 0));
  if (own) return own;
  // اگر قیمت مطلق تعیین نشده، اختلاف/درصد را نسبت به والد اعمال کن
  const d = toNumber(v.saleDelta, 0), pc = toNumber(v.salePercent, 0);
  if (d) return round(base + d);
  if (pc) return round(base * (1 + pc / 100));
  return base;
}

/**
 * قیمت مؤثر برای یک ردیف سند (تنوع‌آگاه)
 * @param {Object} product کالا
 * @param {string} variantId شناسه تنوع
 * @param {'sale'|'purchase'} kind
 * @param {Object} opts {priceLevel, party}
 */
export function effectivePrice(product, variantId = '', kind = 'sale', opts = {}) {
  if (!product) return 0;
  let price = variantPrice(product, variantId, kind);
  // سطح قیمتی (خرده‌فروشی/عمده‌فروشی/…)
  const level = String(opts.priceLevel || '').trim();
  if (level) {
    const lv = variantPriceLevel(product, variantId, level, kind);
    if (lv > 0) price = lv;
  }
  return round(price);
}

/**
 * سطوح قیمتی کالا/تنوع
 * ساختار: product.priceLevels = [{id:'wholesale', label:'عمده‌فروشی', mode:'percent', value:-15}]
 */
export function normalizePriceLevels(list) {
  return (Array.isArray(list) ? list : [])
    .map(l => compact({
      id: String(l.id || uid('pl_')),
      label: String(l.label || '').trim(),
      mode: ['percent', 'absolute'].includes(l.mode) ? l.mode : 'percent',
      value: toNumber(l.value, 0),
      minQty: toNumber(l.minQty, 0),
      active: l.active === undefined ? true : !!l.active,
    }))
    .filter(l => l.label);
}

/** قیمت یک سطح قیمتی برای کالا/تنوع */
export function variantPriceLevel(product, variantId, levelId, kind = 'sale') {
  const levels = normalizePriceLevels((product && product.priceLevels) || []);
  const lv = levels.find(l => l.id === levelId || l.label === levelId);
  if (!lv || lv.active === false) return 0;
  const base = variantPrice(product, variantId, kind);
  if (!base) return 0;
  return round(lv.mode === 'absolute' ? lv.value : base * (1 + lv.value / 100));
}

/** انتخاب سطح قیمت بر اساس تعداد (پله‌های تخفیف حجمی) */
export function priceByQty(product, variantId, qty, kind = 'sale') {
  const levels = normalizePriceLevels((product && product.priceLevels) || []).filter(l => l.active !== false && l.minQty > 0);
  let best = null;
  for (const l of levels) if (toNumber(qty) >= l.minQty && (!best || l.minQty > best.minQty)) best = l;
  if (!best) return effectivePrice(product, variantId, kind);
  return variantPriceLevel(product, variantId, best.id, kind) || effectivePrice(product, variantId, kind);
}

/* ================= وزن و بسته‌بندی ================= */

/** وزن مؤثر یک تنوع (کیلوگرم) — برای باسکول/حمل */
export function variantWeight(product, variantId) {
  const v = findVariant(product, variantId);
  if (v && toNumber(v.weight)) return toNumber(v.weight);
  return toNumber(product && product.weight, 0);
}

/** وزن کل یک ردیف = وزن مؤثر × تعداد */
export function lineWeight(product, variantId, qty) {
  return round(variantWeight(product, variantId) * Math.abs(toNumber(qty)), 4);
}

/** مجموع وزن یک سند */
export function docWeight(items = [], productResolver = null) {
  let w = 0;
  for (const it of items) {
    const p = productResolver ? productResolver(it.productId) : null;
    w += lineWeight(p || {}, it.variantId || '', it.qty);
  }
  return round(w, 3);
}

/* ================= اعتبارسنجی ================= */

/**
 * اعتبارسنجی تنوع‌های یک کالا
 * @returns {Array<{level:'error'|'warn', msg:string, variantId?:string}>}
 */
export function validateVariants(product = {}) {
  const issues = [];
  const list = Array.isArray(product.variants) ? product.variants : [];
  if (!list.length) return issues;

  const ids = new Set(), barcodes = new Map(), skus = new Map(), names = new Map();
  const attrs = normalizeAttributes(product.attributes);

  list.forEach((v, i) => {
    const where = `تنوع ${i + 1}${v.name ? ` (${v.name})` : ''}`;
    if (!v.id) issues.push({ level: 'error', msg: `${where}: شناسه ندارد` });
    else if (ids.has(v.id)) issues.push({ level: 'error', msg: `${where}: شناسه تکراری است` });
    else ids.add(v.id);

    const bc = String(v.barcode || '').trim();
    if (bc) {
      if (barcodes.has(bc)) issues.push({ level: 'error', msg: `${where}: بارکد «${bc}» با «${barcodes.get(bc)}» تکراری است` });
      else barcodes.set(bc, v.name || where);
    }
    const sku = String(v.sku || '').trim().toLowerCase();
    if (sku) {
      if (skus.has(sku)) issues.push({ level: 'error', msg: `${where}: کد تنوع (SKU) تکراری است` });
      else skus.set(sku, v.name || where);
    }
    const nm = String(v.name || '').trim();
    if (nm) {
      if (names.has(nm)) issues.push({ level: 'warn', msg: `${where}: نام تکراری است (ممکن است جست‌وجو گمراه‌کننده شود)` });
      else names.set(nm, where);
    }
    if (toNumber(v.salePrice) < 0) issues.push({ level: 'error', msg: `${where}: قیمت فروش منفی است` });
    if (toNumber(v.purchasePrice) < 0) issues.push({ level: 'error', msg: `${where}: قیمت خرید منفی است` });
    if (toNumber(v.salePrice) && toNumber(v.purchasePrice) && toNumber(v.salePrice) < toNumber(v.purchasePrice)) {
      issues.push({ level: 'warn', msg: `${where}: قیمت فروش کمتر از قیمت خرید است` });
    }
    if (toNumber(v.weight) < 0) issues.push({ level: 'error', msg: `${where}: وزن منفی است` });
    if (attrs.length) {
      const missing = attrs.filter(a => a.required && !String((v.attrs || {})[a.key] || '').trim());
      if (missing.length) issues.push({ level: 'error', msg: `${where}: ویژگی «${missing.map(m => m.label).join('، ')}» پر نشده است` });
    }
  });

  if (product.trackVariants && !attrs.length && list.length > 1) {
    issues.push({ level: 'warn', msg: 'هیچ ویژگی‌ای تعریف نشده؛ نام تنوع‌ها دستی وارد شده است.' });
  }
  return issues;
}

/* ================= SKU خودکار ================= */

/** ساخت SKU خودکار از کد کالا + مقادیر ویژگی‌ها */
export function autoSku(product = {}, variant = {}, attributes = null) {
  const attrs = normalizeAttributes(attributes || product.attributes || []);
  const base = String(product.code || product.id || 'P').replace(/\s+/g, '-');
  const parts = attrs.map(a => {
    const val = String((variant.attrs || {})[a.key] || '').trim();
    return val ? translit(val) : '';
  }).filter(Boolean);
  const sku = [base, ...parts].join('-').toUpperCase();
  return sku.slice(0, 40);
}

/** تبدیل ساده حروف فارسی/عربی به معادل لاتین برای SKU */
export function translit(s) {
  const map = {
    'ا': 'A', 'آ': 'A', 'أ': 'A', 'إ': 'E', 'ب': 'B', 'پ': 'P', 'ت': 'T', 'ث': 'S', 'ج': 'J',
    'چ': 'CH', 'ح': 'H', 'خ': 'KH', 'د': 'D', 'ذ': 'Z', 'ر': 'R', 'ز': 'Z', 'ژ': 'ZH', 'س': 'S',
    'ش': 'SH', 'ص': 'S', 'ض': 'Z', 'ط': 'T', 'ظ': 'Z', 'ع': 'A', 'غ': 'GH', 'ف': 'F', 'ق': 'GH',
    'ک': 'K', 'ك': 'K', 'گ': 'G', 'ل': 'L', 'م': 'M', 'ن': 'N', 'و': 'V', 'ه': 'H', 'ی': 'Y',
    'ي': 'Y', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7',
    '۸': '8', '۹': '9', ' ': '-', '/': '-', 'ـ': '',
  };
  return String(s || '').split('').map(c => (map[c] !== undefined ? map[c] : c)).join('').replace(/[^A-Za-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

/* ================= ورودی/خروجی CSV ================= */

/** سرستون‌های CSV تنوع‌ها */
export function variantsCsvHeader(product = {}) {
  const attrs = normalizeAttributes(product.attributes || []);
  return ['کد کالا', 'نام کالا', 'شناسه تنوع', 'نام تنوع', 'SKU', 'بارکد',
    ...attrs.map(a => a.label), 'قیمت فروش', 'قیمت خرید', 'وزن', 'واحد', 'حداقل موجودی', 'فعال', 'توضیحات'];
}

/** تبدیل تنوع‌های یک کالا به ردیف CSV */
export function variantsToCsvRows(product = {}) {
  const attrs = normalizeAttributes(product.attributes || []);
  return (Array.isArray(product.variants) ? product.variants : []).map(v => [
    product.code || '', product.name || '', v.id || '', v.name || '', v.sku || '', v.barcode || '',
    ...attrs.map(a => (v.attrs || {})[a.key] ?? ''),
    toNumber(v.salePrice, 0), toNumber(v.purchasePrice, 0), toNumber(v.weight, 0),
    v.unit || product.unit || '', toNumber(v.minStock, 0), v.active === false ? 'خیر' : 'بله', v.note || '',
  ]);
}

/* ================= خلاصه آماری ================= */

/** خلاصه وضعیت تنوع‌های یک کالا (برای نمایش در فهرست) */
export function variantSummary(product = {}) {
  const list = Array.isArray(product.variants) ? product.variants : [];
  const active = list.filter(v => v.active !== false);
  const prices = active.map(v => variantPrice(product, v, 'sale')).filter(x => x > 0);
  return {
    total: list.length,
    active: active.length,
    hasImages: list.some(v => (v.images || []).length > 0) || normalizeGallery(product.images).length > 0,
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    attrCount: normalizeAttributes(product.attributes || []).length,
  };
}

/**
 * گسترش یک کالا به «ردیف‌های قابل انتخاب» برای فرم سند/جست‌وجو.
 * کالای بدون تنوع → یک ردیف؛ کالای دارای تنوع → یک ردیف به ازای هر تنوع فعال.
 * @param {Object} product
 * @param {Object} stockResolver تابع (productId, warehouseId, variantId) → {qty}
 */
export function expandProductForSale(product, stockResolver = null, warehouseId = '') {
  const vs = activeVariants(product);
  if (!vs.length) {
    return [{
      product, variant: null, variantId: '',
      label: product.name || '', sub: product.code || '',
      salePrice: toNumber(product.salePrice, 0), purchasePrice: toNumber(product.purchasePrice, 0),
      barcode: product.barcode || '', unit: product.unit || '',
      qty: stockResolver ? toNumber(stockResolver(product.id, warehouseId, '').qty) : 0,
      key: String(product.id).toLowerCase(),
    }];
  }
  return vs.map(v => ({
    product, variant: v, variantId: v.id,
    label: `${product.name || ''} — ${variantSuffix(v) || v.name || ''}`.trim(),
    sub: v.sku || product.code || '',
    salePrice: variantPrice(product, v, 'sale'),
    purchasePrice: variantPrice(product, v, 'purchase'),
    barcode: v.barcode || '', unit: v.unit || product.unit || '',
    qty: stockResolver ? toNumber(stockResolver(product.id, warehouseId, v.id).qty) : 0,
    key: `${product.name || ''} ${product.code || ''} ${v.name || ''} ${v.sku || ''} ${v.barcode || ''} ${Object.values(v.attrs || {}).join(' ')}`.toLowerCase(),
  }));
}
