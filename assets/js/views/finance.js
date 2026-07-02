/**
 * فاکتوریار — نمای مالی: دریافت، پرداخت، هزینه، درآمد و گردش حساب‌ها
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, cmd, settings, log } from '../data/db.js';
import { money, num, toNumber, round, percent } from '../utils/numbers.js';
import { jFormat, monthRange, yearRange } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, badge, modal, formBuilder, confirmDialog, notify, emptyState, tabs, datePicker, statGrid, kpi, L } from '../ui/components.js';
import { listFinance, addFinance, updateFinance, removeFinance, accountBalance, accountsSummary, cashFlow, partyBalance, agingReport, defaultAccountId } from '../domain/finance.js';
import { FINANCE_TYPES, PAYMENT_METHODS, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../data/defaults.js';
import { exportRowsCSV, exportRowsToXLSX, exportRowsXML } from '../services/io.js';
import { navigate } from '../router.js';
import { hbarChart, donutChart } from '../utils/charts.js';

const E = escapeHtml;
const typeBadge = { receipt: 'success', payment: 'primary', expense: 'danger', income: 'info' };

export async function financeView(params = {}) {
  return buildView(params, { mode: 'all', title: 'دریافت و پرداخت', icon: 'cash' });
}

export async function expensesView(params = {}) {
  return buildView(params, { mode: 'expense', title: 'هزینه‌ها و درآمدهای متفرقه', icon: 'wallet' });
}

async function buildView(params, cfg) {
  const page = h('div.page');
  const mode = cfg.mode;
  let active = params.tab || (mode === 'expense' ? 'expense' : 'all');
  const state = {
    q: params.q || '', partyId: params.party || '', accountId: params.account || '',
    from: params.from || '', to: params.to || '', type: mode === 'expense' ? 'expense' : '',
  };

  page.appendChild(pageHeader(cfg.title, {
    icon: cfg.icon,
    subtitle: mode === 'expense'
      ? 'ثبت و پیگیری هزینه‌های عملیاتی و درآمدهای متفرقه'
      : 'ثبت دریافت از مشتریان، پرداخت به تأمین‌کنندگان و تسویه اسناد',
    breadcrumb: ['مالی', cfg.title],
    actions: [
      btn('دریافت از مشتری', { icon: 'download', variant: 'success', onClick: () => openForm({ type: 'receipt' }) }),
      btn('پرداخت به تأمین‌کننده', { icon: 'upload', variant: 'primary', onClick: () => openForm({ type: 'payment' }) }),
      btn('ثبت هزینه', { icon: 'wallet', variant: 'outline', onClick: () => openForm({ type: 'expense' }) }),
      btn('درآمد متفرقه', { icon: 'cash', variant: 'ghost', onClick: () => openForm({ type: 'income' }) }),
    ],
  }));

  /* ---------- KPIها ---------- */
  const mr = monthRange(new Date());
  const cf = cashFlow({ from: mr.from, to: mr.to });
  const accs = accountsSummary();
  const totals = {
    cash: accs.reduce((a, x) => a + x.balance, 0),
    receivable: repo.parties('customer').reduce((a, p) => a + Math.max(0, partyBalance(p.id)), 0),
    payable: repo.parties('supplier').reduce((a, p) => a + Math.max(0, -partyBalance(p.id)), 0),
  };
  page.appendChild(statGrid([
    kpi({ title: 'موجودی نقد و بانک', value: money(totals.cash), sub: `${L(accs.length)} حساب`, icon: 'wallet', color: totals.cash >= 0 ? 'success' : 'danger', onClick: () => navigate('accounts') }),
    kpi({ title: 'دریافتی‌های این ماه', value: money(cf.inflow), sub: `${L(cf.count)} تراکنش`, icon: 'download', color: 'primary' }),
    kpi({ title: 'پرداختی‌های این ماه', value: money(cf.outflow), sub: 'شامل هزینه‌ها', icon: 'upload', color: 'warning' }),
    kpi({ title: 'مطالبات / بدهی‌ها', value: `${money(totals.receivable, { noSymbol: true })} / ${money(totals.payable, { noSymbol: true })}`, sub: 'مانده اشخاص', icon: 'users', color: 'info', onClick: () => navigate('report-accounts') }),
  ], 4));

  if (mode === 'expense' && cf.byCategory.length) {
    page.appendChild(card('ترکیب هزینه‌های این ماه', h('div.grid-2', {}, [
      h('div', { html: donutChart(cf.byCategory.map(c => ({ label: c.label, value: c.value })), { centerText: money(cf.byCategory.reduce((a, b) => a + b.value, 0), { noSymbol: true }), centerSub: 'جمع هزینه ماه' }) }),
      h('div', { html: hbarChart(cf.byCategory.map(c => ({ label: c.label, value: c.value, color: '#e8590c' })), { max: 8 }) }),
    ])));
  }

  /* ---------- تب‌ها ---------- */
  const tabItems = mode === 'expense'
    ? [{ key: 'expense', label: 'هزینه‌ها', icon: 'wallet' }, { key: 'income', label: 'درآمدهای متفرقه', icon: 'cash' }]
    : [
      { key: 'all', label: 'همه تراکنش‌ها', icon: 'list' },
      { key: 'receipt', label: 'دریافت‌ها', icon: 'download' },
      { key: 'payment', label: 'پرداخت‌ها', icon: 'upload' },
      { key: 'expense', label: 'هزینه‌ها', icon: 'wallet' },
      { key: 'aging', label: 'سن مطالبات', icon: 'clock' },
    ];
  page.appendChild(tabs(tabItems, active, k => { active = k; render(); }));

  const holder = h('div');
  page.appendChild(holder);

  function currentType() {
    if (active === 'all') return '';
    if (active === 'aging') return '';
    return active;
  }

  function rows() {
    return listFinance({
      type: currentType(), partyId: state.partyId, accountId: state.accountId,
      from: state.from, to: state.to, q: state.q, page: 1, limit: 100000,
    }).all;
  }

  function toolbarEl() {
    const fromDp = datePicker({ value: state.from });
    const toDp = datePicker({ value: state.to });
    fromDp.querySelector('input').addEventListener('change', () => { state.from = fromDp.dataset.dateValue; renderTable(); });
    toDp.querySelector('input').addEventListener('change', () => { state.to = toDp.dataset.dateValue; renderTable(); });
    return toolbar([
      { type: 'search', placeholder: 'جست‌وجو: شماره، مرجع، شرح، طرف حساب…', value: state.q, onInput: v => { state.q = v; renderTable(); } },
      {
        type: 'select', label: 'طرف حساب', valueKey: 'id', labelKey: 'name', value: state.partyId, placeholder: 'همه',
        options: repo.parties(), onChange: v => { state.partyId = v; renderTable(); },
      },
      {
        type: 'select', label: 'حساب', valueKey: 'id', labelKey: 'name', value: state.accountId, placeholder: 'همه',
        options: repo.accounts(), onChange: v => { state.accountId = v; renderTable(); },
      },
      h('div.date-filter', {}, [h('label', { text: 'از' }), fromDp, h('label', { text: 'تا' }), toDp]),
      { type: 'spacer' },
      {
        type: 'group', items: [
          { label: 'CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('csv') },
          { label: 'اکسل', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('xlsx') },
          { label: 'چاپ', icon: 'print', variant: 'ghost', size: 'sm', onClick: printList },
        ],
      },
    ]);
  }

  function buildTable() {
    const data = rows();
    return dataTable({
      columns: [
        { key: 'docNumber', label: 'شماره', align: 'center', width: '128px', value: r => `<span class="num">${L(E(r.docNumber || '—'))}</span>` },
        { key: 'date', label: 'تاریخ', align: 'center', width: '98px', value: r => `<span class="num">${L(r.date)}</span>` },
        { key: 'type', label: 'نوع', align: 'center', width: '126px', value: r => `<span class="badge b-${typeBadge[r.type] || 'muted'}">${E(r.typeLabel)}</span>` },
        { key: 'partyName', label: 'طرف حساب', align: 'left', value: r => E(r.partyName) },
        { key: 'categoryLabel', label: 'دسته', align: 'left', width: '140px', value: r => r.categoryLabel ? E(r.categoryLabel) : '<span class="mut">—</span>' },
        { key: 'accountName', label: 'حساب', align: 'left', width: '130px', value: r => E(r.accountName) },
        { key: 'method', label: 'روش', align: 'center', width: '104px', value: r => E((PAYMENT_METHODS.find(m => m.id === r.method) || {}).label || r.method || '—') },
        { key: 'reference', label: 'مرجع', align: 'center', width: '116px', value: r => r.reference ? `<span class="num small">${L(E(r.reference))}</span>` : '<span class="mut">—</span>' },
        {
          key: 'amount', label: 'مبلغ', align: 'right', width: '136px',
          value: r => `<b class="num" style="color:${['receipt', 'income'].includes(r.type) ? 'var(--success)' : 'var(--danger)'}">${['receipt', 'income'].includes(r.type) ? '+' : '−'} ${money(r.amount, { noSymbol: true })}</b>`,
        },
        { key: 'note', label: 'شرح', align: 'left', value: r => `<span class="small">${E(r.note || '—')}</span>` },
      ],
      rows: data, pageSize: 25, sortKey: 'date', sortDir: -1, dense: true,
      empty: 'تراکنشی یافت نشد',
      onRowClick: r => openForm(r),
      actions: [
        { icon: 'edit', title: 'ویرایش', variant: 'soft', onClick: r => openForm(r) },
        { icon: 'print', title: 'چاپ رسید', onClick: async r => { const { printReceipt } = await import('../services/print.js'); printReceipt(r, r.type === 'receipt' || r.type === 'income' ? 'receipt' : 'payment'); } },
        {
          icon: 'trash', title: 'حذف', variant: 'danger',
          onClick: async r => {
            if (r.auto) { notify.error('این تراکنش به‌صورت خودکار از فاکتور ساخته شده است؛ برای تغییر، فاکتور را ویرایش کنید.'); return; }
            const ok = await confirmDialog({ title: 'حذف تراکنش', message: `تراکنش ${r.docNumber} به مبلغ ${money(r.amount)} حذف شود؟`, danger: true, confirmText: 'حذف' });
            if (!ok) return;
            removeFinance(r.id); notify.success('حذف شد'); renderTable();
          },
        },
      ],
      summary: [
        '', '', '', '', '', '', '', '',
        `${data.filter(r => ['receipt', 'income'].includes(r.type)).reduce((a, r) => a + toNumber(r.amount), 0) - data.filter(r => ['payment', 'expense'].includes(r.type)).reduce((a, r) => a + toNumber(r.amount), 0) >= 0 ? '+' : '−'} ${money(Math.abs(data.filter(r => ['receipt', 'income'].includes(r.type)).reduce((a, r) => a + toNumber(r.amount), 0) - data.filter(r => ['payment', 'expense'].includes(r.type)).reduce((a, r) => a + toNumber(r.amount), 0)), { noSymbol: true })}`,
        `${L(data.length)} تراکنش`,
      ],
    });
  }

  function buildAging() {
    const cust = agingReport({ type: 'customer' });
    const supp = agingReport({ type: 'supplier' });
    const mk = (rows, title) => card(title, rows.length ? dataTable({
      columns: [
        { key: 'name', label: 'طرف حساب', align: 'left', value: r => `<b>${E(r.name)}</b>` },
        { key: 'total', label: 'جمع اسناد', align: 'right', width: '128px', value: r => money(r.total, { noSymbol: true }) },
        { key: 'paid', label: 'پرداخت/دریافت', align: 'right', width: '128px', value: r => money(r.paid, { noSymbol: true }) },
        { key: 'balance', label: 'مانده', align: 'right', width: '132px', value: r => `<b>${money(r.balance, { noSymbol: true })}</b>` },
        { key: 'current', label: 'جاری', align: 'right', width: '112px', value: r => r.buckets.current ? money(r.buckets.current, { noSymbol: true }) : '—' },
        { key: 'd30', label: '۱-۳۰ روز', align: 'right', width: '112px', value: r => r.buckets.d30 ? money(r.buckets.d30, { noSymbol: true }) : '—' },
        { key: 'd60', label: '۳۱-۶۰ روز', align: 'right', width: '112px', value: r => r.buckets.d60 ? `<span style="color:var(--warning)">${money(r.buckets.d60, { noSymbol: true })}</span>` : '—' },
        { key: 'd90', label: '۶۱-۹۰ روز', align: 'right', width: '112px', value: r => r.buckets.d90 ? `<span style="color:var(--danger)">${money(r.buckets.d90, { noSymbol: true })}</span>` : '—' },
        { key: 'over', label: '+۹۰ روز', align: 'right', width: '112px', value: r => r.buckets.over ? `<b style="color:var(--danger)">${money(r.buckets.over, { noSymbol: true })}</b>` : '—' },
      ],
      rows, pageSize: 20, dense: true,
      onRowClick: r => navigate('report-accounts', { party: r.partyId }),
    }).el : emptyState('مورد معوقی وجود ندارد 🎉', { icon: 'check' }));

    const wrap = h('div.stack');
    wrap.appendChild(mk(cust, 'سن مطالبات از مشتریان'));
    wrap.appendChild(mk(supp, 'سن بدهی‌ها به تأمین‌کنندگان'));
    return wrap;
  }

  function doExport(kind) {
    const rws = rows().map(r => ({
      'شماره': r.docNumber, 'تاریخ': r.date, 'نوع': r.typeLabel, 'طرف حساب': r.partyName,
      'دسته': r.categoryLabel, 'حساب': r.accountName, 'روش': (PAYMENT_METHODS.find(m => m.id === r.method) || {}).label || r.method,
      'مرجع': r.reference || '', 'مبلغ': r.amount, 'شرح': r.note || '',
    }));
    const cols = Object.keys(rws[0] || {}).map(k => ({ key: k, label: k }));
    try {
      if (kind === 'csv') exportRowsCSV(rws, cols, 'finance.csv');
      else if (kind === 'xlsx') exportRowsToXLSX(rws, cols, 'تراکنش‌های مالی');
      else exportRowsXML(rws, 'تراکنش‌های مالی');
      notify.success('خروجی دانلود شد');
    } catch (e) { notify.error(e.message); }
  }

  function printList() {
    import('../services/print.js').then(({ printReport }) => {
      const data = rows();
      printReport({
        title: mode === 'expense' ? 'گزارش هزینه‌ها' : 'گزارش دریافت و پرداخت',
        subtitle: `بازه: ${state.from || 'ابتدا'} تا ${state.to || 'اکنون'} — ${L(data.length)} تراکنش`,
        columns: [
          { label: 'شماره', align: 'center', value: r => L(E(r.docNumber)) },
          { label: 'تاریخ', align: 'center', value: r => L(r.date) },
          { label: 'نوع', align: 'center', value: r => E(r.typeLabel) },
          { label: 'طرف حساب', align: 'left', value: r => E(r.partyName) },
          { label: 'حساب', align: 'left', value: r => E(r.accountName) },
          { label: 'مبلغ', align: 'right', value: r => money(r.amount, { noSymbol: true }) },
          { label: 'شرح', align: 'left', value: r => E(r.note || '') },
        ],
        rows: data,
        totals: ['جمع', '', '', '', '',
          money(data.reduce((a, r) => a + (['receipt', 'income'].includes(r.type) ? toNumber(r.amount) : -toNumber(r.amount)), 0), { noSymbol: true }), ''],
        sign: true,
      });
    });
  }

  /* ---------- فرم تراکنش ---------- */
  function openForm(record) {
    const isNew = !record || !record.id;
    const r = record || {};
    const isReceiptPay = ['receipt', 'payment'].includes(r.type || 'receipt');
    const fields = (type) => {
      const base = [
        { name: 'type', label: 'نوع تراکنش', type: 'select', required: true, options: Object.entries(FINANCE_TYPES).map(([id, m]) => ({ id, label: m.label })), valueKey: 'id', labelKey: 'label', onChange: () => rebuild() },
        { name: 'date', label: 'تاریخ', type: 'date', required: true },
      ];
      if (['receipt', 'payment'].includes(type)) {
        base.push(
          { name: 'partyId', label: type === 'receipt' ? 'دریافت از (مشتری)' : 'پرداخت به (تأمین‌کننده)', type: 'select', required: true, full: true, options: repo.parties(type === 'receipt' ? 'customer' : 'supplier').map(p => ({ id: p.id, label: `${p.name}${p.code ? ' (' + p.code + ')' : ''}` })), valueKey: 'id', labelKey: 'label', placeholder: '— انتخاب —' },
          { name: 'amount', label: 'مبلغ', type: 'number', money: true, required: true },
          { name: 'accountId', label: 'حساب واریز/برداشت', type: 'select', options: repo.accounts().map(a => ({ id: a.id, label: `${a.name} (مانده: ${money(accountBalance(a.id), { noSymbol: true })})` })), valueKey: 'id', labelKey: 'label', placeholder: '—' },
          { name: 'method', label: 'روش تسویه', type: 'select', options: PAYMENT_METHODS, valueKey: 'id', labelKey: 'label' },
          { name: 'reference', label: 'شماره پیگیری / مرجع' },
          { name: 'chequeDate', label: 'تاریخ چک (اختیاری)', type: 'date' },
        );
      } else {
        base.push(
          { name: 'amount', label: 'مبلغ', type: 'number', money: true, required: true },
          { name: 'category', label: type === 'expense' ? 'دسته هزینه' : 'دسته درآمد', type: 'select', options: (type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES), valueKey: 'id', labelKey: 'label', placeholder: '—' },
          { name: 'accountId', label: 'حساب', type: 'select', options: repo.accounts().map(a => ({ id: a.id, label: a.name })), valueKey: 'id', labelKey: 'label', placeholder: '—' },
          { name: 'method', label: 'روش', type: 'select', options: PAYMENT_METHODS, valueKey: 'id', labelKey: 'label' },
          { name: 'reference', label: 'مرجع / شماره سند' },
        );
      }
      base.push({ name: 'note', label: 'شرح / بابت', type: 'textarea', full: true, rows: 2 });
      return base;
    };

    let fb = formBuilder(fields(r.type || 'receipt'), {
      type: r.type || 'receipt', date: r.date || jFormat(new Date()), partyId: r.partyId || state.partyId || '',
      amount: r.amount || '', accountId: r.accountId || state.accountId || defaultAccountId(),
      method: r.method || 'transfer', reference: r.reference || '', chequeDate: r.chequeDate || '',
      category: r.category || '', note: r.note || '',
    }, { columns: 2 });

    const infoBox = h('div', { style: 'margin-top:12px' });
    const body = h('div', {}, [fb.root, infoBox]);

    function rebuild() {
      const cur = fb.getValues();
      const nf = formBuilder(fields(cur.type), { ...cur }, { columns: 2 });
      body.replaceChild(nf.root, fb.root);
      fb = nf;
      bindInfo();
      updateInfo();
    }

    function bindInfo() {
      const partySel = fb.refs.partyId;
      if (partySel) partySel.addEventListener('change', updateInfo);
      const amtInp = fb.refs.amount;
      if (amtInp) amtInp.addEventListener('input', updateInfo);
    }

    function updateInfo() {
      const v = fb.getValues();
      const p = v.partyId ? repo.party(v.partyId) : null;
      if (!p) { infoBox.innerHTML = ''; return; }
      const bal = partyBalance(p.id);
      const amt = toNumber(v.amount);
      const after = v.type === 'receipt' ? bal - amt : v.type === 'payment' ? bal + amt : bal;
      infoBox.innerHTML = `<div class="tip-box">${icon('users', 17)}<div>
        <b>${E(p.name)}</b> — مانده فعلی: <b style="color:${bal > 0 ? 'var(--danger)' : 'var(--success)'}">${money(bal)}</b>
        ${bal > 0 ? '(از ما طلبکار است)' : bal < 0 ? '(ما از او طلبکاریم)' : '(تسویه)'}
        <br>مانده پس از این تراکنش: <b>${money(after)}</b>
        ${toNumber(p.creditLimit) ? ` • سقف اعتبار: ${money(p.creditLimit)} • مصرف: ${percent(after > 0 ? (after / toNumber(p.creditLimit)) * 100 : 0, 0)}` : ''}
      </div></div>`;
    }

    bindInfo();
    setTimeout(updateInfo, 40);

    const m = modal({
      title: isNew ? 'ثبت تراکنش مالی' : `ویرایش ${FINANCE_TYPES[r.type]?.label || ''} — ${E(r.docNumber || '')}`,
      size: 'md', content: body,
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        ...(isNew ? [] : [btn('حذف', {
          icon: 'trash', variant: 'ghost',
          onClick: async () => {
            if (r.auto) { notify.error('تراکنش‌های خودکارِ فاکتور قابل حذف مستقیم نیستند.'); return; }
            const ok = await confirmDialog({ title: 'حذف تراکنش', message: 'این تراکنش حذف شود؟', danger: true, confirmText: 'حذف' });
            if (!ok) return;
            removeFinance(r.id); m.close(); notify.success('حذف شد'); renderTable();
          },
        })]),
        btn(isNew ? 'ثبت تراکنش' : 'ذخیره تغییرات', {
          icon: 'save', variant: 'primary',
          onClick: () => {
            const errs = fb.validate();
            if (errs) { notify.error(errs[0].msg); return; }
            const v = fb.getValues();
            try {
              const rec = addFinance({ ...v, id: isNew ? undefined : r.id, docNumber: isNew ? '' : r.docNumber });
              notify.success(`${FINANCE_TYPES[rec.type].label} به شماره ${rec.docNumber} ثبت شد`);
              m.close(); renderTable();
            } catch (e) { notify.error(e.message); }
          },
        }),
      ],
    });
  }

  /* ---------- رندر ---------- */
  function renderTable() {
    const holderEl = page.querySelector('#fin-content');
    if (!holderEl) return;
    holderEl.innerHTML = '';
    if (active === 'aging') { holderEl.appendChild(buildAging()); return; }
    holderEl.appendChild(toolbarEl());
    const c = card(null, buildTable().el);
    holderEl.appendChild(c);
  }

  function render() {
    holder.innerHTML = '';
    holder.id = 'fin-content';
    renderTable();
  }

  render();
  if (params.new && ['receipt', 'payment', 'expense', 'income'].includes(params.new)) setTimeout(() => openForm({ type: params.new }), 200);
  return page;
}
