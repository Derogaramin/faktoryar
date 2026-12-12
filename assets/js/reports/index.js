/**
 * فاکتوریار — موتور گزارش‌گیری (سود و زیان، خرید/فروش، موجودی، اشخاص، تولید، نقدینگی)
 */
import { query, repo, getDB } from '../data/db.js';
import { toNumber, round, safeDiv, sum } from '../utils/numbers.js';
import { parseJalali, monthKey, lastMonths, jMonthLabel, jalaliToDate, eachDay, pad, monthRange, yearRange, jFormat } from '../utils/jalaali.js';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, DOC_TYPES } from '../data/defaults.js';
import { getStock, unitCost, inventoryList, totalInventoryValue, movements as getMovements } from '../domain/inventory.js';
import { partyBalance, agingReport, cashFlow, vatSummary, totalsSummary, accountBalance, partiesWithBalance, partyStatement } from '../domain/finance.js';

const cmp = (a, b) => {
  const da = parseJalali(a), db = parseJalali(b);
  if (!da || !db) return 0;
  return (da.jy - db.jy) || (da.jm - db.jm) || (da.jd - db.jd);
};

/* ---------- کش سطح ماژول (نقد C-25) ----------
   فهرست‌های پایه بر اساس meta.rev کش می‌شوند؛ هر تغییر داده (touch)
   rev را بالا می‌برد و کش را باطل می‌کند. */
let _rev = -1;
let _base = null;
function base() {
  const rev = Number(getDB().meta.rev || 0);
  if (!_base || _rev !== rev) {
    _base = {
      docs: query.all('documents'),
      fins: query.all('finance'),
      movs: query.all('movements'),
      prods: query.all('production'),
    };
    _rev = rev;
  }
  return _base;
}
export function invalidateReportCache() { _rev = -1; _base = null; }

const inRange = (d, from, to) => (!from || cmp(d, from) >= 0) && (!to || cmp(d, to) <= 0);

/** اسناد قطعی در بازه */
function docs(from, to, types) {
  return base().docs.filter(d => d.status === 'confirmed' && (!types || types.includes(d.type)) && inRange(d.date, from, to));
}
function fins(from, to, types) {
  return base().fins.filter(f => (!types || types.includes(f.type)) && inRange(f.date, from, to));
}
function movs(from, to, types) {
  return base().movs.filter(m => (!types || types.includes(m.type)) && inRange(m.date, from, to));
}

/* ================== فروش ================== */

export function salesReport({ from = '', to = '', groupBy = 'month', partyId = '', categoryId = '', productId = '' } = {}) {
  let items = docs(from, to, ['sale', 'sale_return']);
  if (partyId) items = items.filter(d => d.partyId === partyId);

  const rowsFiltered = [];
  for (const d of items) {
    const sign = d.type === 'sale' ? 1 : -1;
    for (const it of d.items || []) {
      if (productId && it.productId !== productId) continue;
      if (categoryId) {
        const p = repo.product(it.productId);
        if (!p || (p.categoryId !== categoryId)) continue;
      }
      rowsFiltered.push({
        doc: d, item: it, sign,
        qty: toNumber(it.qty) * sign,
        net: toNumber(it.net) * sign,
        vat: toNumber(it.vat) * sign,
        gross: toNumber(it.gross) * sign,
        discount: toNumber(it.discountTotal) * sign,
        cost: round(toNumber(it.qty) * unitCostAt(d.date, it.productId, d.warehouseId) * sign),
        date: d.date,
      });
    }
  }

  const groups = new Map();
  for (const r of rowsFiltered) {
    const key = groupKey(r, groupBy);
    if (!groups.has(key)) groups.set(key, { key, qty: 0, gross: 0, discount: 0, net: 0, vat: 0, cost: 0, docs: new Set() });
    const g = groups.get(key);
    g.qty += r.qty; g.gross += r.gross; g.discount += r.discount; g.net += r.net; g.vat += r.vat; g.cost += r.cost;
    g.docs.add(r.doc.id);
  }

  const rows = [...groups.values()].map(g => ({
    key: g.key, label: groupLabel(g.key, groupBy),
    count: g.docs.size, qty: round(g.qty, 2), gross: round(g.gross), discount: round(g.discount),
    net: round(g.net), vat: round(g.vat), cogs: round(g.cost),
    profit: round(g.net - g.cost), margin: safeDiv(g.net - g.cost, g.net) * 100,
  }));
  rows.sort((a, b) => String(a.key).localeCompare(String(b.key)));

  const totals = {
    count: items.length, qty: round(sum(rows, r => r.qty), 2), gross: round(sum(rows, r => r.gross)),
    discount: round(sum(rows, r => r.discount)), net: round(sum(rows, r => r.net)), vat: round(sum(rows, r => r.vat)),
    cogs: round(sum(rows, r => r.cogs)), profit: round(sum(rows, r => r.profit)),
  };
  totals.margin = safeDiv(totals.profit, totals.net) * 100;
  totals.total = round(totals.net + totals.vat);
  return { rows, totals, detail: rowsFiltered, groupBy };
}

function unitCostAtHistorical(productId, warehouseId, asOfDate) {
  // رفع نقد ۰۵-۷-۱: بهای میانگین در تاریخ فروش، نه امروز.
  const movs = query.where('movements', m => m.productId === productId && m.warehouseId === warehouseId && cmp(m.date, asOfDate) <= 0);
  let totalQty = 0, totalCost = 0;
  for (const m of movs) {
    const q = toNumber(m.qty);
    if (q > 0) { totalQty += q; totalCost += q * toNumber(m.unitCost); }
    else if (q < 0) { const avg = totalQty > 0 ? totalCost / totalQty : 0; totalQty += q; totalCost += q * avg; }
  }
  return totalQty > 0 ? totalCost / totalQty : 0;
}

function unitCostAt(date, productId, warehouseId) {
  // رفع نقد A-19: برای تاریخ‌های گذشته، از بهای میانگین تاریخی استفاده می‌شود
  // (unitCostAtHistorical). برای تاریخ امروز، از بهای جاری موجودی.
  if (date) {
    const today = new Date();
    // اگر تاریخ سند در گذشته است، بهای تاریخی را برگردان
    const hist = unitCostAtHistorical(productId, warehouseId, date);
    if (hist > 0) return hist;
  }
  // بهای جاری (میانگین موزون) — برای گزارش‌ها تقریب دوره جاری
  const c = getStock(productId, warehouseId).cost;
  if (c) return c;
  const p = repo.product(productId);
  return p ? toNumber(p.purchasePrice) : 0;
}

function groupKey(r, groupBy) {
  const j = parseJalali(r.date) || { jy: 0, jm: 0, jd: 0 };
  switch (groupBy) {
    case 'day': return `${j.jy}/${pad(j.jm)}/${pad(j.jd)}`;
    case 'month': return `${j.jy}/${pad(j.jm)}`;
    case 'year': return String(j.jy);
    case 'party': return r.doc.partyId || 'none';
    case 'product': return r.item.productId || 'free';
    case 'warehouse': return r.doc.warehouseId || 'none';
    default: return 'all';
  }
}

function groupLabel(key, groupBy) {
  if (groupBy === 'party') return repo.partyName(key);
  if (groupBy === 'product') { const p = repo.product(key); return p ? p.name : 'بدون کالا'; }
  if (groupBy === 'warehouse') return repo.warehouseName(key);
  if (groupBy === 'month' && /^\d{4}\/\d{2}$/.test(key)) return jMonthLabel(key);
  return key;
}

/* ================== خرید ================== */

export function purchaseReport({ from = '', to = '', groupBy = 'month', partyId = '', categoryId = '' } = {}) {
  let items = docs(from, to, ['purchase', 'purchase_return']);
  if (partyId) items = items.filter(d => d.partyId === partyId);
  const groups = new Map();
  const detail = [];
  for (const d of items) {
    const sign = d.type === 'purchase' ? 1 : -1;
    for (const it of d.items || []) {
      if (categoryId) {
        const p = repo.product(it.productId);
        if (!p || p.categoryId !== categoryId) continue;
      }
      detail.push({ doc: d, item: it, sign });
      const key = groupKey({ date: d.date, doc: d, item: it }, groupBy);
      if (!groups.has(key)) groups.set(key, { key, qty: 0, gross: 0, discount: 0, net: 0, vat: 0, docs: new Set() });
      const g = groups.get(key);
      g.qty += toNumber(it.qty) * sign;
      g.gross += toNumber(it.gross) * sign;
      g.discount += toNumber(it.discountTotal) * sign;
      g.net += toNumber(it.net) * sign;
      g.vat += toNumber(it.vat) * sign;
      g.docs.add(d.id);
    }
  }
  const rows = [...groups.values()].map(g => ({
    key: g.key, label: groupLabel(g.key, groupBy), count: g.docs.size,
    qty: round(g.qty, 2), gross: round(g.gross), discount: round(g.discount),
    net: round(g.net), vat: round(g.vat), total: round(g.net + g.vat),
  })).sort((a, b) => String(a.key).localeCompare(String(b.key)));
  const totals = {
    count: items.length, qty: round(sum(rows, r => r.qty), 2), gross: round(sum(rows, r => r.gross)),
    discount: round(sum(rows, r => r.discount)), net: round(sum(rows, r => r.net)), vat: round(sum(rows, r => r.vat)),
  };
  totals.total = round(totals.net + totals.vat);
  return { rows, totals, detail, groupBy };
}

/* ================== سود و زیان ================== */

export function profitAndLoss({ from = '', to = '', compareFrom = '', compareTo = '' } = {}) {
  const cur = pnlPeriod(from, to);
  const out = { ...cur, from, to };
  if (compareFrom && compareTo) {
    out.compare = pnlPeriod(compareFrom, compareTo);
    out.compare.from = compareFrom; out.compare.to = compareTo;
    out.growth = {
      revenue: safeDiv(cur.revenue - out.compare.revenue, out.compare.revenue) * 100,
      grossProfit: safeDiv(cur.grossProfit - out.compare.grossProfit, Math.abs(out.compare.grossProfit)) * 100,
      netProfit: safeDiv(cur.netProfit - out.compare.netProfit, Math.abs(out.compare.netProfit)) * 100,
    };
  }
  return out;
}

function pnlPeriod(from, to) {
  // درآمد فروش
  const saleDocs = docs(from, to, ['sale']);
  const saleRetDocs = docs(from, to, ['sale_return']);
  const grossSales = round(saleDocs.reduce((a, d) => a + toNumber(d.calc.totalNet), 0));
  const salesReturns = round(saleRetDocs.reduce((a, d) => a + toNumber(d.calc.totalNet), 0));
  const salesDiscount = round([...saleDocs, ...saleRetDocs].reduce((a, d) => a + toNumber(d.calc.totalDiscount), 0));
  const netSales = round(grossSales - salesReturns);

  // بهای کالای فروش‌رفته از گردش انبار
  // نکته مهم (رفع نقد ۰۱-۵-۱): برای هماهنگی دقیق با دفتر کل، از m.amount ذخیره‌شده
  // استفاده می‌کنیم (همان مقداری که در زمان ثبت گردش، با round(qty×unitCost) ساخته شده).
  // محاسبه‌ی مجدد |qty|×unitCost در اینجا بدون گردکردن میانی، اختلاف ریالی (تا ۴ ریال
  // روی داده‌ی نمونه ۶ ماهه) با reports/ledger.js ایجاد می‌کرد. استفاده از m.amount
  // تضمین می‌کند که COGS گزارش سود و زیان با حساب ۵۲۰۰ دفتر کل یکسان باشد.
  const saleMoves = movs(from, to, ['sale']);
  const saleRetMoves = movs(from, to, ['sale_return']);
  const cogsFromSales = saleMoves.reduce((a, m) => a + Math.abs(toNumber(m.amount)), 0);
  const cogsReturnOffset = saleRetMoves.reduce((a, m) => a + Math.abs(toNumber(m.amount)), 0);
  const cogs = round(cogsFromSales - cogsReturnOffset);

  // تولید دوره (بهای تولید به موجودی کالای ساخته‌شده منتقل و هنگام فروش در COGS شناسایی می‌شود)
  const prodOrders = base().prods.filter(o => o.status === 'confirmed' && inRange(o.date, from, to));
  const productionCost = round(prodOrders.reduce((a, o) => a + toNumber(o.totalCost), 0));

  // هزینه‌ها
  const expenses = fins(from, to, ['expense']);
  const expenseByCat = {};
  for (const e of expenses) {
    const k = e.category || 'other';
    expenseByCat[k] = round(toNumber(expenseByCat[k] || 0) + toNumber(e.amount));
  }
  const expenseRows = Object.entries(expenseByCat)
    .map(([k, v]) => ({ key: k, label: (EXPENSE_CATEGORIES.find(c => c.id === k) || {}).label || k, value: v }))
    .sort((a, b) => b.value - a.value);
  const totalExpenses = round(expenses.reduce((a, f) => a + toNumber(f.amount), 0));

  // درآمدهای متفرقه
  const otherIncome = fins(from, to, ['income']);
  const otherIncomeTotal = round(otherIncome.reduce((a, f) => a + toNumber(f.amount), 0));
  const incomeByCat = {};
  for (const i of otherIncome) {
    const k = i.category || 'other';
    incomeByCat[k] = round(toNumber(incomeByCat[k] || 0) + toNumber(i.amount));
  }

  const grossProfit = round(netSales - cogs);
  const operatingProfit = round(grossProfit - totalExpenses);
  const netProfit = round(operatingProfit + otherIncomeTotal);

  const vat = vatSummary({ from, to });
  const cash = cashFlow({ from, to });
  const receivables = totalsSummary();

  return {
    grossSales, salesReturns, salesDiscount, netSales,
    cogs, cogsFromSales, cogsReturnOffset,
    grossProfit, grossMargin: safeDiv(grossProfit, netSales) * 100,
    expenseRows, totalExpenses,
    operatingProfit, operatingMargin: safeDiv(operatingProfit, netSales) * 100,
    otherIncomeTotal,
    incomeByCat: Object.entries(incomeByCat).map(([k, v]) => ({ key: k, label: (INCOME_CATEGORIES.find(c => c.id === k) || {}).label || k, value: v })),
    netProfit, netMargin: safeDiv(netProfit, netSales) * 100,
    productionCost, productionCount: prodOrders.length,
    vat, cash, receivables,
    saleCount: saleDocs.length, saleReturnCount: saleRetDocs.length,
    avgInvoice: round(safeDiv(netSales, saleDocs.length)),
    breakEvenRatio: safeDiv(totalExpenses, grossProfit) * 100,
  };
}

/* ================== موجودی ================== */

export function inventoryReport({ warehouseId = '', categoryId = '', onlyStock = false, valuation = 'average', from = '', to = '' } = {}) {
  const rows = inventoryList({ warehouseId, categoryId, onlyStock }).map(p => {
    const st = getStock(p.id, warehouseId);
    const avgCost = st.cost || toNumber(p.purchasePrice);
    const fixedCost = toNumber(p.purchasePrice);
    const cost = valuation === 'fixed' ? fixedCost : avgCost;
    return {
      id: p.id, code: p.code, name: p.name, unit: p.unit,
      category: (repo.category(p.categoryId) || {}).name || '—',
      warehouse: warehouseId ? repo.warehouseName(warehouseId) : 'همه انبارها',
      qty: st.qty, avgCost: round(avgCost, 2), fixedCost,
      cost: round(cost, 2),
      value: round(st.qty * cost),
      salePrice: toNumber(p.salePrice),
      potentialProfit: round(st.qty * (toNumber(p.salePrice) - cost)),
      reorderPoint: toNumber(p.reorderPoint), minStock: toNumber(p.minStock),
      status: p.status, statusLabel: p.statusLabel,
      byWarehouse: st.byWarehouse || {},
    };
  }).sort((a, b) => b.value - a.value);

  const totals = {
    qty: round(sum(rows, r => r.qty), 2),
    value: round(sum(rows, r => r.value)),
    potentialRevenue: round(sum(rows, r => r.qty * r.salePrice)),
    potentialProfit: round(sum(rows, r => r.potentialProfit)),
    skuCount: rows.length,
    outCount: rows.filter(r => r.status === 'out').length,
    lowCount: rows.filter(r => r.status === 'low' || r.status === 'critical').length,
  };
  const byCategory = new Map();
  for (const r of rows) {
    const k = r.category;
    if (!byCategory.has(k)) byCategory.set(k, { label: k, value: 0, qty: 0, count: 0 });
    const g = byCategory.get(k);
    g.value += r.value; g.qty += r.qty; g.count++;
  }
  return { rows, totals, byCategory: [...byCategory.values()].map(g => ({ ...g, value: round(g.value), qty: round(g.qty, 2) })).sort((a, b) => b.value - a.value) };
}

/* ================== کالاها ================== */

export function productPerformance({ from = '', to = '', type = 'sale', limit = 10 } = {}) {
  const saleDocs = docs(from, to, [type, type + '_return']);
  const map = new Map();
  for (const d of saleDocs) {
    const sign = d.type === type ? 1 : -1;
    for (const it of d.items || []) {
      const key = it.productId || ('free:' + it.name);
      if (!map.has(key)) map.set(key, { key, name: it.name, unit: it.unit, qty: 0, net: 0, cost: 0, discount: 0, docs: new Set() });
      const g = map.get(key);
      g.qty += toNumber(it.qty) * sign;
      g.net += toNumber(it.net) * sign;
      g.discount += toNumber(it.discountTotal) * sign;
      g.cost += toNumber(it.qty) * unitCostAt(d.date, it.productId, d.warehouseId) * sign;
      g.docs.add(d.id);
    }
  }
  const rows = [...map.values()].map(g => ({
    ...g,
    qty: round(g.qty, 2), net: round(g.net), cost: round(g.cost), discount: round(g.discount),
    count: g.docs.size,
    profit: round(g.net - g.cost),
    margin: safeDiv(g.net - g.cost, g.net) * 100,
    stock: g.key.startsWith('free:') ? 0 : getStock(g.key).qty,
  })).sort((a, b) => b.net - a.net);
  return { rows, top: rows.slice(0, limit), topProfit: [...rows].sort((a, b) => b.profit - a.profit).slice(0, limit) };
}

export function customerPerformance({ from = '', to = '', limit = 10 } = {}) {
  const items = docs(from, to, ['sale', 'sale_return']);
  const map = new Map();
  for (const d of items) {
    const sign = d.type === 'sale' ? 1 : -1;
    const key = d.partyId || 'none';
    if (!map.has(key)) map.set(key, { key, name: repo.partyName(key), count: 0, net: 0, vat: 0, discount: 0, qty: 0, lastDate: '' });
    const g = map.get(key);
    g.count++;
    g.net += toNumber(d.calc.totalNet) * sign;
    g.vat += toNumber(d.calc.totalVat) * sign;
    g.discount += toNumber(d.calc.totalDiscount) * sign;
    g.qty += toNumber(d.calc.totalQty) * sign;
    if (!g.lastDate || cmp(d.date, g.lastDate) > 0) g.lastDate = d.date;
  }
  const rows = [...map.values()].map(g => ({
    ...g, net: round(g.net), vat: round(g.vat), discount: round(g.discount), qty: round(g.qty, 2),
    balance: g.key === 'none' ? 0 : partyBalance(g.key),
    avg: round(safeDiv(g.net, g.count)),
  })).sort((a, b) => b.net - a.net);
  return { rows, top: rows.slice(0, limit) };
}

/* ================== روند ماهانه/روزانه ================== */

export function monthlyTrend(months = 12, ref) {
  const keys = lastMonths(months, ref);
  const map = new Map(keys.map(k => [k, { key: k, sale: 0, saleCount: 0, purchase: 0, purchaseCount: 0, cogs: 0, expense: 0, profit: 0, vat: 0 }]));
  for (const d of base().docs) {
    if (d.status !== 'confirmed') continue;
    const k = monthKey(d.date);
    if (!map.has(k)) continue;
    const g = map.get(k);
    if (d.type === 'sale') { g.sale += toNumber(d.calc.totalNet); g.saleCount++; g.vat += toNumber(d.calc.totalVat); }
    else if (d.type === 'sale_return') { g.sale -= toNumber(d.calc.totalNet); }
    else if (d.type === 'purchase') { g.purchase += toNumber(d.calc.totalNet); g.purchaseCount++; }
    else if (d.type === 'purchase_return') { g.purchase -= toNumber(d.calc.totalNet); }
  }
  for (const m of base().movs) {
    if (m.type !== 'sale') continue;
    const k = monthKey(m.date);
    if (map.has(k)) map.get(k).cogs += Math.abs(toNumber(m.qty)) * toNumber(m.unitCost);
  }
  for (const f of base().fins) {
    if (f.type !== 'expense') continue;
    const k = monthKey(f.date);
    if (map.has(k)) map.get(k).expense += toNumber(f.amount);
  }
  return [...map.values()].map(g => ({
    ...g,
    sale: round(g.sale), purchase: round(g.purchase), cogs: round(g.cogs), expense: round(g.expense), vat: round(g.vat),
    profit: round(g.sale - g.cogs - g.expense),
    label: jMonthLabel(g.key),
  }));
}

export function dailyTrend(days = 30, ref) {
  const end = ref ? jalaliToDate(ref) : new Date();
  const start = new Date(end.getTime() - (days - 1) * 86400000);
  const keys = eachDay(jFormat(start), jFormat(end));
  const map = new Map(keys.map(k => [k, { key: k, sale: 0, count: 0, profit: 0, cogs: 0 }]));
  for (const d of base().docs) {
    if (d.status !== 'confirmed' || d.type !== 'sale' || !map.has(d.date)) continue;
    const g = map.get(d.date);
    g.sale += toNumber(d.calc.totalNet); g.count++;
  }
  for (const m of base().movs) {
    if (m.type !== 'sale' || !map.has(m.date)) continue;
    const g = map.get(m.date);
    g.cogs += Math.abs(toNumber(m.qty)) * toNumber(m.unitCost);
  }
  return [...map.values()].map(g => ({ ...g, sale: round(g.sale), cogs: round(g.cogs), profit: round(g.sale - g.cogs), label: g.key.slice(5) }));
}

/* ================== داشبورد ================== */

export function dashboardKPIs() {
  const today = jFormat(new Date());
  const mr = monthRange(new Date());
  const yr = yearRange(new Date());

  const todaySales = docs(today, today, ['sale']);
  const monthDocs = docs(mr.from, mr.to, ['sale', 'sale_return']);
  const monthNet = round(monthDocs.reduce((a, d) => a + toNumber(d.calc.totalNet) * (d.type === 'sale' ? 1 : -1), 0));
  const monthCogs = round(movs(mr.from, mr.to, ['sale']).reduce((a, m) => a + Math.abs(toNumber(m.qty)) * toNumber(m.unitCost), 0));
  const monthExpense = round(fins(mr.from, mr.to, ['expense']).reduce((a, f) => a + toNumber(f.amount), 0));
  const yearNet = round(docs(yr.from, yr.to, ['sale', 'sale_return']).reduce((a, d) => a + toNumber(d.calc.totalNet) * (d.type === 'sale' ? 1 : -1), 0));

  const prev = previousMonthRange(new Date());
  const prevNet = round(docs(prev.from, prev.to, ['sale', 'sale_return']).reduce((a, d) => a + toNumber(d.calc.totalNet) * (d.type === 'sale' ? 1 : -1), 0));

  const t = totalsSummary();
  const invValue = totalInventoryValue();
  const cashTotal = round(repo.accounts().reduce((a, acc) => a + accountBalance(acc.id), 0));

  return {
    today: { count: todaySales.length, total: round(todaySales.reduce((a, d) => a + toNumber(d.calc.total), 0)) },
    month: {
      count: monthDocs.filter(d => d.type === 'sale').length,
      net: monthNet, cogs: monthCogs, expense: monthExpense,
      profit: round(monthNet - monthCogs - monthExpense),
      margin: safeDiv(monthNet - monthCogs - monthExpense, monthNet) * 100,
      growth: safeDiv(monthNet - prevNet, Math.abs(prevNet)) * 100,
    },
    year: { net: yearNet, count: docs(yr.from, yr.to, ['sale']).length },
    receivable: t.receivable,
    payable: t.payable,
    inventory: { value: invValue, count: repo.products().filter(p => p.type !== 'service').length },
    cash: cashTotal,
    lowStock: inventoryList({ onlyLow: true }).slice(0, 8),
    trend: monthlyTrend(6),
    daily: dailyTrend(14),
    vat: vatSummary({ from: yr.from, to: yr.to }),
    recentDocs: [...base().docs].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).slice(0, 6),
    topProducts: productPerformance({ from: mr.from, to: mr.to, limit: 5 }).top,
    topCustomers: customerPerformance({ from: mr.from, to: mr.to, limit: 5 }).top,
    salesByCategory: salesByCategory({ from: mr.from, to: mr.to }),
  };
}

export function previousMonthRange(ref) {
  const j = parseJalali(jFormat(ref)) || { jy: 1404, jm: 1, jd: 1 };
  let jy = j.jy, jm = j.jm - 1;
  if (jm === 0) { jm = 12; jy--; }
  const len = jm <= 6 ? 31 : jm <= 11 ? 30 : 29;
  return { from: `${jy}/${pad(jm)}/01`, to: `${jy}/${pad(jm)}/${pad(len)}` };
}

export function salesByCategory({ from = '', to = '' } = {}) {
  const items = docs(from, to, ['sale', 'sale_return']);
  const map = new Map();
  for (const d of items) {
    const sign = d.type === 'sale' ? 1 : -1;
    for (const it of d.items || []) {
      const p = repo.product(it.productId);
      const key = p ? ((repo.category(p.categoryId) || {}).name || 'سایر') : 'سایر';
      map.set(key, round(toNumber(map.get(key) || 0) + toNumber(it.net) * sign));
    }
  }
  return [...map.entries()].map(([label, value]) => ({ label, value: Math.max(0, value) })).filter(x => x.value > 0).sort((a, b) => b.value - a.value);
}

/* ================== گزارش‌های ترکیبی ================== */

export function generalLedgerSummary({ from = '', to = '' } = {}) {
  const p = pnlPeriod(from, to);
  return {
    rows: [
      { label: 'فروش ناخالص', value: p.grossSales, kind: 'income' },
      { label: 'برگشت از فروش و تخفیفات', value: -p.salesReturns, kind: 'income' },
      { label: 'فروش خالص', value: p.netSales, kind: 'total' },
      { label: 'بهای کالای فروش‌رفته', value: -p.cogs, kind: 'cost' },
      { label: 'سود ناخالص', value: p.grossProfit, kind: 'total' },
      ...p.expenseRows.map(e => ({ label: e.label, value: -e.value, kind: 'cost' })),
      { label: 'سود عملیاتی', value: p.operatingProfit, kind: 'total' },
      ...p.incomeByCat.map(i => ({ label: i.label, value: i.value, kind: 'income' })),
      { label: 'سود (زیان) خالص دوره', value: p.netProfit, kind: 'grand' },
    ],
    meta: p,
  };
}

export function productionReport({ from = '', to = '' } = {}) {
  const orders = query.where('production', o => o.status === 'confirmed' && inRange(o.date, from, to));
  const rows = orders.map(o => ({
    orderNumber: o.orderNumber, date: o.date, product: o.productName || (repo.product(o.productId) || {}).name || '—',
    qty: toNumber(o.qty), outputQty: toNumber(o.outputQty), scrap: toNumber(o.scrapQty),
    materialCost: round(toNumber(o.materialCost)), labor: round(toNumber(o.labor)),
    overhead: round(toNumber(o.overhead) + toNumber(o.otherCost)),
    totalCost: round(toNumber(o.totalCost)), unitCost: round(toNumber(o.unitCost), 2),
    warehouse: repo.warehouseName(o.warehouseId), batchNo: o.batchNo || '',
  })).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const totals = {
    count: rows.length,
    materialCost: round(sum(rows, r => r.materialCost)),
    labor: round(sum(rows, r => r.labor)),
    overhead: round(sum(rows, r => r.overhead)),
    totalCost: round(sum(rows, r => r.totalCost)),
    outputQty: round(sum(rows, r => r.outputQty), 2),
    scrap: round(sum(rows, r => r.scrap)),
  };
  // مصرف مواد بر اساس کالا
  const matMap = new Map();
  for (const o of orders) for (const m of o.materials || []) {
    const key = m.productId;
    if (!matMap.has(key)) matMap.set(key, { name: m.name, qty: 0, amount: 0 });
    const g = matMap.get(key);
    g.qty += toNumber(m.qty); g.amount += toNumber(m.amount);
  }
  const materials = [...matMap.values()].map(m => ({ ...m, qty: round(m.qty, 2), amount: round(m.amount) })).sort((a, b) => b.amount - a.amount);
  return { rows, totals, materials };
}

/** گزارش جامع برای داشبورد مدیریتی */
export function executiveSummary({ from = '', to = '' } = {}) {
  const pnl = pnlPeriod(from, to);
  const inv = inventoryReport({ from, to });
  const acc = totalsSummary();
  return { pnl, inv, acc, vat: vatSummary({ from, to }), cash: cashFlow({ from, to }) };
}

export {
  agingReport, cashFlow, vatSummary, totalsSummary, inventoryList, totalInventoryValue,
  getStock, partyBalance, accountBalance, getMovements, partiesWithBalance, partyStatement,
  cmp as cmpDate, inRange, groupLabel, EXPENSE_CATEGORIES, DOC_TYPES,
};
