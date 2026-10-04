/**
 * فاکتوریار — موتور تولید (BOM، برگه تولید، بهای تمام‌شده)
 */
import { query, cmd, touch, emit, repo, settings, nextDocNumber, log } from '../data/db.js';
import { uid, clone } from '../utils/helpers.js';
import { toNumber, round, safeDiv } from '../utils/numbers.js';
import { jFormat } from '../utils/jalaali.js';
import { postMovement, getStock, unitCost } from './inventory.js';
import { assertOpen } from './period.js';

/** ساخت/به‌روزرسانی برگه تولید (بدون ثبت) */
export function buildOrder(data = {}) {
  const product = data.productId ? repo.product(data.productId) : null;
  const qty = Math.abs(toNumber(data.qty, 1));
  const bom = product && product.bom && product.bom.length ? clone(product.bom) : [];

  // مواد: از ورودی یا از BOM با ضریب تعداد
  let materials = (data.materials && data.materials.length)
    ? data.materials.map(m => {
      const p = repo.product(m.productId);
      const q = toNumber(m.qty, p && p.bomQty ? toNumber(p.bomQty) * qty : 0);
      return {
        productId: m.productId,
        name: p ? p.name : (m.name || ''),
        unit: p ? p.unit : '',
        qty: q,
        unitCost: toNumber(m.unitCost, unitCost(m.productId, data.warehouseId)),
        amount: round(q * toNumber(m.unitCost, unitCost(m.productId, data.warehouseId))),
      };
    })
    : bom.map(b => {
      const p = repo.product(b.productId);
      const q = round(toNumber(b.qty, 0) * qty + toNumber(b.waste, 0), 4);
      const uc = unitCost(b.productId, data.warehouseId);
      return { productId: b.productId, name: p ? p.name : '', unit: p ? p.unit : '', qty: q, unitCost: uc, amount: round(q * uc) };
    });

  const materialCost = round(materials.reduce((a, m) => a + toNumber(m.amount), 0));
  const labor = round(toNumber(data.labor, 0));
  const overhead = round(toNumber(data.overhead, 0));
  const otherCost = round(toNumber(data.otherCost, 0));
  const scrapQty = Math.abs(toNumber(data.scrapQty, 0));
  const totalCost = round(materialCost + labor + overhead + otherCost);
  const effectiveQty = Math.max(qty - scrapQty, 0);
  const unitCostOut = effectiveQty ? round(safeDiv(totalCost, effectiveQty), 2) : 0;

  return {
    id: data.id || uid('prd_'),
    orderNumber: data.orderNumber || '',
    date: data.date || jFormat(new Date()),
    productId: data.productId || '',
    productName: product ? product.name : '',
    unit: product ? product.unit : '',
    qty,
    scrapQty,
    outputQty: effectiveQty,
    warehouseId: data.warehouseId || repo.defaultWarehouseId(),     // انبار دریافت محصول
    sourceWarehouseId: data.sourceWarehouseId || data.warehouseId || repo.defaultWarehouseId(), // انبار مصرف مواد
    status: data.status || 'draft',
    materials,
    materialCost, labor, overhead, otherCost, totalCost, unitCost: unitCostOut,
    batchNo: data.batchNo || '',
    operator: data.operator || '',
    note: data.note || '',
    createdAt: data.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function saveOrder(data, { confirm = false } = {}) {
  assertOpen(data.date || '', 'ثبت برگه تولید');
  const order = buildOrder(data);
  if (!order.productId) throw new Error('محصول خروجی را انتخاب کنید');
  if (!order.qty) throw new Error('تعداد تولید را وارد کنید');

  const existing = data.id ? query.find('production', data.id) : null;
  if (existing && existing.status === 'confirmed') unpostOrder(existing);

  // کنترل موجودی مواد
  const shortages = order.materials.filter(m => getStock(m.productId, order.sourceWarehouseId).qty + 1e-6 < toNumber(m.qty));
  if (shortages.length && settings().inventory.blockOversell) {
    throw new Error('موجودی مواد ناکافی: ' + shortages.map(s => s.name).join('، '));
  }

  if (existing) {
    order.orderNumber = existing.orderNumber;
    order.status = confirm ? 'confirmed' : (data.status || existing.status);
    cmd.update('production', existing.id, order, { silent: true });
    log('ویرایش برگه تولید', 'production', existing.id, order.orderNumber);
  } else {
    if (!order.orderNumber) order.orderNumber = nextDocNumber('production', order.date).docNumber;
    order.status = confirm ? 'confirmed' : 'draft';
    cmd.add('production', order, { silent: true });
    log('ایجاد برگه تولید', 'production', order.id, order.orderNumber);
  }

  if (order.status === 'confirmed') {
    postOrder(order);
    cmd.update('production', order.id, { status: 'confirmed', confirmedAt: new Date().toISOString() }, { silent: true });
  }
  touch(true);
  emit('change:production', { action: existing ? 'update' : 'add', record: order });
  return { order, shortages };
}

/** ثبت اثرات انباری تولید */
export function postOrder(order) {
  for (const m of order.materials) {
    if (!toNumber(m.qty)) continue;
    postMovement({
      type: 'production_out', date: order.date, productId: m.productId,
      warehouseId: order.sourceWarehouseId, signed: true, qty: -Math.abs(toNumber(m.qty)),
      unitCost: getStock(m.productId, order.sourceWarehouseId).cost || toNumber(m.unitCost),
      refId: order.id, refNumber: order.orderNumber, refType: 'production',
      note: `مصرف در تولید ${order.orderNumber}`,
    });
  }
  if (toNumber(order.outputQty)) {
    postMovement({
      type: 'production_in', date: order.date, productId: order.productId,
      warehouseId: order.warehouseId, signed: true, qty: Math.abs(toNumber(order.outputQty)),
      unitCost: toNumber(order.unitCost),
      refId: order.id, refNumber: order.orderNumber, refType: 'production',
      note: `رسید تولید ${order.orderNumber}`,
    });
  }
}

export function unpostOrder(order) {
  const moves = query.where('movements', m => m.refId === order.id && m.refType === 'production' && m.type !== 'cancelled');
  for (const m of moves) {
    postMovement({
      type: 'cancelled', date: m.date, productId: m.productId, warehouseId: m.warehouseId,
      signed: true, qty: -toNumber(m.qty), unitCost: toNumber(m.unitCost),
      refId: order.id, refNumber: order.orderNumber, refType: 'production',
      note: `برگشت برگه تولید ${order.orderNumber}`,
    });
  }
  return moves.length;
}

export function confirmOrder(id) {
  const o = query.find('production', id);
  if (!o) throw new Error('برگه تولید یافت نشد');
  if (o.status === 'confirmed') return o;
  assertOpen(o.date, 'تأیید برگه تولید');
  postOrder(o);
  cmd.update('production', id, { status: 'confirmed', confirmedAt: new Date().toISOString() }, { silent: true });
  log('تأیید برگه تولید', 'production', id, o.orderNumber);
  touch(true);
  emit('change:production', { action: 'confirm', record: query.find('production', id) });
  return query.find('production', id);
}

export function cancelOrder(id, reason = '') {
  const o = query.find('production', id);
  if (!o) throw new Error('برگه تولید یافت نشد');
  assertOpen(o.date, 'ابطال برگه تولید');
  if (o.status === 'confirmed') unpostOrder(o);
  cmd.update('production', id, { status: 'cancelled', cancelReason: reason }, { silent: true });
  log('ابطال برگه تولید', 'production', id, o.orderNumber);
  touch(true);
  emit('change:production', { action: 'cancel', record: query.find('production', id) });
  return query.find('production', id);
}

export function deleteOrder(id) {
  const o = query.find('production', id);
  if (!o) return false;
  if (o.status === 'confirmed') unpostOrder(o);
  cmd.remove('production', id, { silent: true });
  log('حذف برگه تولید', 'production', id, o.orderNumber);
  touch(true);
  emit('change:production', { action: 'remove', id });
  return true;
}

export function listOrders({ status = '', from = '', to = '', q = '' } = {}) {
  let items = query.all('production');
  if (status) items = items.filter(o => o.status === status);
  if (q) {
    const s = String(q).toLowerCase();
    items = items.filter(o => (o.orderNumber || '').toLowerCase().includes(s) || (o.productName || '').toLowerCase().includes(s) || (o.batchNo || '').toLowerCase().includes(s));
  }
  items.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return items.map(o => ({ ...o, statusLabel: { draft: 'پیش‌نویس', confirmed: 'تأییدشده', cancelled: 'باطل‌شده' }[o.status] || o.status }));
}

/** پیش‌نمایش بهای تولید قبل از ثبت */
export function previewCost(data) {
  const o = buildOrder(data);
  return {
    materialCost: o.materialCost, labor: o.labor, overhead: o.overhead, otherCost: o.otherCost,
    totalCost: o.totalCost, unitCost: o.unitCost, outputQty: o.outputQty, materials: o.materials,
    shortages: o.materials.filter(m => getStock(m.productId, o.sourceWarehouseId).qty + 1e-6 < toNumber(m.qty)),
  };
}

/** آمار تولید در بازه */
export function productionStats({ from = '', to = '' } = {}) {
  const items = query.where('production', o => o.status === 'confirmed');
  const filtered = items.filter(o => (!from || String(o.date) >= from) && (!to || String(o.date) <= to));
  return {
    count: filtered.length,
    totalCost: round(filtered.reduce((a, o) => a + toNumber(o.totalCost), 0)),
    totalOutput: round(filtered.reduce((a, o) => a + toNumber(o.outputQty), 0), 2),
    scrap: round(filtered.reduce((a, o) => a + toNumber(o.scrapQty), 0), 2),
    labor: round(filtered.reduce((a, o) => a + toNumber(o.labor), 0)),
    overhead: round(filtered.reduce((a, o) => a + toNumber(o.overhead), 0)),
  };
}
