/**
 * فاکتوریار — نمای دفتر کل دوبل: نمودار حساب‌ها، روزنامه، دفتر کل، تراز آزمایی، ترازنامه
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, settings, cmd } from '../data/db.js';
import { money, num, toNumber, round, percent } from '../utils/numbers.js';
import { jFormat, monthRange, yearRange } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, badge, modal, formBuilder, confirmDialog, notify, emptyState, tabs, datePicker, statGrid, kpi, L } from '../ui/components.js';
import * as GL from '../reports/ledger.js';
import { exportRowsCSV, exportRowsToXLSX } from '../services/io.js';
import { navigate } from '../router.js';

const E = escapeHtml;
const TYPE_LABEL = { asset: 'دارایی', liability: 'بدهی', equity: 'حقوق صاحبان سهام', revenue: 'درآمد', cogs: 'بهای تمام‌شده', expense: 'هزینه' };
const TYPE_COLOR = { asset: 'success', liability: 'warning', equity: 'purple', revenue: 'primary', cogs: 'info', expense: 'danger' };

export default async function ledgerView(params = {}) {
  const page = h('div.page');
  let active = params.tab || 'trial';
  const mr = yearRange(new Date());
  const state = { from: params.from || mr.from, to: params.to || mr.to, account: params.account || '1020', asOf: params.asOf || jFormat(new Date()) };

  page.appendChild(pageHeader('دفتر کل دوبل و ترازنامه', {
    icon: 'book',
    subtitle: 'اسناد حسابداری به‌صورت خودکار از رویدادهای کسب‌وکار اشتقاق می‌شوند (روش دائمی)',
    breadcrumb: ['مالی', 'دفتر کل و ترازنامه'],
    actions: [btn('ثبت سند دستی', { icon: 'plus', variant: 'primary', onClick: () => openManual() })],
  }));

  page.appendChild(tabs([
    { key: 'trial', label: 'تراز آزمایی', icon: 'chart' },
    { key: 'balance', label: 'ترازنامه', icon: 'book' },
    { key: 'journal', label: 'دفتر روزنامه', icon: 'list' },
    { key: 'ledger', label: 'دفتر کل', icon: 'history' },
    { key: 'income', label: 'سود و زیان دوبل', icon: 'percent' },
    { key: 'coa', label: 'نمودار حساب‌ها', icon: 'grid' },
  ], active, k => { active = k; render(); }));

  const holder = h('div');
  page.appendChild(holder);

  function filterBar(extra = []) {
    const fromDp = datePicker({ value: state.from });
    const toDp = datePicker({ value: state.to });
    fromDp.querySelector('input').addEventListener('change', () => { state.from = fromDp.dataset.dateValue; render(); });
    toDp.querySelector('input').addEventListener('change', () => { state.to = toDp.dataset.dateValue; render(); });
    return toolbar([
      h('div.date-filter', {}, [h('label', { text: 'از' }), fromDp, h('label', { text: 'تا' }), toDp]),
      ...extra,
      { type: 'spacer' },
      { type: 'group', items: [
        { label: 'چاپ', icon: 'print', variant: 'ghost', size: 'sm', onClick: () => doPrint() },
        { label: 'CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('csv') },
        { label: 'اکسل', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => doExport('xlsx') },
      ] },
    ]);
  }

  function render() {
    holder.innerHTML = '';
    holder.appendChild(({ trial, balance, journal, ledger, income, coa: coaTab }[active] || (() => null))());
  }

  /* ---------- تراز آزمایی ---------- */
  function trial() {
    const tb = GL.trialBalance({ from: state.from, to: state.to });
    const wrap = h('div.stack');
    wrap.appendChild(h('div.row-flex', {}, [
      tb.totals.balanced
        ? h('div.tip-box', { style: 'flex:1', html: `${icon('check', 17)}<div>تراز آزمایی <b>متوازن</b> است — جمع بدهکار = جمع بستانکار = <b>${money(tb.totals.debit)}</b> (${L(tb.entryCount)} سند)</div>` })
        : h('div.tip-box', { style: 'flex:1;border-color:var(--danger);background:var(--danger-soft)', html: `${icon('alert', 17)}<div>⚠ تراز آزمایی متوازن نیست! اختلاف: ${money(Math.abs(tb.totals.debit - tb.totals.credit))}</div>` }),
    ]));
    wrap.appendChild(filterBar());
    wrap.appendChild(card('تراز آزمایی دوره', dataTable({
      columns: [
        { key: 'code', label: 'کد', align: 'center', width: '80px', value: r => `<span class="num b">${L(r.code)}</span>` },
        { key: 'name', label: 'نام حساب', align: 'left', value: r => `<b>${E(r.name)}</b>` },
        { key: 'type', label: 'گروه', align: 'center', width: '140px', value: r => `<span class="badge b-${TYPE_COLOR[r.type] || 'muted'}">${E(TYPE_LABEL[r.type] || r.type)}</span>` },
        { key: 'debit', label: 'بدهکار', align: 'right', width: '140px', value: r => r.debit ? money(r.debit, { noSymbol: true }) : '<span class="mut">—</span>' },
        { key: 'credit', label: 'بستانکار', align: 'right', width: '140px', value: r => r.credit ? money(r.credit, { noSymbol: true }) : '<span class="mut">—</span>' },
        { key: 'balance', label: 'مانده', align: 'right', width: '150px', value: r => `<b class="num">${money(r.balance, { noSymbol: true })}</b> <small class="mut">${r.nature === 'debit' ? 'در' : 'بس'}</small>` },
      ],
      rows: tb.rows, pageSize: 40, dense: true, sortKey: 'code', sortDir: 1,
      summary: ['', '', '', money(tb.totals.debit, { noSymbol: true }), money(tb.totals.credit, { noSymbol: true }), ''],
      onRowClick: r => { state.account = r.code; active = 'ledger'; render(); },
    }).el));
    return wrap;
  }

  /* ---------- ترازنامه ---------- */
  function balance() {
    const bs = GL.balanceSheet({ asOf: state.asOf, from: state.from });
    const wrap = h('div.stack');
    const asOfDp = datePicker({ value: state.asOf });
    asOfDp.querySelector('input').addEventListener('change', () => { state.asOf = asOfDp.dataset.dateValue; render(); });
    wrap.appendChild(filterBar([h('div.date-filter', {}, [h('label', { text: 'تا تاریخ' }), asOfDp])]));
    wrap.appendChild(h('div.row-flex', {}, [
      bs.balanced
        ? h('div.tip-box', { style: 'flex:1', html: `${icon('check', 17)}<div>ترازنامه <b>متوازن</b> است: دارایی = بدهی + حقوق صاحبان سهام = <b>${money(bs.totalAssets)}</b></div>` })
        : h('div.tip-box', { style: 'flex:1;border-color:var(--danger);background:var(--danger-soft)', html: `${icon('alert', 17)}<div>⚠ ترازنامه متوازن نیست — اختلاف: ${money(Math.abs(bs.totalAssets - bs.totalLiabEquity))}</div>` }),
    ]));
    wrap.appendChild(statGrid([
      kpi({ title: 'جمع دارایی‌ها', value: money(bs.totalAssets), icon: 'box', color: 'success' }),
      kpi({ title: 'جمع بدهی‌ها', value: money(bs.totalLiab), icon: 'building', color: 'warning' }),
      kpi({ title: 'حقوق صاحبان سهام', value: money(bs.totalEquity), sub: `شامل سود دوره: ${money(bs.netIncome)}`, icon: 'users', color: 'primary' }),
      kpi({ title: 'نسبت بدهی به دارایی', value: percent(bs.totalAssets ? (bs.totalLiab / bs.totalAssets) * 100 : 0, 0), icon: 'percent', color: 'info' }),
    ], 4));

    const mk = (title, rows, total, color) => card(title, rows.length ? dataTable({
      columns: [
        { key: 'code', label: 'کد', align: 'center', width: '80px', value: r => `<span class="num">${L(r.code)}</span>` },
        { key: 'name', label: 'شرح', align: 'left', value: r => E(r.name) },
        { key: 'balance', label: 'مبلغ', align: 'right', value: r => `<b class="num">${money(r.balance, { noSymbol: true })}</b>` },
        { key: 'pct', label: '٪ از جمع', align: 'center', width: '90px', value: r => total ? L(Math.round(Math.abs(r.balance) / Math.abs(total) * 100)) + '٪' : '—' },
      ],
      rows, pageSize: 30, dense: true, sortKey: 'code', sortDir: 1,
      summary: ['', `جمع ${title}`, money(total, { noSymbol: true }), ''],
      onRowClick: r => { state.account = r.code; active = 'ledger'; render(); },
    }).el : emptyState('موردی نیست'), {});

    const grid = h('div.grid-2');
    grid.appendChild(mk('دارایی‌ها', bs.assets, bs.totalAssets));
    const liabEq = h('div.stack');
    liabEq.appendChild(mk('بدهی‌ها', bs.liabilities, bs.totalLiab));
    liabEq.appendChild(mk('حقوق صاحبان سهام', [...bs.equity, { code: '—', name: `سود (زیان) انباشته دوره`, balance: bs.netIncome, type: 'equity' }], bs.totalEquity));
    grid.appendChild(liabEq);
    wrap.appendChild(grid);
    return wrap;
  }

  /* ---------- دفتر روزنامه ---------- */
  function journal() {
    const list = GL.entries({ from: state.from, to: state.to });
    const wrap = h('div.stack');
    wrap.appendChild(filterBar());
    const body = h('div');
    if (!list.length) body.appendChild(emptyState('سندی در این بازه وجود ندارد'));
    for (const e of list) {
      body.appendChild(card(null, h('table.dt', {
        html: `<thead><tr>
          <th class="c" style="width:150px">${L(E(e.no))}</th>
          <th class="c" style="width:100px">${L(E(e.date))}</th>
          <th class="l">${E(e.desc)} <span class="badge b-muted">${E(e.source.split(':')[0])}</span>${e.source === 'manual' ? ' <button class="act-btn danger" data-del="' + E(e.refId) + '" title="حذف سند دستی">' + icon('trash', 15) + '</button>' : ''}</th>
          <th class="n" style="width:130px">بدهکار</th><th class="n" style="width:130px">بستانکار</th>
        </tr></thead>
        <tbody>${e.lines.map(l => `<tr>
          <td class="c num">${L(l.code)}</td><td class="l" colspan="2">${E(GL.accountName(l.code).split('—')[1] || '')}${l.desc ? ` <span class="mut small">— ${E(l.desc)}</span>` : ''}</td>
          <td class="n num">${l.debit ? money(l.debit, { noSymbol: true }) : ''}</td>
          <td class="n num">${l.credit ? money(l.credit, { noSymbol: true }) : ''}</td></tr>`).join('')}
        </tbody>
        <tfoot><tr><td colspan="3" class="l b">جمع سند</td><td class="n num b">${money(e.debit, { noSymbol: true })}</td><td class="n num b">${money(e.credit, { noSymbol: true })}</td></tr></tfoot>`,
      }), { class: 'flat' }));
    }
    body.addEventListener('click', async (ev) => {
      const del = ev.target.closest('[data-del]');
      if (!del) return;
      const ok = await confirmDialog({ title: 'حذف سند دستی', message: 'سند دستی حذف شود؟', danger: true, confirmText: 'حذف' });
      if (!ok) return;
      GL.removeManualEntry(del.dataset.del);
      notify.success('حذف شد'); render();
    });
    wrap.appendChild(body);
    return wrap;
  }

  /* ---------- دفتر کل ---------- */
  function ledger() {
    const gl = GL.generalLedger(state.account, { from: state.from, to: state.to });
    const wrap = h('div.stack');
    const accSel = h('select.inp', { style: 'max-width:320px', 'aria-label': 'حساب دفتر کل' });
    GL.coa().forEach(a => {
      const o = h('option', { value: a.code, text: `${a.code} — ${a.name}` });
      if (a.code === state.account) o.selected = true;
      accSel.appendChild(o);
    });
    accSel.addEventListener('change', () => { state.account = accSel.value; render(); });
    wrap.appendChild(filterBar([h('div.mini-select', {}, [h('label', { text: 'حساب' }), accSel])]));
    wrap.appendChild(statGrid([
      kpi({ title: 'حساب', value: E(gl.account.name), sub: gl.account.code, icon: 'book', color: TYPE_COLOR[gl.account.type] || 'primary' }),
      kpi({ title: 'جمع بدهکار', value: money(gl.totals.debit), icon: 'arrowDown', color: 'success' }),
      kpi({ title: 'جمع بستانکار', value: money(gl.totals.credit), icon: 'arrowUp', color: 'warning' }),
      kpi({ title: 'مانده پایان دوره', value: money(gl.ending), sub: gl.account.nature === 'debit' ? 'ماهیت بدهکار' : 'ماهیت بستانکار', icon: 'wallet', color: gl.ending >= 0 ? 'primary' : 'danger' }),
    ], 4));
    wrap.appendChild(card(`گردش حساب ${E(gl.account.code)} — ${E(gl.account.name)}`, dataTable({
      columns: [
        { key: 'no', label: 'شماره سند', align: 'center', width: '160px', value: r => `<span class="num">${L(E(r.no))}</span>` },
        { key: 'date', label: 'تاریخ', align: 'center', width: '100px', value: r => `<span class="num">${L(r.date)}</span>` },
        { key: 'desc', label: 'شرح', align: 'left', value: r => E(r.desc) },
        { key: 'debit', label: 'بدهکار', align: 'right', width: '130px', value: r => r.debit ? money(r.debit, { noSymbol: true }) : '<span class="mut">—</span>' },
        { key: 'credit', label: 'بستانکار', align: 'right', width: '130px', value: r => r.credit ? money(r.credit, { noSymbol: true }) : '<span class="mut">—</span>' },
        { key: 'balance', label: 'مانده جاری', align: 'right', width: '140px', value: r => `<b class="num">${money(r.balance, { noSymbol: true })}</b>` },
      ],
      rows: gl.rows, pageSize: 30, dense: true, sortKey: null,
      summary: ['', '', '', money(gl.totals.debit, { noSymbol: true }), money(gl.totals.credit, { noSymbol: true }), money(gl.ending, { noSymbol: true })],
    }).el));
    return wrap;
  }

  /* ---------- سود و زیان دوبل ---------- */
  function income() {
    const is = GL.incomeStatement({ from: state.from, to: state.to });
    const wrap = h('div.stack');
    wrap.appendChild(filterBar());
    wrap.appendChild(statGrid([
      kpi({ title: 'درآمد فروش', value: money(is.salesRevenue), sub: `سایر درآمدها: ${money(is.otherRevenue)}`, icon: 'cart', color: 'primary' }),
      kpi({ title: 'بهای تمام‌شده', value: money(is.cogs), icon: 'box', color: 'warning' }),
      kpi({ title: 'هزینه‌های عملیاتی', value: money(is.expenses), icon: 'wallet', color: 'danger' }),
      kpi({ title: 'سود (زیان) خالص', value: money(is.netProfit), sub: `حاشیه: ${percent(is.revenue ? is.netProfit / is.revenue * 100 : 0, 1)}`, icon: is.netProfit >= 0 ? 'arrowUp' : 'arrowDown', color: is.netProfit >= 0 ? 'success' : 'danger' }),
    ], 4));
    wrap.appendChild(card('صورت سود و زیان (بر اساس دفتر کل)', dataTable({
      columns: [
        { key: 'code', label: 'کد', align: 'center', width: '80px', value: r => `<span class="num">${L(r.code)}</span>` },
        { key: 'name', label: 'شرح', align: 'left', value: r => E(r.name) },
        { key: 'type', label: 'گروه', align: 'center', width: '140px', value: r => `<span class="badge b-${TYPE_COLOR[r.type]}">${E(TYPE_LABEL[r.type])}</span>` },
        { key: 'balance', label: 'مبلغ', align: 'right', width: '150px', value: r => `<b class="num">${money(r.nature === 'debit' ? r.balance : -r.balance, { noSymbol: true })}</b>` },
      ],
      rows: is.rows, pageSize: 40, dense: true, sortKey: 'code', sortDir: 1,
    }).el));
    return wrap;
  }

  /* ---------- نمودار حساب‌ها ---------- */
  function coaTab() {
    const wrap = h('div.stack');
    wrap.appendChild(card('نمودار حساب‌ها (Chart of Accounts)', dataTable({
      columns: [
        { key: 'code', label: 'کد', align: 'center', width: '80px', value: r => `<span class="num b">${L(r.code)}</span>` },
        { key: 'name', label: 'نام حساب', align: 'left', value: r => `<b>${E(r.name)}</b>${r.manual ? ' <span class="badge b-info">دستی</span>' : ''}` },
        { key: 'type', label: 'گروه', align: 'center', width: '160px', value: r => `<span class="badge b-${TYPE_COLOR[r.type]}">${E(TYPE_LABEL[r.type])}</span>` },
        { key: 'nature', label: 'ماهیت', align: 'center', width: '100px', value: r => r.nature === 'debit' ? 'بدهکار' : 'بستانکار' },
      ],
      rows: GL.coa(), pageSize: 40, dense: true, sortKey: 'code', sortDir: 1,
      onRowClick: r => { state.account = r.code; active = 'ledger'; render(); },
    }).el, {
      actions: [btn('افزودن حساب', { icon: 'plus', size: 'sm', variant: 'soft', onClick: () => {
        const fb = formBuilder([
          { name: 'code', label: 'کد (۴ رقم)', required: true, validate: v => /^\d{4}$/.test(String(v || '')) ? '' : 'کد باید ۴ رقم باشد' },
          { name: 'name', label: 'نام حساب', required: true },
          { name: 'type', label: 'گروه', type: 'select', required: true, options: Object.entries(TYPE_LABEL).map(([id, label]) => ({ id, label })), valueKey: 'id', labelKey: 'label' },
        ], { type: 'expense' }, { columns: 2 });
        const m = modal({
          title: 'حساب جدید', size: 'sm', content: fb.root,
          footer: [
            btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
            btn('افزودن', { icon: 'save', variant: 'primary', onClick: () => {
              const errs = fb.validate(); if (errs) { notify.error(errs[0].msg); return; }
              try { const v = fb.getValues(); GL.addCoaAccount(v); notify.success('حساب افزوده شد'); m.close(); render(); }
              catch (e) { notify.error(e.message); }
            } }),
          ],
        });
      } })],
    }));
    return wrap;
  }

  /* ---------- سند دستی ---------- */
  function openManual() {
    const lines = [];
    const linesWrap = h('div.sub-rows');
    function drawLines() {
      linesWrap.innerHTML = '';
      lines.forEach((ln, i) => {
        const sel = h('select.inp', { 'aria-label': 'حساب سند دستی — ردیف ' + (i + 1) });
        GL.coa().forEach(a => { const o = h('option', { value: a.code, text: `${a.code} — ${a.name}` }); if (a.code === ln.code) o.selected = true; sel.appendChild(o); });
        sel.addEventListener('change', () => { lines[i].code = sel.value; upd(); });
        const dr = h('input.inp', { type: 'text', inputmode: 'decimal', value: ln.debit || '', placeholder: 'بدهکار' });
        dr.addEventListener('input', () => { lines[i].debit = toNumber(dr.value); upd(); });
        const cr = h('input.inp', { type: 'text', inputmode: 'decimal', value: ln.credit || '', placeholder: 'بستانکار' });
        cr.addEventListener('input', () => { lines[i].credit = toNumber(cr.value); upd(); });
        const del = h('button.act-btn.danger', { type: 'button', html: icon('trash', 15), title: 'حذف خط' });
        del.addEventListener('click', () => { lines.splice(i, 1); drawLines(); });
        linesWrap.appendChild(h('div.sub-row', { style: 'grid-template-columns:1fr 110px 110px 34px' }, [sel, dr, cr, del]));
      });
      upd();
    }
    const balBox = h('div.small.mut', { style: 'margin-top:8px' });
    function upd() {
      const dr = lines.reduce((a, l) => a + toNumber(l.debit), 0);
      const cr = lines.reduce((a, l) => a + toNumber(l.credit), 0);
      balBox.innerHTML = `بدهکار: <b>${money(dr, { noSymbol: true })}</b> — بستانکار: <b>${money(cr, { noSymbol: true })}</b> — ${Math.abs(dr - cr) < 1 ? '<span style="color:var(--success)">متوازن ✓</span>' : `<span style="color:var(--danger)">اختلاف: ${money(Math.abs(dr - cr), { noSymbol: true })}</span>`}`;
    }
    lines.push({ code: '1010', debit: '', credit: '' }, { code: '4100', debit: '', credit: '' });
    drawLines();

    const head = formBuilder([
      { name: 'date', label: 'تاریخ سند', type: 'date', required: true },
      { name: 'desc', label: 'شرح سند', required: true, placeholder: 'مثلاً: اصلاح ثبت هزینه حمل' },
    ], { date: jFormat(new Date()), desc: '' }, { columns: 2 });

    const m = modal({
      title: 'ثبت سند دستی دوبل', size: 'lg',
      content: h('div', {}, [head.root, h('div.sub-form', { style: 'margin-top:14px' }, [
        h('div.sub-form-title', { html: icon('list', 15) + '<span>خطوط سند</span>' }),
        h('div.sub-row', { style: 'grid-template-columns:1fr 110px 110px 34px;font-size:.72rem;color:var(--muted)', html: '<span>حساب</span><span>بدهکار</span><span>بستانکار</span><span></span>' }),
        linesWrap,
        btn('افزودن خط', { icon: 'plus', size: 'sm', variant: 'soft', onClick: () => { lines.push({ code: '', debit: '', credit: '' }); drawLines(); } }),
        balBox,
      ])]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ثبت سند', {
          icon: 'save', variant: 'primary',
          onClick: () => {
            const errs = head.validate(); if (errs) { notify.error(errs[0].msg); return; }
            try {
              const v = head.getValues();
              const rec = GL.addManualEntry({ date: v.date, desc: v.desc, lines });
              notify.success(`سند دستی ${rec.no} ثبت شد`);
              m.close(); render();
            } catch (e) { notify.error(e.message); }
          },
        }),
      ],
    });
  }

  /* ---------- خروجی ---------- */
  function currentRows() {
    if (active === 'trial') { const tb = GL.trialBalance({ from: state.from, to: state.to }); return { name: 'تراز آزمایی', rows: tb.rows.map(r => ({ 'کد': r.code, 'نام حساب': r.name, 'گروه': TYPE_LABEL[r.type], 'بدهکار': r.debit, 'بستانکار': r.credit, 'مانده': r.balance })) }; }
    if (active === 'ledger') { const g = GL.generalLedger(state.account, { from: state.from, to: state.to }); return { name: 'دفتر کل ' + state.account, rows: g.rows.map(r => ({ 'سند': r.no, 'تاریخ': r.date, 'شرح': r.desc, 'بدهکار': r.debit, 'بستانکار': r.credit, 'مانده': r.balance })) }; }
    if (active === 'income') { const i = GL.incomeStatement({ from: state.from, to: state.to }); return { name: 'سود و زیان دوبل', rows: i.rows.map(r => ({ 'کد': r.code, 'شرح': r.name, 'گروه': TYPE_LABEL[r.type], 'مبلغ': r.balance })) }; }
    if (active === 'balance') { const b = GL.balanceSheet({ asOf: state.asOf, from: state.from }); return { name: 'ترازنامه', rows: [...b.assets.map(r => ({ 'گروه': 'دارایی', 'کد': r.code, 'شرح': r.name, 'مبلغ': r.balance })), ...b.liabilities.map(r => ({ 'گروه': 'بدهی', 'کد': r.code, 'شرح': r.name, 'مبلغ': r.balance })), ...b.equity.map(r => ({ 'گروه': 'حقوق صاحبان سهام', 'کد': r.code, 'شرح': r.name, 'مبلغ': r.balance })), { 'گروه': 'حقوق صاحبان سهام', 'کد': '—', 'شرح': 'سود (زیان) دوره', 'مبلغ': b.netIncome }] }; }
    const list = GL.entries({ from: state.from, to: state.to });
    return { name: 'دفتر روزنامه', rows: list.flatMap(e => e.lines.map(l => ({ 'سند': e.no, 'تاریخ': e.date, 'شرح': e.desc, 'کد': l.code, 'حساب': GL.accountName(l.code), 'بدهکار': l.debit, 'بستانکار': l.credit }))) };
  }

  function doExport(kind) {
    const { name, rows } = currentRows();
    if (!rows.length) { notify.warn('داده‌ای برای خروجی نیست'); return; }
    const cols = Object.keys(rows[0]).map(k => ({ key: k, label: k }));
    try {
      if (kind === 'csv') exportRowsCSV(rows, cols, `ledger-${active}.csv`);
      else exportRowsToXLSX(rows, cols, name);
      notify.success('خروجی دانلود شد');
    } catch (e) { notify.error(e.message); }
  }

  function doPrint() {
    import('../services/print.js').then(({ printReport }) => {
      const { name, rows } = currentRows();
      const cols = Object.keys(rows[0] || {});
      printReport({
        title: name,
        subtitle: `بازه: ${state.from} تا ${state.to}`,
        columns: cols.map(k => ({ label: k, align: ['بدهکار', 'بستانکار', 'مانده', 'مبلغ'].includes(k) ? 'right' : 'left', value: r => typeof r[k] === 'number' ? money(r[k], { noSymbol: true }) : E(String(r[k] ?? '')) })),
        rows, sign: true,
      });
    });
  }

  render();
  return page;
}
