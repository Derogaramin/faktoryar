/**
 * فاکتوریار — سرویس ورود/خروج داده (JSON, CSV, XLSX, XML) + پشتیبان‌گیری
 */
import { getDB, exportAll, importAll, repo, query, cmd, touch, emit, settings, log } from '../data/db.js';
import { pushInternalBackup, listInternalBackups, restoreInternalBackup, storageInfo } from '../data/store.js';
import { toCSV, parseCSV, csvToObjects, autoColumns, flattenRows, normalizeValue } from '../utils/csv.js';
import { toXML, parseXML, reportToXML, invoiceToTaxXML } from '../utils/xml.js';
import { downloadJSON, downloadCSV, downloadXML, stamp, pickFile, readJSONFile } from '../utils/files.js';
import { toNumber } from '../utils/numbers.js';
import { uid } from '../utils/helpers.js';
import { saveDoc } from '../domain/documents.js';
import { addCheque } from '../domain/cheques.js';
import { loadXLSX } from '../utils/vendor-loader.js';

/** بارگذاری تنبل XLSX و سپس ارجاع به global آن */
async function ensureXLSX() {
  if (typeof XLSX === 'undefined') {
    await loadXLSX();
  }
  if (typeof XLSX === 'undefined') throw new Error('کتابخانه اکسل بارگذاری نشده است');
}

/* ---------------- تعریف ساختار خروجی‌ها ---------------- */

export const TABLES = {
  products: {
    label: 'محصولات و کالاها', entity: 'products',
    columns: [
      { key: 'code', label: 'کد کالا' }, { key: 'barcode', label: 'بارکد' }, { key: 'name', label: 'نام کالا' },
      { key: 'category', label: 'دسته‌بندی' }, { key: 'unit', label: 'واحد' }, { key: 'type', label: 'نوع' },
      { key: 'purchasePrice', label: 'قیمت خرید' }, { key: 'salePrice', label: 'قیمت فروش' }, { key: 'taxRate', label: 'نرخ مالیات' },
      { key: 'minStock', label: 'حداقل موجودی' }, { key: 'reorderPoint', label: 'نقطه سفارش' },
      { key: 'stock', label: 'موجودی' }, { key: 'active', label: 'فعال' }, { key: 'note', label: 'توضیحات' },
    ],
    rows: () => query.all('products').map(p => ({ ...p, category: (repo.category(p.categoryId) || {}).name || '', stock: 0 })),
  },
  parties: {
    label: 'مشتریان و تأمین‌کنندگان', entity: 'parties',
    columns: [
      { key: 'code', label: 'کد' }, { key: 'name', label: 'نام' }, { key: 'type', label: 'نوع' },
      { key: 'nationalId', label: 'شناسه ملی/کد ملی' }, { key: 'economicCode', label: 'کد اقتصادی' },
      { key: 'phone', label: 'تلفن' }, { key: 'mobile', label: 'موبایل' }, { key: 'email', label: 'ایمیل' },
      { key: 'address', label: 'نشانی' }, { key: 'postalCode', label: 'کد پستی' },
      { key: 'creditLimit', label: 'سقف اعتبار' }, { key: 'balanceOpening', label: 'مانده ابتدای دوره' },
      { key: 'note', label: 'توضیحات' },
    ],
    rows: () => query.all('parties'),
  },
  categories: { label: 'دسته‌بندی‌ها', entity: 'categories', columns: [{ key: 'name', label: 'نام' }, { key: 'parentId', label: 'والد' }, { key: 'note', label: 'توضیحات' }], rows: () => query.all('categories') },
  warehouses: { label: 'انبارها', entity: 'warehouses', columns: [{ key: 'code', label: 'کد' }, { key: 'name', label: 'نام' }, { key: 'keeper', label: 'انباردار' }, { key: 'address', label: 'نشانی' }, { key: 'isDefault', label: 'پیش‌فرض' }], rows: () => query.all('warehouses') },
  accounts: { label: 'حساب‌های مالی', entity: 'accounts', columns: [{ key: 'name', label: 'نام' }, { key: 'type', label: 'نوع' }, { key: 'bank', label: 'بانک' }, { key: 'accountNo', label: 'شماره حساب' }, { key: 'openingBalance', label: 'موجودی اولیه' }], rows: () => query.all('accounts') },
  documents: {
    label: 'اسناد (فاکتورها)', entity: 'documents',
    columns: [
      { key: 'docNumber', label: 'شماره' }, { key: 'typeLabel', label: 'نوع' }, { key: 'statusLabel', label: 'وضعیت' },
      { key: 'date', label: 'تاریخ' }, { key: 'party', label: 'طرف حساب' }, { key: 'warehouse', label: 'انبار' },
      { key: 'itemCount', label: 'تعداد اقلام' }, { key: 'totalQty', label: 'جمع مقدار' }, { key: 'gross', label: 'جمع کل' },
      { key: 'discount', label: 'تخفیف' }, { key: 'net', label: 'جمع خالص' }, { key: 'vat', label: 'مالیات' },
      { key: 'total', label: 'مبلغ قابل پرداخت' }, { key: 'paid', label: 'پرداخت‌شده' }, { key: 'balance', label: 'مانده' },
      { key: 'note', label: 'توضیحات' },
    ],
    rows: () => query.all('documents').map(d => ({
      docNumber: d.docNumber, typeLabel: d.typeLabel || d.type, statusLabel: d.status, date: d.date,
      party: repo.partyName(d.partyId), warehouse: repo.warehouseName(d.warehouseId),
      itemCount: (d.items || []).length, totalQty: d.calc.totalQty, gross: d.calc.sumGross, discount: d.calc.totalDiscount,
      net: d.calc.totalNet, vat: d.calc.totalVat, total: d.calc.total, paid: d.calc.paid, balance: d.calc.balance, note: d.note,
    })),
  },
  document_items: {
    label: 'ردیف‌های اسناد', entity: null,
    columns: [
      { key: 'docNumber', label: 'شماره سند' }, { key: 'docType', label: 'نوع سند' }, { key: 'date', label: 'تاریخ' },
      { key: 'party', label: 'طرف حساب' }, { key: 'code', label: 'کد کالا' }, { key: 'name', label: 'نام کالا' },
      { key: 'unit', label: 'واحد' }, { key: 'qty', label: 'تعداد' }, { key: 'price', label: 'فی' },
      { key: 'discount', label: 'تخفیف' }, { key: 'net', label: 'مبلغ خالص' }, { key: 'taxRate', label: 'نرخ مالیات' },
      { key: 'vat', label: 'مالیات' }, { key: 'total', label: 'جمع ردیف' },
    ],
    rows: () => {
      const out = [];
      for (const d of query.all('documents')) for (const it of d.items || []) {
        out.push({
          docNumber: d.docNumber, docType: d.typeLabel || d.type, date: d.date, party: repo.partyName(d.partyId),
          code: it.code, name: it.name, unit: it.unit, qty: it.qty, price: it.price,
          discount: it.discountTotal, net: it.net, taxRate: it.taxRate, vat: it.vat, total: it.total,
        });
      }
      return out;
    },
  },
  movements: {
    label: 'گردش انبار', entity: 'movements',
    columns: [
      { key: 'date', label: 'تاریخ' }, { key: 'typeLabel', label: 'نوع گردش' }, { key: 'product', label: 'کالا' },
      { key: 'code', label: 'کد کالا' }, { key: 'warehouse', label: 'انبار' }, { key: 'in', label: 'ورود' },
      { key: 'out', label: 'خروج' }, { key: 'unitCost', label: 'بهای واحد' }, { key: 'amount', label: 'مبلغ' },
      { key: 'balanceQty', label: 'مانده تعداد' }, { key: 'balanceCost', label: 'مانده بها' },
      { key: 'refNumber', label: 'شماره مرجع' }, { key: 'note', label: 'شرح' },
    ],
    rows: () => query.all('movements').map(m => {
      const p = repo.product(m.productId) || {};
      return {
        date: m.date, typeLabel: m.type, product: p.name || '', code: p.code || '', warehouse: repo.warehouseName(m.warehouseId),
        in: toNumber(m.qty) > 0 ? toNumber(m.qty) : 0, out: toNumber(m.qty) < 0 ? Math.abs(toNumber(m.qty)) : 0,
        unitCost: m.unitCost, amount: m.amount, balanceQty: m.balanceQty, balanceCost: m.balanceCost,
        refNumber: m.refNumber, note: m.note,
      };
    }),
  },
  finance: {
    label: 'تراکنش‌های مالی', entity: 'finance',
    columns: [
      { key: 'docNumber', label: 'شماره' }, { key: 'type', label: 'نوع' }, { key: 'date', label: 'تاریخ' },
      { key: 'party', label: 'طرف حساب' }, { key: 'account', label: 'حساب' }, { key: 'amount', label: 'مبلغ' },
      { key: 'method', label: 'روش' }, { key: 'reference', label: 'مرجع' }, { key: 'category', label: 'دسته' }, { key: 'note', label: 'شرح' },
    ],
    rows: () => query.all('finance').map(f => ({
      docNumber: f.docNumber, type: f.type, date: f.date, party: repo.partyName(f.partyId), account: repo.accountName(f.accountId),
      amount: f.amount, method: f.method, reference: f.reference, category: f.category, note: f.note,
    })),
  },
  production: {
    label: 'برگه‌های تولید', entity: 'production',
    columns: [
      { key: 'orderNumber', label: 'شماره' }, { key: 'date', label: 'تاریخ' }, { key: 'product', label: 'محصول' },
      { key: 'qty', label: 'تعداد' }, { key: 'scrapQty', label: 'ضایعات' }, { key: 'materialCost', label: 'بهای مواد' },
      { key: 'labor', label: 'دستمزد' }, { key: 'overhead', label: 'سربار' }, { key: 'totalCost', label: 'بهای تمام‌شده' },
      { key: 'unitCost', label: 'بهای هر واحد' }, { key: 'status', label: 'وضعیت' },
    ],
    rows: () => query.all('production'),
  },
  logs: { label: 'گزارش عملیات', entity: null, columns: [{ key: 'ts', label: 'زمان' }, { key: 'action', label: 'عملیات' }, { key: 'entity', label: 'موجودیت' }, { key: 'detail', label: 'جزئیات' }], rows: () => query.all('logs').length ? query.all('logs') : (getDB().logs || []) },
};

/* ---------------- خروجی ---------------- */

export function exportTableJSON(key) {
  const t = TABLES[key];
  if (!t) throw new Error('جدول نامعتبر');
  downloadJSON({ table: key, label: t.label, exportedAt: new Date().toISOString(), rows: t.rows() }, `faktoryar-${key}-${stamp()}.json`);
}

export function exportTableCSV(key, opts = {}) {
  const t = TABLES[key];
  if (!t) throw new Error('جدول نامعتبر');
  const rows = t.rows();
  const cols = opts.columns || t.columns;
  const csv = toCSV(rows, cols, { delimiter: opts.delimiter || ',' });
  downloadCSV(csv, `faktoryar-${key}-${stamp()}.csv`);
  return { count: rows.length };
}

export async function exportTableXLSX(keys) {
  await ensureXLSX();
  const list = Array.isArray(keys) ? keys : [keys];
  const wb = XLSX.utils.book_new();
  for (const k of list) {
    const t = TABLES[k];
    if (!t) continue;
    const rows = t.rows().map(r => {
      const o = {};
      for (const c of t.columns) o[c.label] = r[c.key] !== undefined ? r[c.key] : '';
      return o;
    });
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}]);
    ws['!cols'] = t.columns.map(() => ({ wch: 18 }));
    XLSX.utils.book_append_sheet(wb, ws, (t.label || k).slice(0, 28));
  }
  XLSX.writeFile(wb, `faktoryar-${stamp()}.xlsx`);
}

export async function exportRowsToXLSX(rows, columns, sheetName = 'گزارش', filename) {
  await ensureXLSX();
  const wb = XLSX.utils.book_new();
  const data = rows.map(r => {
    const o = {};
    for (const c of columns) o[c.label] = typeof c.value === 'function' ? c.value(r) : (r[c.key] ?? '');
    return o;
  });
  const ws = XLSX.utils.json_to_sheet(data.length ? data : [{}]);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 28));
  XLSX.writeFile(wb, filename || `faktoryar-${sheetName}-${stamp()}.xlsx`);
}

export function exportTableXML(key) {
  const t = TABLES[key];
  const xml = reportToXML(t.label, t.rows(), key);
  downloadXML(xml, `faktoryar-${key}-${stamp()}.xml`);
}

export function exportRowsCSV(rows, columns, filename, opts = {}) {
  downloadCSV(toCSV(rows, columns, opts), filename || `faktoryar-${stamp()}.csv`);
}

export function exportRowsXML(rows, title, filename) {
  downloadXML(reportToXML(title, rows), filename || `faktoryar-${stamp()}.xml`);
}

/** پشتیبان کامل JSON */
export function backupFull() {
  const payload = exportAll();
  downloadJSON(payload, `faktoryar-backup-${stamp()}.json`);
  log('پشتیبان‌گیری کامل', 'system', '', `${storageInfo().appSizeText}`);
  return payload;
}

export function backupXML() {
  const payload = exportAll();
  downloadXML(toXML(payload, 'faktoryar'), `faktoryar-backup-${stamp()}.xml`);
}

/** پشتیبان داخلی (چرخشی در localStorage) */
export function internalBackup(note = 'دستی') {
  const b = pushInternalBackup(note, settings().backup.keepCount || 5);
  log('پشتیبان داخلی', 'system', b.id, note);
  return b;
}

export function autoBackupIfDue() {
  const st = settings().backup;
  if (!st.autoBackup) return null;
  const last = st.lastAutoAt ? new Date(st.lastAutoAt).getTime() : 0;
  const hours = (Date.now() - last) / 3600000;
  if (hours >= (st.autoBackupHours || 24)) {
    try {
      const b = pushInternalBackup('خودکار', st.keepCount || 5);
      st.lastAutoAt = new Date().toISOString();
      touch(true);
      return b;
    } catch (e) { console.warn('پشتیبان خودکار ناموفق', e); }
  }
  return null;
}

/* ---------------- ورود داده ---------------- */

export async function restoreFromJSONFile() {
  const obj = await readJSONFile();
  if (!obj) return null;
  return restoreFromObject(obj);
}

export async function restoreFromXMLFile() {
  const f = await pickFile('.xml,application/xml,text/xml');
  if (!f) return null;
  const obj = parseXML(f.content);
  if (!obj) throw new Error('فایل XML قابل تجزیه نیست');
  const payload = obj.data ? obj.data : obj;
  return restoreFromObject(payload.app ? payload : { data: payload });
}

export function restoreFromObject(payload, mode = 'replace') {
  const res = importAll(payload, mode);
  emit('imported', res);
  log('بازیابی داده', 'system', '', mode);
  return res;
}

/** ورود CSV به یک موجودیت با نگاشت ستون */
export function importCSVToEntity(text, entity, mapping, options = {}) {
  const rows = csvToObjects(text, { delimiter: options.delimiter });
  if (!rows.length) return { added: 0, updated: 0, errors: ['فایل خالی است'] };
  const errors = [], added = [], updated = [];
  const headers = Object.keys(rows[0]);

  rows.forEach((row, idx) => {
    try {
      const rec = {};
      for (const [field, header] of Object.entries(mapping)) {
        if (!header) continue;
        rec[field] = normalizeValue(row[header]);
      }
      const validator = VALIDATORS[entity];
      if (validator) {
        const err = validator(rec, idx);
        if (err) { errors.push({ row: idx + 2, error: err }); return; }
      }
      // تطبیق با رکورد موجود بر اساس کلید
      const keyField = options.keyField || 'code';
      let existing = null;
      if (rec[keyField]) existing = query.first(entity, r => String(r[keyField]) === String(rec[keyField]));
      if (existing && options.mode === 'update' || (existing && options.mode === 'upsert')) {
        cmd.update(entity, existing.id, rec, { silent: true });
        updated.push(existing.id);
      } else if (existing && options.mode === 'skip') {
        return;
      } else {
        if (!rec.id) rec.id = uid(entity.slice(0, 2) + '_');
        if (existing && existing.id !== rec.id) rec.id = existing.id;
        cmd.add(entity, rec, { silent: true });
        added.push(rec.id);
      }
    } catch (e) {
      errors.push({ row: idx + 2, error: e.message });
    }
  });

  touch(true);
  emit('change:' + entity, { action: 'import', added: added.length, updated: updated.length });
  log('ورود داده CSV', entity, '', `${added.length} جدید، ${updated.length} به‌روز`);
  return { added: added.length, updated: updated.length, errors, total: rows.length };
}

const VALIDATORS = {
  products: (r) => {
    if (!r.name) return 'نام کالا الزامی است';
    r.purchasePrice = toNumber(r.purchasePrice); r.salePrice = toNumber(r.salePrice);
    r.taxRate = r.taxRate === '' ? settings().tax.vatRate : toNumber(r.taxRate);
    r.type = r.type || 'product';
    r.unit = r.unit || settings().inventory.unit;
    r.active = r.active === '' ? true : !!r.active;
    return '';
  },
  parties: (r) => {
    if (!r.name) return 'نام طرف حساب الزامی است';
    r.type = ['customer', 'supplier', 'both'].includes(r.type) ? r.type : 'customer';
    r.creditLimit = toNumber(r.creditLimit); r.balanceOpening = toNumber(r.balanceOpening);
    return '';
  },
  categories: (r) => (!r.name ? 'نام دسته الزامی است' : ''),
  warehouses: (r) => (!r.name ? 'نام انبار الزامی است' : ''),
  accounts: (r) => {
    if (!r.name) return 'نام حساب الزامی است';
    r.openingBalance = toNumber(r.openingBalance);
    return '';
  },
};

/** پیش‌نمایش نگاشت ستون (پیشنهاد خودکار بر اساس نام) */
export function suggestMapping(headers, entity) {
  const t = Object.values(TABLES).find(x => x.entity === entity);
  const map = {};
  const fields = t ? t.columns : [{ key: 'name', label: 'نام' }];
  for (const f of fields) {
    const found = headers.find(h => h === f.label || h.toLowerCase() === f.key.toLowerCase() || h === f.key);
    if (found) map[f.key] = found;
  }
  return map;
}

export function csvHeaders(text, options = {}) {
  const rows = parseCSV(text, options);
  return rows.length ? rows[0].map(h => String(h).trim()) : [];
}

/* ---------------- ورود اسناد از CSV (نقد C-19) با پیش‌نمایش dry-run ---------------- */

const DOC_CSV_HEADERS = {
  doc: ['سند', 'شماره سند', 'doc'],
  type: ['نوع', 'نوع سند', 'type'],
  date: ['تاریخ', 'تاریخ سند', 'date'],
  party: ['کد طرف', 'طرف حساب', 'party'],
  warehouse: ['کد انبار', 'انبار', 'warehouse'],
  code: ['کد کالا', 'code'],
  name: ['شرح کالا', 'نام کالا', 'name'],
  qty: ['تعداد', 'مقدار', 'qty'],
  price: ['فی', 'قیمت', 'price'],
  disc: ['تخفیف درصد', 'discount'],
  tax: ['مالیات درصد', 'tax'],
  discountPercent: ['تخفیف سند درصد', 'docdiscount'],
  paid: ['پرداختی', 'paid'],
  note: ['توضیح', 'note'],
};

function findCol(headers, key) {
  const cands = DOC_CSV_HEADERS[key] || [key];
  for (const c of cands) {
    const hit = headers.find(hh => String(hh).trim().toLowerCase() === c.toLowerCase());
    if (hit) return hit;
  }
  return null;
}

function normalizeDocType(v, def) {
  const t = String(v || '').trim();
  if (!t) return def;
  if (/مرجوعی\s*خرید/.test(t)) return 'purchase_return';
  if (/مرجوعی\s*فروش/.test(t)) return 'sale_return';
  if (/خرید/.test(t)) return 'purchase';
  if (/فروش/.test(t)) return 'sale';
  return def;
}

function normalizeJDate(v) {
  const t = String(v || '').trim();
  const m = t.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);
  if (m) return `${m[1]}/${String(m[2]).padStart(2, '0')}/${String(m[3]).padStart(2, '0')}`;
  return '';
}

/**
 * تجزیه CSV اسناد و گروه‌بندی ردیف‌ها به سند (dry-run؛ بدون ثبت)
 * @returns {{docs:Array, errors:Array, warnings:Array}}
 */
export function parseDocumentsCSV(text, { defaultType = 'sale' } = {}) {
  const rows = csvToObjects(text);
  if (!rows.length) return { docs: [], errors: [{ row: 0, error: 'فایل خالی است' }], warnings: [] };
  const headers = Object.keys(rows[0]);
  const col = {};
  for (const k of Object.keys(DOC_CSV_HEADERS)) col[k] = findCol(headers, k);
  if (!col.date) return { docs: [], errors: [{ row: 0, error: 'ستون «تاریخ» یافت نشد' }], warnings: [] };
  if (!col.code && !col.name) return { docs: [], errors: [{ row: 0, error: 'ستون «کد کالا» یا «شرح کالا» یافت نشد' }], warnings: [] };

  const errors = [], warnings = [];
  const map = new Map();
  rows.forEach((r, idx) => {
    const rowNo = idx + 2;
    const docKey = String((col.doc ? r[col.doc] : '') || '').trim()
      || `${col.date ? r[col.date] : ''}|${col.party ? r[col.party] : ''}`;
    if (!map.has(docKey)) {
      map.set(docKey, {
        key: docKey,
        type: normalizeDocType(col.type ? r[col.type] : '', defaultType),
        date: normalizeJDate(col.date ? r[col.date] : ''),
        partyCode: col.party ? String(r[col.party] || '').trim() : '',
        warehouseCode: col.warehouse ? String(r[col.warehouse] || '').trim() : '',
        discountPercent: toNumber(col.discountPercent ? r[col.discountPercent] : 0),
        paid: toNumber(col.paid ? r[col.paid] : 0),
        note: col.note ? String(r[col.note] || '') : '',
        items: [],
      });
    }
    const d = map.get(docKey);
    if (!d.date) { errors.push({ row: rowNo, error: 'تاریخ نامعتبر' }); return; }
    const code = col.code ? String(r[col.code] || '').trim() : '';
    const nm = col.name ? String(r[col.name] || '').trim() : '';
    const product = (code && repo.productByCode(code)) || (nm && query.first('products', x => x.name === nm)) || null;
    if (!product) { errors.push({ row: rowNo, error: `کالا یافت نشد: ${code || nm}` }); return; }
    const q = toNumber(col.qty ? r[col.qty] : 0);
    if (!q) { errors.push({ row: rowNo, error: 'تعداد صفر یا نامعتبر' }); return; }
    d.items.push({
      productId: product.id, code: product.code, name: product.name, unit: product.unit,
      qty: q,
      price: toNumber(col.price ? r[col.price] : 0) || toNumber(product.salePrice || product.purchasePrice),
      discountPercent: toNumber(col.disc ? r[col.disc] : 0),
      taxRate: (col.tax && r[col.tax] !== '' && r[col.tax] !== undefined) ? toNumber(r[col.tax]) : toNumber(product.taxRate, settings().tax.vatRate),
    });
  });

  const docs = [];
  for (const d of map.values()) {
    if (!d.items.length) { warnings.push(`سند ${d.key}: بدون ردیف معتبر — نادیده گرفته شد`); continue; }
    const party = d.partyCode
      ? (query.first('parties', p => String(p.code || '').toLowerCase() === d.partyCode.toLowerCase())
         || query.first('parties', p => p.name === d.partyCode))
      : null;
    if (!party) { errors.push({ row: 0, error: `سند ${d.key}: طرف حساب «${d.partyCode || '—'}» یافت نشد` }); continue; }
    const wh = d.warehouseCode ? query.first('warehouses', w => String(w.code || '').toLowerCase() === d.warehouseCode.toLowerCase()) : null;
    docs.push({ ...d, partyId: party.id, warehouseId: wh ? wh.id : '' });
  }
  return { docs, errors, warnings };
}

/** ثبت اسناد تجزیه‌شده (پس از تأیید کاربر در پیش‌نمایش) */
export function importDocuments(parsedDocs, { confirm = false } = {}) {
  const results = [];
  for (const d of parsedDocs) {
    try {
      const res = saveDoc(d.type, {
        date: d.date, partyId: d.partyId, warehouseId: d.warehouseId || undefined,
        items: d.items, discountPercent: d.discountPercent, paid: d.paid, note: d.note,
      }, { confirm });
      results.push({ ok: true, docNumber: res.doc.docNumber, type: d.type, items: d.items.length });
    } catch (e) {
      results.push({ ok: false, key: d.key, error: e.message });
    }
  }
  return results;
}

/* ---------------- XML صورتحساب ---------------- */

export function exportInvoiceTaxXML(doc, { dateGregorian = '' } = {}) {
  const st = settings();
  const seller = st.company;
  const buyer = repo.party(doc.partyId) || {};
  const xml = invoiceToTaxXML({
    ...doc,
    ...doc.calc,
    sumGross: doc.calc.sumGross,
    totalDiscount: doc.calc.totalDiscount,
    totalNet: doc.calc.totalNet,
    totalVat: doc.calc.totalVat,
    total: doc.calc.total,
    paid: doc.calc.paid,
    balance: doc.calc.balance,
    taxUid: doc.taxUid,
  }, {
    seller, buyer, dateGregorian: dateGregorian || new Date(doc.date ? Date.now() : Date.now()).toISOString().slice(0, 10),
    currency: st.locale.displayUnit === 'rial' ? 'IRR' : 'IRR',
  });
  downloadXML(xml, `invoice-${doc.docNumber}.xml`);
  return xml;
}

/* ---------------- ابزار عمومی ---------------- */

export { listInternalBackups, restoreInternalBackup, storageInfo, toCSV, toXML, parseXML, parseCSV, csvToObjects, autoColumns, flattenRows, exportAll, importAll };

/* =================== ورود چک از CSV =================== */

const CHEQUE_CSV_HEADERS = {
  chequeNo: ['شماره چک', 'شماره', 'cheque_no', 'chequeno', 'no'],
  sayadId: ['شناسه صیاد', 'صیاد', 'sayad', 'sayadid', 'sayad_id'],
  kind: ['نوع', 'نوع چک', 'kind', 'direction'],
  partyCode: ['کد طرف', 'کد طرف حساب', 'کد مشتری', 'طرف', 'party_code', 'partycode'],
  amount: ['مبلغ', 'amount', 'مبلغ (ریال)'],
  issueDate: ['تاریخ صدور', 'صدور', 'issue_date', 'issuedate'],
  dueDate: ['سررسید', 'تاریخ سررسید', 'due_date', 'duedate', 'موعد'],
  bank: ['بانک', 'bank'],
  branch: ['شعبه', 'branch'],
  note: ['توضیح', 'یادداشت', 'شرح', 'note', 'memo'],
};

function findChequeCol(headers, key) {
  for (const c of CHEQUE_CSV_HEADERS[key] || [key]) {
    const hit = headers.find(hh => String(hh).trim().toLowerCase() === c.toLowerCase());
    if (hit) return hit;
  }
  return null;
}

function normalizeChequeKind(v) {
  const t = String(v || '').trim().toLowerCase();
  if (/پرداخت|payable|payment|^out$/.test(t)) return 'payable';
  if (/دریافت|receivable|receive|^in$/.test(t)) return 'receivable';
  return '';
}

function csvLine(cells) {
  return cells.map(c => /[",\n]/.test(String(c)) ? '"' + String(c).replace(/"/g, '""') + '"' : String(c)).join(',');
}

/**
 * تجزیه CSV چک‌ها (dry-run؛ بدون ثبت).
 * ستون‌های لازم: شماره چک، نوع (دریافتی/پرداختی)، کد طرف، مبلغ، سررسید
 * @returns {{rows:Array, errors:Array<{row:number,error:string}>}}
 */
export function parseChequesCSV(text) {
  const rows = csvToObjects(text);
  if (!rows.length) return { rows: [], errors: [{ row: 0, error: 'فایل خالی است' }] };
  const headers = Object.keys(rows[0]);
  const col = {};
  for (const k of Object.keys(CHEQUE_CSV_HEADERS)) col[k] = findChequeCol(headers, k);
  if (!col.chequeNo) return { rows: [], errors: [{ row: 0, error: 'ستون «شماره چک» یافت نشد' }] };
  if (!col.amount) return { rows: [], errors: [{ row: 0, error: 'ستون «مبلغ» یافت نشد' }] };
  if (!col.dueDate) return { rows: [], errors: [{ row: 0, error: 'ستون «سررسید» یافت نشد' }] };

  const errors = [];
  const out = [];
  rows.forEach((r, idx) => {
    const rowNo = idx + 2;
    const vals = {};
    for (const k of Object.keys(col)) vals[k] = col[k] ? normalizeValue(r[col[k]] || '') : '';
    if (!Object.values(vals).some(v => String(v).trim())) return; // ردیف خالی
    const chequeNo = String(vals.chequeNo || '').trim();
    const kind = normalizeChequeKind(vals.kind);
    const amount = toNumber(vals.amount);
    const issueDate = normalizeJDate(vals.issueDate);
    const dueDate = normalizeJDate(vals.dueDate);
    const partyCode = String(col.partyCode ? normalizeValue(r[col.partyCode] || '') : '').trim();
    const party = partyCode
      ? (query.first('parties', p => String(p.code || '').toLowerCase() === partyCode.toLowerCase())
         || query.first('parties', p => p.name === partyCode))
      : null;

    let bad = false;
    if (!chequeNo) { errors.push({ row: rowNo, error: 'شماره چک خالی است' }); bad = true; }
    if (!kind) { errors.push({ row: rowNo, error: 'نوع نامعتبر (انتظار: «دریافتی» یا «پرداختی»)' }); bad = true; }
    if (!(amount > 0)) { errors.push({ row: rowNo, error: 'مبلغ نامعتبر است' }); bad = true; }
    if (!dueDate) { errors.push({ row: rowNo, error: 'سررسید نامعتبر یا خالی است' }); bad = true; }
    if (issueDate && dueDate && dueDate < issueDate) { errors.push({ row: rowNo, error: 'سررسید پیش از تاریخ صدور است' }); bad = true; }
    if (!party) { errors.push({ row: rowNo, error: `طرف حساب «${partyCode || '—'}» یافت نشد` }); bad = true; }
    if (bad) return;
    out.push({
      kind, partyId: party.id, partyCode, partyName: party.name,
      chequeNo, sayadId: String(vals.sayadId || '').trim(), amount,
      issueDate: issueDate || dueDate, dueDate,
      bank: String(vals.bank || '').trim(), branch: String(vals.branch || '').trim(),
      note: String(vals.note || '').trim() || 'ورود از CSV',
    });
  });
  return { rows: out, errors };
}

/** ثبت چک‌های تجزیه‌شده — با وضعیت «در صندوق» (بدون اثر مالی تا پاس‌شدن) */
export function importCheques(parsedRows) {
  const results = [];
  for (const r of parsedRows) {
    try {
      const rec = addCheque({
        kind: r.kind, partyId: r.partyId, chequeNo: r.chequeNo, sayadId: r.sayadId,
        amount: r.amount, issueDate: r.issueDate, dueDate: r.dueDate,
        bank: r.bank, branch: r.branch, note: r.note, status: 'safe',
      });
      results.push({ ok: true, docNumber: rec.docNumber });
    } catch (e) {
      results.push({ ok: false, chequeNo: r.chequeNo, error: e.message });
    }
  }
  return results;
}

/** الگوی نمونه CSV چک‌ها (با BOM برای سازگاری اکسل) */
export function chequesCsvTemplate() {
  const head = ['شماره چک', 'شناسه صیاد', 'نوع', 'کد طرف', 'مبلغ', 'تاریخ صدور', 'سررسید', 'بانک', 'شعبه', 'توضیح'];
  const party = query.all('parties')[0];
  const sample = ['458812', '140533175520001', 'دریافتی', party ? party.code : 'C-1001', '850000000', '1405/07/01', '1405/09/15', 'ملت', 'شعبه بازار', 'بابت فاکتور فروش'];
  return '\uFEFF' + [csvLine(head), csvLine(sample)].join('\n');
}
