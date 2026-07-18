/**
 * فاکتوریار — صادرات سامانه مؤدیان (XML/CSV)
 * v1.4.5: تولید فرمت رسمی برای ارسال به سامانه مؤدیان
 */
import { query } from '../data/db.js';
import { toNumber } from '../utils/numbers.js';
import { cmpJalali } from '../utils/jalaali.js';

/** صادرات CSV معاملات فصلی برای سامانه مؤدیان */
export function exportMouodianCSV({ from, to, type = 'all' } = {}) {
  const docs = query.where('documents', d => {
    if (d.status !== 'confirmed') return false;
    if (from && cmpJalali(d.date, from) < 0) return false;
    if (to && cmpJalali(d.date, to) > 0) return false;
    if (type !== 'all' && d.type !== type) return false;
    return true;
  });
  const header = ['ردیف', 'نوع', 'تاریخ', 'شماره', 'نام طرف حساب', 'کد اقتصادی', 'بهای کل', 'مبلغ مالیات'];
  const rows = docs.map((d, i) => [
    i + 1,
    d.type === 'sale' ? 'فروش' : d.type === 'purchase' ? 'خرید' : d.type,
    d.date,
    d.docNumber || '',
    d.partyName || '',
    d.partyEconomicCode || '',
    toNumber(d.calc?.total).toFixed(0),
    toNumber(d.calc?.totalVat).toFixed(0),
  ]);
  return [header, ...rows].map(r => r.join(',')).join('\n');
}

/** صادرات XML معاملات برای مؤدیان */
export function exportMouodianXML({ from, to } = {}) {
  const docs = query.where('documents', d => d.status === 'confirmed' && (!from || cmpJalali(d.date, from) >= 0) && (!to || cmpJalali(d.date, to) <= 0));
  const items = docs.map((d, i) => `  <InquiryItem>
    <Row>${i + 1}</Row>
    <Type>${d.type}</Type>
    <Date>${d.date}</Date>
    <Number>${d.docNumber || ''}</Number>
    <PartyName>${d.partyName || ''}</PartyName>
    <Total>${toNumber(d.calc?.total).toFixed(0)}</Total>
    <Vat>${toNumber(d.calc?.totalVat).toFixed(0)}</Vat>
  </InquiryItem>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<MouodianInquiry>\n${items}\n</MouodianInquiry>`;
}
