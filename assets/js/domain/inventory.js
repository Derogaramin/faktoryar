/**
 * فاکتوریار — موتور انبار
 * اصل طراحی: «گردش کالا» (movements) تنها منبع حقیقت موجودی و بهاست.
 * هر موجودی/بها با جمع جبری گردش‌ها و آخرین مانده محاسبه می‌شود (append-only).
 */
import { query, cmd, touch, emit, on, repo, setInventoryInvalidator } from '../data/db.js';
import { uid } from '../utils/helpers.js';
import { toNumber, round } from '../utils/numbers.js';
import { jFormat, jalaliToDate } from '../utils/jalaali.js';
import { movingAverageCost } from './costing.js';
import { MOVEMENT_TYPES } from '../data/defaults.js';
import { assertOpen } from './period.js';

/* ---------------- ایندکس حافظه‌ای ---------------- */
const INDEX = new Map();          // `productId|warehouseId` → {qty, cost}
const PROD_INDEX = new Map();     // productId → {qty, cost, byWarehouse:Map}
const DOC_MOVES = new Map();      // docId → [movementId]
let built = false;

export function invalidate() { built = false; INDEX.clear(); PROD_INDEX.clear(); DOC_MOVES.clear(); }
setInventoryInvalidator(invalidate);
on('*', (e) => { if (!e || e.action === 'replace' || e.action === 'reset') invalidate(); });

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
  const key = `${m.productId}|${m.warehouseId || ''}`;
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
  let p = PROD_INDEX.get(m.productId);
  if (!p) { p = { qty: 0, cost: 0, byWarehouse: new Map() }; PROD_INDEX.set(m.productId, p); }
  p.byWarehouse.set(m.warehouseId || '', { qty: cur.qty, cost: cur.cost });
  let tq = 0, tv = 0;
  for (const s of p.byWarehouse.values()) { tq += s.qty; tv += s.qty * s.cost; }
  p.qty = tq;
  p.cost = tq ? tv / tq : cur.cost;
  if (m.refId) {
    if (!DOC_MOVES.has(m.refId)) DOC_MOVES.set(m.refId, []);
    DOC_MOVES.get(m.refId).push(m.id);
  }
}

/* ---------------- ثبت گردش ---------------- */

/**
 * ثبت یک گردش انبار با به‌روزرسانی میانگین موزون
 * @param {Object} m {date,type,productId,warehouseId,qty(جهت‌دار یا بدون جهت+sign),unitCost,refId,refNumber,note}
 */
export function postMovement(m) {
  ensureIndex();
  const type = MOVEMENT_TYPES[m.type] ? m.type : 'receipt';
  const sign = m.qty !== undefined && m.signed ? Math.sign(toNumber(m.qty)) || 1 : (m.sign || MOVEMENT_TYPES[type].sign || 1);
  const qty = Math.abs(toNumber(m.qty));
  if (!m.productId || !qty) return null;

  const key = `${m.productId}|${m.warehouseId || ''}`;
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
    warehouseId: m.warehouseId || '',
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

export function getStock(productId, warehouseId) {
  ensureIndex();
  if (warehouseId) {
    const s = INDEX.get(`${productId}|${warehouseId}`);
    return s ? { qty: round(s.qty, 4), cost: round(s.cost, 2), value: round(s.qty * s.cost) } : { qty: 0, cost: 0, value: 0 };
  }
  const p = PROD_INDEX.get(productId);
  if (!p) return { qty: 0, cost: 0, value: 0, byWarehouse: {} };
  const byWarehouse = {};
  for (const [w, s] of p.byWarehouse) byWarehouse[w] = { qty: round(s.qty, 4), cost: round(s.cost, 2), value: round(s.qty * s.cost) };
  return { qty: round(p.qty, 4), cost: round(p.cost, 2), value: round(p.qty * p.cost), byWarehouse };
}

export function unitCost(productId, warehouseId) {
  const s = getStock(productId, warehouseId);
  if (s.cost) return s.cost;
  const p = repo.product(productId);
  return p ? toNumber(p.purchasePrice) : 0;
}

/** نقشه موجودی همه کالاها */
export function stockMap() {
  ensureIndex();
  const out = new Map();
  for (const p of repo.products()) out.set(p.id, getStock(p.id));
  return out;
}

/** مقدار رزروشده در اسناد پیش‌نویس (برای «موجودی قابل فروش») */
export function reservedQty(productId) {
  return query.where('documents', d => d.status === 'draft' && (d.type === 'sale' || d.type === 'proforma'))
    .reduce((acc, d) => acc + (d.items || []).filter(i => i.productId === productId).reduce((a, i) => a + Math.abs(toNumber(i.qty)), 0), 0);
}

export function availableQty(productId, warehouseId) {
  return getStock(productId, warehouseId).qty - reservedQty(productId);
}

/** گزارش موجودی با وضعیت هشدار */
export function inventoryList({ warehouseId = '', categoryId = '', search = '', onlyLow = false, onlyStock = false } = {}) {
  ensureIndex();
  let items = repo.products().filter(p => p.type !== 'service');
  if (categoryId) items = items.filter(p => p.categoryId === categoryId || childOfCategory(p.categoryId, categoryId));
  if (warehouseId) items = items.slice();
  if (search) {
    const q = String(search).toLowerCase();
    items = items.filter(p => (p.name || '').toLowerCase().includes(q) || (p.code || '').toLowerCase().includes(q) || (p.barcode || '').toLowerCase().includes(q));
  }
  const rows = items.map(p => {
    const st = getStock(p.id, warehouseId);
    const min = toNumber(p.minStock, 0), rp = toNumber(p.reorderPoint, 0);
    const salePrice = toNumber(p.salePrice);
    let status = 'ok';
    if (st.qty <= 0) status = 'out';
    else if (min && st.qty <= min) status = 'critical';
    else if (rp && st.qty <= rp) status = 'low';
    return {
      ...p,
      qty: st.qty,
      unitCost: st.cost || toNumber(p.purchasePrice),
      value: st.value || round(st.qty * toNumber(p.purchasePrice)),
      potentialRevenue: round(st.qty * salePrice),
      status,
      statusLabel: { ok: 'موجود', low: 'رو به اتمام', critical: 'بحرانی', out: 'ناموجود' }[status],
    };
  }).filter(r => {
    if (onlyLow && !['low', 'critical', 'out'].includes(r.status)) return false;
    if (onlyStock && r.qty <= 0) return false;
    return true;
  });
  return rows;
}

function childOfCategory(id, parentId) {
  if (!id || !parentId) return false;
  const c = repo.category(id);
  return c && c.parentId === parentId;
}

/** کاردکس یک کالا */
export function kardex(productId, { warehouseId = '', from = '', to = '' } = {}) {
  ensureIndex();
  let moves = query.where('movements', m => m.productId === productId);
  if (warehouseId) moves = moves.filter(m => m.warehouseId === warehouseId);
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
  if (filter.warehouseId) m = m.filter(x => x.warehouseId === filter.warehouseId);
  if (filter.from) m = m.filter(x => (jalaliToDate(x.date) || 0) >= (jalaliToDate(filter.from) || 0));
  if (filter.to) m = m.filter(x => (jalaliToDate(x.date) || 0) <= (jalaliToDate(filter.to) || 0));
  return m.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
}

/* ---------------- عملیات دستی انبار ---------------- */

/** رسید/حواله دستی */
export function manualMovement({ type = 'receipt', date, productId, warehouseId, qty, unitCost, note = '', refNumber = '' }) {
  assertOpen(date || jFormat(new Date()), 'ثبت رسید/حواله');
  const sign = MOVEMENT_TYPES[type] ? MOVEMENT_TYPES[type].sign : 1;
  const m = postMovement({
    type, date: date || jFormat(new Date()), productId, warehouseId,
    signed: true, qty: sign * Math.abs(toNumber(qty)),
    unitCost: toNumber(unitCost), note, refNumber: refNumber || '', refId: '',
  });
  touch(true);
  emit('change:movements', { action: 'add', record: m });
  return m;
}

/** انتقال بین دو انبار */
export function transferStock({ date, productId, fromWarehouseId, toWarehouseId, qty, note = '', refNumber = '' }) {
  assertOpen(date || jFormat(new Date()), 'انتقال بین انبارها');
  const st = getStock(productId, fromWarehouseId);
  const q = Math.abs(toNumber(qty));
  if (q > st.qty) throw new Error(`موجودی انبار مبدأ (${st.qty}) کمتر از مقدار انتقال (${q}) است`);
  const cost = st.cost;
  const out = postMovement({ type: 'transfer_out', date, productId, warehouseId: fromWarehouseId, signed: true, qty: -q, unitCost: cost, note, refNumber, refId: '' });
  const inn = postMovement({ type: 'transfer_in', date, productId, warehouseId: toWarehouseId, signed: true, qty: q, unitCost: cost, note, refNumber, refId: '' });
  touch(true);
  emit('change:movements', { action: 'transfer', record: inn });
  return { out, in: inn };
}

/** انبارگردانی: ثبت کسری/اضافه */
export function applyStocktake({ date, warehouseId, lines = [], note = '', refNumber = '' }) {
  assertOpen(date || jFormat(new Date()), 'ثبت انبارگردانی');
  const applied = [];
  for (const l of lines) {
    const sys = getStock(l.productId, warehouseId).qty;
    const counted = toNumber(l.countedQty);
    const diff = counted - sys;
    if (Math.abs(diff) < 1e-6) continue;
    const p = repo.product(l.productId);
    const cost = getStock(l.productId, warehouseId).cost || toNumber(p && p.purchasePrice);
    applied.push(postMovement({
      type: 'adjustment', date, productId: l.productId, warehouseId,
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

export { ensureIndex, MOVEMENT_TYPES };
