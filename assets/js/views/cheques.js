/**
 * فاکتوریار — نمای چک‌ها و اسناد دریافتنی/پرداختنی
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, settings } from '../data/db.js';
import { money, num, toNumber, round, qty as qtyFmt } from '../utils/numbers.js';
import { jFormat, daysBetween } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, badge, modal, formBuilder, confirmDialog, notify, emptyState, tabs, datePicker, statGrid, kpi, L, statusBadge } from '../ui/components.js';
import { listCheques, addCheque, updateCheque, transition, removeCheque, chequeSummary, CHEQUE_KIND, CHEQUE_STATUS, CHEQUE_TRANSITIONS } from '../domain/cheques.js';
import { defaultAccountId } from '../domain/finance.js';
import { exportRowsCSV, exportRowsToXLSX, exportRowsXML } from '../services/io.js';
import { navigate } from '../router.js';

const E = escapeHtml;

const ACTION_LABEL = {
  deposit: 'سپردن به بانک', clear: 'وصول / پرداخت', bounce: 'ثبت برگشت', cancel: 'باطل‌سازی',
};

export default async function chequesView(params = {}) {
  const page = h('div.page');
  let active = params.tab || 'all';
  const state = { q: params.q || '', status: params.status || '', partyId: '', from: '', to: '' };

  page.appendChild(pageHeader('چک‌ها و اسناد تجاری', {
    icon: 'cash',
    subtitle: 'مدیریت چک‌های دریافتنی و پرداختنی با سررسید، وضعیت و یادآور خودکار',
    breadcrumb: ['مالی', 'چک‌ها'],
    actions: [
      btn('چک دریافتنی جدید', { icon: 'download', variant: 'success', onClick: () => openForm({ kind: 'receivable' }) }),
      btn('چک پرداختنی جدید', { icon: 'upload', variant: 'primary', onClick: () => openForm({ kind: 'payable' }) }),
      btn('یادآورها', { icon: 'clock', variant: 'outline', onClick: async () => { const { showReminders } = await import('../ui/reminders.js'); showReminders(); } }),
    ],
  }));

  /* ---------- KPI ---------- */
  function kpis() {
    const s = chequeSummary({});
    return statGrid([
      kpi({ title: 'چک‌های دریافتنی باز', value: money(s.receivableOpen), sub: 'در صندوق و در جریان وصول', icon: 'download', color: 'success', onClick: () => { active = 'receivable'; render(); } }),
      kpi({ title: 'چک‌های پرداختنی باز', value: money(s.payableOpen), sub: 'تعهدات سررسید نشده/نشده', icon: 'upload', color: 'warning', onClick: () => { active = 'payable'; render(); } }),
      kpi({ title: 'سررسید ۷ روز آینده', value: money(s.dueSoon), sub: `${L(s.dueSoonCount)} فقره`, icon: 'clock', color: 'info', onClick: () => { state.status = ''; active = 'due'; render(); } }),
      kpi({ title: 'معوق / برگشت‌خورده', value: `${money(s.overdue)} / ${money(s.bounced)}`, sub: `${L(s.overdueCount)} معوق • ${L(s.bouncedCount)} برگشتی`, icon: 'alert', color: 'danger', onClick: () => { active = 'risk'; render(); } }),
    ], 4);
  }

  /* ---------- فهرست ---------- */
  function rows() {
    if (active === 'due') {
      return listCheques({ status: ['safe', 'deposited'], q: state.q, partyId: state.partyId })
        .filter(c => c.daysLeft !== null && c.daysLeft >= 0 && c.daysLeft <= (settings().reminders?.chequeDays ?? 7));
    }
    if (active === 'risk') {
      return listCheques({ q: state.q, partyId: state.partyId })
        .filter(c => c.isOverdue || c.status === 'bounced');
    }
    return listCheques({
      kind: active === 'receivable' || active === 'payable' ? active : '',
      status: state.status, partyId: state.partyId, from: state.from, to: state.to, q: state.q,
    });
  }

  function dueBadge(c) {
    if (c.daysLeft === null) return '<span class="mut">—</span>';
    if (c.daysLeft < 0) return `<span class="badge b-danger">${L(Math.abs(c.daysLeft))} روز معوق</span>`;
    if (c.daysLeft === 0) return '<span class="badge b-warning">سررسید امروز</span>';
    return `<span class="badge b-${c.daysLeft <= 7 ? 'warning' : 'muted'}">${L(c.daysLeft)} روز مانده</span>`;
  }

  function buildTable() {
    const data = rows();
    return dataTable({
      columns: [
        { key: 'docNumber', label: 'شماره', align: 'center', width: '118px', value: r => `<b class="num">${L(r.docNumber)}</b>` },
        { key: 'chequeNo', label: 'شماره چک / صیاد', align: 'center', width: '150px', value: r => `<span class="num small" dir="ltr">${L(E(r.chequeNo || '—'))}</span>${r.sayadId ? `<div class="small mut num" dir="ltr">${L(E(r.sayadId))}</div>` : ''}` },
        { key: 'kind', label: 'نوع', align: 'center', width: '96px', value: r => `<span class="badge b-${r.kind === 'receivable' ? 'success' : 'warning'}">${E(r.kindLabel)}</span>` },
        { key: 'partyName', label: r => 'طرف حساب', align: 'left', value: r => `<b>${E(r.partyName)}</b>` },
        { key: 'bank', label: 'بانک / شعبه', align: 'left', width: '140px', value: r => E(r.bank || '—') + (r.branch ? ` <span class="mut small">${E(r.branch)}</span>` : '') },
        { key: 'amount', label: 'مبلغ', align: 'right', width: '132px', value: r => `<b class="num">${money(r.amount, { noSymbol: true })}</b>` },
        { key: 'issueDate', label: 'صدور', align: 'center', width: '96px', value: r => `<span class="num">${L(r.issueDate)}</span>` },
        { key: 'dueDate', label: 'سررسید', align: 'center', width: '110px', value: r => `<span class="num b">${L(r.dueDate)}</span><div>${dueBadge(r)}</div>` },
        { key: 'status', label: 'وضعیت', align: 'center', width: '118px', value: r => `<span class="badge b-${r.statusColor}">${E(r.statusLabel)}</span>` },
      ].map(c => (typeof c.label === 'function' ? { ...c, label: c.label() } : c)),
      rows: data, pageSize: 20, sortKey: 'dueDate', sortDir: 1, dense: true,
      empty: 'چکی با این فیلترها ثبت نشده است',
      onRowClick: r => showDetail(r),
      actions: r => rowActions(r),
      summary: [
        '', '', '', '', '',
        money(data.reduce((a, r) => a + toNumber(r.amount), 0), { noSymbol: true }),
        '', '', `${L(data.length)} فقره`,
      ],
    });
  }

  function rowActions(r) {
    const acts = [{ icon: 'eye', title: 'مشاهده و تاریخچه', variant: 'soft', onClick: () => showDetail(r) }];
    const allowed = CHEQUE_TRANSITIONS[r.status] || [];
    if (allowed.includes('deposit')) acts.push({ icon: 'database', title: ACTION_LABEL.deposit, variant: 'success', onClick: () => doTransition(r, 'deposit') });
    if (allowed.includes('clear')) acts.push({ icon: 'check', title: ACTION_LABEL.clear, variant: 'success', onClick: () => doTransition(r, 'clear') });
    if (allowed.includes('bounce')) acts.push({ icon: 'alert', title: ACTION_LABEL.bounce, variant: 'danger', onClick: () => doTransition(r, 'bounce') });
    if (allowed.includes('cancel')) acts.push({ icon: 'x', title: ACTION_LABEL.cancel, variant: 'warning', onClick: () => doTransition(r, 'cancel') });
    acts.push({ icon: 'edit', title: 'ویرایش', show: x => x.status === 'safe', onClick: x => openForm(x) });
    acts.push({ icon: 'invoice', title: 'فاکتور مرتبط', show: x => !!x.relatedDocId, onClick: x => { const d = repo.document(x.relatedDocId); if (d) navigate('doc-form', { type: d.type, view: d.id }); } });
    acts.push({ icon: 'trash', title: 'حذف', variant: 'danger', show: x => x.status !== 'cleared', onClick: async x => {
      const ok = await confirmDialog({ title: 'حذف چک', message: `چک ${x.docNumber} حذف شود؟`, danger: true, confirmText: 'حذف' });
      if (!ok) return;
      try { removeCheque(x.id); notify.success('حذف شد'); render(); } catch (e) { notify.error(e.message); }
    } });
    return acts;
  }

  function doTransition(r, action) {
    const labels = { deposit: 'سپردن به بانک', clear: r.kind === 'receivable' ? 'وصول چک' : 'پرداخت چک', bounce: 'ثبت برگشت چک', cancel: 'باطل‌سازی چک' };
    const needsAccount = action === 'clear' || action === 'deposit';
    const fb = formBuilder([
      { name: 'date', label: 'تاریخ عملیات', type: 'date', required: true },
      ...(needsAccount ? [{ name: 'accountId', label: 'حساب مالی', type: 'select', options: repo.accounts().map(a => ({ id: a.id, label: a.name })), valueKey: 'id', labelKey: 'label' }] : []),
      { name: 'note', label: 'توضیحات / علت', type: 'textarea', full: true, rows: 2, placeholder: action === 'bounce' ? 'علت برگشت (مثلاً کسر موجودی)' : '' },
    ], { date: jFormat(new Date()), accountId: defaultAccountId() }, { columns: 2 });

    const m = modal({
      title: `${labels[action]} — ${E(r.docNumber)}`, size: 'sm',
      content: h('div', {}, [
        h('div.kv-list', { style: 'margin-bottom:12px', html: [
          ['مبلغ', money(r.amount)], ['طرف حساب', E(r.partyName)], ['سررسید', L(r.dueDate)],
        ].map(([k, v]) => `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`).join('') }),
        action === 'clear' ? h('div.tip-box', { html: `${icon('info', 17)}<div>با ${labels[action]}، یک تراکنش مالی خودکار (${r.kind === 'receivable' ? 'دریافت' : 'پرداخت'} با روش «چک») ثبت و مانده طرف حساب تسویه می‌شود.</div>`, style: 'margin-bottom:12px' }) : null,
        action === 'bounce' && r.status === 'cleared' ? h('div.tip-box', { html: `${icon('alert', 17)}<div>چک پیش‌تر وصول شده است؛ با ثبت برگشت، یک تراکنش معکوس ثبت و مانده طرف حساب بازمی‌گردد.</div>`, style: 'margin-bottom:12px;border-color:var(--danger);background:var(--danger-soft)' }) : null,
        fb.root,
      ].filter(Boolean)),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn(labels[action], {
          icon: action === 'bounce' ? 'alert' : 'check', variant: action === 'bounce' ? 'danger' : action === 'cancel' ? 'warning' : 'primary',
          onClick: () => {
            const errs = fb.validate();
            if (errs) { notify.error(errs[0].msg); return; }
            try {
              const v = fb.getValues();
              transition(r.id, action, { date: v.date, note: v.note, accountId: v.accountId });
              notify.success(`${labels[action]} ثبت شد`);
              m.close(); render();
            } catch (e) { notify.error(e.message); }
          },
        }),
      ],
    });
  }

  function showDetail(r) {
    const hist = (r.history || []).map(hh => `<div class="log-item"><span class="li-time num">${L(hh.date)}</span><span><b>${E({ create: 'ثبت', deposit: 'سپردن به بانک', clear: 'وصول/پرداخت', bounce: 'برگشت', cancel: 'باطل‌سازی' }[hh.action] || hh.action)}</b> ${E(hh.note || '')}</span></div>`).join('');
    modal({
      title: `چک ${E(r.docNumber)}`, size: 'md',
      content: h('div', {}, [
        h('div.kv-list', {
          html: [
            ['نوع', E(r.kindLabel)], ['وضعیت', E(r.statusLabel)], ['مبلغ', `<b>${money(r.amount)}</b>`],
            ['طرف حساب', E(r.partyName)], ['بانک', E(r.bank || '—')], ['شعبه', E(r.branch || '—')],
            ['شماره چک', `<span dir="ltr">${L(E(r.chequeNo || '—'))}</span>`], ['شناسه صیاد', `<span dir="ltr">${L(E(r.sayadId || '—'))}</span>`],
            ['تاریخ صدور', L(r.issueDate)], ['تاریخ سررسید', L(r.dueDate)],
            ['مانده تا سررسید', r.daysLeft === null ? '—' : (r.daysLeft < 0 ? `${L(Math.abs(r.daysLeft))} روز معوق` : `${L(r.daysLeft)} روز`)],
            ['فاکتور مرتبط', r.relatedDoc ? L(E(r.relatedDoc)) : '—'],
            ['حساب تسویه', E(r.accountName)], ['توضیحات', E(r.note || '—')],
          ].map(([k, v]) => `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`).join(''),
        }),
        h('h4', { text: 'تاریخچه', style: 'margin:14px 0 6px' }),
        h('div', { html: hist || '<div class="empty-sm">تاریخچه‌ای ثبت نشده</div>' }),
      ]),
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() }),
        btn('چاپ رسید چک', { icon: 'print', variant: 'soft', onClick: () => printCheque(r) }),
      ],
    });
  }

  function printCheque(r) {
    import('../services/print.js').then(({ printReport }) => {
      printReport({
        title: `رسید چک ${r.kind === 'receivable' ? 'دریافتنی' : 'پرداختنی'} ${r.docNumber}`,
        info: [
          ['شماره چک', L(E(r.chequeNo || '—'))], ['شناسه صیاد', L(E(r.sayadId || '—'))],
          [r.kind === 'receivable' ? 'صادرکننده' : 'ذی‌نفع', E(r.partyName)],
          ['بانک / شعبه', `${E(r.bank || '—')} / ${E(r.branch || '—')}`],
          ['مبلغ', money(r.amount)], ['مبلغ به حروف', E(numberToWordsFa(r.amount))],
          ['تاریخ صدور', L(r.issueDate)], ['تاریخ سررسید', L(r.dueDate)],
          ['وضعیت', E(r.statusLabel)], ['توضیحات', E(r.note || '—')],
        ],
        sign: true, paper: 'A5',
      });
    });
  }

  async function numberToWordsFa(v) {
    const { numberToWords } = await import('../utils/numbers.js');
    return numberToWords(v, settings().locale.currency);
  }

  function openForm(record) {
    const isNew = !record || !record.id;
    const r = record || {};
    const fb = formBuilder([
      { type: 'section', label: 'مشخصات چک' },
      { name: 'kind', label: 'نوع چک', type: 'select', required: true, options: Object.entries(CHEQUE_KIND).map(([id, label]) => ({ id, label })), valueKey: 'id', labelKey: 'label' },
      { name: 'chequeNo', label: 'شماره چک', required: true },
      { name: 'sayadId', label: 'شناسه صیاد', hint: '۱۶ رقمی — برای استعلام و ثبت در سامانه صیاد' },
      { name: 'bank', label: 'بانک' },
      { name: 'branch', label: 'شعبه' },
      { type: 'section', label: 'مبلغ و تاریخ‌ها' },
      { name: 'amount', label: 'مبلغ چک', type: 'number', money: true, required: true },
      { name: 'issueDate', label: 'تاریخ صدور', type: 'date', required: true },
      { name: 'dueDate', label: 'تاریخ سررسید', type: 'date', required: true },
      { name: 'partyId', label: 'طرف حساب', type: 'select', required: true, full: true, options: repo.parties().map(p => ({ id: p.id, label: `${p.name} — ${p.type === 'supplier' ? 'تأمین‌کننده' : p.type === 'customer' ? 'مشتری' : 'مشتری/تأمین‌کننده'}` })), valueKey: 'id', labelKey: 'label', placeholder: '— انتخاب —' },
      { name: 'accountId', label: 'حساب تسویه (هنگام وصول)', type: 'select', options: repo.accounts().map(a => ({ id: a.id, label: a.name })), valueKey: 'id', labelKey: 'label', placeholder: '—' },
      { name: 'relatedDocId', label: 'فاکتور مرتبط', type: 'select', full: true, options: query.all('documents').filter(d => d.status === 'confirmed' && d.type !== 'proforma').slice(-200).reverse().map(d => ({ id: d.id, label: `${d.docNumber} — ${repo.partyName(d.partyId)} — ${money(d.calc.total, { noSymbol: true })}` })), valueKey: 'id', labelKey: 'label', placeholder: '— بدون فاکتور —' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ], {
      kind: 'receivable', issueDate: jFormat(new Date()), dueDate: jFormat(new Date(Date.now() + 30 * 86400000)),
      accountId: defaultAccountId(), ...JSON.parse(JSON.stringify(r)),
    }, { columns: 2 });

    const m = modal({
      title: isNew ? `ثبت چک ${r.kind === 'payable' ? 'پرداختنی' : 'دریافتنی'}` : `ویرایش چک ${E(r.docNumber)}`,
      size: 'md', content: fb.root,
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn(isNew ? 'ثبت چک' : 'ذخیره تغییرات', {
          icon: 'save', variant: 'primary',
          onClick: () => {
            const errs = fb.validate();
            if (errs) { notify.error(errs[0].msg); return; }
            try {
              const v = fb.getValues();
              const rec = addCheque({ ...v, id: isNew ? undefined : r.id, docNumber: r.docNumber });
              notify.success(`چک ${rec.docNumber} ثبت شد — سررسید: ${rec.dueDate}`);
              m.close(); render();
            } catch (e) { notify.error(e.message); }
          },
        }),
      ],
    });
  }

  function exportRows() {
    return rows().map(r => ({
      'شماره': r.docNumber, 'شماره چک': r.chequeNo, 'شناسه صیاد': r.sayadId, 'نوع': r.kindLabel,
      'طرف حساب': r.partyName, 'بانک': r.bank, 'شعبه': r.branch, 'مبلغ': r.amount,
      'تاریخ صدور': r.issueDate, 'تاریخ سررسید': r.dueDate,
      'روز تا سررسید': r.daysLeft === null ? '' : r.daysLeft, 'وضعیت': r.statusLabel, 'توضیحات': r.note,
    }));
  }

  function doExport(kind) {
    const rws = exportRows();
    const cols = Object.keys(rws[0] || {}).map(k => ({ key: k, label: k }));
    try {
      if (kind === 'csv') exportRowsCSV(rws, cols, 'cheques.csv');
      else if (kind === 'xlsx') exportRowsToXLSX(rws, cols, 'چک‌ها');
      else exportRowsXML(rws, 'چک‌ها و اسناد تجاری');
      notify.success('خروجی دانلود شد');
    } catch (e) { notify.error(e.message); }
  }

  function printList() {
    import('../services/print.js').then(({ printReport }) => {
      const data = rows();
      printReport({
        title: 'فهرست چک‌ها و اسناد تجاری',
        subtitle: `${data.length} فقره — جمع: ${money(data.reduce((a, r) => a + toNumber(r.amount), 0))}`,
        columns: [
          { label: 'شماره', align: 'center', value: r => L(r.docNumber) },
          { label: 'نوع', align: 'center', value: r => E(r.kindLabel) },
          { label: 'طرف حساب', align: 'left', value: r => E(r.partyName) },
          { label: 'بانک', align: 'left', value: r => E(r.bank || '—') },
          { label: 'مبلغ', align: 'right', value: r => money(r.amount, { noSymbol: true }) },
          { label: 'صدور', align: 'center', value: r => L(r.issueDate) },
          { label: 'سررسید', align: 'center', value: r => L(r.dueDate) },
          { label: 'وضعیت', align: 'center', value: r => E(r.statusLabel) },
        ],
        rows: data,
        totals: ['', '', '', '', money(data.reduce((a, r) => a + toNumber(r.amount), 0), { noSymbol: true }), '', '', ''],
        sign: true,
      });
    });
  }

  let holder;
  function render() {
    page.innerHTML = '';
    page.appendChild(pageHeader('چک‌ها و اسناد تجاری', {
      icon: 'cash',
      subtitle: 'مدیریت چک‌های دریافتنی و پرداختنی با سررسید، وضعیت و یادآور خودکار',
      breadcrumb: ['مالی', 'چک‌ها'],
      actions: [
        btn('چک دریافتنی جدید', { icon: 'download', variant: 'success', onClick: () => openForm({ kind: 'receivable' }) }),
        btn('چک پرداختنی جدید', { icon: 'upload', variant: 'primary', onClick: () => openForm({ kind: 'payable' }) }),
      ],
    }));
    page.appendChild(kpis());
    page.appendChild(tabs([
      { key: 'all', label: 'همه', icon: 'list' },
      { key: 'receivable', label: 'دریافتنی', icon: 'download' },
      { key: 'payable', label: 'پرداختنی', icon: 'upload' },
      { key: 'due', label: 'نزدیک سررسید', icon: 'clock' },
      { key: 'risk', label: 'معوق و برگشتی', icon: 'alert' },
    ], active, k => { active = k; render(); }));

    const fromDp = datePicker({ value: state.from });
    const toDp = datePicker({ value: state.to });
    fromDp.querySelector('input').addEventListener('change', () => { state.from = fromDp.dataset.dateValue; refreshTable(); });
    toDp.querySelector('input').addEventListener('change', () => { state.to = toDp.dataset.dateValue; refreshTable(); });

    page.appendChild(toolbar([
      { type: 'search', placeholder: 'جست‌وجو: شماره چک، صیاد، طرف حساب…', value: state.q, onInput: v => { state.q = v; refreshTable(); } },
      {
        type: 'select', label: 'وضعیت', value: state.status, placeholder: 'همه',
        options: Object.entries(CHEQUE_STATUS).map(([id, m]) => ({ id, label: m.label })),
        onChange: v => { state.status = v; refreshTable(); },
      },
      {
        type: 'select', label: 'طرف حساب', value: state.partyId, placeholder: 'همه', valueKey: 'id', labelKey: 'name',
        options: repo.parties(), onChange: v => { state.partyId = v; refreshTable(); },
      },
      h('div.date-filter', {}, [h('label', { text: 'سررسید از' }), fromDp, h('label', { text: 'تا' }), toDp]),
      { type: 'spacer' },
      {
        type: 'group', items: [
          { label: 'چاپ', icon: 'print', variant: 'ghost', size: 'sm', onClick: printList },
          { label: 'CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('csv') },
          { label: 'اکسل', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('xlsx') },
        ],
      },
    ]));

    holder = h('div#chq-table');
    page.appendChild(card(null, holder));
    refreshTable();
  }

  function refreshTable() {
    if (!holder) return;
    holder.innerHTML = '';
    holder.appendChild(buildTable().el);
  }

  render();
  return page;
}
