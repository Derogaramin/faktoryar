/**
 * فاکتوریار — بهایابی و محاسبه اسناد مالی
 * قواعد:
 *  - تخفیف ردیف سپس تخفیف کل (تسهیم به نسبت سهم ردیف)
 *  - مالیات بر ارزش افزوده روی مبلغ پس از تخفیف
 *  - گردکردن به نزدیک‌ترین واحد و تسویه اختلاف روی بزرگ‌ترین ردیف
 */
import { toNumber, round, roundTo, sum, allocate, safeDiv } from '../utils/numbers.js';
import { settings } from '../data/db.js';
import { findVariant, variantSuffix, variantPrice } from './variants.js';

/**
 * نرمال‌سازی ردیف ورودی فرم (تنوع‌آگاه)
 * اگر variantId داده شود و قیمت/واحد/بها مشخص نباشد، از تنوع مربوطه گرفته می‌شود.
 */
export function normalizeItem(raw, product = null) {
  const variantId = String(raw.variantId || '');
  const variant = variantId && product ? findVariant(product, variantId) : null;
  const suffix = variant ? variantSuffix(variant) : '';
  const baseName = raw.name || (product && product.name) || '';
  const it = {
    productId: raw.productId || (product && product.id) || '',
    variantId,
    variantName: raw.variantName || (variant ? variantSuffix(variant) || variant.name : ''),
    code: raw.code || (variant && variant.sku) || (product && product.code) || '',
    barcode: raw.barcode || (variant && variant.barcode) || (product && product.barcode) || '',
    name: baseName,
    displayName: raw.displayName || (suffix ? `${baseName} — ${suffix}` : baseName),
    unit: raw.unit || (variant && variant.unit) || (product && product.unit) || '',
    qty: toNumber(raw.qty, 0),
    price: toNumber(raw.price, 0),
    discountPercent: toNumber(raw.discountPercent, 0),
    discountAmount: toNumber(raw.discountAmount, 0),
    taxRate: raw.taxRate === undefined || raw.taxRate === null || raw.taxRate === ''
      ? (product ? toNumber(product.taxRate, settings().tax.vatRate) : toNumber(settings().tax.vatRate))
      : toNumber(raw.taxRate, 0),
    note: raw.note || '',
    cost: toNumber(raw.cost, product ? variantPrice(product, variant, 'purchase') : 0),
    weight: toNumber(raw.weight, variant ? toNumber(variant.weight, 0) : toNumber(product && product.weight, 0)),
    rowId: raw.rowId || '',
  };
  // اگر قیمت داده نشده، از قیمت مؤثر تنوع/کالا استفاده کن
  if (!toNumber(raw.price) && product) it.price = toNumber(variantPrice(product, variant, 'sale'));
  return it;
}

/**
 * محاسبه کامل یک سند (بدون تغییر در داده)
 * @param {Array} items ردیف‌ها
 * @param {Object} opts {discountPercent, discountAmount, extraCost, extraCostLabel, paid, vatEnabled, roundTo}
 */
export function computeDoc(items, opts = {}) {
  const st = settings();
  const rt = opts.roundTo !== undefined ? toNumber(opts.roundTo) : toNumber(st.locale.roundTo, 1);
  const vatEnabled = opts.vatEnabled !== undefined ? !!opts.vatEnabled : !!st.tax.vatEnabled;
  const lines = (items || []).filter(i => toNumber(i.qty) !== 0 || toNumber(i.price) !== 0);

  const rows = lines.map((raw, idx) => {
    const it = normalizeItem(raw);
    const gross = roundTo(it.qty * it.price, rt);
    const discountPercent = it.discountPercent;
    const discPct = roundTo(gross * discountPercent / 100, rt);
    const discAmt = roundTo(it.discountAmount, rt);
    const net = gross - discPct - discAmt;
    return {
      ...it, idx, gross,
      discountPercent,
      discountByPercent: discPct,
      discountByAmount: discAmt,
      discountLine: discPct + discAmt,
      discountDocShare: 0,
      discountTotal: discPct + discAmt,
      netBeforeDocDiscount: net,
      net,
      vat: 0,
      total: 0,
    };
  });

  const sumGross = round(rows.reduce((a, r) => a + r.gross, 0));
  const sumLineDiscount = round(rows.reduce((a, r) => a + r.discountLine, 0));
  const baseAfterLine = round(sumGross - sumLineDiscount);

  // تخفیف کلی سند
  // نکته (رفع نقد ۰۱-۵-۷): شرط قبلی (vatEnabled || true) همیشه درست بود و
  // vatEnabled نادیده گرفته می‌شد. تخفیف کل سند فارغ از فعال بودن VAT اعمال
  // می‌شود، چون تخفیف جزء مبلغ قراردادی است نه محاسبه‌ی مالیاتی. شرط به‌صورت
  // صریح و بدون عبارت زائد بازنویسی شد.
  const docDiscountPercent = toNumber(opts.discountPercent, 0);
  const docDiscountAmount = roundTo(toNumber(opts.discountAmount, 0), rt);
  const docDiscount = Math.min(
    roundTo(baseAfterLine * docDiscountPercent / 100, rt) + docDiscountAmount,
    baseAfterLine
  );

  // تسهیم تخفیف کل روی ردیف‌ها
  if (docDiscount > 0 && rows.length) {
    const weights = rows.map(r => Math.max(0, r.net));
    const parts = allocate(docDiscount, weights);
    rows.forEach((r, i) => {
      r.discountDocShare = parts[i];
      r.discountTotal = round(r.discountLine + parts[i]);
      r.net = round(r.netBeforeDocDiscount - parts[i]);
    });
  } else {
    rows.forEach(r => { r.discountDocShare = 0; r.discountTotal = r.discountLine; });
  }

  // مالیات بر ارزش افزوده روی مبلغ خالص
  rows.forEach(r => {
    r.vat = vatEnabled ? roundTo(r.net * r.taxRate / 100, rt) : 0;
    r.total = round(r.net + r.vat);
  });

  const totalNet = round(sum(rows, r => r.net));
  const totalVat = round(sum(rows, r => r.vat));
  const extraCost = roundTo(toNumber(opts.extraCost, 0), rt);
  const totalDiscount = round(sumLineDiscount + docDiscount);
  const total = round(totalNet + totalVat + extraCost);
  const paid = roundTo(toNumber(opts.paid, 0), rt);
  const balance = round(total - paid);

  return {
    rows,
    sumGross,
    sumLineDiscount,
    docDiscountPercent,
    docDiscountAmount,
    docDiscount: round(docDiscount),
    totalDiscount,
    totalNet,
    totalVat,
    extraCost,
    extraCostLabel: opts.extraCostLabel || 'هزینه جانبی',
    total,
    paid,
    balance,
    vatEnabled,
    itemCount: rows.length,
    totalQty: round(sum(rows, r => r.qty), 4),
    avgDiscountPercent: safeDiv(totalDiscount, sumGross) * 100,
    effectiveVatRate: safeDiv(totalVat, totalNet) * 100,
  };
}

/** محاسبه سود ردیف‌ها با بهای تمام‌شده داده‌شده */
export function computeProfit(rows, costResolver, sign = 1) {
  let costTotal = 0, netTotal = 0;
  for (const r of rows) {
    const unitCost = costResolver ? toNumber(costResolver(r)) : toNumber(r.cost);
    const c = round(unitCost * toNumber(r.qty) * sign);
    costTotal += c;
    netTotal += toNumber(r.net);
  }
  costTotal = round(costTotal);
  netTotal = round(netTotal);
  return {
    revenue: netTotal,
    cogs: costTotal,
    grossProfit: round(netTotal - costTotal),
    grossMargin: safeDiv(netTotal - costTotal, netTotal) * 100,
  };
}

/** بهای میانگین موزون از فهرست ورودی‌ها */
export function movingAverageCost(currentQty, currentCost, inQty, inCost) {
  const q0 = toNumber(currentQty), c0 = toNumber(currentCost);
  const q1 = toNumber(inQty), c1 = toNumber(inCost);
  const q = q0 + q1;
  if (q <= 0) return q1 > 0 ? c1 : c0;
  return (q0 * c0 + q1 * c1) / q;
}

/** نرخ تخفیف مؤثر سند */
export function discountRate(calc) { return safeDiv(calc.totalDiscount, calc.sumGross) * 100; }
