/**
 * فاکتوریار — موتور انبار
 * ------------------------------------------------------------------
 * اصل طراحی: «گردش کالا» (movements) تنها منبع حقیقت موجودی و بها است.
 * هر موجودی/بها با جمع جبری گردش‌ها و آخرین مانده محاسبه می‌شود (append-only).
 *
 * تنوع‌آگاهی (نسخه ۱٫۲):
 *   کلید ایندکس = `productId|warehouseId|variantId`
 *   - کالای بدون تنوع → variantId = '' → رفتار دقیقاً مثل قبل (سازگاری با گذشته)
 *   - موجودی «کالا» = جمع موجودی همه تنوع‌های آن
 *   - بهای میانگین در سطح هر تنوع جداگانه و میانگین موزون در سطح کالا نگه داشته می‌شود
 */
import { query, cmd, touch, emit, on, repo, setInventoryInvalidator } from '../data/db.js';
import { uid } from '../utils/helpers.js';
import { toNumber, round } from '../utils/numbers.js';
import { jFormat, jalaliToDate } from '../utils/jalaali.js';
import { movingAverageCost } from './costing.js';
import { MOVEMENT_TYPES } from '../data/defaults.js';
import { assertOpen } from './period.js';
import { variantSummary } from './variants.js';

/* ---------------- ایندکس حافظه‌ای ---------------- */
const INDEX = new Map();          // `productId|warehouseId|variantId` → {qty, cost}
const PROD_INDEX = new Map();     // productId → {qty, cost, value, byWarehouse:Map, byVariant:Map, byWV:Map}
const DOC_MOVES = new Map();      // docId → [movementId]
let built = false;

/** ساخت کلید برگ (leaf) ایندکس */
function leafKey(productId, warehouseId, variantId) {
  return `${productId}|${warehouseId || ''}|${variantId || ''}`;
}

export function invalidate() { built = false; INDEX.clear(); PROD_INDEX.clear(); DOC_MOVES.clear(); }
setInventoryInvalidator(invalidate);
on('*', (e) => { if (!e || e.action === 'replace' || e.action === 'reset') invalidate(); });

/** ظرف خالی aggregates برای یک کالا */
function emptyProdAgg() {
  return { qty: 0, cost: 0, value: 0, byWarehouse: new Map(), byVariant: new Map(), byWV: new Map() };
}

/** بازسازی aggregates یک کالا از روی برگ‌های آن (byWV) */
function rebuildProductAgg(productId) {
  const p = PROD_INDEX.get(productId);
  if (!p) return;
  let tq = 0, tv = 0;
  const byW = new Map(), byV = new Map();
  for (const [wv, s] of p.byWV) {
    const i = wv.indexOf('|');
    const w = wv.slice(0, i), v = wv.slice(i + 1);
    const val = s.qty * s.cost;
    tq += s.qty; tv += val;

    const cw = byW.get(w) || { qty: 0, value: 0 };
    cw.qty += s.qty; cw.value += val; byW.set(w, cw);

    const cv = byV.get(v) || { qty: 0, value: 0 };
    cv.qty += s.qty; cv.value += val; byV.set(v, cv);
  }
  for (const s of byW.values()) s.cost = s.qty ? s.value / s.qty : 0;
  for (const s of byV.values()) s.cost = s.qty ? s.value / s.qty : 0;
  p.byWarehouse = byW;
  p.byVariant = byV;
  p.qty = tq;
  p.value = tv;
  p.cost = tq ? tv / tq : 0;
}

function ensureIndex() {
  if (built) return;
  invalidate();
  const moves = query.all('movements');
  moves.sort((a, b) => String(a.ts || a.createdAt || '').localeCompare(String(b.ts || b.createdAt || '')));
  for (const m of moves) recomputeFrom(m);
  built = true;
}

/** بازسازی مانده از روی خود گردش (بدون اعتماد به فیلدهای مانده ذخیره‌شده) */
function recomputeFrom(m) {
  const productId = m.productId;
  const warehouseId = m.warehouseId || '';
  const variantId = m.variantId || '';
  const key = leafKey(productId, warehouseId, variantId);
  const cur = INDEX.get(key) || { qty: 0, cost: 0 };
  const q = toNumber(m.qty);
  if (q > 0) {
    cur.cost = movingAverageCost(cur.qty, cur.cost, q, toNumber(m.unitCost) || cur.cost);
    cur.qty += q;
  } else if (q < 0) {
    if (cur.qty <= 0 && toNumber(m.unitCost)) cur.cost = toNumber(m.unitCost);
    cur.qty += q;
  }
  INDEX.set(key, cur);

  let p = PROD_INDEX.get(productId);
  if (!p) { p = emptyProdAgg(); PROD_INDEX.set(productId, p); }
  p.byWV.set(`${warehouseId}|${variantId}`, { qty: cur.qty, cost: cur.cost });
  rebuildProductAgg(productId);

  if (m.refId) {
    if (!DOC_MOVES.has(m.refId)) DOC_MOVES.set(m.refId, []);
    DOC_MOVES.get(m.refId).push(m.id);
  }
}

/* ---------------- ثبت گردش ---------------- */

/**
 * ثبت یک گردش انبار با به‌روزرسانی میانگین موزون
 * @param {Object} m {date,type,productId,variantId,warehouseId,qty(جهت‌دار یا بدون جهت+sign),unitCost,refId,refNumber,note}
 */
export function postMovement(m) {
  ensureIndex();
  const type = MOVEMENT_TYPES[m.type] ? m.type : 'receipt';
  const sign = m.qty !== undefined && m.signed ? Math.sign(toNumber(m.qty)) || 1 : (m.sign || MOVEMENT_TYPES[type].sign || 1);
  const qty = Math.abs(toNumber(m.qty));
  if (!m.productId || !qty) return null;

  const warehouseId = m.warehouseId || '';
  const variantId = m.variantId || '';
  const key = leafKey(m.productId, warehouseId, variantId);
  const cur = INDEX.get(key) || { qty: 0, cost: 0 };
  const inCost = toNumber(m.unitCost);
  let newQty, newCost;
  if (sign > 0) {
    newQty = cur.qty + qty;
    newCost = movingAverageCost(cur.qty, cur.cost, qty, inCost || cur.cost);
  } else {
    newQty = cur.qty - qty;
    newCost = cur.qty > 0 ? cur.cost : (inCost || cur.cost);
    if (newQty < 0) newQty = round(newQty, 4);
    if (cur.qty === 0 && inCost) newCost = inCost;
  }

  const rec = {
    id: uid('mv_'),
    date: m.date || jFormat(new Date()),
    ts: new Date().toISOString(),
    type,
    sign,
    qty: round(sign * qty, 4),
    productId: m.productId,
    variantId,
    warehouseId,
    unitCost: round(sign > 0 ? (inCost || newCost) : cur.cost, 4),
    amount: round(qty * (sign > 0 ? (inCost || newCost) : cur.cost)),
    balanceQty: round(newQty, 4),
    balanceCost: round(newCost, 4),
    balanceAmount: round(newQty * newCost),
    refId: m.refId || '',
    refNumber: m.refNumber || '',
    refType: m.refType || type,
    note: m.note || '',
    partyId: m.partyId || '',
    createdAt: new Date().toISOString(),
  };
  cmd.add('movements', rec, { silent: true });
  recomputeFrom(rec);   // ایندکس از روی خود گردش بازسازی می‌شود (منبع حقیقت واحد)
  return rec;
}

/** ثبت گروهی گردش (برای یک سند) */
export function postMovements(list) { return list.map(m => postMovement(m)).filter(Boolean); }

/** برگشت گردش‌های یک سند (ابطال/ویرایش) */
export function unpostByRef(refId, reason = 'cancelled') {
  ensureIndex();
  const moves = query.where('movements', m => m.refId === refId && m.type !== 'cancelled');
  for (const m of moves) {
    postMovement({
      date: m.date,
      type: reason === 'cancelled' ? 'cancelled' : 'adjustment',
      signed: true,
      qty: -toNumber(m.qty),
      productId: m.productId,
      variantId: m.variantId || '',
      warehouseId: m.warehouseId,
      unitCost: toNumber(m.unitCost),
      refId: m.refId,
      refNumber: m.refNumber,
      refType: m.type,
      note: `برگشت سند (${reason}) — ${m.id}`,
    });
  }
  return moves.length;
}

/* ---------------- پرس‌وجوی موجودی ---------------- */

/** موجودی یک برگ خاص (کالا + انبار + تنوع) */
function leafStock(productId, warehouseId, variantId) {
  const s = INDEX.get(leafKey(productId, warehouseId, variantId));
  return s ? { qty: round(s.qty, 4), cost: round(s.cost, 2), value: round(s.qty * s.cost) } : { qty: 0, cost: 0, value: 0 };
}

/** جمع تعداد برگ‌های مطابق یک فیلتر */
function sumLeaves(productId, match) {
  const p = PROD_INDEX.get(productId);
  if (!p) return { qty: 0, cost: 0, value: 0 };
  let q = 0, v = 0;
  for (const [wv, s] of p.byWV) {
    const i = wv.indexOf('|');
    if (!match(wv.slice(0, i), wv.slice(i + 1))) continue;
    q += s.qty; v += s.qty * s.cost;
  }
  return { qty: round(q, 4), cost: q ? round(v / q, 2) : 0, value: round(v) };
}

/**
 * موجودی کالا
 * @param {string} productId
 * @param {string} [warehouseId] خالی = همه انبارها
 * @param {string} [variantId] خالی = جمع همه تنوع‌ها
 * @returns {{qty:number,cost:number,value:number,byWarehouse?:Object,byVariant?:Object}}
 */
export function getStock(productId, warehouseId, variantId) {
  ensureIndex();
  const w = warehouseId || '', v = variantId || '';

  if (w && v) return leafStock(productId, w, v);

  if (w) {
    const agg = sumLeaves(productId, (ww) => ww === w);
    const p = PROD_INDEX.get(productId);
    const byVariant = {};
    if (p) for (const [wv, s] of p.byWV) {
      const i = wv.indexOf('|');
      if (wv.slice(0, i) !== w) continue;
      const vid = wv.slice(i + 1);
      byVariant[vid] = { qty: round(s.qty, 4), cost: round(s.cost, 2), value: round(s.qty * s.cost) };
    }
    return { ...agg, byVariant };
  }

  if (v) return sumLeaves(productId, (_ww, vv) => vv === v);

  const p = PROD_INDEX.get(productId);
  if (!p) return { qty: 0, cost: 0, value: 0, byWarehouse: {}, byVariant: {} };
  const byWarehouse = {}, byVariant = {};
  for (const [wid, s] of p.byWarehouse) byWarehouse[wid] = { qty: round(s.qty, 4), cost: round(s.cost, 2), value: round(s.value) };
  for (const [vid, s] of p.byVariant) byVariant[vid] = { qty: round(s.qty, 4), cost: round(s.cost, 2), value: round(s.value) };
  return { qty: round(p.qty, 4), cost: round(p.cost, 2), value: round(p.value), byWarehouse, byVariant };
}

/** موجودی یک تنوع خاص در همه انبارها */
export function getVariantStock(productId, variantId) {
  return getStock(productId, '', variantId);
}

/** تفکیک موجودی همه تنوع‌های یک کالا در یک انبار */
export function variantStockList(productId, warehouseId = '') {
  const s = getStock(productId, warehouseId || '');
  return Object.entries(s.byVariant || {}).map(([variantId, v]) => ({ variantId, ...v }));
}

/**
 * بهای واحد مؤثر
 * اگر تنوع داده شود، بهای همان تنوع؛ در غیر این صورت میانگین موزون کالا.
 */
export function unitCost(productId, warehouseId, variantId) {
  const s = getStock(productId, warehouseId, variantId);
  if (s.cost) return s.cost;
  const p = repo.product(productId);
  if (!p) return 0;
  if (variantId && Array.isArray(p.variants)) {
    const v = p.variants.find(x => x.id === variantId);
    if (v && toNumber(v.purchasePrice)) return toNumber(v.purchasePrice);
  }
  return toNumber(p.purchasePrice);
}

/** نقشه موجودی همه کالاها */
export function stockMap() {
  ensureIndex();
  const out = new Map();
  for (const p of repo.products()) out.set(p.id, getStock(p.id));
  return out;
}

/** مقدار رزروشده در اسناد پیش‌نویس (برای «موجودی قابل فروش») */
export function reservedQty(productId, variantId) {
  const v = variantId || '';
  return query.where('documents', d => d.status === 'draft' && (d.type === 'sale' || d.type === 'proforma'))
    .reduce((acc, d) => acc + (d.items || [])
      .filter(i => i.productId === productId && (i.variantId || '') === v)
      .reduce((a, i) => a + Math.abs(toNumber(i.qty)), 0), 0);
}

export function availableQty(productId, warehouseId, variantId) {
  return getStock(productId, warehouseId, variantId).qty - reservedQty(productId, variantId);
}

/** گزارش موجودی با وضعیت هشدار (تنوع‌آگاه) */
export function inventoryList({ warehouseId = '', categoryId = '', search = '', onlyLow = false, onlyStock = false, expandVariants = false } = {}) {
  ensureIndex();
  let items = repo.products().filter(p => p.type !== 'service');
  if (categoryId) items = items.filter(p => p.categoryId === categoryId || childOfCategory(p.categoryId, categoryId));
  if (search) {
    const q = String(search).toLowerCase();
    items = items.filter(p => matchesSearch(p, q));
  }

  const rows = [];
  for (const p of items) {
    const st = getStock(p.id, warehouseId);
    rows.push(stockRow(p, st, warehouseId, '', p.salePrice));
    if (expandVariants && Array.isArray(p.variants) && p.variants.length) {
      for (const v of p.variants) {
        const vs = getStock(p.id, warehouseId, v.id);
        rows.push({ ...stockRow(p, vs, warehouseId, v.id, v.salePrice), isVariant: true, variant: v, variantName: v.name, parentRow: true });
      }
    }
  }

  return rows.filter(r => {
    if (onlyLow && !['low', 'critical', 'out'].includes(r.status)) return false;
    if (onlyStock && r.qty <= 0) return false;
    return true;
  });
}

/** جست‌وجوی کالا شامل نام/کد/بارکد کالا و همه تنوع‌ها */
function matchesSearch(p, q) {
  if ((p.name || '').toLowerCase().includes(q)) return true;
  if ((p.code || '').toLowerCase().includes(q)) return true;
  if ((p.barcode || '').toLowerCase().includes(q)) return true;
  for (const v of (Array.isArray(p.variants) ? p.variants : [])) {
    if ((v.name || '').toLowerCase().includes(q)) return true;
    if ((v.barcode || '').toLowerCase().includes(q)) return true;
    if ((v.sku || '').toLowerCase().includes(q)) return true;
    if (Object.values(v.attrs || {}).some(a => String(a).toLowerCase().includes(q))) return true;
  }
  return false;
}

/** ساخت یک ردیف موجودی از کالا + مانده */
function stockRow(p, st, warehouseId, variantId, priceField) {
  const v = variantId && Array.isArray(p.variants) ? p.variants.find(x => x.id === variantId) : null;
  const min = toNumber(v ? v.minStock : p.minStock, 0);
  const rp = toNumber(v ? v.reorderPoint : p.reorderPoint, 0);
  const salePrice = toNumber(priceField);
  let status = 'ok';
  if (st.qty <= 0) status = 'out';
  else if (min && st.qty <= min) status = 'critical';
  else if (rp && st.qty <= rp) status = 'low';
  // خلاصه تنوع‌ها از پیش محاسبه می‌شود تا فهرست موجودی سبک بماند
  // (فهرست کامل variants/images در ردیف گزارش تکرار نمی‌شود)
  const vSummary = variantSummary(p);
  return {
    ...p,
    variants: undefined,
    images: undefined,
    variantInfo: vSummary,
    variantId,
    qty: st.qty,
    unitCost: st.cost || toNumber(v ? v.purchasePrice : p.purchasePrice),
    value: st.value || round(st.qty * toNumber(v ? v.purchasePrice : p.purchasePrice)),
    potentialRevenue: round(st.qty * salePrice),
    status,
    statusLabel: { ok: 'موجود', low: 'رو به اتمام', critical: 'بحرانی', out: 'ناموجود' }[status],
  };
}

function childOfCategory(id, parentId) {
  if (!id || !parentId) return false;
  const c = repo.category(id);
  return c && c.parentId === parentId;
}

/** کاردکس یک کالا (یا یک تنوع خاص) */
export function kardex(productId, { warehouseId = '', variantId = '', from = '', to = '' } = {}) {
  ensureIndex();
  let moves = query.where('movements', m => m.productId === productId);
  if (warehouseId) moves = moves.filter(m => m.warehouseId === warehouseId);
  if (variantId) moves = moves.filter(m => (m.variantId || '') === variantId);
  if (from) moves = moves.filter(m => (jalaliToDate(m.date) || 0) >= (jalaliToDate(from) || 0));
  if (to) moves = moves.filter(m => (jalaliToDate(m.date) || 0) <= (jalaliToDate(to) || 0));
  moves.sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  return moves.map(m => ({
    ...m,
    typeLabel: (MOVEMENT_TYPES[m.type] || {}).label || m.type,
    in: toNumber(m.qty) > 0 ? toNumber(m.qty) : 0,
    out: toNumber(m.qty) < 0 ? Math.abs(toNumber(m.qty)) : 0,
    ref: m.refNumber || m.note || '',
  }));
}

/** کل گردش‌ها با فیلتر */
export function movements(filter = {}) {
  ensureIndex();
  let m = query.all('movements');
  if (filter.type) m = m.filter(x => x.type === filter.type);
  if (filter.productId) m = m.filter(x => x.productId === filter.productId);
  if (filter.variantId) m = m.filter(x => (x.variantId || '') === filter.variantId);
  if (filter.warehouseId) m = m.filter(x => x.warehouseId === filter.warehouseId);
  if (filter.from) m = m.filter(x => (jalaliToDate(x.date) || 0) >= (jalaliToDate(filter.from) || 0));
  if (filter.to) m = m.filter(x => (jalaliToDate(x.date) || 0) <= (jalaliToDate(filter.to) || 0));
  return m.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
}

/* ---------------- عملیات دستی انبار ---------------- */

/** رسید/حواله دستی */
export function manualMovement({ type = 'receipt', date, productId, variantId = '', warehouseId, qty, unitCost, note = '', refNumber = '' }) {
  assertOpen(date || jFormat(new Date()), 'ثبت رسید/حواله');
  const sign = MOVEMENT_TYPES[type] ? MOVEMENT_TYPES[type].sign : 1;
  const m = postMovement({
    type, date: date || jFormat(new Date()), productId, variantId, warehouseId,
    signed: true, qty: sign * Math.abs(toNumber(qty)),
    unitCost: toNumber(unitCost), note, refNumber: refNumber || '', refId: '',
  });
  touch(true);
  emit('change:movements', { action: 'add', record: m });
  return m;
}

/** انتقال بین دو انبار (تنوع‌آگاه) */
export function transferStock({ date, productId, variantId = '', fromWarehouseId, toWarehouseId, qty, note = '', refNumber = '' }) {
  assertOpen(date || jFormat(new Date()), 'انتقال بین انبارها');
  const st = getStock(productId, fromWarehouseId, variantId);
  const q = Math.abs(toNumber(qty));
  if (q > st.qty) throw new Error(`موجودی انبار مبدأ (${st.qty}) کمتر از مقدار انتقال (${q}) است`);
  const cost = st.cost;
  const common = { productId, variantId, signed: true, qty: q, unitCost: cost, note, refNumber, refId: '', date };
  const out = postMovement({ ...common, type: 'transfer_out', warehouseId: fromWarehouseId, qty: -q });
  const inn = postMovement({ ...common, type: 'transfer_in', warehouseId: toWarehouseId });
  touch(true);
  emit('change:movements', { action: 'transfer', record: inn });
  return { out, in: inn };
}

/** انبارگردانی: ثبت کسری/اضافه (تنوع‌آگاه) */
export function applyStocktake({ date, warehouseId, lines = [], note = '', refNumber = '' }) {
  assertOpen(date || jFormat(new Date()), 'ثبت انبارگردانی');
  const applied = [];
  for (const l of lines) {
    const variantId = l.variantId || '';
    const sys = getStock(l.productId, warehouseId, variantId).qty;
    const counted = toNumber(l.countedQty);
    const diff = counted - sys;
    if (Math.abs(diff) < 1e-6) continue;
    const p = repo.product(l.productId);
    const cost = getStock(l.productId, warehouseId, variantId).cost || toNumber(p && p.purchasePrice);
    applied.push(postMovement({
      type: 'adjustment', date, productId: l.productId, variantId, warehouseId,
      signed: true, qty: diff, unitCost: cost,
      note: `انبارگردانی — سیستمی: ${sys} ، شمارش: ${counted} ، اختلاف: ${diff}`,
      refNumber, refId: '',
    }));
  }
  touch(true);
  emit('change:movements', { action: 'stocktake', count: applied.length });
  return applied;
}

/** ارزش کل موجودی */
export function totalInventoryValue(warehouseId = '') {
  ensureIndex();
  let v = 0;
  for (const p of repo.products()) v += getStock(p.id, warehouseId).value;
  return round(v);
}

/** اقلام نیازمند سفارش */
export function reorderList() {
  return inventoryList({ onlyLow: true }).map(p => ({
    ...p,
    suggestQty: Math.max(toNumber(p.reorderPoint, 0) * 2 - p.qty, toNumber(p.minStock, 0) * 2 - p.qty, 1),
  }));
}

/** اقلام نیازمند سفارش در سطح تنوع */
export function variantReorderList(warehouseId = '') {
  const out = [];
  for (const p of repo.products()) {
    if (p.type === 'service' || !Array.isArray(p.variants) || !p.variants.length) continue;
    for (const v of p.variants) {
      if (v.active === false) continue;
      const st = getStock(p.id, warehouseId, v.id);
      const min = toNumber(v.minStock, 0), rp = toNumber(v.reorderPoint, 0);
      const low = (min && st.qty <= min) || (rp && st.qty <= rp) || st.qty <= 0;
      if (!low) continue;
      out.push({
        productId: p.id, productName: p.name, code: p.code,
        variantId: v.id, variantName: v.name, sku: v.sku || '', barcode: v.barcode || '',
        qty: st.qty, minStock: min, reorderPoint: rp,
        suggestQty: Math.max(rp * 2 - st.qty, min * 2 - st.qty, 1),
      });
    }
  }
  return out;
}

export { ensureIndex, leafKey, MOVEMENT_TYPES };
