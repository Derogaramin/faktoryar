/**
 * فاکتوریار — گزارش‌های مالیاتی (VAT، معاملات فصلی)
 * v1.4.4: افزودن گزارش‌های انطباق با سامانه مؤدیان
 */
import { query } from '../data/db.js';
import { toNumber } from '../utils/numbers.js';
import { cmpJalali } from '../utils/jalaali.js';

/** گزارش مالیات بر ارزش افزوده دوره */
export function vatReport({ from, to } = {}) {
  const docs = query.where('documents', d => {
    if (d.status !== 'confirmed') return false;
    if (from && cmpJalali(d.date, from) < 0) return false;
    if (to && cmpJalali(d.date, to) > 0) return false;
    return d.type === 'sale' || d.type === 'sale_return';
  });
  let totalSales = 0, totalReturns = 0, totalVat = 0;
  const rows = [];
  for (const d of docs) {
    const c = d.calc || {};
    const net = toNumber(c.totalNet);
    const vat = toNumber(c.totalVat);
    if (d.type === 'sale') {
      totalSales += net; totalVat += vat;
      rows.push({ date: d.date, number: d.docNumber, party: d.partyName, type: 'sale', net, vat });
    } else {
      totalReturns += net; totalVat -= vat;
      rows.push({ date: d.date, number: d.docNumber, party: d.partyName, type: 'return', net: -net, vat: -vat });
    }
  }
  return {
    from, to,
    totalSales, totalReturns, netSales: totalSales - totalReturns,
    totalVat, rows,
    summary: { salesCount: rows.filter(r => r.type === 'sale').length, returnCount: rows.filter(r => r.type === 'return').length },
  };
}

/** گزارش معاملات فصلی (خرید + فروش) */
export function quarterlyTransactions({ from, to } = {}) {
  const sales = query.where('documents', d => d.status === 'confirmed' && d.type === 'sale' && (!from || cmpJalali(d.date, from) >= 0) && (!to || cmpJalali(d.date, to) <= 0));
  const purchases = query.where('documents', d => d.status === 'confirmed' && d.type === 'purchase' && (!from || cmpJalali(d.date, from) >= 0) && (!to || cmpJalali(d.date, to) <= 0));
  return {
    from, to,
    sales: { count: sales.length, total: sales.reduce((a, d) => a + toNumber(d.calc?.totalNet), 0) },
    purchases: { count: purchases.length, total: purchases.reduce((a, d) => a + toNumber(d.calc?.totalNet), 0) },
  };
}
