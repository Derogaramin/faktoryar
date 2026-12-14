/**
 * فاکتوریار — اتصال به سامانه مؤدیان (صورتحساب الکترونیکی)
 * ------------------------------------------------------------------
 * این ماژول سه کار انجام می‌دهد:
 *  ۱) ساخت «پیام رسمی صورتحساب» مطابق ساختار اعلامی سازمان امور مالیاتی
 *     (نسخه ۲/۳ طرح taxserver) با مبالغ به «ریال» و تاریخ میلادی ISO
 *  ۲) اعتبارسنجی پیش‌از ارسال (شناسه ملی/کد اقتصادی، خریدار، اقلام، جمع‌ها)
 *  ۳) صف ارسال (outbox): ارسال آنلاین با کلید API، یا ثبت «در انتظار» برای
 *     ارسال بعدی وقتی اتصال/پیکربندی در دسترس نیست — با امکان تلاش مجدد
 *
 * ⚠ اتصال واقعی نیازمند کلید API دریافتی از پنال مؤدیان (my.tax.gov.ir) و
 *   دسترسی شبکه از سمت کاربر است؛ در غیر این صورت صورتحساب‌ها در صف می‌مانند.
 */
import { settings, query, cmd, repo, touch, emit, log } from '../data/db.js';
import { toNumber, round } from '../utils/numbers.js';
import { jalaliToDate, jFormat } from '../utils/jalaali.js';
import { uid } from '../utils/helpers.js';
import { computeDoc } from '../domain/costing.js';

/* ---------------- پیکربندی ---------------- */

export function config() { return settings().mouodian || {}; }

export function setConfig(patch) {
  const cur = { ...config(), ...patch };
  // ذخیره در تنظیمات
  const st = settings();
  st.mouodian = cur;
  touch(true);
  emit('settings', st);
  return cur;
}

export function endpointUrl() {
  const c = config();
  const base = String(c.endpoint || 'https://api.tax.gov.ir').replace(/\/+$/, '');
  const ver = c.version === '3' ? 'v3' : 'v2';
  return `${base}/taxserver/api/taxpayer/${ver}/invoice`;
}

export function isConfigured() {
  const c = config();
  return !!c.enabled && !!c.apiKey;
}

/* ---------------- نگاشت‌ها ---------------- */

/** کدهای واحد مطابق فهرست رایج (UN/ECE Rec 20) */
const UNIT_CODES = {
  'عدد': 'EA', 'کیلوگرم': 'KGM', 'گرم': 'GRM', 'تن': 'TNE', 'متر': 'MTR',
  'سانتی‌متر': 'CMT', 'متر مربع': 'MTK', 'متر مکعب': 'MTQ', 'لیتر': 'LTR',
  'بسته': 'PA', 'کارتن': 'CT', 'جعبه': 'BX', 'دستگاه': 'EA', 'ساعت': 'HUR',
  'خدمت': 'E54', 'رول': 'RO', 'کیسه': 'BG', 'گالن': 'GLL',
};

/** روش‌های پرداخت به کد رسمی */
const PAY_METHODS = {
  cash: 'CASH', pos: 'CARD', transfer: 'TRANSFER', cheque: 'CHEQUE', credit: 'CREDIT', mixed: 'MIXED',
};

/** تبدیل مبلغ نمایشی به ریال (واحد رسمی سامانه مؤدیان) */
export function toRial(v) {
  const st = settings();
  const unit = st.locale?.displayUnit || 'toman';
  return round(toNumber(v) * (unit === 'toman' ? 10 : 1));
}

/** تاریخ شمسی → ISO میلادی با اختلاف ساعت ایران (+03:30) */
export function isoDate(jalaliStr, withTime = true) {
  const d = jalaliToDate(jalaliStr);
  if (!d) return '';
  const p = n => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  if (!withTime) return date;
  const now = new Date();
  return `${date}T${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}+03:30`;
}

/* ---------------- ساخت پیام رسمی ---------------- */

export function buildPayload(doc) {
  const c = config();
  const st = settings();
  const company = st.company;
  const party = repo.party(doc.partyId) || {};
  const calc = doc.calc || {};

  const details = (doc.items || []).map((it, i) => {
    const product = it.productId ? repo.product(it.productId) : null;
    const qty = toNumber(it.qty);
    return {
      rowId: String(i + 1),
      goodsServiceType: (product && product.type === 'service') || it.unit === 'خدمت' ? 2 : 1,
      commodityCode: String(it.code || (product && product.code) || '').trim(),
      description: it.name || '',
      quantity: qty,
      unitCode: UNIT_CODES[it.unit || (product && product.unit)] || 'EA',
      unitPriceGross: toRial(it.price),
      discountAmount: toRial(it.discountTotal),
      unitPriceNet: qty ? toRial(round(toNumber(it.net) / qty, 4)) : 0,
      amountGross: toRial(it.gross),
      amountNet: toRial(it.net),
      vatRate: toNumber(it.taxRate),
      amountVat: toRial(it.vat),
      amountOther: 0,
      amountTotal: toRial(it.total),
    };
  });

  // هزینه‌های جانبی (مانند حمل) به‌عنوان ردیف مجزا اضافه می‌شوند تا
  // جمع ردیف‌ها با مبلغ قابل پرداخت برابر باشد (الزام سامانه مؤدیان).
  const extraCostValue = toNumber(calc.extraCost);
  if (extraCostValue > 0) {
    const extraRow = {
      rowId: String(details.length + 1),
      goodsServiceType: 2, // خدمت
      commodityCode: '',
      description: (doc.extraCostLabel || 'هزینه‌های جانبی'),
      quantity: 1,
      unitCode: 'C62', // واحد بدون بعد (عدد)
      unitPriceGross: toRial(extraCostValue),
      discountAmount: 0,
      unitPriceNet: toRial(extraCostValue),
      amountGross: toRial(extraCostValue),
      amountNet: toRial(extraCostValue),
      vatRate: 0,
      amountVat: 0,
      amountOther: toRial(extraCostValue),
      amountTotal: toRial(extraCostValue),
    };
    details.push(extraRow);
  }

  const buyerType = party.type === 'supplier' ? 'S' : 'C';
  const payload = {
    version: c.version === '3' ? '3' : '2',
    invoiceType: doc.type === 'sale_return' ? 8 : 1,
    invoiceNumber: String(doc.docNumber || ''),
    invoiceReferenceId: String(doc.taxUid || ''),
    invoiceDate: isoDate(doc.date),
    currency: c.currency || 'IRR',
    seller: {
      tin: String(company.nationalId || c.sellerTin || ''),
      ein: String(company.economicCode || c.sellerEin || ''),
      name: String(company.name || ''),
      address: String(company.address || ''),
      postalCode: String(company.postalCode || ''),
      phone: String(company.phone || company.mobile || ''),
      mobile: String(company.mobile || ''),
    },
    buyer: {
      tin: String(party.nationalId || ''),
      ein: String(party.economicCode || ''),
      type: buyerType,
      name: String(party.name || ''),
      address: String(party.address || ''),
      postalCode: String(party.postalCode || ''),
      phone: String(party.phone || party.mobile || ''),
    },
    details,
    payments: toNumber(calc.paid) ? [{
      paymentMethod: PAY_METHODS[doc.paymentMethod] || 'CASH',
      amount: toRial(calc.paid),
      type: 1,
    }] : [],
    totals: {
      amountGross: toRial(calc.sumGross),
      amountDiscount: toRial(calc.totalDiscount),
      amountNet: toRial(calc.totalNet),
      amountVat: toRial(calc.totalVat),
      amountOther: toRial(calc.extraCost),
      amountPayable: toRial(calc.total),
    },
  };
  return payload;
}

/* ---------------- اعتبارسنجی ---------------- */

export function validate(doc) {
  const errors = [];
  const warns = [];
  const c = config();
  const st = settings();
  const party = repo.party(doc.partyId) || {};

  if (doc.type !== 'sale' && doc.type !== 'sale_return') errors.push('فقط فاکتور فروش و مرجوعی فروش قابل ارسال است');
  if (doc.status !== 'confirmed') errors.push('سند باید «تأییدشده» باشد');

  // فروشنده
  if (!st.company.nationalId && !c.sellerTin) errors.push('شناسه ملی فروشنده (TIN) در تنظیمات شرکت وارد نشده است');
  if (!st.company.economicCode && !c.sellerEin) warns.push('کد اقتصادی فروشنده (EIN) وارد نشده است');
  if (!st.company.name) errors.push('نام فروشنده در تنظیمات شرکت خالی است');
  if (!st.company.address) warns.push('نشانی فروشنده خالی است');
  if (!st.company.postalCode) warns.push('کد پستی فروشنده خالی است');

  // خریدار
  if (!party.name) errors.push('طرف حساب سند مشخص نشده است');
  if (!party.nationalId && !party.economicCode) warns.push('شناسه ملی/کد اقتصادی خریدار خالی است (برای اشخاص حقیقی کد ملی الزامی است)');
  if (party.nationalId && !/^\d{10}$/.test(String(party.nationalId))) errors.push('شناسه ملی خریدار باید ۱۰ رقم باشد');
  if (party.economicCode && !/^\d{11,14}$/.test(String(party.economicCode))) warns.push('کد اقتصادی خریدار معتبر به نظر نمی‌رسد');

  // اقلام
  if (!(doc.items || []).length) errors.push('سند بدون ردیف کالا است');
  (doc.items || []).forEach((it, i) => {
    if (!it.name) errors.push(`ردیف ${i + 1}: شرح کالا خالی است`);
    if (!toNumber(it.qty)) errors.push(`ردیف ${i + 1}: مقدار صفر است`);
    if (!it.code) warns.push(`ردیف ${i + 1}: کد کالا خالی است (commodityCode)`);
  });

  // جمع‌ها
  const calc = computeDoc(doc.items || [], {
    discountPercent: doc.calc?.discountPercent, discountAmount: doc.calc?.discountAmount,
    extraCost: doc.calc?.extraCost, paid: doc.calc?.paid, vatEnabled: true,
  });
  if (Math.abs(toNumber(calc.total) - toNumber(doc.calc?.total)) > 1) errors.push('جمع سند با محاسبه مجدد مطابقت ندارد');
  if (toNumber(doc.calc?.totalVat) < 0) errors.push('مالیات منفی است');

  // شناسه یکتا
  const ref = String(doc.taxUid || '');
  if (!/^\d{16,22}$/.test(ref)) warns.push('شناسه یکتای صورتحساب (taxUid) استاندارد ۲۲ رقمی نیست');

  // پیکربندی
  if (!c.enabled) warns.push('اتصال سامانه مؤدیان در تنظیمات فعال نیست');
  if (!c.apiKey) warns.push('کلید API مؤدیان تنظیم نشده است');

  return { errors, warns, ok: errors.length === 0 };
}

/* ---------------- صف ارسال (outbox) ---------------- */

export function outboxRecord(docId) {
  return query.all('outbox').filter(o => o.docId === docId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0] || null;
}

export function listOutbox({ status = '', q = '' } = {}) {
  let items = query.all('outbox');
  if (status) items = items.filter(o => o.status === status);
  if (q) {
    const s = String(q).toLowerCase();
    items = items.filter(o => (o.docNumber || '').toLowerCase().includes(s) || (o.payload?.invoiceReferenceId || '').includes(s));
  }
  return items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map(o => ({ ...o, statusLabel: { pending: 'در انتظار ارسال', sent: 'ارسال شده', failed: 'ناموفق' }[o.status] || o.status }));
}

export function enqueue(doc, status = 'pending', lastError = '') {
  const existing = outboxRecord(doc.id);
  const payload = buildPayload(doc);
  const rec = {
    id: existing ? existing.id : uid('obx_'),
    docId: doc.id,
    docNumber: doc.docNumber,
    docType: doc.type,
    payload,
    status,
    attempts: existing ? existing.attempts : 0,
    lastError,
    response: existing ? existing.response : null,
    referenceId: existing ? existing.referenceId : '',
    createdAt: existing ? existing.createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (existing) cmd.update('outbox', rec.id, rec, { silent: true });
  else cmd.add('outbox', rec, { silent: true });
  touch(true);
  emit('change:outbox', { action: 'enqueue', record: rec });
  return rec;
}

/** ارسال یک سند؛ در صورت نبود پیکربندی/شبکه در صف می‌ماند */
export async function send(doc, { force = false } = {}) {
  const v = validate(doc);
  if (!v.ok && !force) {
    const rec = enqueue(doc, 'failed', v.errors.join(' | '));
    log('اعتبارسنجی مؤدیان ناموفق', 'outbox', doc.id, v.errors[0]);
    return { ok: false, record: rec, validation: v };
  }
  if (!isConfigured()) {
    const rec = enqueue(doc, 'pending', 'پیکربندی سامانه مؤدیان کامل نیست (کلید API/فعال‌سازی)');
    return { ok: false, queued: true, record: rec, validation: v };
  }

  const rec = enqueue(doc, 'pending');
  rec.attempts = toNumber(rec.attempts) + 1;
  try {
    const res = await fetch(endpointUrl(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-API-Key': config().apiKey,
        'Accept': 'application/json',
      },
      body: JSON.stringify(rec.payload),
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* پاسخ غیرJSON */ }
    if (!res.ok || (data && data.ok === false)) {
      throw new Error((data && (data.message || data.error)) || `HTTP ${res.status}`);
    }
    cmd.update('outbox', rec.id, {
      status: 'sent',
      referenceId: (data && (data.referenceId || data.invoiceReferenceId || data.id)) || '',
      response: data || { raw: text.slice(0, 500) },
      lastError: '',
      attempts: rec.attempts,
      sentAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }, { silent: true });
    log('ارسال به سامانه مؤدیان', 'outbox', doc.id, doc.docNumber);
    touch(true);
    emit('change:outbox', { action: 'sent', id: rec.id });
    return { ok: true, record: query.find('outbox', rec.id), validation: v };
  } catch (e) {
    cmd.update('outbox', rec.id, {
      status: 'failed', lastError: e.message || String(e), attempts: rec.attempts,
      updatedAt: new Date().toISOString(),
    }, { silent: true });
    log('خطای ارسال به مؤدیان', 'outbox', doc.id, e.message);
    touch(true);
    emit('change:outbox', { action: 'failed', id: rec.id });
    return { ok: false, record: query.find('outbox', rec.id), validation: v, error: e.message };
  }
}

export async function retry(id) {
  const rec = query.find('outbox', id);
  if (!rec) throw new Error('رکورد صف یافت نشد');
  const doc = repo.document(rec.docId);
  if (!doc) throw new Error('سند اصلی یافت نشد');
  return send(doc, { force: true });
}

export async function retryAllPending() {
  const items = listOutbox({ status: 'pending' });
  const results = [];
  for (const o of items) {
    try { results.push(await retry(o.id)); } catch (e) { results.push({ ok: false, error: e.message }); }
  }
  return results;
}

export function removeOutbox(id) {
  const rec = query.find('outbox', id);
  if (!rec) return false;
  cmd.remove('outbox', id, { silent: true });
  log('حذف از صف مؤدیان', 'outbox', id, rec.docNumber);
  touch(true);
  emit('change:outbox', { action: 'remove', id });
  return true;
}

/** اسناد فروش تأییدشده که هنوز در صف نیستند */
export function pendingDocs() {
  return query.where('documents', d => d.status === 'confirmed' && (d.type === 'sale' || d.type === 'sale_return'))
    .filter(d => !outboxRecord(d.id))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

export function outboxStats() {
  const all = query.all('outbox');
  return {
    total: all.length,
    sent: all.filter(o => o.status === 'sent').length,
    pending: all.filter(o => o.status === 'pending').length,
    failed: all.filter(o => o.status === 'failed').length,
  };
}

export { UNIT_CODES, PAY_METHODS };
