/**
 * فاکتوریار — نمای فروش اقساطی، طرح‌های اقساط و وام‌ها
 * سه تب: قراردادها | طرح‌ها | وام‌ها
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, settings, log, touch, emit } from '../data/db.js';
import { money, num, toNumber, round, percent } from '../utils/numbers.js';
import { jFormat, daysBetween } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, iconBtn, badge, modal, formBuilder, confirmDialog, notify, emptyState, tabs, statGrid, kpi, L, datePicker } from '../ui/components.js';
import * as INS from '../domain/installments.js';
import { INTEREST_METHODS, PAY_INTERVALS, INSTALLMENT_STATUS } from '../domain/schedule.js';
import { defaultAccountId } from '../domain/finance.js';
import { navigate } from '../router.js';
import { exportRowsCSV, exportRowsToXLSX } from '../services/io.js';

const E = escapeHtml;

const methodOptions = Object.entries(INTEREST_METHODS).map(([id, m]) => ({ id, label: m.label }));
const intervalOptions = Object.entries(PAY_INTERVALS).map(([id, m]) => ({ id, label: m.label }));
const partyOptions = () => repo.parties().map(p => ({ id: p.id, label: p.name }));
const accountOptions = () => [{ id: '', label: '— انتخاب —' }, ...query.all('accounts').map(a => ({ id: a.id, label: a.name }))];

export default async function installmentsView(params = {}) {
  const page = h('div.page');
  let active = params.tab || 'contracts';
  const state = { q: '', status: '', kind: '' };

  page.appendChild(pageHeader('فروش اقساطی و وام‌ها', {
    icon: 'installment',
    subtitle: 'طرح‌های اقساط، قراردادهای فروش قسطی و مدیریت وام‌های دریافتی/اعطایی',
    breadcrumb: ['مالی', 'اقساط و وام'],
    actions: [
      btn('قرارداد اقساط جدید', { icon: 'plus', variant: 'primary', onClick: () => openContractForm() }),
      btn('وام جدید', { icon: 'loan', variant: 'soft', onClick: () => openLoanForm() }),
      btn('طرح اقساط جدید', { icon: 'grid', variant: 'ghost', onClick: () => openPlanForm() }),
    ],
  }));

  function kpis() {
    const s = INS.installmentStats();
    const l = INS.loanStats();
    return statGrid([
      kpi({ title: 'مبلغ قراردادهای اقساطی', value: money(s.amount), sub: `${L(s.contracts)} قرارداد — وصول ${percent(s.collectionRate, 1)}`, icon: 'installment', color: 'primary', onClick: () => { active = 'contracts'; render(); } }),
      kpi({ title: 'مانده اقساط', value: money(s.remaining), sub: `${L(s.overdueCount || 0)} قسط معوق • جریمه ${money(s.lateFees)}`, icon: 'clock', color: s.overdue > 0 ? 'danger' : 'success', onClick: () => { active = 'overdue'; render(); } }),
      kpi({ title: 'وام دریافتی', value: money(l.receivedPrincipal), sub: `${L(l.received)} وام • مانده ${money(l.remaining)}`, icon: 'wallet', color: 'warning', onClick: () => { active = 'loans'; state.kind = 'received'; render(); } }),
      kpi({ title: 'وام اعطایی', value: money(l.grantedPrincipal), sub: `${L(l.granted)} وام • معوق ${money(l.overdue)}`, icon: 'handshake', color: 'info', onClick: () => { active = 'loans'; state.kind = 'granted'; render(); } }),
    ], 4);
  }

  function render() {
    page.querySelectorAll('.card, .tabs-wrap, .hw-content').forEach(n => n.remove());
    page.appendChild(h('div.hw-content', {}, [
      kpis(),
      tabs([
        { key: 'contracts', label: 'قراردادهای اقساط', icon: 'installment' },
        { key: 'overdue', label: 'معوقات', icon: 'alert' },
        { key: 'plans', label: 'طرح‌های اقساط', icon: 'grid' },
        { key: 'loans', label: 'وام‌ها', icon: 'loan' },
      ], active, k => { active = k; render(); }),
    ]));
    if (active === 'contracts') renderContracts();
    else if (active === 'overdue') renderOverdue();
    else if (active === 'plans') renderPlans();
    else renderLoans();
  }

  /* ================= قراردادها ================= */
  function renderContracts() {
    const list = INS.listContracts({ q: state.q, status: state.status });
    const table = dataTable({
      columns: [
        { key: 'docNumber', label: 'شماره قرارداد', align: 'center', width: '130px', value: r => `<b class="num">${E(r.docNumber || '—')}</b>` },
        { key: 'party', label: 'مشتری', align: 'left', value: r => `<b>${E(repo.partyName(r.partyId))}</b>${r.summary && r.summary.docLabel ? '' : ''}` },
        { key: 'startDate', label: 'شروع', align: 'center', width: '96px', value: r => `<span class="num">${L(E(r.startDate))}</span>` },
        { key: 'amount', label: 'مبلغ کل', align: 'right', width: '118px', value: r => money(r.amount, { noSymbol: true }) },
        { key: 'down', label: 'پیش‌پرداخت', align: 'right', width: '110px', value: r => toNumber(r.downPayment) ? money(r.downPayment, { noSymbol: true }) : '<span class="mut">—</span>' },
        { key: 'paid', label: 'پرداخت‌شده', align: 'right', width: '118px', value: r => `<b>${money(r.summary.paidWithDown, { noSymbol: true })}</b>` },
        { key: 'remaining', label: 'مانده', align: 'right', width: '118px', value: r => r.summary.remaining > 0 ? money(r.summary.remaining, { noSymbol: true }) : '<span class="mut">تسویه</span>' },
        { key: 'progress', label: 'پیشرفت', align: 'center', width: '112px', value: r => progressBar(r.summary.progress) },
        { key: 'next', label: 'قسط بعد', align: 'center', width: '128px', value: r => r.summary.nextDue ? `<span class="num">${L(E(r.summary.nextDue))}</span><small class="mut">${money(r.summary.nextAmount, { noSymbol: true })}</small>` : '<span class="mut">—</span>' },
        { key: 'overdue', label: 'معوق', align: 'center', width: '84px', value: r => r.summary.overdueCount ? `<span class="bdg danger">${L(r.summary.overdueCount)} قسط</span>` : '<span class="mut">—</span>' },
        { key: 'status', label: 'وضعیت', align: 'center', width: '96px', value: r => `<span class="bdg ${(INS.CONTRACT_STATUS[r.summary.status] || {}).color || 'muted'}">${E(r.summary.statusLabel)}</span>` },
      ],
      rows: list, pageSize: 12, empty: 'قرارداد اقساطی ثبت نشده است',
      onRowClick: r => openContractDetail(r.id),
      actions: r => [
        { icon: 'eye', title: 'جزئیات و اقساط', onClick: () => openContractDetail(r.id) },
        { icon: 'cash', title: 'ثبت پرداخت قسط', variant: 'soft', show: () => r.status !== 'cancelled' && r.status !== 'draft', onClick: () => openPayForm(r.id) },
        { icon: 'check', title: 'فعال‌سازی قرارداد', variant: 'soft', show: () => r.status === 'draft', onClick: () => { try { INS.activateContract(r.id); notify.success('قرارداد فعال شد'); render(); } catch (e) { notify.error(e.message); } } },
        { icon: 'print', title: 'چاپ برنامه اقساط', onClick: () => printSchedule(r.id, 'contract') },
        { icon: 'x', title: 'فسخ قرارداد', variant: 'danger', show: () => r.status !== 'cancelled', onClick: () => cancelContract(r.id) },
      ],
      toolbarExtra: [
        { type: 'search', placeholder: 'جست‌وجوی شماره قرارداد یا مشتری…', value: state.q, onInput: v => { state.q = v; render(); } },
        { type: 'select', label: 'وضعیت', options: Object.entries(INS.CONTRACT_STATUS).map(([id, s]) => ({ id, label: s.label })), value: state.status, placeholder: 'همه', onChange: v => { state.status = v; render(); } },
        { type: 'button', label: 'خروجی CSV', icon: 'download', onClick: () => exportRowsCSV('contracts.csv', [
          { key: 'docNumber', label: 'شماره' }, { key: 'party', label: 'مشتری' }, { key: 'startDate', label: 'شروع' },
          { key: 'amount', label: 'مبلغ' }, { key: 'paid', label: 'پرداخت‌شده' }, { key: 'remaining', label: 'مانده' }, { key: 'status', label: 'وضعیت' },
        ], list.map(r => ({ ...r, party: repo.partyName(r.partyId), paid: r.summary.paidWithDown, remaining: r.summary.remaining, status: r.summary.statusLabel }))) },
      ],
    });
    page.appendChild(card('قراردادهای فروش اقساطی', table.el, { actions: [btn('قرارداد جدید', { icon: 'plus', variant: 'primary', size: 'sm', onClick: () => openContractForm() })] }));
  }

  function progressBar(p) {
    const v = Math.max(0, Math.min(100, toNumber(p)));
    return `<div class="hw-prog"><i style="width:${v}%"></i></div><small class="mut">${L(num(v, 1))}٪</small>`;
  }

  /* ================= معوقات ================= */
  function renderOverdue() {
    const ins = INS.allOverdue({});
    const loans = INS.loansOverdue({});
    const rows = [
      ...ins.map(x => ({ ...x, sourceLabel: 'فروش اقساطی', sourceId: x.contractId, who: x.partyName, openDetail: () => openContractDetail(x.contractId), openPay: () => openPayForm(x.contractId) })),
      ...loans.map(x => ({ ...x, sourceLabel: x.kindLabel, sourceId: x.loanId, who: x.lender, openDetail: () => openLoanDetail(x.loanId), openPay: () => openLoanPayForm(x.loanId) })),
    ].sort((a, b) => b.daysLate - a.daysLate);

    const totalRemaining = round(rows.reduce((a, r) => a + toNumber(r.remaining), 0));
    const totalFee = round(rows.reduce((a, r) => a + toNumber(r.lateFee), 0));

    const table = dataTable({
      columns: [
        { key: 'sourceLabel', label: 'منبع', align: 'center', width: '116px', value: r => `<span class="bdg muted">${E(r.sourceLabel)}</span>` },
        { key: 'docNumber', label: 'شماره', align: 'center', width: '124px', value: r => `<b class="num">${E(r.docNumber || '—')}</b>` },
        { key: 'who', label: 'طرف حساب', align: 'left', value: r => E(r.who || '—') },
        { key: 'no', label: 'قسط', align: 'center', width: '64px', value: r => L(r.no) },
        { key: 'dueDate', label: 'سررسید', align: 'center', width: '96px', value: r => `<span class="num">${L(E(r.dueDate))}</span>` },
        { key: 'daysLate', label: 'روز تأخیر', align: 'center', width: '92px', value: r => `<span class="bdg ${r.daysLate > 30 ? 'danger' : 'warning'}">${L(r.daysLate)} روز</span>` },
        { key: 'remaining', label: 'مانده قسط', align: 'right', width: '118px', value: r => `<b>${money(r.remaining, { noSymbol: true })}</b>` },
        { key: 'lateFee', label: 'جریمه تخمینی', align: 'right', width: '112px', value: r => toNumber(r.lateFee) ? money(r.lateFee, { noSymbol: true }) : '<span class="mut">—</span>' },
      ],
      rows, pageSize: 15, empty: 'معوقه‌ای وجود ندارد — همه اقساط به‌روز هستند 🎉',
      actions: r => [
        { icon: 'eye', title: 'جزئیات', onClick: () => r.openDetail() },
        { icon: 'cash', title: 'ثبت پرداخت', variant: 'soft', onClick: () => r.openPay() },
      ],
    });
    page.appendChild(card('معوقات و سررسیدگذشته‌ها', table.el, {
      actions: [
        btn(`جمع مانده: ${money(totalRemaining)}`, { variant: 'ghost', size: 'sm' }),
        btn(`جریمه تخمینی: ${money(totalFee)}`, { variant: 'ghost', size: 'sm' }),
      ],
    }));
  }

  /* ================= طرح‌ها ================= */
  function renderPlans() {
    const list = INS.listPlans({ q: state.q });
    const table = dataTable({
      columns: [
        { key: 'name', label: 'نام طرح', align: 'left', value: r => `<b>${E(r.name)}</b>${r.note ? `<div class="small mut">${E(r.note)}</div>` : ''}` },
        { key: 'months', label: 'تعداد اقساط', align: 'center', width: '96px', value: r => L(r.months) },
        { key: 'interval', label: 'دوره', align: 'center', width: '92px', value: r => E((PAY_INTERVALS[r.interval] || {}).label || r.interval) },
        { key: 'method', label: 'روش سود', align: 'center', width: '140px', value: r => E((INTEREST_METHODS[r.method] || {}).label || r.method) },
        { key: 'annualRate', label: 'نرخ سالانه', align: 'center', width: '96px', value: r => toNumber(r.annualRate) ? `<b>${L(num(r.annualRate, 1))}٪</b>` : '<span class="bdg success">بدون سود</span>' },
        { key: 'downPercent', label: 'پیش‌پرداخت', align: 'center', width: '96px', value: r => toNumber(r.downPercent) ? L(num(r.downPercent, 1)) + '٪' : '—' },
        { key: 'grace', label: 'مهلت/جریمه', align: 'center', width: '112px', value: r => `${toNumber(r.graceDays) ? L(r.graceDays) + ' روز' : '—'}${toNumber(r.lateFeePercent) ? ` • ${L(r.lateFeePercent)}٪` : ''}` },
        { key: 'usage', label: 'استفاده', align: 'center', width: '84px', value: r => { const n = query.where('installmentContracts', c => c.planId === r.id).length; return n ? `<span class="bdg info">${L(n)}</span>` : '<span class="mut">—</span>'; } },
        { key: 'active', label: 'وضعیت', align: 'center', width: '84px', value: r => r.active === false ? '<span class="bdg muted">غیرفعال</span>' : '<span class="bdg success">فعال</span>' },
      ],
      rows: list, pageSize: 12, empty: 'طرح اقساطی تعریف نشده است — از «الگوهای آماده» شروع کنید',
      actions: r => [
        { icon: 'edit', title: 'ویرایش طرح', onClick: () => openPlanForm(r) },
        { icon: 'test', title: 'پیش‌نمایش اقساط', variant: 'soft', onClick: () => openPlanPreview(r) },
        { icon: r.active === false ? 'check' : 'eyeOff', title: r.active === false ? 'فعال‌سازی' : 'غیرفعال‌سازی', onClick: () => { INS.savePlan({ ...r, active: r.active === false }); notify.success('ذخیره شد'); render(); } },
        { icon: 'trash', title: 'حذف طرح', variant: 'danger', onClick: async () => {
          if (!await confirmDialog({ title: 'حذف طرح', message: `طرح «${r.name}» حذف شود؟`, danger: true })) return;
          try { INS.removePlan(r.id); notify.success('حذف شد'); render(); } catch (e) { notify.error(e.message); }
        } },
      ],
      toolbarExtra: [
        { type: 'search', placeholder: 'جست‌وجوی طرح…', value: state.q, onInput: v => { state.q = v; render(); } },
        { type: 'button', label: 'الگوهای آماده', icon: 'sparkles', onClick: () => openPresetPicker() },
      ],
    });
    page.appendChild(card('طرح‌های فروش اقساطی', table.el, { actions: [btn('طرح جدید', { icon: 'plus', variant: 'primary', size: 'sm', onClick: () => openPlanForm() })] }));
  }

  function openPresetPicker() {
    const list = h('div.ve-gen-list');
    INS.PLAN_PRESETS.forEach(p => {
      list.appendChild(h('div.ve-gen-row', {
        onclick: () => { m.close(); openPlanForm({ ...p, active: true }); },
        html: `<span class="ve-gen-nm">${E(p.name)}</span>
               <span class="ve-gen-sku">${L(p.months)} قسط ${(PAY_INTERVALS[p.interval] || {}).label || ''} • ${p.annualRate ? L(p.annualRate) + '٪ ' + ((INTEREST_METHODS[p.method] || {}).label || '') : 'بدون سود'} • پیش‌پرداخت ${L(p.downPercent)}٪</span>`,
      }));
    });
    const m = modal({ title: 'انتخاب الگوی آماده طرح اقساط', size: 'md', content: list, footer: [btn('بستن', { variant: 'ghost', onClick: () => m.close() })] });
  }

  function openPlanPreview(plan) {
    const amtInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: '10000000' });
    const out = h('div.plan-preview');
    function draw() {
      const amount = toNumber(amtInp.value);
      if (!amount) { out.innerHTML = '<div class="mut">مبلغ را وارد کنید</div>'; return; }
      const s = INS.previewPlan(plan.id, amount, jFormat(new Date()));
      out.innerHTML = `<div class="tip-box">${icon('info', 15)}<div>
          پیش‌پرداخت: <b>${money(s.downPayment)}</b> • تأمین‌شده: <b>${money(s.financed)}</b>
          • سود کل: <b>${money(s.totalInterest)}</b> • جمع قابل پرداخت: <b>${money(s.totalWithDown)}</b>
        </div></div>
        <div class="ve-table-wrap"><table class="ve-table"><thead><tr>
          <th class="c-w-idx">قسط</th><th>سررسید</th><th class="c-num">اصل</th><th class="c-num">سود</th><th class="c-num">مبلغ قسط</th>
        </tr></thead><tbody>${s.installments.map(i => `<tr>
          <td class="num">${L(i.no)}</td><td class="num">${L(E(i.dueDate))}</td>
          <td class="num">${money(i.principal, { noSymbol: true })}</td>
          <td class="num">${money(i.interest, { noSymbol: true })}</td>
          <td class="num"><b>${money(i.amount, { noSymbol: true })}</b></td></tr>`).join('')}
        </tbody></table></div>`;
    }
    amtInp.addEventListener('input', draw);
    const m = modal({ title: 'پیش‌نمایش اقساط — ' + plan.name, size: 'lg', content: h('div', {}, [h('label.ve-field', {}, [h('span', { text: 'مبلغ کالا/خدمات' }), amtInp]), out]), footer: [btn('بستن', { variant: 'ghost', onClick: () => m.close() }), btn('ساخت قرارداد از این طرح', { icon: 'plus', variant: 'primary', onClick: () => { m.close(); openContractForm({ planId: plan.id }); } })] });
    draw();
  }

  /* ================= وام‌ها ================= */
  function renderLoans() {
    const list = INS.listLoans({ kind: state.kind, q: state.q });
    const table = dataTable({
      columns: [
        { key: 'docNumber', label: 'شماره', align: 'center', width: '118px', value: r => `<b class="num">${E(r.docNumber || '—')}</b>` },
        { key: 'kind', label: 'نوع', align: 'center', width: '112px', value: r => `<span class="bdg ${r.kind === 'received' ? 'warning' : 'info'}">${E(INS.LOAN_KIND[r.kind].label)}</span>` },
        { key: 'who', label: 'وام‌دهنده / گیرنده', align: 'left', value: r => `<b>${E(r.lender || repo.partyName(r.partyId) || '—')}</b>${r.contractNo ? `<div class="small mut num">${E(r.contractNo)}</div>` : ''}` },
        { key: 'startDate', label: 'شروع', align: 'center', width: '96px', value: r => `<span class="num">${L(E(r.startDate))}</span>` },
        { key: 'principal', label: 'اصل وام', align: 'right', width: '118px', value: r => money(r.principal, { noSymbol: true }) },
        { key: 'rate', label: 'نرخ', align: 'center', width: '76px', value: r => toNumber(r.annualRate) ? L(num(r.annualRate, 1)) + '٪' : '<span class="mut">—</span>' },
        { key: 'months', label: 'اقساط', align: 'center', width: '76px', value: r => `${L(r.summary.paidCount)}/${L(r.count)}` },
        { key: 'installment', label: 'مبلغ قسط', align: 'right', width: '110px', value: r => r.summary.nextAmount ? money(r.summary.nextAmount, { noSymbol: true }) : '<span class="mut">تسویه</span>' },
        { key: 'paid', label: 'پرداخت‌شده', align: 'right', width: '118px', value: r => money(r.summary.paid, { noSymbol: true }) },
        { key: 'remaining', label: 'مانده', align: 'right', width: '118px', value: r => r.summary.remaining > 0 ? money(r.summary.remaining, { noSymbol: true }) : '<span class="mut">تسویه</span>' },
        { key: 'progress', label: 'پیشرفت', align: 'center', width: '104px', value: r => progressBar(r.summary.progress) },
        { key: 'status', label: 'وضعیت', align: 'center', width: '96px', value: r => `<span class="bdg ${(INS.LOAN_STATUS[r.summary.status] || {}).color || 'muted'}">${E(r.summary.statusLabel)}</span>` },
      ],
      rows: list, pageSize: 12, empty: 'وامی ثبت نشده است',
      onRowClick: r => openLoanDetail(r.id),
      actions: r => [
        { icon: 'eye', title: 'جزئیات و برنامه بازپرداخت', onClick: () => openLoanDetail(r.id) },
        { icon: 'cash', title: 'ثبت پرداخت قسط', variant: 'soft', show: () => r.status !== 'cancelled' && r.status !== 'draft', onClick: () => openLoanPayForm(r.id) },
        { icon: 'check', title: 'فعال‌سازی وام', variant: 'soft', show: () => r.status === 'draft', onClick: () => { try { INS.activateLoan(r.id); notify.success('وام فعال شد و اصل آن در مالی ثبت گردید'); render(); } catch (e) { notify.error(e.message); } } },
        { icon: 'print', title: 'چاپ برنامه بازپرداخت', onClick: () => printSchedule(r.id, 'loan') },
        { icon: 'x', title: 'لغو وام', variant: 'danger', show: () => r.status !== 'cancelled', onClick: () => cancelLoan(r.id) },
      ],
      toolbarExtra: [
        { type: 'search', placeholder: 'جست‌وجوی وام…', value: state.q, onInput: v => { state.q = v; render(); } },
        { type: 'select', label: 'نوع', options: [{ id: 'received', label: 'وام دریافتی' }, { id: 'granted', label: 'وام اعطایی' }], value: state.kind, placeholder: 'همه', onChange: v => { state.kind = v; render(); } },
        { type: 'button', label: 'خروجی CSV', icon: 'download', onClick: () => exportRowsCSV('loans.csv', [
          { key: 'docNumber', label: 'شماره' }, { key: 'kind', label: 'نوع' }, { key: 'who', label: 'طرف' },
          { key: 'principal', label: 'اصل' }, { key: 'paid', label: 'پرداخت‌شده' }, { key: 'remaining', label: 'مانده' }, { key: 'status', label: 'وضعیت' },
        ], list.map(r => ({ ...r, kind: INS.LOAN_KIND[r.kind].label, who: r.lender || repo.partyName(r.partyId), paid: r.summary.paid, remaining: r.summary.remaining, status: r.summary.statusLabel }))) },
      ],
    });
    page.appendChild(card('وام‌ها', table.el, { actions: [btn('وام جدید', { icon: 'plus', variant: 'primary', size: 'sm', onClick: () => openLoanForm() })] }));
  }

  /* ================= فرم‌ها ================= */
  function openPlanForm(existing = null) {
    const isNew = !existing || !existing.id;
    const fields = [
      { type: 'section', label: 'مشخصات طرح' },
      { name: 'name', label: 'نام طرح', required: true, full: true, placeholder: 'مثلاً اقساط ۱۲ ماهه با سود ۲۴٪' },
      { name: 'months', label: 'تعداد اقساط', type: 'number', required: true },
      { name: 'interval', label: 'دوره پرداخت', type: 'select', options: intervalOptions, valueKey: 'id', labelKey: 'label' },
      { name: 'method', label: 'روش محاسبه سود', type: 'select', options: methodOptions, valueKey: 'id', labelKey: 'label' },
      { name: 'annualRate', label: 'نرخ سود سالانه (٪)', type: 'number' },
      { type: 'section', label: 'پیش‌پرداخت و شرایط' },
      { name: 'downPercent', label: 'پیش‌پرداخت (٪)', type: 'number' },
      { name: 'balloonPercent', label: 'پرداخت پایانی یکجا (٪)', type: 'number', hint: 'بالون — مثلاً ۲۰٪ در آخرین سررسید' },
      { name: 'firstOffset', label: 'شروع اقساط پس از (دوره)', type: 'number', hint: '۱ = اولین قسط یک دوره بعد؛ ۳ = سه دوره تنفس' },
      { name: 'graceDays', label: 'مهلت تشویقی (روز)', type: 'number' },
      { name: 'lateFeePercent', label: 'جریمه دیرکرد سالانه (٪)', type: 'number' },
      { name: 'roundTo', label: 'گردکردن مبلغ قسط به', type: 'number', hint: 'مثلاً ۱۰۰۰ تومان' },
      { type: 'section', label: 'محدودیت و وضعیت' },
      { name: 'minAmount', label: 'حداقل مبلغ قرارداد', type: 'number', money: true },
      { name: 'maxAmount', label: 'حداکثر مبلغ قرارداد', type: 'number', money: true },
      { name: 'requireCheque', label: 'الزام چک تضمینی', type: 'switch', onLabel: 'بله' },
      { name: 'requireGuarantor', label: 'الزام ضامن', type: 'switch', onLabel: 'بله' },
      { name: 'active', label: 'وضعیت', type: 'switch', onLabel: 'فعال' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ];
    const values = { months: 12, interval: 'monthly', method: 'flat', annualRate: 24, downPercent: 20, firstOffset: 1, graceDays: 7, lateFeePercent: 6, roundTo: 1000, active: true, ...(existing ? JSON.parse(JSON.stringify(existing)) : {}) };
    const fb = formBuilder(fields, values, { columns: 2 });
    const previewBox = h('div.plan-preview');
    function drawPreview() {
      const v = fb.getValues();
      const s = INS.buildSchedule({ amount: 10000000, ...v, months: toNumber(v.months, 12) });
      previewBox.innerHTML = `<div class="tip-box">${icon('info', 15)}<div>
        نمونه برای مبلغ <b>${money(10000000)}</b>: پیش‌پرداخت <b>${money(s.downPayment)}</b> •
        سود کل <b>${money(s.totalInterest)}</b> • قسط حدودی <b>${money(Math.round(s.totalPayable / Math.max(1, s.installments.length)))}</b> •
        جمع قابل پرداخت <b>${money(s.totalWithDown)}</b></div></div>`;
    }
    fb.root.addEventListener('input', () => { try { drawPreview(); } catch { /* ورودی ناقص */ } });
    const m = modal({
      title: isNew ? 'طرح اقساط جدید' : 'ویرایش طرح — ' + E(existing.name),
      size: 'lg', content: h('div', {}, [fb.root, previewBox]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn(isNew ? 'افزودن طرح' : 'ذخیره تغییرات', { icon: 'save', variant: 'primary', onClick: () => {
          const errs = fb.validate(); if (errs) { notify.error(errs[0].msg); return; }
          const v = fb.getValues();
          ['months', 'annualRate', 'downPercent', 'balloonPercent', 'firstOffset', 'graceDays', 'lateFeePercent', 'roundTo', 'minAmount', 'maxAmount'].forEach(k => v[k] = toNumber(v[k]));
          try { const rec = INS.savePlan({ ...(existing || {}), ...v }); m.close(); notify.success(isNew ? 'طرح افزوده شد' : 'طرح ذخیره شد'); render(); } catch (e) { notify.error(e.message); }
        } }),
      ],
    });
    drawPreview();
  }

  function openContractForm(prefill = {}) {
    const plans = INS.listPlans({ activeOnly: true });
    const usePlan = h('select.inp');
    usePlan.appendChild(h('option', { value: '', text: '— تنظیم دستی (بدون طرح) —' }));
    plans.forEach(p => usePlan.appendChild(h('option', { value: p.id, text: `${p.name} (${L(p.months)} قسط — ${p.annualRate ? L(p.annualRate) + '٪' : 'بدون سود'})`, selected: prefill.planId === p.id })));

    const docOptions = [{ id: '', label: '— بدون فاکتور (مبلغ دستی) —' },
      ...query.where('documents', d => (d.type === 'sale' || d.type === 'proforma') && d.status !== 'cancelled')
        .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 60)
        .map(d => ({ id: d.id, label: `${d.docNumber} — ${repo.partyName(d.partyId)} — ${money(d.calc.total, { noSymbol: true })} (${d.date})` }))];

    const fields = [
      { type: 'section', label: 'طرفین و مبلغ' },
      { name: 'docId', label: 'فاکتور فروش مرتبط', type: 'select', options: docOptions, valueKey: 'id', labelKey: 'label' },
      { name: 'partyId', label: 'مشتری', type: 'select', options: partyOptions(), valueKey: 'id', labelKey: 'label', required: true, placeholder: '— انتخاب —' },
      { name: 'amount', label: 'مبلغ کل قرارداد', type: 'number', money: true, required: true },
      { name: 'startDate', label: 'تاریخ شروع', type: 'date' },
      { name: 'accountId', label: 'حساب دریافت', type: 'select', options: accountOptions(), valueKey: 'id', labelKey: 'label' },
      { type: 'section', label: 'شرایط اقساط' },
      { name: 'downPayment', label: 'پیش‌پرداخت نقدی', type: 'number', money: true },
      { name: 'months', label: 'تعداد اقساط', type: 'number' },
      { name: 'interval', label: 'دوره', type: 'select', options: intervalOptions, valueKey: 'id', labelKey: 'label' },
      { name: 'method', label: 'روش سود', type: 'select', options: methodOptions, valueKey: 'id', labelKey: 'label' },
      { name: 'annualRate', label: 'نرخ سود سالانه (٪)', type: 'number' },
      { name: 'graceDays', label: 'مهلت تشویقی (روز)', type: 'number' },
      { name: 'lateFeePercent', label: 'جریمه دیرکرد سالانه (٪)', type: 'number' },
      { type: 'section', label: 'تضمین‌ها' },
      { name: 'guarantor', label: 'نام ضامن' },
      { name: 'guarantorNationalId', label: 'کد ملی ضامن' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ];
    const values = { startDate: jFormat(new Date()), months: 12, interval: 'monthly', method: 'flat', annualRate: 24, graceDays: 7, lateFeePercent: 6, accountId: defaultAccountId(), ...prefill };
    const fb = formBuilder(fields, values, { columns: 2 });
    const previewBox = h('div.plan-preview');

    function drawPreview() {
      const v = fb.getValues();
      const amount = toNumber(v.amount);
      if (!amount) { previewBox.innerHTML = '<div class="mut">برای دیدن برنامه اقساط، مبلغ را وارد کنید</div>'; return; }
      const s = INS.buildSchedule({ ...v, amount, months: toNumber(v.months, 12), startDate: v.startDate || jFormat(new Date()) });
      previewBox.innerHTML = `<div class="tip-box">${icon('info', 15)}<div>
          پیش‌پرداخت: <b>${money(s.downPayment)}</b> • تأمین‌شده: <b>${money(s.financed)}</b> •
          سود کل: <b>${money(s.totalInterest)}</b> • جمع قابل پرداخت: <b>${money(s.totalWithDown)}</b>
        </div></div>
        <div class="ve-table-wrap" style="max-height:30vh"><table class="ve-table"><thead><tr>
          <th class="c-w-idx">قسط</th><th>سررسید</th><th class="c-num">اصل</th><th class="c-num">سود</th><th class="c-num">مبلغ</th>
        </tr></thead><tbody>${s.installments.slice(0, 60).map(i => `<tr><td class="num">${L(i.no)}</td>
          <td class="num">${L(E(i.dueDate))}</td><td class="num">${money(i.principal, { noSymbol: true })}</td>
          <td class="num">${money(i.interest, { noSymbol: true })}</td><td class="num"><b>${money(i.amount, { noSymbol: true })}</b></td></tr>`).join('')}
        </tbody></table></div>`;
    }
    usePlan.addEventListener('change', () => {
      const p = INS.getPlan(usePlan.value);
      if (!p) return;
      fb.setValues({ months: p.months, interval: p.interval, method: p.method, annualRate: p.annualRate, graceDays: p.graceDays, lateFeePercent: p.lateFeePercent });
      const amt = toNumber(fb.getValues().amount);
      if (amt && p.downPercent) fb.setValues({ downPayment: Math.round(amt * p.downPercent / 100) });
      drawPreview();
      notify.info(`شرایط طرح «${p.name}» اعمال شد`);
    });
    // انتخاب فاکتور → پرکردن مبلغ و مشتری
    fb.root.addEventListener('change', e => {
      const t = e.target;
      if (!t || !t.name) return;
      if (t.name === 'docId' && t.value) {
        const d = query.find('documents', t.value);
        if (d) { fb.setValues({ amount: toNumber(d.calc.total), partyId: d.partyId, startDate: d.date }); notify.info('مبلغ و مشتری از فاکتور پر شد'); }
      }
      if (['amount', 'months', 'interval', 'method', 'annualRate', 'downPayment', 'startDate', 'graceDays'].includes(t.name)) drawPreview();
    });

    const m = modal({
      title: 'قرارداد فروش اقساطی', size: 'lg',
      content: h('div', {}, [
        h('label.ve-field', { style: 'margin-bottom:12px' }, [h('span', { text: 'استفاده از طرح آماده' }), usePlan,
          h('small.hint', { text: plans.length ? '' : 'هنوز طرحی تعریف نکرده‌اید — می‌توانید دستی تنظیم کنید.' })]),
        fb.root, previewBox,
      ]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ذخیره پیش‌نویس', { variant: 'soft', onClick: () => saveIt(false) }),
        btn('ثبت و فعال‌سازی', { icon: 'check', variant: 'primary', onClick: () => saveIt(true) }),
      ],
    });
    function saveIt(activate) {
      const errs = fb.validate(); if (errs) { notify.error(errs[0].msg); return; }
      const v = fb.getValues();
      ['amount', 'downPayment', 'months', 'annualRate', 'graceDays', 'lateFeePercent'].forEach(k => v[k] = toNumber(v[k]));
      try {
        const payload = { ...v, planId: usePlan.value || '' };
        const rec = INS.createContract(payload);
        if (activate) INS.activateContract(rec.id);
        m.close();
        notify.success(activate ? `قرارداد ${rec.docNumber} فعال شد` : `پیش‌نویس ${rec.docNumber} ذخیره شد`);
        render();
        if (activate) openContractDetail(rec.id);
      } catch (e) { notify.error(e.message); }
    }
    drawPreview();
  }

  function openLoanForm(prefill = {}) {
    const fields = [
      { type: 'section', label: 'مشخصات وام' },
      { name: 'kind', label: 'نوع وام', type: 'select', options: [{ id: 'received', label: 'وام دریافتی (از بانک/مؤسسه)' }, { id: 'granted', label: 'وام اعطایی (به مشتری/کارمند)' }], valueKey: 'id', labelKey: 'label' },
      { name: 'lender', label: 'نام بانک / مؤسسه وام‌دهنده', placeholder: 'مثلاً بانک ملت — شعبه ونک' },
      { name: 'partyId', label: 'طرف حساب (برای وام اعطایی)', type: 'select', options: [{ id: '', label: '— انتخاب —' }, ...partyOptions()], valueKey: 'id', labelKey: 'label' },
      { name: 'principal', label: 'مبلغ اصل وام', type: 'number', money: true, required: true },
      { name: 'startDate', label: 'تاریخ دریافت/پرداخت', type: 'date' },
      { name: 'contractNo', label: 'شماره قرارداد بانک' },
      { type: 'section', label: 'شرایط بازپرداخت' },
      { name: 'months', label: 'تعداد اقساط', type: 'number' },
      { name: 'interval', label: 'دوره', type: 'select', options: intervalOptions, valueKey: 'id', labelKey: 'label' },
      { name: 'method', label: 'روش محاسبه سود', type: 'select', options: methodOptions, valueKey: 'id', labelKey: 'label' },
      { name: 'annualRate', label: 'نرخ سود سالانه (٪)', type: 'number' },
      { name: 'firstOffset', label: 'اولین قسط پس از (دوره)', type: 'number' },
      { name: 'graceDays', label: 'مهلت تشویقی (روز)', type: 'number' },
      { name: 'lateFeePercent', label: 'جریمه دیرکرد سالانه (٪)', type: 'number' },
      { type: 'section', label: 'حساب‌ها و وثیقه' },
      { name: 'accountId', label: 'حساب دریافت وام', type: 'select', options: accountOptions(), valueKey: 'id', labelKey: 'label' },
      { name: 'repayAccountId', label: 'حساب بازپرداخت اقساط', type: 'select', options: accountOptions(), valueKey: 'id', labelKey: 'label' },
      { name: 'fees', label: 'کارمزد/هزینه دریافت وام', type: 'number', money: true },
      { name: 'collateral', label: 'وثیقه', full: true, placeholder: 'مثلاً سند ملک، سفته، ضامن' },
      { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
    ];
    const values = { kind: 'received', startDate: jFormat(new Date()), months: 24, interval: 'monthly', method: 'annuity', annualRate: 23, firstOffset: 1, graceDays: 10, lateFeePercent: 6, accountId: defaultAccountId(), repayAccountId: defaultAccountId(), ...prefill };
    const fb = formBuilder(fields, values, { columns: 2 });
    const previewBox = h('div.plan-preview');
    function drawPreview() {
      const v = fb.getValues();
      const amount = toNumber(v.principal);
      if (!amount) { previewBox.innerHTML = '<div class="mut">برای دیدن برنامه بازپرداخت، مبلغ وام را وارد کنید</div>'; return; }
      const s = INS.buildSchedule({ amount, months: toNumber(v.months, 12), interval: v.interval, method: v.method, annualRate: toNumber(v.annualRate), startDate: v.startDate || jFormat(new Date()), firstOffset: toNumber(v.firstOffset, 1), graceDays: toNumber(v.graceDays), lateFeePercent: toNumber(v.lateFeePercent) });
      previewBox.innerHTML = `<div class="tip-box">${icon('info', 15)}<div>
          سود کل: <b>${money(s.totalInterest)}</b> • جمع بازپرداخت: <b>${money(s.totalPayable)}</b> •
          قسط: <b>${money(Math.round(s.totalPayable / Math.max(1, s.installments.length)))}</b></div></div>
        <div class="ve-table-wrap" style="max-height:30vh"><table class="ve-table"><thead><tr>
          <th class="c-w-idx">قسط</th><th>سررسید</th><th class="c-num">اصل</th><th class="c-num">سود</th><th class="c-num">مبلغ</th>
        </tr></thead><tbody>${s.installments.slice(0, 60).map(i => `<tr><td class="num">${L(i.no)}</td>
          <td class="num">${L(E(i.dueDate))}</td><td class="num">${money(i.principal, { noSymbol: true })}</td>
          <td class="num">${money(i.interest, { noSymbol: true })}</td><td class="num"><b>${money(i.amount, { noSymbol: true })}</b></td></tr>`).join('')}
        </tbody></table></div>`;
    }
    fb.root.addEventListener('change', drawPreview);
    const m = modal({
      title: 'ثبت وام', size: 'lg', content: h('div', {}, [fb.root, previewBox]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ذخیره پیش‌نویس', { variant: 'soft', onClick: () => saveIt(false) }),
        btn('ثبت و فعال‌سازی', { icon: 'check', variant: 'primary', onClick: () => saveIt(true) }),
      ],
    });
    function saveIt(activate) {
      const errs = fb.validate(); if (errs) { notify.error(errs[0].msg); return; }
      const v = fb.getValues();
      ['principal', 'months', 'annualRate', 'firstOffset', 'graceDays', 'lateFeePercent', 'fees'].forEach(k => v[k] = toNumber(v[k]));
      try {
        const rec = INS.createLoan(v);
        if (activate) INS.activateLoan(rec.id);
        m.close();
        notify.success(activate ? `وام ${rec.docNumber} فعال شد` : `پیش‌نویس وام ${rec.docNumber} ذخیره شد`);
        active = 'loans'; render();
        if (activate) openLoanDetail(rec.id);
      } catch (e) { notify.error(e.message); }
    }
    drawPreview();
  }

  function openPayForm(contractId, prefillNo = null) {
    const c = INS.getContract(contractId);
    if (!c) return;
    const sum = INS.contractSummary(contractId);
    const list = INS.summarize(c.installments || []);
    const noSel = h('select.inp');
    noSel.appendChild(h('option', { value: '', text: '— تخصیص خودکار به ترتیب سررسید —' }));
    list.installments.filter(i => !['paid', 'waived'].includes(i.status)).forEach(i => {
      const rem = round(toNumber(i.amount) - toNumber(i.paid));
      noSel.appendChild(h('option', { value: String(i.no), text: `قسط ${i.no} — سررسید ${i.dueDate} — مانده ${money(rem, { noSymbol: true })}`, selected: String(prefillNo || '') === String(i.no) }));
    });
    const amtInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: '' });
    const dateInp = datePicker({ value: jFormat(new Date()) });
    const accSel = h('select.inp');
    accountOptions().forEach(o => accSel.appendChild(h('option', { value: o.id, text: o.label, selected: o.id === (c.accountId || defaultAccountId()) })));
    const methodSel = h('select.inp');
    [['cash', 'نقد / صندوق'], ['pos', 'کارتخوان'], ['transfer', 'حواله بانکی'], ['cheque', 'چک']].forEach(([id, lb]) => methodSel.appendChild(h('option', { value: id, text: lb })));
    const noteInp = h('input.inp', { type: 'text', placeholder: 'یادداشت (اختیاری)' });
    const hint = h('div.tip-box');
    function drawHint() {
      const next = list.installments.find(i => !['paid', 'waived'].includes(i.status));
      const sel = noSel.value;
      const target = sel ? list.installments.find(i => String(i.no) === sel) : next;
      const rem = target ? round(toNumber(target.amount) - toNumber(target.paid)) : 0;
      hint.innerHTML = `${icon('info', 15)}<div>${target ? `قسط <b>${L(target.no)}</b> — سررسید <b class="num">${E(target.dueDate)}</b> — مانده <b>${money(rem)}</b>` : 'همه اقساط تسویه شده‌اند'}
        <br>جمع پرداختی تاکنون: <b>${money(sum.paidWithDown)}</b> • مانده کل: <b>${money(sum.remaining)}</b>${sum.overdue > 0 ? ` • معوق: <b style="color:var(--danger)">${money(sum.overdue)}</b>` : ''}</div>`;
      if (!amtInp.value) amtInp.value = String(rem || '');
    }
    noSel.addEventListener('change', () => { amtInp.value = ''; drawHint(); });

    const m = modal({
      title: `ثبت پرداخت اقساط — ${c.docNumber}`, size: 'md',
      content: h('div.ve-form', {}, [
        hint,
        h('label.ve-field', {}, [h('span', { text: 'قسط مورد نظر' }), noSel]),
        h('label.ve-field', {}, [h('span', { text: 'مبلغ پرداخت *' }), amtInp]),
        h('label.ve-field', {}, [h('span', { text: 'تاریخ پرداخت' }), dateInp]),
        h('label.ve-field', {}, [h('span', { text: 'حساب دریافت' }), accSel]),
        h('label.ve-field', {}, [h('span', { text: 'روش پرداخت' }), methodSel]),
        h('label.ve-field', {}, [h('span', { text: 'یادداشت' }), noteInp]),
      ]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ثبت پرداخت', { icon: 'cash', variant: 'primary', onClick: () => {
          const amount = toNumber(amtInp.value);
          if (!amount) { notify.error('مبلغ پرداخت را وارد کنید'); return; }
          try {
            const r = INS.payInstallment(contractId, {
              amount, installmentNo: noSel.value ? Number(noSel.value) : null,
              date: dateInp.value || jFormat(new Date()), accountId: accSel.value,
              method: methodSel.value, note: noteInp.value,
            });
            m.close();
            notify.success(`پرداخت ${money(amount)} ثبت شد (قسط ${r.applied.map(a => a.no).join(' و ')})`);
            render();
            openContractDetail(contractId);
          } catch (e) { notify.error(e.message); }
        } }),
      ],
    });
    drawHint();
  }

  function openLoanPayForm(loanId, prefillNo = null) {
    const l = INS.getLoan(loanId);
    if (!l) return;
    const sum = INS.loanSummary(loanId);
    const list = INS.summarize(l.installments || []);
    const noSel = h('select.inp');
    noSel.appendChild(h('option', { value: '', text: '— تخصیص خودکار به ترتیب سررسید —' }));
    list.installments.filter(i => !['paid', 'waived'].includes(i.status)).forEach(i => {
      const rem = round(toNumber(i.amount) - toNumber(i.paid));
      noSel.appendChild(h('option', { value: String(i.no), text: `قسط ${i.no} — سررسید ${i.dueDate} — مانده ${money(rem, { noSymbol: true })}`, selected: String(prefillNo || '') === String(i.no) }));
    });
    const amtInp = h('input.inp', { type: 'text', inputmode: 'decimal', value: '' });
    const dateInp = datePicker({ value: jFormat(new Date()) });
    const accSel = h('select.inp');
    accountOptions().forEach(o => accSel.appendChild(h('option', { value: o.id, text: o.label, selected: o.id === (l.repayAccountId || l.accountId || defaultAccountId()) })));
    const hint = h('div.tip-box');
    function drawHint() {
      const next = list.installments.find(i => !['paid', 'waived'].includes(i.status));
      const sel = noSel.value;
      const target = sel ? list.installments.find(i => String(i.no) === sel) : next;
      const rem = target ? round(toNumber(target.amount) - toNumber(target.paid)) : 0;
      hint.innerHTML = `${icon('info', 15)}<div>${INS.LOAN_KIND[l.kind].label} — ${E(l.lender || repo.partyName(l.partyId))}
        <br>${target ? `قسط <b>${L(target.no)}</b> — سررسید <b class="num">${E(target.dueDate)}</b> — مانده <b>${money(rem)}</b>` : 'همه اقساط تسویه شده‌اند'}
        <br>پرداخت‌شده: <b>${money(sum.paid)}</b> • مانده: <b>${money(sum.remaining)}</b>${sum.overdue > 0 ? ` • معوق: <b style="color:var(--danger)">${money(sum.overdue)}</b>` : ''}</div>`;
      if (!amtInp.value) amtInp.value = String(rem || '');
    }
    noSel.addEventListener('change', () => { amtInp.value = ''; drawHint(); });
    const m = modal({
      title: `پرداخت قسط وام — ${l.docNumber}`, size: 'md',
      content: h('div.ve-form', {}, [hint,
        h('label.ve-field', {}, [h('span', { text: 'قسط' }), noSel]),
        h('label.ve-field', {}, [h('span', { text: 'مبلغ *' }), amtInp]),
        h('label.ve-field', {}, [h('span', { text: 'تاریخ' }), dateInp]),
        h('label.ve-field', {}, [h('span', { text: 'حساب' }), accSel])]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ثبت پرداخت', { icon: 'cash', variant: 'primary', onClick: () => {
          const amount = toNumber(amtInp.value);
          if (!amount) { notify.error('مبلغ را وارد کنید'); return; }
          try {
            const r = INS.payLoanInstallment(loanId, { amount, installmentNo: noSel.value ? Number(noSel.value) : null, date: dateInp.value || jFormat(new Date()), accountId: accSel.value });
            m.close(); notify.success(`پرداخت ${money(amount)} ثبت شد`); render(); openLoanDetail(loanId);
          } catch (e) { notify.error(e.message); }
        } }),
      ],
    });
    drawHint();
  }

  /* ================= جزئیات ================= */
  function scheduleTable(list, extraCols = []) {
    return `<div class="ve-table-wrap"><table class="ve-table"><thead><tr>
      <th class="c-w-idx">قسط</th><th>سررسید</th><th class="c-num">اصل</th><th class="c-num">سود</th>
      <th class="c-num">مبلغ</th><th class="c-num">پرداخت‌شده</th><th class="c-num">مانده</th>
      <th class="c-ctr">وضعیت</th>${extraCols.map(c => `<th>${c.label}</th>`).join('')}
    </tr></thead><tbody>${list.map(i => {
      const rem = i.status === 'waived' ? 0 : Math.max(0, toNumber(i.amount) - toNumber(i.paid));
      return `<tr class="${i.status === 'overdue' ? 've-row-off' : ''}">
        <td class="num">${L(i.no)}</td><td class="num">${L(E(i.dueDate))}</td>
        <td class="num">${money(i.principal, { noSymbol: true })}</td>
        <td class="num">${money(i.interest, { noSymbol: true })}</td>
        <td class="num"><b>${money(i.amount, { noSymbol: true })}</b></td>
        <td class="num">${toNumber(i.paid) ? money(i.paid, { noSymbol: true }) : '—'}</td>
        <td class="num">${rem ? money(rem, { noSymbol: true }) : '—'}</td>
        <td class="c"><span class="bdg ${(INSTALLMENT_STATUS[i.status] || {}).color || 'muted'}">${E((INSTALLMENT_STATUS[i.status] || {}).label || i.status)}</span></td>
        ${extraCols.map(c => `<td>${c.value(i)}</td>`).join('')}</tr>`;
    }).join('')}</tbody></table></div>`;
  }

  function openContractDetail(id) {
    const c = INS.getContract(id);
    if (!c) return;
    const sum = INS.contractSummary(id);
    const list = sum.installments;
    const doc = c.docId ? query.find('documents', c.docId) : null;
    const pays = (c.payments || []).slice().reverse();
    const content = h('div.detail-body', {
      html: `
      <div class="kv-grid">
        <div><span>شماره قرارداد</span><b class="num">${E(c.docNumber)}</b></div>
        <div><span>مشتری</span><b>${E(repo.partyName(c.partyId))}</b></div>
        <div><span>فاکتور مرتبط</span>${doc ? `<b class="num">${E(doc.docNumber)}</b>` : '<b class="mut">—</b>'}</div>
        <div><span>تاریخ شروع</span><b class="num">${L(E(c.startDate))}</b></div>
        <div><span>مبلغ کل</span><b>${money(c.amount)}</b></div>
        <div><span>پیش‌پرداخت</span><b>${money(c.downPayment)}</b></div>
        <div><span>نرخ سود</span><b>${L(num(c.annualRate, 1))}٪ — ${E((INTEREST_METHODS[c.method] || {}).label || '')}</b></div>
        <div><span>دوره پرداخت</span><b>${E((PAY_INTERVALS[c.interval] || {}).label || '')}</b></div>
        ${c.guarantor ? `<div><span>ضامن</span><b>${E(c.guarantor)}${c.guarantorNationalId ? ' — ' + E(c.guarantorNationalId) : ''}</b></div>` : ''}
        ${c.note ? `<div class="full"><span>توضیحات</span><b>${E(c.note)}</b></div>` : ''}
      </div>
      <div class="stat-strip">
        <div><span>پرداخت‌شده (با پیش‌پرداخت)</span><b>${money(sum.paidWithDown)}</b></div>
        <div><span>مانده</span><b>${money(sum.remaining)}</b></div>
        <div><span>معوق</span><b style="color:${sum.overdue ? 'var(--danger)' : 'inherit'}">${money(sum.overdue)} (${L(sum.overdueCount)} قسط)</b></div>
        <div><span>جریمه تخمینی</span><b>${money(sum.lateFees)}</b></div>
        <div><span>پیشرفت</span><b>${L(num(sum.progress, 1))}٪</b></div>
      </div>
      <h4 class="det-h">برنامه اقساط</h4>
      ${scheduleTable(list)}
      <h4 class="det-h">پرداخت‌های ثبت‌شده</h4>
      ${pays.length ? `<div class="ve-table-wrap"><table class="ve-table"><thead><tr>
        <th>تاریخ</th><th class="c-num">مبلغ</th><th>اقساط</th><th>روش</th><th>یادداشت</th></tr></thead><tbody>
        ${pays.map(p => `<tr><td class="num">${L(E(p.date))}</td><td class="num"><b>${money(p.amount, { noSymbol: true })}</b></td>
          <td>${(p.installments || []).map(n => L(n)).join('، ')}</td><td>${E(p.method || '')}</td><td>${E(p.note || '')}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="mut">پرداختی ثبت نشده است</div>'}
      ${(c.chequeRefs || []).length ? `<h4 class="det-h">چک‌های تضمینی</h4><div class="small mut">${(c.chequeRefs || []).length} چک صادر شده است</div>` : ''}`,
    });
    const m = modal({
      title: `قرارداد اقساط ${c.docNumber}`, size: 'xl', content,
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => m.close() }),
        ...(doc ? [btn('مشاهده فاکتور', { icon: 'invoice', variant: 'ghost', onClick: () => { m.close(); navigate('doc-form', { view: doc.id }); } })] : []),
        btn('چاپ برنامه اقساط', { icon: 'print', variant: 'soft', onClick: () => printSchedule(id, 'contract') }),
        ...(c.status === 'draft' ? [btn('فعال‌سازی', { icon: 'check', variant: 'soft', onClick: () => { try { INS.activateContract(id); m.close(); notify.success('فعال شد'); render(); } catch (e) { notify.error(e.message); } } })] : []),
        btn('صدور چک برای اقساط', { icon: 'cash', variant: 'soft', onClick: async () => {
          try { const made = await INS.createChequesForContract(id, {}); notify.success(`${L(made.length)} چک دریافتنی صادر شد`); m.close(); render(); }
          catch (e) { notify.error(e.message); }
        } }),
        ...(c.status !== 'cancelled' && c.status !== 'completed' ? [btn('ثبت پرداخت قسط', { icon: 'cash', variant: 'primary', onClick: () => { m.close(); openPayForm(id); } })] : []),
      ],
    });
  }

  function openLoanDetail(id) {
    const l = INS.getLoan(id);
    if (!l) return;
    const sum = INS.loanSummary(id);
    const pays = (l.payments || []).slice().reverse();
    const m = modal({
      title: `وام ${l.docNumber} — ${INS.LOAN_KIND[l.kind].label}`, size: 'xl',
      content: h('div.detail-body', {
        html: `
        <div class="kv-grid">
          <div><span>نوع وام</span><b>${E(INS.LOAN_KIND[l.kind].label)}</b></div>
          <div><span>${l.kind === 'received' ? 'وام‌دهنده' : 'گیرنده وام'}</span><b>${E(l.lender || repo.partyName(l.partyId) || '—')}</b></div>
          <div><span>شماره قرارداد</span><b class="num">${E(l.contractNo || '—')}</b></div>
          <div><span>تاریخ</span><b class="num">${L(E(l.startDate))}</b></div>
          <div><span>اصل وام</span><b>${money(l.principal)}</b></div>
          <div><span>کارمزد</span><b>${money(l.fees)}</b></div>
          <div><span>نرخ سود</span><b>${L(num(l.annualRate, 1))}٪ — ${E((INTEREST_METHODS[l.method] || {}).label || '')}</b></div>
          <div><span>وثیقه</span><b>${E(l.collateral || '—')}</b></div>
        </div>
        <div class="stat-strip">
          <div><span>پرداخت‌شده</span><b>${money(sum.paid)}</b></div>
          <div><span>مانده</span><b>${money(sum.remaining)}</b></div>
          <div><span>معوق</span><b style="color:${sum.overdue ? 'var(--danger)' : 'inherit'}">${money(sum.overdue)}</b></div>
          <div><span>سود کل</span><b>${money(sum.interestPaid + sum.remaining > 0 ? sum.total - sum.principal : 0)}</b></div>
          <div><span>پیشرفت</span><b>${L(num(sum.progress, 1))}٪</b></div>
        </div>
        <h4 class="det-h">برنامه بازپرداخت</h4>
        ${scheduleTable(sum.installments)}
        <h4 class="det-h">پرداخت‌های ثبت‌شده</h4>
        ${pays.length ? `<div class="ve-table-wrap"><table class="ve-table"><thead><tr>
          <th>تاریخ</th><th class="c-num">مبلغ</th><th>اقساط</th><th>حساب</th></tr></thead><tbody>
          ${pays.map(p => `<tr><td class="num">${L(E(p.date))}</td><td class="num"><b>${money(p.amount, { noSymbol: true })}</b></td>
            <td>${(p.installments || []).map(n => L(n)).join('، ')}</td><td>${E((query.find('accounts', p.accountId) || {}).name || '—')}</td></tr>`).join('')}
          </tbody></table></div>` : '<div class="mut">پرداختی ثبت نشده است</div>'}`,
      }),
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => m.close() }),
        btn('چاپ برنامه بازپرداخت', { icon: 'print', variant: 'soft', onClick: () => printSchedule(id, 'loan') }),
        ...(l.status === 'draft' ? [btn('فعال‌سازی وام', { icon: 'check', variant: 'soft', onClick: () => { try { INS.activateLoan(id); m.close(); notify.success('وام فعال شد'); render(); } catch (e) { notify.error(e.message); } } })] : []),
        ...(l.status !== 'cancelled' && l.status !== 'completed' ? [btn('پرداخت قسط', { icon: 'cash', variant: 'primary', onClick: () => { m.close(); openLoanPayForm(id); } })] : []),
      ],
    });
  }

  async function cancelContract(id) {
    const c = INS.getContract(id);
    const ok = await confirmDialog({
      title: 'فسخ قرارداد اقساط', message: `قرارداد «${c.docNumber}» فسخ شود؟`, danger: true, confirmText: 'فسخ قرارداد',
      details: 'همه پرداخت‌های ثبت‌شده در «مالی» برگشت می‌خورند و مانده حساب مشتری اصلاح می‌شود.',
    });
    if (!ok) return;
    try { INS.cancelContract(id, { reason: 'فسخ از رابط کاربری' }); notify.success('قرارداد فسخ شد'); render(); } catch (e) { notify.error(e.message); }
  }

  async function cancelLoan(id) {
    const l = INS.getLoan(id);
    const ok = await confirmDialog({ title: 'لغو وام', message: `وام «${l.docNumber}» لغو شود؟`, danger: true, confirmText: 'لغو وام', details: 'تراکنش‌های مالی این وام برگشت می‌خورند.' });
    if (!ok) return;
    try { INS.cancelLoan(id, { reason: 'لغو از رابط کاربری' }); notify.success('وام لغو شد'); render(); } catch (e) { notify.error(e.message); }
  }

  async function printSchedule(id, kind) {
    const { printScheduleSheet } = await import('../services/print.js');
    printScheduleSheet(id, kind);
  }

  render();
  return page;
}
