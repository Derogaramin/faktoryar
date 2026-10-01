/**
 * فاکتوریار — دارایی ثابت و استهلاک خط مستقیم (نقد C-21)
 * استهلاک ماهانه = (بهای تمام‌شده − ارزش اسقاط) ÷ عمر مفید (ماه)
 * ثبت دوره‌ای: بدهکار «۶۱۵۰ هزینه استهلاک» / بستانکار «۱۵۰۰ استهلاک انباشته»
 */
import { query, cmd, touch, emit, log } from '../data/db.js';
import { toNumber, round } from '../utils/numbers.js';
import { parseJalali, pad, jFormat } from '../utils/jalaali.js';
import { addManualEntry } from '../reports/ledger.js';

export function addAsset(data) {
  if (!data.name) throw new Error('نام دارایی الزامی است');
  if (toNumber(data.cost) <= 0) throw new Error('بهای تمام‌شده باید بزرگ‌تر از صفر باشد');
  if (toNumber(data.lifeMonths) <= 0) throw new Error('عمر مفید (ماه) باید بزرگ‌تر از صفر باشد');
  const rec = {
    id: data.id || undefined,
    code: data.code || '',
    name: data.name,
    category: data.category || '',
    location: data.location || '',
    purchaseDate: data.purchaseDate || jFormat(new Date()),
    cost: round(toNumber(data.cost)),
    salvage: round(toNumber(data.salvage)),
    lifeMonths: Math.max(1, Math.round(toNumber(data.lifeMonths))),
    note: data.note || '',
    active: data.active !== false,
  };
  if (rec.salvage >= rec.cost) throw new Error('ارزش اسقاط باید کمتر از بهای تمام‌شده باشد');
  let saved;
  if (data.id && query.find('assets', data.id)) saved = cmd.update('assets', data.id, rec);
  else saved = cmd.add('assets', rec);
  log('ثبت دارایی ثابت', 'assets', saved.id, saved.name);
  touch(true);
  emit('change:assets', { action: 'add', record: saved });
  return saved;
}

export function removeAsset(id) {
  const a = query.find('assets', id);
  if (!a) return false;
  cmd.remove('assets', id, { silent: true });
  log('حذف دارایی ثابت', 'assets', id, a.name);
  touch(true);
  emit('change:assets', { action: 'remove', id });
  return true;
}

/** ماه‌های کامل بین دو تاریخ شمسی */
export function monthsBetween(fromStr, toStr) {
  const a = parseJalali(fromStr), b = parseJalali(toStr);
  if (!a || !b) return 0;
  let m = (b.jy - a.jy) * 12 + (b.jm - a.jm);
  if (b.jd < a.jd) m -= 1;
  return Math.max(0, m);
}

export function monthlyDep(a) {
  const base = toNumber(a.cost) - toNumber(a.salvage);
  return round(base / Math.max(1, toNumber(a.lifeMonths)), 0);
}

export function elapsedMonths(a, asOf = jFormat(new Date())) {
  return Math.min(toNumber(a.lifeMonths), monthsBetween(a.purchaseDate, asOf));
}

export function accumulated(a, asOf = jFormat(new Date())) {
  return round(monthlyDep(a) * elapsedMonths(a, asOf));
}

export function bookValue(a, asOf = jFormat(new Date())) {
  return round(toNumber(a.cost) - accumulated(a, asOf));
}

/** فهرست ماه‌های بین دو تاریخ (کلید '1405/07') */
export function periodMonths(from, to) {
  const a = parseJalali(from), b = parseJalali(to);
  if (!a || !b) return [];
  const out = [];
  let y = a.jy, m = a.jm;
  let guard = 0;
  while ((y < b.jy || (y === b.jy && m <= b.jm)) && guard++ < 600) {
    out.push(`${y}/${pad(m)}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** استهلاک قابل ثبت برای یک دوره (به تفکیک دارایی) */
export function depForPeriod(from, to) {
  const months = periodMonths(from, to);
  const rows = [];
  for (const a of query.all('assets')) {
    if (a.active === false) continue;
    let count = 0;
    for (const mk of months) {
      const [y, m] = mk.split('/').map(Number);
      const monthStart = `${y}/${pad(m)}/01`;
      const elapsed = monthsBetween(a.purchaseDate, monthStart);
      // ماهی که دارایی خریداری شده نیز یک ماه کامل محسوب می‌شود
      const idx = elapsed; // ماه‌های سپری‌شده تا ابتدای این ماه
      const inLife = idx >= 0 && idx < toNumber(a.lifeMonths) && cmpMonth(mk, monthKeyOf(a.purchaseDate)) >= 0;
      if (inLife) count++;
    }
    if (!count) continue;
    rows.push({ asset: a, months: count, amount: round(monthlyDep(a) * count) });
  }
  return { rows, total: round(rows.reduce((s, r) => s + r.amount, 0)), months };
}

function monthKeyOf(d) { const p = parseJalali(d); return p ? `${p.jy}/${pad(p.jm)}` : ''; }
function cmpMonth(a, b) { const [ay, am] = a.split('/').map(Number); const [by, bm] = b.split('/').map(Number); return (ay - by) || (am - bm); }

/** ثبت سند استهلاک دوره (یک‌بار برای هر دوره) */
export function postDepreciation(from, to, desc = '') {
  const periodKey = `${from}..${to}`;
  const exists = query.first('journal', j => j.source === 'depreciation' && j.periodKey === periodKey);
  if (exists) throw new Error(`استهلاک دوره ${periodKey} پیش‌تر ثبت شده است (سند ${exists.no})`);
  const { rows, total } = depForPeriod(from, to);
  if (!total) throw new Error('برای این دوره استهلاکی محاسبه نشد');
  const rec = addManualEntry({
    date: to,
    desc: desc || `ثبت استهلاک دارایی ثابت — دوره ${from} تا ${to}`,
    lines: [
      { code: '6150', debit: total, desc: 'هزینه استهلاک دوره' },
      { code: '1500', credit: total, desc: 'استهلاک انباشته' },
    ],
    source: 'depreciation',
    periodKey,
  });
  log('ثبت استهلاک دوره', 'assets', rec.id, periodKey + ' — ' + total);
  return { record: rec, rows, total };
}

export function listAssets(asOf = jFormat(new Date())) {
  return query.all('assets').map(a => ({
    ...a,
    monthly: monthlyDep(a),
    elapsed: elapsedMonths(a, asOf),
    accumulated: accumulated(a, asOf),
    book: bookValue(a, asOf),
    progress: toNumber(a.lifeMonths) ? Math.min(100, Math.round((elapsedMonths(a, asOf) / toNumber(a.lifeMonths)) * 100)) : 0,
    fully: elapsedMonths(a, asOf) >= toNumber(a.lifeMonths),
  })).sort((a, b) => b.book - a.book);
}

/** برنامه استهلاک ماهانه یک دارایی */
export function schedule(a) {
  const start = parseJalali(a.purchaseDate);
  if (!start) return [];
  const rows = [];
  let y = start.jy, m = start.jm;
  let acc = 0;
  for (let i = 0; i < toNumber(a.lifeMonths); i++) {
    const amount = monthlyDep(a);
    acc = round(acc + amount);
    rows.push({ period: `${y}/${pad(m)}`, amount, accumulated: acc, book: round(toNumber(a.cost) - acc) });
    m++; if (m > 12) { m = 1; y++; }
  }
  return rows;
}
