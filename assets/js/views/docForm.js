/**
 * فاکتوریار — فرم صدور/ویرایش/مشاهده سند (فاکتور فروش، خرید، مرجوعی، پیش‌فاکتور)
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, settings, peekDocNumber } from '../data/db.js';
import { money, num, qty as qtyFmt, toNumber, round, numberToWords, percent } from '../utils/numbers.js';
import { jFormat } from '../utils/jalaali.js';
import { debounce, uid } from '../utils/helpers.js';
import { pageHeader, card, btn, iconBtn, confirmDialog, notify, datePicker, modal, L, emptyState } from '../ui/components.js';
import { computeDoc } from '../domain/costing.js';
import { saveDoc, getDoc, confirmDoc, cancelDoc, deleteDoc, duplicateDoc, convertProforma, docPayments, checkStock, DOC_TYPES } from '../domain/documents.js';
import { getStock, unitCost, availableQty, reservedQty } from '../domain/inventory.js';
import { activeVariants, hasVariants, variantSuffix, variantPrice, findByBarcode, expandProductForSale, effectivePrice } from '../domain/variants.js';
import * as hwBus from '../services/hardwareBus.js';
import { weightPrice } from '../services/hardware.js';
import { partyBalance } from '../domain/finance.js';
import { navigate } from '../router.js';
import { PAYMENT_METHODS } from '../data/defaults.js';
import { saveDraft, loadDraft, clearDraft } from '../data/store.js';
import { acquireLock, releaseLock, isLocked } from '../services/record-lock.js';
import { isDocumentLocked, lockDocument } from '../domain/doc-lock.js';
import { createInvoiceWizard } from '../ui/invoice-wizard.js';

const E = escapeHtml;

export default async function docFormView(params = {}) {
  const type = params.type || 'sale';
  const meta = DOC_TYPES[type] || DOC_TYPES.sale;
  const editId = params.edit || '';
  const viewId = params.view || params.id || '';

  // params.edit → حالت ویرایش (renderForm با سند موجود + قفل رکورد)
  // params.view / params.id → حالت نمایش (renderDetail)
  // هیچ‌کدام → سند جدید (renderForm با null)
  if (editId) return renderForm(type, meta, repo.document(editId), params);
  if (viewId) return renderDetail(viewId, type, meta);
  return renderForm(type, meta, null, params);
}

/* ================================================================== */
/*                         حالت نمایش سند                              */
/* ================================================================== */

async function renderDetail(docId, type, meta) {
  const doc = getDoc(docId);
  if (!doc) return notFoundPage(type);
  const st = settings();
  const page = h('div.page');
  const docLocked = isDocumentLocked(docId);
  const { invoiceHTML, printInvoice, exportPDF, preview } = await import('../services/print.js');
  const io = await import('../services/io.js');

  const payments = docPayments(doc.id);
  const party = repo.party(doc.partyId) || {};

  page.appendChild(pageHeader(`${meta.label} ${L(doc.docNumber)}`, {
    icon: meta.icon,
    subtitle: `${doc.partyName} — ${L(doc.date)} — ${doc.statusLabel}`,
    breadcrumb: [meta.label + '‌ها', doc.docNumber],
    actions: [
      btn('چاپ', { icon: 'print', variant: 'primary', onClick: () => printInvoice(doc.id) }),
      btn('دانلود PDF', { icon: 'download', variant: 'soft', onClick: async () => { await exportPDF(invoiceHTML(doc), `invoice-${doc.docNumber}`); notify.success('فایل PDF ساخته شد'); } }),
      btn('ویرایش', { icon: 'edit', variant: 'outline', onClick: () => navigate('doc-form', { type: doc.type, edit: doc.id }), disabled: docLocked, title: docLocked ? 'سند قفل شده است' : 'ویرایش' }),
      btn('کپی سند', { icon: 'copy', variant: 'ghost', onClick: () => { const c = duplicateDoc(doc.id); notify.success('کپی شد: ' + c.docNumber); navigate('doc-form', { type: c.type, view: c.id }); } }),
      btn('بازگشت به فهرست', { icon: 'back', variant: 'ghost', onClick: () => navigate(doc.type) }),
    ],
  }));

  // نوار خلاصه
  page.appendChild(h('div.doc-summary-strip', {}, [
    stripItem('مبلغ کل سند', money(doc.calc.total), 'primary'),
    stripItem('جمع خالص', money(doc.calc.totalNet), ''),
    stripItem('تخفیف', money(doc.calc.totalDiscount), doc.calc.totalDiscount ? 'warning' : ''),
    stripItem('مالیات', money(doc.calc.totalVat), ''),
    stripItem('پرداخت‌شده', money(doc.calc.paid), 'success'),
    stripItem('مانده', money(doc.calc.balance), doc.calc.balance > 0 ? 'danger' : 'success'),
  ]));

  // عملیات وضعیت
  const statusActions = [];
  if (doc.status === 'draft') {
    statusActions.push(btn('تأیید و ثبت نهایی', {
      icon: 'check', variant: 'success',
      onClick: async () => {
        const ok = await confirmDialog({ title: 'تأیید سند', message: 'با تأیید سند، گردش انبار و اثرات مالی ثبت می‌شود.', confirmText: 'تأیید سند' });
        if (!ok) return;
        try { confirmDoc(doc.id); lockDocument(doc.id); notify.success('سند تأیید و قفل شد'); navigate('doc-form', { type: doc.type, view: doc.id }); }
        catch (e) { notify.error(e.message); }
      },
    }));
  }
  if (doc.status === 'confirmed') {
    statusActions.push(btn('باطل‌سازی سند', {
      icon: 'x', variant: 'danger',
      onClick: async () => {
        const ok = await confirmDialog({ title: 'باطل‌سازی', message: 'اثرات انباری و مالی سند برگشت می‌خورد. ادامه می‌دهید؟', confirmText: 'باطل‌سازی', danger: true });
        if (!ok) return;
        cancelDoc(doc.id, 'ابطال توسط کاربر');
        notify.warn('سند باطل شد');
        navigate('doc-form', { type: doc.type, view: doc.id });
      },
    }));
  }
  if (doc.status === 'cancelled') {
    const { restoreDoc } = await import('../domain/documents.js');
    statusActions.push(btn('بازگردانی به پیش‌نویس', { icon: 'refresh', variant: 'soft', onClick: () => { restoreDoc(doc.id); notify.success('بازگردانی شد'); navigate('doc-form', { type: doc.type, view: doc.id }); } }));
  }
  if (doc.type === 'proforma' && doc.status !== 'cancelled') {
    statusActions.push(btn('تبدیل به فاکتور فروش', { icon: 'invoice', variant: 'primary', onClick: async () => { const d = convertProforma(doc.id); notify.success('فاکتور ایجاد شد: ' + d.docNumber); navigate('doc-form', { type: 'sale', view: d.id }); } }));
  }
  statusActions.push(btn('XML صورتحساب', {
    icon: 'file', variant: 'outline',
    onClick: () => {
      try { io.exportInvoiceTaxXML(doc); notify.success('فایل XML صورتحساب دانلود شد'); }
      catch (e) { notify.error(e.message); }
    },
  }));
  statusActions.push(btn('حذف سند', {
    icon: 'trash', variant: 'ghost',
    onClick: async () => {
      const ok = await confirmDialog({ title: 'حذف سند', message: 'سند برای همیشه حذف شود؟', confirmText: 'حذف', danger: true });
      if (!ok) return;
      try { deleteDoc(doc.id, true); notify.success('حذف شد'); navigate(doc.type); } catch (e) { notify.error(e.message); }
    },
  }));
  if (statusActions.length) page.appendChild(h('div.row-flex', {}, statusActions));

  // اطلاعات سند
  const infoCard = card('مشخصات سند', h('div.kv-list', {
    html: [
      kv('شماره سند', L(doc.docNumber)),
      kv('نوع سند', meta.label),
      kv('وضعیت', doc.statusLabel),
      kv('تاریخ سند', L(doc.date)),
      kv('تاریخ سررسید', doc.dueDate ? L(doc.dueDate) : '—'),
      kv('طرف حساب', E(doc.partyName)),
      kv('شناسه/کد ملی', L(E(party.nationalId || '—'))),
      kv('انبار', E(doc.warehouseName)),
      kv('روش تسویه', E((PAYMENT_METHODS.find(m => m.id === doc.paymentMethod) || {}).label || doc.paymentMethod || '—')),
      kv('حساب مالی', doc.accountId ? E(repo.accountName(doc.accountId)) : '—'),
      kv('شناسه یکتای مالیاتی', `<span class="mono small" dir="ltr">${E(doc.taxUid || '—')}</span>`),
      kv('ثبت‌کننده', E(doc.createdBy || '—')),
      kv('تعداد اقلام', L((doc.items || []).length)),
      kv('جمع مقدار', qtyFmt(doc.calc.totalQty)),
      doc.note ? kv('توضیحات', E(doc.note)) : '',
      doc.description ? kv('شرح', E(doc.description)) : '',
    ].filter(Boolean).join(''),
  }));
  page.appendChild(infoCard);

  // جدول اقلام
  const itemCols = [
    { key: 'i', label: '#', align: 'center', value: (r, i) => L(i + 1) },
    { key: 'code', label: 'کد', align: 'center', value: r => L(E(r.code || '—')) },
    { key: 'name', label: 'شرح کالا / خدمت', align: 'left', value: r => `<b>${E(r.name)}</b>${r.note ? `<div class="small mut">${E(r.note)}</div>` : ''}` },
    { key: 'unit', label: 'واحد', align: 'center', value: r => E(r.unit || '') },
    { key: 'qty', label: 'تعداد', align: 'right', value: r => qtyFmt(r.qty) },
    { key: 'price', label: 'فی', align: 'right', value: r => money(r.price, { noSymbol: true }) },
    { key: 'discountTotal', label: 'تخفیف', align: 'right', value: r => r.discountTotal ? money(r.discountTotal, { noSymbol: true }) : '—' },
    { key: 'net', label: 'مبلغ خالص', align: 'right', value: r => money(r.net, { noSymbol: true }) },
    { key: 'taxRate', label: 'نرخ مالیات', align: 'center', value: r => L(toNumber(r.taxRate)) + '٪' },
    { key: 'vat', label: 'مالیات', align: 'right', value: r => money(r.vat, { noSymbol: true }) },
    { key: 'total', label: 'جمع ردیف', align: 'right', value: r => `<b>${money(r.total, { noSymbol: true })}</b>` },
  ];
  page.appendChild(card('اقلام سند', buildItemsTable(itemCols, doc.items, doc.calc)));

  // سود سند (فقط فروش)
  if (doc.type === 'sale' || doc.type === 'sale_return') {
    let cogs = 0;
    for (const it of doc.items || []) {
      if (!it.productId) continue;
      const p = repo.product(it.productId);
      if (p && p.type === 'service') continue;
      cogs += Math.abs(toNumber(it.qty)) * unitCost(it.productId, doc.warehouseId, it.variantId || '');
    }
    const profit = round(doc.calc.totalNet - cogs);
    page.appendChild(card('تحلیل سود سند', h('div.kv-list', {
      html: [
        kv('درآمد (خالص)', money(doc.calc.totalNet)),
        kv('بهای تمام‌شده کالا', money(round(cogs))),
        kv('سود ناخالص سند', `<b style="color:${profit >= 0 ? 'var(--success)' : 'var(--danger)'}">${money(profit)}</b>`),
        kv('حاشیه سود', percent(safeMargin(profit, doc.calc.totalNet), 1)),
      ].join(''),
    })));
  }

  // تسویه‌ها
  if (payments.length) {
    page.appendChild(card('تسویه‌های انجام‌شده', h('table.dt', {
      html: `<thead><tr><th class="c">تاریخ</th><th class="c">نوع</th><th>حساب</th><th class="c">روش</th><th class="c">مرجع</th><th class="n">مبلغ</th></tr></thead>
      <tbody>${payments.map(f => `<tr>
        <td class="c num">${L(f.date)}</td>
        <td class="c">${E(f.type === 'receipt' ? 'دریافت' : f.type === 'payment' ? 'پرداخت' : f.type)}</td>
        <td>${E(f.accountId ? repo.accountName(f.accountId) : '—')}</td>
        <td class="c">${E((PAYMENT_METHODS.find(m => m.id === f.method) || {}).label || f.method || '—')}</td>
        <td class="c num">${L(E(f.reference || '—'))}</td>
        <td class="n num">${money(f.amount, { noSymbol: true })}</td></tr>`).join('')}</tbody>`,
    })));
  }

  // پیش‌نمایش چاپ
  page.appendChild(card('پیش‌نمایش برگه چاپی',
    h('div.invoice-preview-frame', { html: invoiceHTML(doc) }),
    {
      actions: [
        btn('چاپ', { icon: 'print', size: 'sm', variant: 'primary', onClick: () => printInvoice(doc.id) }),
        btn('PDF', { icon: 'download', size: 'sm', variant: 'soft', onClick: async () => { await exportPDF(invoiceHTML(doc), `invoice-${doc.docNumber}`); } }),
        btn('کاغذ A5', { size: 'sm', variant: 'ghost', onClick: () => preview(invoiceHTML(doc, { paper: 'A5' }), { title: 'پیش‌نمایش A5' }) }),
        btn('رسید ۸ سانتی‌متری', { size: 'sm', variant: 'ghost', onClick: () => preview(invoiceHTML(doc, { paper: '80mm' }), { title: 'پیش‌نمایش حرارتی' }) }),
      ],
    }));

  return page;
}

function stripItem(label, value, color = '') {
  const c = color ? ` style="color:var(--${color})"` : '';
  return h('div.dss-item', { html: `<span>${E(label)}</span><b${c}>${value}</b>` });
}
function kv(k, v) { return `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`; }
function safeMargin(a, b) { return b ? (a / b) * 100 : 0; }

function buildItemsTable(cols, items, calc) {
  const head = cols.map(c => `<th class="${c.align === 'left' ? 'l' : c.align === 'center' ? 'c' : 'n'}">${E(c.label)}</th>`).join('');
  const body = items.map((r, i) => `<tr>${cols.map(c => {
    const v = c.value ? c.value(r, i) : r[c.key];
    return `<td class="${c.align === 'left' ? 'l' : c.align === 'center' ? 'c' : 'n'}">${v ?? ''}</td>`;
  }).join('')}</tr>`).join('');
  const foot = `<tr>
    <td colspan="4" class="l b">جمع کل (${L(items.length)} قلم — ${qtyFmt(calc.totalQty)})</td>
    <td class="n">${money(calc.sumGross, { noSymbol: true })}</td>
    <td class="n">${money(calc.totalDiscount, { noSymbol: true })}</td>
    <td class="n">${money(calc.totalNet, { noSymbol: true })}</td>
    <td class="c">—</td>
    <td class="n">${money(calc.totalVat, { noSymbol: true })}</td>
    <td class="n b">${money(calc.total, { noSymbol: true })}</td>
  </tr>`;
  return h('div.dt-wrap', { html: `<div class="dt-scroll"><table class="dt"><thead><tr>${head}</tr></thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table></div>` });
}

function notFoundPage(type) {
  return h('div.page', {}, [
    card('سند یافت نشد', emptyState('سند مورد نظر وجود ندارد یا حذف شده است.', {
      icon: 'alert', action: btn('بازگشت به فهرست', { variant: 'primary', onClick: () => navigate(type || 'sale') }),
    })),
  ]);
}

/* ================================================================== */
/*                            فرم سند                                 */
/* ================================================================== */

function renderForm(type, meta, existing, params) {
  const st = settings();
  const page = h('div.page');
  const isNew = !existing;
  const partyType = meta.party === 'supplier' ? 'supplier' : 'customer';
  const parties = repo.parties(partyType);
  const warehouses = repo.warehouses();

  // قفل رکورد هنگام ویرایش (جلوگیری از ویرایش هم‌زمان در حالت چندکاربره)
  let lockHeld = false;
  let lockRefreshTimer = null;
  if (existing && existing.id) {
    if (isLocked('documents', existing.id)) {
      // سند توسط کاربر دیگری قفل شده — نمایش فقط‌خواندنی
      page.appendChild(h('div.lock-banner.warn-bar', { html: icon('lock') + ' این سند توسط کاربر دیگری در حال ویرایش است. تغییرات شما ذخیره نخواهد شد.' }));
    } else {
      acquireLock('documents', existing.id).then(ok => {
        if (!ok) {
          notify.warn('این سند توسط کاربر دیگری در حال ویرایش است.');
          page.insertBefore(h('div.lock-banner.warn-bar', { html: icon('lock') + ' سند توسط کاربر دیگری قفل شده است.' }), page.firstChild);
        } else {
          lockHeld = true;
          // تمدید قفل هر ۹۰ ثانیه (TTL سرور = ۱۲۰ ثانیه) با re-acquire
          lockRefreshTimer = setInterval(() => {
            acquireLock('documents', existing.id).catch(() => {
              if (lockHeld) { notify.warn('قفل منقضی شد. تغییرات شما ممکن است از دست برود.'); lockHeld = false; }
            });
          }, 90 * 1000);
        }
      }).catch(() => { /* در حالت محلی، قفل همیشه مجاز است */ });
    }
    // آزادسازی قفل هنگام خروج از صفحه
    const releaseDocLock = () => {
      if (lockRefreshTimer) { clearInterval(lockRefreshTimer); lockRefreshTimer = null; }
      if (lockHeld && existing && existing.id) {
        releaseLock('documents', existing.id);
        lockHeld = false;
      }
    };
    window.addEventListener('beforeunload', releaseDocLock, { once: true });
    window.addEventListener('hashchange', releaseDocLock, { once: true });
  }

  const state = {
    id: existing ? existing.id : '',
    docNumber: existing ? existing.docNumber : peekDocNumber(type),
    status: existing ? existing.status : 'draft',
    date: existing ? existing.date : jFormat(new Date()),
    dueDate: existing ? existing.dueDate : '',
    partyId: existing ? existing.partyId : (params.party || ''),
    warehouseId: existing ? existing.warehouseId : (params.warehouse || repo.defaultWarehouseId()),
    paymentMethod: existing ? existing.paymentMethod : (st.invoice.defaultPaymentMethod || 'cash'),
    accountId: existing ? existing.accountId : (repo.accounts().find(a => a.isDefault) || repo.accounts()[0] || {}).id || '',
    discountPercent: existing ? toNumber(existing.calc.discountPercent) : toNumber(st.invoice.defaultDiscount),
    discountAmount: existing ? toNumber(existing.calc.discountAmount) : 0,
    extraCost: existing ? toNumber(existing.calc.extraCost) : 0,
    extraCostLabel: existing ? existing.calc.extraCostLabel : 'هزینه حمل',
    paid: existing ? toNumber(existing.calc.paid) : 0,
    note: existing ? existing.note : (st.invoice.noteTemplate || ''),
    description: existing ? existing.description : '',
    vatEnabled: st.tax.vatEnabled,
    items: existing ? (existing.items || []).map(i => ({ ...i, rowId: i.rowId || uid('r') })) : [],
  };
  if (params.copyFrom) {
    const src = repo.document(params.copyFrom);
    if (src) state.items = (src.items || []).map(i => ({ ...i, rowId: uid('r') }));
  }

  const productIndex = buildProductIndex();
  const draftKey = `doc_${type}`;
  const draftStore = { timer: null };

  /* نوار بازیابی پیش‌نویس (فقط برای سند جدید) */
  function draftRestoreBar() {
    if (!isNew) return null;
    const d = loadDraft(draftKey);
    if (!d || !(d.items || []).length) return null;
    const bar = h('div.alert-box.a-info');
    bar.innerHTML = `<span class="ab-ic">${icon('history', 18)}</span>
      <span class="ab-text">یک پیش‌نویس ذخیره‌نشده از ${L(d.savedAtFa || '')} یافت شد (${L((d.items || []).length)} ردیف). می‌توانید آن را بازیابی کنید.</span>`;
    const acts = h('div.row-flex', {}, [
      btn('بازیابی پیش‌نویس', { icon: 'refresh', variant: 'primary', size: 'sm', onClick: () => {
        Object.assign(state, {
          items: (d.items || []).map(i => ({ ...i, rowId: i.rowId || uid('r') })),
          partyId: d.partyId || state.partyId,
          warehouseId: d.warehouseId || state.warehouseId,
          discountPercent: d.discountPercent || 0,
          discountAmount: d.discountAmount || 0,
          extraCost: d.extraCost || 0,
          paid: d.paid || 0,
          note: d.note || '',
          description: d.description || '',
        });
        bar.remove();
        renderItems(); updateTotals(); updatePartyInfo();
        notify.success('پیش‌نویس بازیابی شد');
      } }),
      btn('حذف پیش‌نویس', { icon: 'trash', variant: 'ghost', size: 'sm', onClick: () => { clearDraft(draftKey); bar.remove(); } }),
    ]);
    bar.appendChild(acts);
    return bar;
  }

  /* ذخیره خودکار پیش‌نویس (debounce) */
  function scheduleDraftSave() {
    if (!isNew) return;
    clearTimeout(draftStore.timer);
    draftStore.timer = setTimeout(() => {
      if (!state.items.length && !state.partyId) { clearDraft(draftKey); return; }
      saveDraft(draftKey, { ...state, savedAt: new Date().toISOString(), savedAtFa: jFormat(new Date(), true) });
    }, 700);
  }

  // افزودن خودکار کالای درخواست‌شده از طریق پارامتر (مثلاً «فروش سریع این کالا»)
  if (params.product && !existing) {
    const p0 = repo.product(params.product);
    if (p0) {
      state.items.push({
        rowId: uid('r'), productId: p0.id, code: p0.code || '', name: p0.name, unit: p0.unit || '',
        qty: 1, price: type === 'purchase' ? toNumber(p0.purchasePrice) : toNumber(p0.salePrice),
        cost: toNumber(p0.purchasePrice), discountPercent: 0, discountAmount: 0,
        taxRate: toNumber(p0.taxRate, st.tax.vatRate), note: '',
      });
    }
  }
  // افزودن خودکار طرف حساب از پارامتر
  if (params.party && !existing && !state.partyId) state.partyId = params.party;

  /* ---------- سربرگ ---------- */
  page.appendChild(pageHeader(`${existing ? 'ویرایش' : 'صدور'} ${meta.label}`, {
    icon: meta.icon,
    subtitle: existing ? `شماره ${L(state.docNumber)} — وضعیت: ${E({ draft: 'پیش‌نویس', confirmed: 'تأییدشده', cancelled: 'باطل‌شده' }[state.status])}` : 'شماره سند به‌صورت خودکار اختصاص می‌یابد',
    breadcrumb: [meta.label + '‌ها', existing ? 'ویرایش' : 'سند جدید'],
    actions: [btn('انصراف', { icon: 'back', variant: 'ghost', onClick: () => navigate(type) })],
  }));

  const dBar = draftRestoreBar();
  if (dBar) page.appendChild(dBar);

  const headCard = card('مشخصات سند', h('div.doc-head-form'));
  const headGrid = headCard.querySelector('.doc-head-form');
  const dateEl = datePicker({ value: state.date });
  const dueEl = datePicker({ value: state.dueDate });
  dueEl.dataset.dateValue = state.dueDate;
  dueEl.querySelector('input').value = state.dueDate;

  headGrid.append(
    fieldWrap('شماره سند', h('input.inp', { value: L(state.docNumber), readonly: true, title: 'به‌صورت خودکار تولید می‌شود' })),
    fieldWrap('تاریخ سند', dateEl, true),
    fieldWrap('تاریخ سررسید', dueEl),
    fieldWrap(`${meta.party === 'supplier' ? 'تأمین‌کننده' : 'مشتری'} *`, selectEl(parties.map(p => ({ id: p.id, label: `${p.name}${p.code ? ' (' + p.code + ')' : ''}` })), state.partyId, 'انتخاب کنید…', v => { state.partyId = v; updatePartyInfo(); }), true),
    fieldWrap('انبار', selectEl(warehouses.map(w => ({ id: w.id, label: w.name })), state.warehouseId, 'انتخاب انبار', v => { state.warehouseId = v; renderItems(); })),
    fieldWrap('روش تسویه', selectEl(PAYMENT_METHODS, state.paymentMethod, '', v => { state.paymentMethod = v; })),
    fieldWrap('حساب مالی', selectEl(repo.accounts().map(a => ({ id: a.id, label: a.name })), state.accountId, '—', v => { state.accountId = v; })),
  );
  const partyInfo = h('div.party-info');
  headGrid.appendChild(partyInfo);
  page.appendChild(headCard);

  function updatePartyInfo() {
    const p = repo.party(state.partyId);
    if (!p) { partyInfo.innerHTML = ''; return; }
    const bal = partyBalance(p.id);
    partyInfo.innerHTML = `
      <div class="tip-box" style="grid-column:1/-1;margin-top:2px">
        ${icon('user', 17)}
        <div>
          <b>${E(p.name)}</b> — ${E(partyType === 'supplier' ? 'تأمین‌کننده' : 'مشتری')}
          ${p.mobile ? ` • <span dir="ltr">${L(p.mobile)}</span>` : ''}
          ${p.nationalId ? ` • شناسه ملی: ${L(p.nationalId)}` : ''}
          <br>مانده حساب: <b style="color:${bal > 0 ? 'var(--danger)' : 'var(--success)'}">${money(bal)}</b>
          ${toNumber(p.creditLimit) ? ` • سقف اعتبار: ${money(p.creditLimit)} • مصرف: ${percent((bal / toNumber(p.creditLimit)) * 100, 0)}` : ''}
        </div>
      </div>`;
  }
  updatePartyInfo();

  /* ---------- ردیف‌های اقلام ---------- */
  const itemsCard = card('اقلام سند', h('div'), {
    actions: [
      btn('افزودن ردیف', { icon: 'plus', size: 'sm', variant: 'primary', onClick: () => addItem() }),
      btn('اسکن بارکد', { icon: 'barcode', size: 'sm', variant: 'soft', title: 'بارکدخوان را فعال کنید یا دستی وارد کنید', onClick: openScanBox }),
      btn('وزن از ترازو', { icon: 'scale', size: 'sm', variant: 'soft', title: 'آخرین وزن پایدار ترازو را در ردیف جاری می‌گذارد', onClick: applyScaleWeight }),
      btn('افزودن از سبد پر فروش', { icon: 'star', size: 'sm', variant: 'ghost', onClick: showQuickAdd }),
      btn('پاک‌کردن ردیف‌ها', { icon: 'trash', size: 'sm', variant: 'ghost', onClick: async () => {
        if (!state.items.length) return;
        const ok = await confirmDialog({ title: 'پاک‌کردن ردیف‌ها', message: 'همه ردیف‌های سند حذف شوند؟', danger: true, confirmText: 'حذف همه' });
        if (ok) { state.items = []; renderItems(); }
      } }),
    ],
  });
  const itemsBody = itemsCard.querySelector('.card-body');
  page.appendChild(itemsCard);

  // گوش‌دادن به بارکدخوان تا وقتی این فرم روی صفحه است.
  // روتر رویداد view:destroy ندارد؛ بنابراین پس از رندر «نمای بعدی» خود را جدا می‌کنیم
  // تا گوش‌دهنده به فرم قدیمی نشتی نکند و ردیف تکراری اضافه نشود.
  document.addEventListener('hw-scan', onScanEvent);
  function cleanupScan() {
    document.removeEventListener('hw-scan', onScanEvent);
    document.removeEventListener('view-rendered', onNextView);
  }
  function onNextView() { cleanupScan(); }
  // با یک تأخیر صفر، رندرِ همین نما را رد می‌کنیم (وگرنه بلافاصله جدا می‌شد)
  setTimeout(() => document.addEventListener('view-rendered', onNextView), 0);

  /**
   * فهرست جست‌وجوی کالاها — تنوع‌آگاه.
   * کالای دارای تنوع به چند ردیف (یکی به ازای هر تنوع فعال) گسترش می‌یابد
   * تا کاربر مستقیماً «کفش ورزشی — سایز ۴۱» را انتخاب کند.
   */
  /* ================= سخت‌افزار: بارکدخوان و ترازو ================= */

  /** اسکن بارکد → افزودن/افزایش ردیف مطابق */
  function onScanEvent(e) {
    const d = e.detail || {};
    if (!d || !d.code) return;
    const cfg = hwBus.hwSettings().barcode;
    if (!cfg.enabled || !cfg.autoAddToInvoice) return;
    if (!d.product) {
      if (cfg.unknownAction === 'notify') notify.warn(`بارکد ناشناخته: ${d.code}`);
      else if (cfg.unknownAction === 'create') offerCreateProduct(d.code);
      return;
    }
    addScanned(d.product, d.variant, toNumber(cfg.autoQty, 1) || 1);
  }

  /** افزودن کالای اسکن‌شده؛ اگر قبلاً در سند بود، تعدادش یکی زیاد می‌شود */
  function addScanned(product, variant, qty = 1) {
    const vid = variant ? variant.id : '';
    const existing = state.items.find(i => i.productId === product.id && (i.variantId || '') === vid);
    if (existing) {
      existing.qty = round(toNumber(existing.qty) + toNumber(qty), 4);
      renderItems(); updateTotals();
      notify.success(`${product.name}${variant ? ' — ' + (variantSuffix(variant) || variant.name) : ''} → تعداد ${qtyFmt(existing.qty)}`);
    } else {
      const idx = productIndex.find(x => x.p.id === product.id && (x.variantId || '') === vid);
      if (idx) addItemFromIndex(idx, toNumber(qty, 1));
      else addItem({
        productId: product.id, variantId: vid,
        variantName: variant ? (variantSuffix(variant) || variant.name) : '',
        code: (variant && variant.sku) || product.code || '', name: product.name,
        displayName: variant ? `${product.name} — ${variantSuffix(variant) || variant.name}` : product.name,
        unit: (variant && variant.unit) || product.unit || '', qty: toNumber(qty, 1),
        price: type === 'purchase' ? variantPrice(product, variant, 'purchase') : variantPrice(product, variant, 'sale'),
        cost: variantPrice(product, variant, 'purchase'),
        taxRate: toNumber(variant && variant.taxRate !== null && variant.taxRate !== undefined ? variant.taxRate : product.taxRate, st.tax.vatRate),
        weight: toNumber(variant && variant.weight ? variant.weight : product.weight),
      });
      notify.success(`افزوده شد: ${product.name}${variant ? ' — ' + (variantSuffix(variant) || variant.name) : ''}`);
    }
    scheduleDraftSave();
  }

  function offerCreateProduct(code) {
    const m = modal({
      title: 'بارکد ناشناخته', size: 'sm',
      content: h('div.tip-box', { html: `${icon('info', 16)}<div>کد <b dir="ltr">${E(code)}</b> در کالاها یافت نشد.<br>می‌توانید همین حالا کالای جدید بسازید.</div>` }),
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => m.close() }),
        btn('ساخت کالای جدید', { icon: 'plus', variant: 'primary', onClick: () => { m.close(); navigate('products', { new: 1, barcode: code }); } }),
      ],
    });
  }

  /** جعبه ورود دستی بارکد (وقتی دستگاه در دسترس نیست) */
  function openScanBox() {
    const inp = h('input.inp', { type: 'text', dir: 'ltr', placeholder: 'بارکد یا کد کالا/تنوع…', autocomplete: 'off' });
    const out = h('div.hw-scan-out');
    function doScan() {
      const code = inp.value.trim();
      if (!code) return;
      const r = hwBus.handleScan(code, { source: 'form' });
      if (r.product) { addScanned(r.product, r.variant, 1); out.innerHTML = `<div class="hw-scan-ok">${icon('check', 15)}<span>${E(r.product.name)}${r.variant ? ' — ' + E(variantSuffix(r.variant) || r.variant.name) : ''}</span></div>`; inp.value = ''; }
      else out.innerHTML = `<div class="hw-scan-bad">${icon('alert', 15)}<span>کالایی با این بارکد یافت نشد</span></div>`;
      inp.focus();
    }
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doScan(); } });
    const m = modal({
      title: 'اسکن بارکد', size: 'sm',
      content: h('div', {}, [
        h('div.tip-box', { html: `${icon('barcode', 16)}<div>اگر بارکدخوان USB وصل است، کافی است نشانگر را روی فاکتور بگذارید و اسکن کنید — سامانه خودش اضافه می‌کند. اینجا هم می‌توانید دستی وارد کنید.</div>` }),
        inp, out,
      ]),
      footer: [btn('بستن', { variant: 'ghost', onClick: () => m.close() }), btn('افزودن', { icon: 'plus', variant: 'primary', onClick: doScan })],
    });
    setTimeout(() => inp.focus(), 80);
  }

  /** گذاشتن آخرین وزن پایدار ترازو در ردیف جاری (یا آخرین ردیف) */
  function applyScaleWeight() {
    const w = hwBus.lastWeight({ requireStable: true });
    if (!w) { notify.warn('وزن پایداری از ترازو خوانده نشده است — از بخش «اتصال سخت‌افزار» وزن را ثبت کنید.'); return; }
    const idx = state.items.length ? state.items.length - 1 : -1;
    if (idx < 0) {
      // ردیف جدید: واحد کالا از تنظیمات پیش‌فرض یا ترازو استفاده می‌شود
      const defaultUnit = st.inventory.unit || 'کیلوگرم';
      addItem({ name: 'کالای وزنی', qty: w.kg || w.weight, unit: defaultUnit });
      notify.success(`وزن ${qtyFmt(w.weight)} ${w.unit} در ردیف جدید گذاشته شد`);
      updateTotals();
      return;
    }
    const it = state.items[idx];
    const cfg = hwBus.hwSettings().scale;
    const val = cfg.priceMode === 'perUnit' ? toNumber(w.weight) : toNumber(w.kg || w.weight);
    it.qty = round(val, 3);
    // اگر فی خالی بود و کالا وزنی است، مبلغ از وزن × فی محاسبه می‌شود
    if (!toNumber(it.price) && toNumber(it.weight)) it.price = weightPrice(val, toNumber(it.weight), toNumber(cfg.roundAmountTo, 1));
    renderItems(); updateTotals();
    notify.success(`وزن ${qtyFmt(val)} در ردیف ${L(idx + 1)} گذاشته شد`);
  }

  function buildProductIndex() {
    const out = [];
    for (const p of repo.activeProducts()) {
      if (hasVariants(p)) {
        for (const v of activeVariants(p)) {
          out.push({
            p, v, variantId: v.id,
            label: `${p.name} — ${variantSuffix(v) || v.name}`,
            key: `${p.code || ''} ${p.name} ${p.barcode || ''} ${v.name || ''} ${v.sku || ''} ${v.barcode || ''} ${Object.values(v.attrs || {}).join(' ')}`.toLowerCase(),
            price: type === 'purchase' ? variantPrice(p, v, 'purchase') : variantPrice(p, v, 'sale'),
            stock: getStock(p.id, state.warehouseId, v.id),
          });
        }
      } else {
        out.push({
          p, v: null, variantId: '',
          label: p.name,
          key: `${p.code || ''} ${p.name} ${(p.barcode || '')}`.toLowerCase(),
          price: type === 'purchase' ? toNumber(p.purchasePrice) : toNumber(p.salePrice),
          stock: getStock(p.id, state.warehouseId),
        });
      }
    }
    return out;
  }

  function addItem(data = {}) {
    state.items.push({
      rowId: uid('r'),
      productId: data.productId || '',
      variantId: data.variantId || '',
      variantName: data.variantName || '',
      code: data.code || '',
      name: data.name || '',
      displayName: data.displayName || data.name || '',
      unit: data.unit || '',
      qty: data.qty !== undefined ? data.qty : 1,
      price: data.price !== undefined ? data.price : 0,
      cost: data.cost !== undefined ? data.cost : 0,
      discountPercent: data.discountPercent || 0,
      discountAmount: data.discountAmount || 0,
      taxRate: data.taxRate !== undefined ? data.taxRate : toNumber(st.tax.vatRate),
      weight: data.weight !== undefined ? data.weight : 0,
      note: data.note || '',
    });
    renderItems();
    const rows = itemsBody.querySelectorAll('tbody tr');
    const last = rows[rows.length - 1];
    if (last) {
      const focusEl = last.querySelector('.qty-inp') || last.querySelector('.name-inp');
      focusEl && focusEl.focus();
      // jsdom و برخی محیط‌ها scrollIntoView ندارند — باید بی‌صدا رد شود
      if (typeof last.scrollIntoView === 'function') last.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  /** افزودن ردیف از یک ورودی فهرست جست‌وجو (کالا یا تنوع خاص) */
  function addItemFromIndex(x, qty = 1) {
    const p = x.p, v = x.v;
    addItem({
      productId: p.id,
      variantId: v ? v.id : '',
      variantName: v ? (variantSuffix(v) || v.name) : '',
      code: (v && v.sku) || p.code || '',
      name: p.name,
      displayName: x.label,
      unit: (v && v.unit) || p.unit || '',
      qty,
      price: x.price,
      cost: variantPrice(p, v, 'purchase'),
      taxRate: toNumber(v && v.taxRate !== null && v.taxRate !== undefined ? v.taxRate : p.taxRate, st.tax.vatRate),
      weight: toNumber(v && v.weight ? v.weight : p.weight),
    });
  }

  function showQuickAdd() {
    const popular = productIndex
      .filter(x => x.p.type !== 'service')
      .sort((a, b) => toNumber(b.price) - toNumber(a.price))
      .slice(0, 60);
    const q = h('input.inp', { type: 'text', placeholder: 'جست‌وجوی کالا…' });
    const list = h('div.mini-list');
    function draw(term = '') {
      const t = String(term).toLowerCase();
      const items = popular.filter(x => !t || x.key.includes(t)).slice(0, 30);
      list.innerHTML = '';
      if (!items.length) { list.appendChild(emptyState('کالایی یافت نشد')); return; }
      items.forEach(x => {
        const price = x.price;
        const img = (x.v && x.v.images && x.v.images[0]) || ((x.p.images && x.p.images[0] && x.p.images[0].dataUrl) || '');
        list.appendChild(h('div.mini-item', {
          onclick: () => { addItemFromIndex(x); m.close(); },
          html: `<span class="mi-ic">${img ? `<img src="${E(img)}" alt=""/>` : icon('tag', 15)}</span>
                 <span class="mi-body"><b>${E(x.label)}</b>
                   <small>${L(E(x.v && x.v.sku ? x.v.sku : (x.p.code || '')))} • موجودی: ${qtyFmt(x.stock.qty)} ${E((x.v && x.v.unit) || x.p.unit || '')}</small></span>
                 <span class="mi-side">${money(price)}</span>`,
        }));
      });
    }
    q.addEventListener('input', () => draw(q.value));
    draw();
    const m = modal({ title: 'افزودن سریع کالا', size: 'md', content: h('div', {}, [q, h('div', { style: 'max-height:52vh;overflow:auto;margin-top:10px' }, [list])]) });
    setTimeout(() => q.focus(), 80);
  }

  function renderItems() {
    itemsBody.innerHTML = '';
    if (!state.items.length) {
      itemsBody.appendChild(emptyState('ردیفی اضافه نشده است — از «افزودن ردیف» یا جست‌وجوی کالا شروع کنید.', {
        icon: 'cart',
        action: btn('افزودن اولین ردیف', { variant: 'primary', icon: 'plus', onClick: () => addItem() }),
      }));
      updateTotals();
      return;
    }

    const wrap = h('div.items-table-wrap');
    const table = h('table.items');
    const isPurchase = type === 'purchase' || type === 'purchase_return';
    table.innerHTML = `<thead><tr>
      <th class="col-num">#</th>
      <th class="col-code">کد کالا</th>
      <th class="col-name">شرح کالا / خدمت *</th>
      <th class="col-var">تنوع</th>
      <th class="col-unit">واحد</th>
      <th class="col-qty">تعداد *</th>
      <th class="col-price">فی (${E(st.locale.currency)}) *</th>
      <th class="col-disc">تخفیف ٪</th>
      <th class="col-disc">تخفیف مبلغ</th>
      <th class="col-tax">مالیات ٪</th>
      <th class="col-total">جمع ردیف</th>
      <th class="col-act"></th>
    </tr></thead>`;
    const tbody = h('tbody');
    table.appendChild(tbody);

    state.items.forEach((it, idx) => {
      const tr = h('tr');
      tr.dataset.row = it.rowId;
      const rowProduct = it.productId ? repo.product(it.productId) : null;
      const stock = it.productId ? getStock(it.productId, state.warehouseId, it.variantId || '') : null;
      const isService = rowProduct ? rowProduct.type === 'service' : false;
      const oversell = type === 'sale' && stock && !isService && toNumber(it.qty) > stock.qty;

      // #
      tr.appendChild(td(h('span.num', { text: L(idx + 1) })));
      // کد
      const codeInp = h('input.inp.code-inp', { value: it.code || '', placeholder: 'کد/بارکد', 'aria-label': 'کد کالا' });
      codeInp.addEventListener('change', () => onCodeChange(idx, codeInp.value));
      codeInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); onCodeChange(idx, codeInp.value); } });
      tr.appendChild(td(codeInp));
      // نام با autocomplete
      const nameCell = h('td');
      const acWrap = h('div.autocomplete');
      const nameInp = h('input.inp.name-inp', { value: it.variantName ? `${it.name} — ${it.variantName}` : (it.name || ''), placeholder: 'نام کالا را بنویسید یا کد/بارکد را اسکن کنید…', 'aria-label': 'شرح کالا' });
      acWrap.appendChild(nameInp);
      nameCell.appendChild(acWrap);
      tr.appendChild(nameCell);
      // تنوع (فقط برای کالاهای متغیر)
      tr.appendChild(td(buildVariantSelect(it, rowProduct, idx)));
      // واحد
      tr.appendChild(td(h('input.inp', { value: it.unit || '', placeholder: '—', 'aria-label': 'واحد' }, [['input', e => { it.unit = e.target.value; }]])));
      // تعداد
      const qtyInp = h('input.inp.qty-inp', { value: String(it.qty), inputmode: 'decimal', 'aria-label': 'تعداد' });
      qtyInp.addEventListener('input', debounce(() => { it.qty = toNumber(qtyInp.value); updateRowTotals(); updateTotals(); }, 120));
      qtyInp.addEventListener('focus', () => qtyInp.select());
      const qtyTd = td(qtyInp);
      if (stock && !isService) {
        const reserved = reservedQty(it.productId, it.variantId || '');
        const avail = availableQty(it.productId, state.warehouseId, it.variantId || '');
        const hint = h('span.stock-hint' + (oversell ? '.warn' : ''), {
          text: `موجودی: ${qtyFmt(stock.qty)}` + (reserved > 0 ? ` • قابل فروش: ${qtyFmt(avail)}` : ''),
        });
        hint.title = reserved > 0
          ? `موجودی انبار: ${stock.qty}\nرزروشده در پیش‌نویس‌ها: ${reserved}\nقابل فروش: ${avail}`
          : `موجودی انبار: ${stock.qty}`;
        qtyTd.appendChild(hint);
      }
      tr.appendChild(qtyTd);
      if (oversell) tr.classList.add('has-error');
      // فی
      const priceInp = h('input.inp', { value: String(it.price), inputmode: 'decimal', 'aria-label': 'فی' });
      priceInp.addEventListener('input', debounce(() => { it.price = toNumber(priceInp.value); updateRowTotals(); updateTotals(); }, 120));
      priceInp.addEventListener('focus', () => priceInp.select());
      tr.appendChild(td(priceInp));
      // تخفیف درصد
      const dpInp = h('input.inp', { value: String(it.discountPercent || ''), inputmode: 'decimal', placeholder: '۰', 'aria-label': 'تخفیف درصد' });
      dpInp.addEventListener('input', debounce(() => { it.discountPercent = toNumber(dpInp.value); updateRowTotals(); updateTotals(); }, 120));
      tr.appendChild(td(dpInp));
      // تخفیف مبلغ
      const daInp = h('input.inp', { value: String(it.discountAmount || ''), inputmode: 'decimal', placeholder: '۰', 'aria-label': 'تخفیف مبلغ' });
      daInp.addEventListener('input', debounce(() => { it.discountAmount = toNumber(daInp.value); updateRowTotals(); updateTotals(); }, 120));
      tr.appendChild(td(daInp));
      // مالیات
      const taxInp = h('input.inp', { value: String(it.taxRate ?? ''), inputmode: 'decimal', 'aria-label': 'نرخ مالیات' });
      taxInp.addEventListener('input', debounce(() => { it.taxRate = toNumber(taxInp.value); updateRowTotals(); updateTotals(); }, 120));
      tr.appendChild(td(taxInp));
      // جمع ردیف
      const totalCell = h('td.cell-total.num', { text: '—' });
      totalCell.dataset.total = '1';
      tr.appendChild(totalCell);
      // حذف
      tr.appendChild(td(iconBtn('trash', 'حذف ردیف', () => { state.items.splice(idx, 1); renderItems(); }, 'danger')));

      //autocomplete روی نام
      attachAutocomplete(nameInp, acWrap, (x) => {
        const p = x.p || x, vr = x.v || null;
        it.productId = p.id;
        it.variantId = vr ? vr.id : '';
        it.variantName = vr ? (variantSuffix(vr) || vr.name) : '';
        it.code = (vr && vr.sku) || p.code || '';
        it.name = p.name;
        it.displayName = x.label || p.name;
        it.unit = (vr && vr.unit) || p.unit || '';
        it.price = x.price !== undefined ? x.price : (type === 'purchase' ? variantPrice(p, vr, 'purchase') : variantPrice(p, vr, 'sale'));
        it.cost = variantPrice(p, vr, 'purchase');
        it.taxRate = toNumber(vr && vr.taxRate !== null && vr.taxRate !== undefined ? vr.taxRate : p.taxRate, st.tax.vatRate);
        it.weight = toNumber(vr && vr.weight ? vr.weight : p.weight);
        if (!toNumber(it.qty)) it.qty = 1;
        renderItems();
      });
      nameInp.addEventListener('input', debounce(() => {
        it.name = nameInp.value;
        if (!nameInp.value) { it.productId = ''; it.code = ''; }
        updateTotals();
      }, 200));

      tbody.appendChild(tr);
    });

    // جمع‌های پایین جدول
    const tfoot = h('tfoot');
    tfoot.innerHTML = `<tr>
      <td colspan="10" class="l b" data-sum-label>جمع کل</td>
      <td class="n b" data-sum-total>—</td><td></td></tr>`;
    table.appendChild(tfoot);
    wrap.appendChild(table);
    itemsBody.appendChild(wrap);
    updateRowTotals();
    updateTotals();
  }

  function td(node) { const c = h('td'); c.appendChild(node.nodeType ? node : h('span', { text: String(node) })); return c; }

  /**
   * انتخاب‌گر تنوع برای یک ردیف.
   * کالای بدون تنوع → برچسب «—»؛ کالای متغیر → dropdown با موجودی و قیمت هر تنوع.
   */
  function buildVariantSelect(it, product, idx) {
    if (!product || !hasVariants(product)) return h('span.mut', { text: '—' });
    const vs = activeVariants(product);
    const sel = h('select.inp.ve-row-select', { 'aria-label': 'تنوع کالا' });
    sel.appendChild(h('option', { value: '', text: '— انتخاب تنوع —', selected: !it.variantId }));
    vs.forEach(v => {
      const st = getStock(product.id, state.warehouseId, v.id);
      const price = type === 'purchase' ? variantPrice(product, v, 'purchase') : variantPrice(product, v, 'sale');
      const label = `${variantSuffix(v) || v.name} • ${qtyFmt(st.qty)} • ${money(price, { noSymbol: true })}`;
      sel.appendChild(h('option', { value: v.id, text: label, selected: it.variantId === v.id }));
    });
    sel.addEventListener('change', () => {
      const v = vs.find(x => x.id === sel.value) || null;
      it.variantId = v ? v.id : '';
      it.variantName = v ? (variantSuffix(v) || v.name) : '';
      it.displayName = v ? `${product.name} — ${it.variantName}` : product.name;
      it.code = (v && v.sku) || product.code || '';
      it.unit = (v && v.unit) || product.unit || '';
      it.price = v ? (type === 'purchase' ? variantPrice(product, v, 'purchase') : variantPrice(product, v, 'sale')) : (type === 'purchase' ? toNumber(product.purchasePrice) : toNumber(product.salePrice));
      it.cost = variantPrice(product, v, 'purchase');
      it.weight = toNumber(v && v.weight ? v.weight : product.weight);
      renderItems();
    });
    const wrap = h('div.ve-cell');
    wrap.appendChild(sel);
    if (it.variantId) {
      const v = vs.find(x => x.id === it.variantId);
      if (v && v.colorHex) wrap.appendChild(h('i.ve-dot', { style: `background:${v.colorHex}` }));
    }
    return wrap;
  }

  function onCodeChange(idx, value) {
    const v = String(value).trim();
    if (!v) return;
    const lc = v.toLowerCase();
    // ۱) تطبیق مستقیم با بارکد/SKU/کد تنوع یا کالا
    let found = productIndex.find(x =>
      (x.v && (String(x.v.barcode || '').trim() === v || String(x.v.sku || '').trim().toLowerCase() === lc)) ||
      (!x.v && ((x.p.code || '').toLowerCase() === lc || String(x.p.barcode || '').trim() === v)));
    // ۲) جست‌وجوی سراسری (شامل کالاهای غیرفعال) از طریق دامنه تنوع‌ها
    if (!found) {
      const hit = findByBarcode(repo.products(), v);
      if (hit) found = { p: hit.product, v: hit.variant, variantId: hit.variant ? hit.variant.id : '',
        label: hit.variant ? `${hit.product.name} — ${variantSuffix(hit.variant) || hit.variant.name}` : hit.product.name,
        price: type === 'purchase' ? variantPrice(hit.product, hit.variant, 'purchase') : variantPrice(hit.product, hit.variant, 'sale') };
    }
    if (found) {
      const p = found.p, vr = found.v;
      const it = state.items[idx];
      Object.assign(it, {
        productId: p.id,
        variantId: vr ? vr.id : '',
        variantName: vr ? (variantSuffix(vr) || vr.name) : '',
        code: (vr && vr.sku) || p.code || '',
        name: p.name,
        displayName: found.label || p.name,
        unit: (vr && vr.unit) || p.unit || '',
        price: found.price,
        cost: variantPrice(p, vr, 'purchase'),
        taxRate: toNumber(vr && vr.taxRate !== null && vr.taxRate !== undefined ? vr.taxRate : p.taxRate, st.tax.vatRate),
        weight: toNumber(vr && vr.weight ? vr.weight : p.weight),
      });
      if (!toNumber(it.qty)) it.qty = 1;
      renderItems();
      return true;
    }
    return false;
  }

  function attachAutocomplete(input, wrap, onPick) {
    let listEl = null, activeIdx = -1, current = [];
    function close() { if (listEl) { listEl.remove(); listEl = null; activeIdx = -1; } }
    function open(term) {
      const t = String(term).toLowerCase().trim();
      current = productIndex.filter(x => !t || x.key.includes(t)).slice(0, 14);
      if (!current.length) { close(); return; }
      close();
      listEl = h('div.ac-list');
      current.forEach((x, i) => {
        const price = x.price;
        const img = (x.v && x.v.images && x.v.images[0]) || ((x.p.images && x.p.images[0] && x.p.images[0].dataUrl) || '');
        const item = h('div.ac-item' + (i === activeIdx ? '.active' : ''), {
          html: `<span class="ac-ic">${img ? `<img src="${E(img)}" alt=""/>` : icon('tag', 14)}</span>
                 <span><b>${E(x.label)}</b>${x.v ? ' <span class="ac-variant">تنوع</span>' : ''}
                   <br><small>${L(E(x.v && x.v.sku ? x.v.sku : (x.p.code || '')))} • ${E((x.v && x.v.unit) || x.p.unit || '')} • موجودی: ${qtyFmt(x.stock.qty)}</small></span>
                 <span class="ac-price">${money(price, { noSymbol: true })}</span>`,
          onmousedown: e => { e.preventDefault(); onPick(x); close(); },
        });
        listEl.appendChild(item);
      });
      wrap.appendChild(listEl);
    }
    input.addEventListener('focus', () => open(input.value));
    input.addEventListener('input', () => open(input.value));
    input.addEventListener('blur', () => setTimeout(close, 150));
    input.addEventListener('keydown', e => {
      if (!listEl) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = Math.min(activeIdx + 1, current.length - 1); refreshActive(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = Math.max(activeIdx - 1, 0); refreshActive(); }
      else if (e.key === 'Enter' && activeIdx >= 0) { e.preventDefault(); onPick(current[activeIdx]); close(); }
      else if (e.key === 'Escape') close();
    });
    function refreshActive() {
      if (!listEl) return;
      [...listEl.children].forEach((c, i) => c.classList.toggle('active', i === activeIdx));
      const act = listEl.children[activeIdx];
      if (act && typeof act.scrollIntoView === 'function') act.scrollIntoView({ block: 'nearest' });
    }
  }

  function calc() {
    return computeDoc(state.items, {
      discountPercent: state.discountPercent, discountAmount: state.discountAmount,
      extraCost: state.extraCost, extraCostLabel: state.extraCostLabel,
      paid: state.paid, vatEnabled: state.vatEnabled,
    });
  }

  function updateRowTotals() {
    const c = calc();
    const rows = itemsBody.querySelectorAll('tbody tr');
    rows.forEach((tr, i) => {
      const cell = tr.querySelector('[data-total]');
      if (cell && c.rows[i]) cell.textContent = money(c.rows[i].total, { noSymbol: true });
      const stock = state.items[i] && state.items[i].productId ? getStock(state.items[i].productId, state.warehouseId, state.items[i].variantId || '') : null;
      const isService = state.items[i] && state.items[i].productId ? ((repo.product(state.items[i].productId) || {}).type === 'service') : false;
      const oversell = type === 'sale' && stock && !isService && toNumber(state.items[i].qty) > stock.qty;
      tr.classList.toggle('has-error', !!oversell);
      const hint = tr.querySelector('.stock-hint');
      if (hint && stock && !isService) {
        const reserved = reservedQty(state.items[i].productId, state.items[i].variantId || '');
        hint.textContent = `موجودی: ${qtyFmt(stock.qty)}` + (reserved > 0 ? ` • قابل فروش: ${qtyFmt(availableQty(state.items[i].productId, state.warehouseId, state.items[i].variantId || ''))}` : '');
        hint.classList.toggle('warn', !!oversell);
      }
    });
    const sumTotal = itemsBody.querySelector('[data-sum-total]');
    if (sumTotal) sumTotal.textContent = money(c.total, { noSymbol: true });
    const sumLabel = itemsBody.querySelector('[data-sum-label]');
    if (sumLabel) sumLabel.textContent = `جمع کل (${L(c.rows.length)} قلم — ${qtyFmt(c.totalQty)})`;
    return c;
  }

  /* ---------- جمع‌ها و تخفیفات ---------- */
  const totalsCard = card('تخفیفات، مالیات و تسویه', h('div.doc-totals'));
  const totalsGrid = totalsCard.querySelector('.doc-totals');
  page.appendChild(totalsCard);

  const leftBox = h('div.totals-box');
  leftBox.innerHTML = `
    <div class="fm" style="--fm-cols:2">
      <div class="field"><label>تخفیف کلی (درصد)</label><input class="inp disc-pct" type="text" inputmode="decimal" value="${state.discountPercent || ''}"></div>
      <div class="field"><label>تخفیف کلی (مبلغ)</label><input class="inp disc-amt" type="text" inputmode="decimal" value="${state.discountAmount || ''}"></div>
      <div class="field"><label>هزینه جانبی (${E(st.locale.currency)})</label><input class="inp extra" type="text" inputmode="decimal" value="${state.extraCost || ''}"></div>
      <div class="field"><label>عنوان هزینه جانبی</label><input class="inp extra-label" type="text" value="${E(state.extraCostLabel || '')}"></div>
      <div class="field"><label>مبلغ پرداختی / پیش‌پرداخت</label><input class="inp paid" type="text" inputmode="decimal" value="${state.paid || ''}"></div>
      <div class="field"><label>&nbsp;</label>
        <div class="row-flex">
          <button type="button" class="btn btn-soft btn-sm pay-full">تسویه کامل</button>
          <button type="button" class="btn btn-ghost btn-sm pay-zero">نسیه (صفر)</button>
        </div>
      </div>
    </div>`;
  const rightBox = h('div.totals-box');
  rightBox.innerHTML = `<div class="sums-out"></div>`;
  totalsGrid.append(leftBox, rightBox);

  const noteCard = card('توضیحات و شرح سند', h('div.fm', { style: '--fm-cols:1' }, [
    fieldWrap('شرح سند (در برگه چاپی نمایش داده می‌شود)', h('textarea.inp.desc', { rows: 2, text: state.description })),
    fieldWrap('توضیحات داخلی', h('textarea.inp.note', { rows: 2, text: state.note })),
  ]));
  page.appendChild(noteCard);

  /* ---------- جمع کل (زنده) ---------- */
  function updateTotals() {
    const c = updateRowTotals();
    state.discountPercent = toNumber(leftBox.querySelector('.disc-pct').value);
    state.discountAmount = toNumber(leftBox.querySelector('.disc-amt').value);
    state.extraCost = toNumber(leftBox.querySelector('.extra').value);
    state.extraCostLabel = leftBox.querySelector('.extra-label').value;
    state.paid = toNumber(leftBox.querySelector('.paid').value);
    state.description = noteCard.querySelector('.desc').value;
    state.note = noteCard.querySelector('.note').value;
    state.date = dateEl.dataset.dateValue || state.date;
    state.dueDate = dueEl.dataset.dateValue || '';
    scheduleDraftSave();

    rightBox.querySelector('.sums-out').innerHTML = `
      ${row('جمع ناخالص', money(c.sumGross, { noSymbol: true }))}
      ${row('تخفیف ردیف‌ها', '− ' + money(c.sumLineDiscount, { noSymbol: true }), c.sumLineDiscount ? 'var(--warning)' : '')}
      ${row('تخفیف کلی سند', '− ' + money(c.docDiscount, { noSymbol: true }), c.docDiscount ? 'var(--warning)' : '')}
      ${row('جمع خالص', money(c.totalNet, { noSymbol: true }))}
      ${c.vatEnabled ? row(E(st.tax.vatName || 'مالیات بر ارزش افزوده'), money(c.totalVat, { noSymbol: true })) : ''}
      ${toNumber(c.extraCost) ? row(E(c.extraCostLabel || 'هزینه جانبی'), money(c.extraCost, { noSymbol: true })) : ''}
      <div class="totals-row grand"><span>مبلغ قابل پرداخت</span><b>${money(c.total, { noSymbol: true })} ${E(st.locale.currency)}</b></div>
      ${row('پرداخت‌شده', money(c.paid, { noSymbol: true }), 'var(--success)')}
      <div class="totals-row ${c.balance > 0 ? 'due' : ''}"><span>مانده</span><b>${money(c.balance, { noSymbol: true })}</b></div>
      ${st.locale.wordsInAmount ? `<div class="amount-words">به حروف: ${E(numberToWords(c.total, st.locale.currency))}</div>` : ''}
    `;
    return c;
  }
  function row(label, value, color) {
    return `<div class="totals-row"><span>${label}</span><b${color ? ` style="color:${color}"` : ''}>${value}</b></div>`;
  }

  ['.disc-pct', '.disc-amt', '.extra', '.paid'].forEach(sel => {
    leftBox.querySelector(sel).addEventListener('input', debounce(updateTotals, 150));
  });
  leftBox.querySelector('.extra-label').addEventListener('input', debounce(updateTotals, 200));
  leftBox.querySelector('.pay-full').addEventListener('click', () => {
    const c = calc();
    leftBox.querySelector('.paid').value = String(round(c.total));
    updateTotals();
  });
  leftBox.querySelector('.pay-zero').addEventListener('click', () => { leftBox.querySelector('.paid').value = '0'; updateTotals(); });

  /* ---------- نوار عملیات ---------- */
  const actionsBar = h('div.doc-actions-bar');
  actionsBar.append(
    btn('ذخیره پیش‌نویس', { icon: 'save', variant: 'soft', onClick: () => doSave(false) }),
    btn('ذخیره و تأیید نهایی', { icon: 'check', variant: 'primary', onClick: () => doSave(true) }),
    btn('پیش‌نمایش چاپ', { icon: 'print', variant: 'outline', onClick: async () => {
      const saved = doSave(false, { silent: true });
      if (!saved) return;
      const { printInvoice } = await import('../services/print.js');
      printInvoice(saved.id);
    } }),
    h('div.spacer'),
    btn('افزودن ردیف', { icon: 'plus', variant: 'ghost', onClick: () => addItem() }),
    btn('انصراف', { icon: 'back', variant: 'ghost', onClick: () => navigate(existing ? 'doc-form' : type, existing ? { type, view: existing.id } : {}) }),
  );
  page.appendChild(actionsBar);

  /* ---------- ذخیره ---------- */
  function collect() {
    return {
      ...state,
      items: state.items.filter(i => (i.name || i.productId) && toNumber(i.qty) !== 0),
    };
  }

  function validate() {
    const errs = [];
    const data = collect();
    if (!data.partyId && type !== 'proforma') errs.push('طرف حساب را انتخاب کنید');
    if (!data.items.length) errs.push('حداقل یک ردیف کالا با تعداد معتبر وارد کنید');
    if (data.items.some(i => toNumber(i.price) < 0)) errs.push('فی نمی‌تواند منفی باشد');
    if (!data.warehouseId && data.items.some(i => i.productId)) errs.push('انبار را انتخاب کنید');
    return errs;
  }

  function doSave(confirmIt, opts = {}) {
    const errs = validate();
    if (errs.length) { notify.error(errs[0]); return null; }
    const data = collect();

    // کنترل موجودی
    const issues = type === 'sale' ? checkStock('sale', { items: data.items, warehouseId: data.warehouseId, type: 'sale' }) : [];
    if (issues.length && st.inventory.warnOversell && !st.inventory.blockOversell) {
      const msg = issues.map(s => `${s.name}: موجودی ${qtyFmt(s.stock)} — درخواست ${qtyFmt(s.need)}`).join('\n');
      if (!confirm(`موجودی برخی کالاها کافی نیست:\n\n${msg}\n\nآیا ادامه می‌دهید؟ (موجودی منفی ثبت می‌شود)`)) return null;
    }

    // کنترل سقف اعتبار مشتری
    if (type === 'sale' && data.partyId) {
      const p = repo.party(data.partyId);
      const limit = toNumber(p && p.creditLimit);
      if (limit > 0) {
        const c = computeDoc(data.items, data);
        const newBal = partyBalance(data.partyId) + c.balance;
        if (newBal > limit) {
          if (!confirm(`مانده اعتبار ${p.name} پس از این فاکتور به ${money(newBal)} می‌رسد و از سقف اعتبار (${money(limit)}) عبور می‌کند.\n\nادامه می‌دهید؟`)) return null;
        }
      }
    }

    try {
      const res = saveDoc(type, data, { confirm: confirmIt });
      clearDraft(draftKey);
      if (!opts.silent) {
        notify.success(confirmIt ? `سند ${res.doc.docNumber} تأیید و ثبت شد` : `پیش‌نویس ${res.doc.docNumber} ذخیره شد`);
        if (res.stockIssues && res.stockIssues.length) notify.warn('توجه: برخی اقلام با موجودی منفی ثبت شدند');
      }
      if (!opts.silent && confirmIt) {
        setTimeout(() => {
          const go = confirm('سند با موفقیت ثبت شد.\n\n«تأیید» = مشاهده و چاپ سند\n«لغو» = بازگشت به فهرست');
          if (go) navigate('doc-form', { type, view: res.doc.id });
          else navigate(type);
        }, 150);
      } else if (!opts.silent) {
        navigate('doc-form', { type, view: res.doc.id });
      }
      return res.doc;
    } catch (e) {
      console.error(e);
      notify.error('خطا در ذخیره سند: ' + (e.message || e));
      return null;
    }
  }

  /* ---------- میان‌برها ---------- */
  itemsBody.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.classList.contains('qty-inp')) {
      e.preventDefault();
      const tr = e.target.closest('tr');
      const next = tr?.nextElementSibling?.querySelector('.qty-inp');
      if (next) next.focus(); else addItem();
    }
    if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); doSave(true); }
  });

  renderItems();
  updateTotals();
  return page;
}

/* ---------- ابزارهای فرم ---------- */
function fieldWrap(label, control, required = false) {
  const f = h('div.field');
  const lblEl = h('label', { html: E(label) + (required ? ' <span class="req">*</span>' : '') });
  // WCAG 4.1.2: ارتباط label با control از طریق for/id برای select‌ها و input‌ها
  if (control && typeof control.tagName === 'string' &&
      (control.tagName === 'SELECT' || control.tagName === 'INPUT' || control.tagName === 'TEXTAREA') &&
      !control.id && !control.getAttribute('aria-label') && !control.getAttribute('aria-labelledby')) {
    const uid = 'fw-' + Math.random().toString(36).slice(2, 10);
    control.id = uid;
    lblEl.setAttribute('for', uid);
  }
  f.appendChild(lblEl);
  f.appendChild(control);
  return f;
}

function selectEl(optionsList, value, placeholder, onChange) {
  const s = h('select.inp');
  if (placeholder) s.appendChild(h('option', { value: '', text: placeholder }));
  optionsList.forEach(o => {
    const op = h('option', { value: o.id, text: o.label });
    if (String(o.id) === String(value)) op.selected = true;
    s.appendChild(op);
  });
  if (onChange) s.addEventListener('change', () => onChange(s.value));
  return s;
}
