/**
 * فاکتوریار — نمای سامانه مؤدیان (صف ارسال صورتحساب الکترونیکی)
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, settings } from '../data/db.js';
import { money, toNumber } from '../utils/numbers.js';
import { jFormat } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, badge, modal, formBuilder, confirmDialog, notify, emptyState, statGrid, kpi, L } from '../ui/components.js';
import * as MO from '../services/mouodian.js';
import { exportMouodianCSV, exportMouodianXML } from '../services/mouodian-export.js';
import { navigate } from '../router.js';

const E = escapeHtml;
const STATUS_COLOR = { sent: 'success', pending: 'warning', failed: 'danger' };

export default async function mouodianView(params = {}) {
  const page = h('div.page');
  const state = { status: params.status || '', q: '' };

  page.appendChild(pageHeader('سامانه مؤدیان — صورتحساب الکترونیکی', {
    icon: 'shield',
    subtitle: 'ساخت پیام رسمی صورتحساب، اعتبارسنجی، ارسال آنلاین و صف ارسال آفلاین',
    breadcrumb: ['سامانه', 'سامانه مؤدیان'],
    actions: [
      btn('پیکربندی اتصال', { icon: 'settings', variant: 'soft', onClick: openConfig }),
      btn('ارسال صورتحساب جدید', { icon: 'upload', variant: 'primary', onClick: openSend }),
    ],
  }));

  const c = MO.config();
  page.appendChild(h('div.tip-box', {
    html: `${icon(c.enabled && c.apiKey ? 'check' : 'alert', 17)}<div>
      وضعیت اتصال: <b>${c.enabled ? (c.apiKey ? 'پیکربندی شده — حالت ' + (c.mode === 'prod' ? 'عملیاتی' : 'آزمایشی') : 'فعال بدون کلید API') : 'غیرفعال'}</b>
      • نقطه پایان: <code dir="ltr">${E(MO.endpointUrl())}</code>
      <br>صورتحساب‌ها با مبالغ <b>ریال</b> و تاریخ میلادی ISO (+03:30) ساخته می‌شوند. بدون کلید API یا شبکه، ارسال‌ها در صف «در انتظار» می‌مانند و بعداً با «تلاش مجدد» ارسال می‌شوند.
    </div>`,
  }));

  function kpis() {
    const s = MO.outboxStats();
    return statGrid([
      kpi({ title: 'ارسال شده', value: L(s.sent), sub: 'پذیرفته‌شده توسط سامانه', icon: 'check', color: 'success' }),
      kpi({ title: 'در انتظار ارسال', value: L(s.pending), sub: 'در صف outbox', icon: 'clock', color: 'warning' }),
      kpi({ title: 'ناموفق', value: L(s.failed), sub: 'نیازمند بررسی/تلاش مجدد', icon: 'alert', color: 'danger' }),
      kpi({ title: 'آماده ارسال', value: L(MO.pendingDocs().length), sub: 'فاکتور تأییدشده بدون سابقه ارسال', icon: 'invoice', color: 'primary', onClick: openSend }),
    ], 4);
  }

  function rows() { return MO.listOutbox({ status: state.status, q: state.q }); }

  function buildTable() {
    return dataTable({
      columns: [
        { key: 'docNumber', label: 'شماره سند', align: 'center', width: '120px', value: r => `<b class="num">${L(E(r.docNumber))}</b>` },
        { key: 'ref', label: 'شناسه یکتا', align: 'center', width: '170px', value: r => `<span class="mono small" dir="ltr">${E(r.payload?.invoiceReferenceId || '—')}</span>` },
        { key: 'date', label: 'تاریخ صورتحساب', align: 'center', width: '120px', value: r => `<span class="num small" dir="ltr">${E((r.payload?.invoiceDate || '').slice(0, 10))}</span>` },
        { key: 'amount', label: 'مبلغ قابل پرداخت', align: 'right', width: '140px', value: r => `<b class="num">${money(toNumber(r.payload?.totals?.amountPayable) / 10)}</b>` },
        { key: 'status', label: 'وضعیت', align: 'center', width: '110px', value: r => `<span class="badge b-${STATUS_COLOR[r.status] || 'muted'}">${E(r.statusLabel)}</span>` },
        { key: 'attempts', label: 'تلاش', align: 'center', width: '70px', value: r => L(r.attempts || 0) },
        { key: 'referenceId', label: 'کد رهگیری سامانه', align: 'center', width: '150px', value: r => r.referenceId ? `<span class="mono small" dir="ltr">${E(String(r.referenceId))}</span>` : '<span class="mut">—</span>' },
        { key: 'lastError', label: 'خطا', align: 'left', value: r => r.lastError ? `<span class="small" style="color:var(--danger)">${E(r.lastError.slice(0, 60))}</span>` : '<span class="mut">—</span>' },
      ],
      rows: rows(), pageSize: 20, dense: true, sortKey: null,
      empty: 'صورتحسابی در صف نیست — با «ارسال صورتحساب جدید» شروع کنید',
      onRowClick: r => showPayload(r),
      actions: r => [
        { icon: 'eye', title: 'مشاهده پیام (JSON)', variant: 'soft', onClick: () => showPayload(r) },
        { icon: 'check', title: 'گزارش اعتبارسنجی', onClick: () => showValidation(r) },
        { icon: 'refresh', title: 'تلاش مجدد ارسال', variant: 'success', show: x => x.status !== 'sent', onClick: async x => {
          notify.info('در حال تلاش مجدد…');
          const res = await MO.retry(x.id);
          if (res.ok) notify.success('ارسال شد — کد رهگیری: ' + (res.record.referenceId || '—'));
          else notify.error(res.error || res.record?.lastError || 'در صف ماند: ' + (res.record?.lastError || ''));
          render();
        } },
        { icon: 'invoice', title: 'مشاهده سند', onClick: x => { const d = repo.document(x.docId); if (d) navigate('doc-form', { type: d.type, view: d.id }); } },
        { icon: 'trash', title: 'حذف از صف', variant: 'danger', onClick: async x => {
          const ok = await confirmDialog({ title: 'حذف از صف', message: `رکورد ${x.docNumber} از صف حذف شود؟`, danger: true, confirmText: 'حذف' });
          if (!ok) return;
          MO.removeOutbox(x.id); notify.success('حذف شد'); render();
        } },
      ],
    });
  }

  function showPayload(r) {
    const json = JSON.stringify(r.payload, null, 2);
    modal({
      title: `پیام صورتحساب — ${E(r.docNumber)}`, size: 'lg',
      content: h('div', {}, [
        h('div.row-flex', { style: 'margin-bottom:10px' }, [
          badge(`وضعیت: ${r.statusLabel}`, STATUS_COLOR[r.status] || 'muted'),
          badge(`${L(r.attempts || 0)} تلاش`, 'muted'),
          r.referenceId ? badge('کد رهگیری: ' + r.referenceId, 'success') : null,
        ].filter(Boolean)),
        h('pre', { style: 'max-height:56vh;overflow:auto;direction:ltr;text-align:left;font-size:.74rem', text: json }),
      ]),
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() }),
        btn('کپی JSON', { icon: 'copy', variant: 'soft', onClick: async () => {
          const { copyText } = await import('../utils/dom.js');
          await copyText(json); notify.success('کپی شد');
        } }),
        btn('دانلود JSON', { icon: 'download', variant: 'primary', onClick: async () => {
          const f = await import('../utils/files.js');
          f.downloadJSON(r.payload, `mouodian-${r.docNumber}.json`);
          notify.success('دانلود شد');
        } }),
      ],
    });
  }

  function showValidation(r) {
    const doc = repo.document(r.docId);
    if (!doc) { notify.error('سند یافت نشد'); return; }
    const v = MO.validate(doc);
    modal({
      title: `اعتبارسنجی — ${E(doc.docNumber)}`, size: 'md',
      content: h('div', {}, [
        v.ok ? h('div.tip-box', { html: `${icon('check', 17)}<div>پیام صورتحساب همه بررسی‌های ضروری را pass می‌کند و آماده ارسال است.</div>` }) : null,
        v.errors.length ? h('div', { style: 'margin-top:10px' }, [
          h('h4', { text: 'خطاها (مانع ارسال)' }),
          h('ul', {}, v.errors.map(e => h('li', { style: 'color:var(--danger);font-size:.84rem', text: '• ' + e }))),
        ]) : null,
        v.warns.length ? h('div', { style: 'margin-top:10px' }, [
          h('h4', { text: 'هشدارها' }),
          h('ul', {}, v.warns.map(w => h('li', { style: 'color:var(--warning);font-size:.84rem', text: '• ' + w }))),
        ]) : null,
      ]),
      footer: [btn('بستن', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() })],
    });
  }

  function openSend() {
    const docs = MO.pendingDocs();
    if (!docs.length) { notify.info('همه فاکتورهای تأییدشده قبلاً در صف ارسال هستند'); return; }
    const list = h('div.mini-list', { style: 'max-height:50vh;overflow:auto' });
    docs.slice(0, 60).forEach(d => {
      const v = MO.validate(d);
      const b = h('div.mini-item', {
        html: `<span class="mi-ic" style="background:${v.ok ? 'var(--success-soft)' : 'var(--warning-soft)'};color:${v.ok ? 'var(--success)' : 'var(--warning)'}">${icon(v.ok ? 'check' : 'alert', 16)}</span>
          <span class="mi-body"><b>${E(d.docNumber)} — ${E(repo.partyName(d.partyId))}</b>
          <small>${L(d.date)} • ${money(d.calc.total)} ${v.ok ? '' : `• ${v.errors.length} خطا / ${v.warns.length} هشدار`}</small></span>
          <span class="mi-side"><button class="btn btn-primary btn-sm" type="button">ارسال</button></span>`,
      });
      b.querySelector('button').addEventListener('click', async (e) => {
        e.stopPropagation();
        const btnEl = e.target;
        btnEl.disabled = true; btnEl.textContent = 'در حال ارسال…';
        const res = await MO.send(d);
        if (res.ok) notify.success(`${d.docNumber} ارسال شد — کد رهگیری: ${res.record.referenceId || '—'}`);
        else if (res.queued) notify.warn(`${d.docNumber} در صف ماند: ${res.record.lastError}`);
        else notify.error(`${d.docNumber}: ${res.record?.lastError || res.error || 'ناموفق'}`);
        m.close(); render();
      });
      b.addEventListener('click', () => showValidationFor(d));
      list.appendChild(b);
    });
    const m = modal({
      title: `ارسال صورتحساب به سامانه مؤدیان (${L(docs.length)} سند آماده)`, size: 'lg',
      content: h('div', {}, [
        h('div.tip-box', { html: `${icon('info', 17)}<div>روی هر ردیف کلیک کنید تا <b>گزارش اعتبارسنجی</b> باز شود؛ دکمه «ارسال» پیام رسمی را ساخته و ارسال می‌کند (یا در صف نگه می‌دارد).</div>`, style: 'margin-bottom:10px' }),
        list,
      ]),
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => m.close() }),
        btn('ارسال همه در انتظار', { icon: 'upload', variant: 'primary', onClick: async () => {
          m.close();
          notify.info('در حال ارسال صف…');
          const res = await MO.retryAllPending();
          const okc = res.filter(r => r.ok).length;
          notify.success(`${L(okc)} ارسال موفق از ${L(res.length)}`);
          render();
        } }),
      ],
    });
  }

  function showValidationFor(d) {
    const v = MO.validate(d);
    modal({
      title: `اعتبارسنجی — ${E(d.docNumber)}`, size: 'md',
      content: h('div', {}, [
        v.ok ? h('div.tip-box', { html: `${icon('check', 17)}<div>آماده ارسال است.</div>` }) : null,
        v.errors.length ? h('ul', { style: 'margin-top:8px' }, v.errors.map(e => h('li', { style: 'color:var(--danger);font-size:.84rem', text: '• ' + e }))) : null,
        v.warns.length ? h('ul', { style: 'margin-top:8px' }, v.warns.map(w => h('li', { style: 'color:var(--warning);font-size:.84rem', text: '• ' + w }))) : null,
      ]),
      footer: [btn('بستن', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() })],
    });
  }

  function openConfig() {
    const c = MO.config();
    const fb = formBuilder([
      { name: 'enabled', label: 'فعال‌سازی اتصال', type: 'switch', onLabel: 'فعال' },
      { name: 'mode', label: 'حالت', type: 'select', options: [{ id: 'test', label: 'آزمایشی (Sandbox)' }, { id: 'prod', label: 'عملیاتی' }], valueKey: 'id', labelKey: 'label' },
      { name: 'endpoint', label: 'نشانی پایه API', full: true, placeholder: 'https://api.tax.gov.ir' },
      { name: 'apiKey', label: 'کلید API مؤدیان', full: true, hint: 'از پنال مؤدیان (my.tax.gov.ir) دریافت می‌شود' },
      { name: 'version', label: 'نسخه طرح', type: 'select', options: [{ id: '2', label: 'نسخه ۲' }, { id: '3', label: 'نسخه ۳' }], valueKey: 'id', labelKey: 'label' },
      { name: 'sellerTin', label: 'شناسه ملی فروشنده (اگر در اطلاعات شرکت نیست)' },
      { name: 'sellerEin', label: 'کد اقتصادی فروشنده (اختیاری)' },
      { name: 'autoSend', label: 'ارسال خودکار پس از تأیید فاکتور', type: 'switch', onLabel: 'فعال' },
    ], {
      enabled: !!c.enabled, mode: c.mode || 'test', endpoint: c.endpoint || 'https://api.tax.gov.ir',
      apiKey: c.apiKey || '', version: c.version || '2', sellerTin: c.sellerTin || '', sellerEin: c.sellerEin || '', autoSend: !!c.autoSend,
    }, { columns: 2 });

    const m = modal({
      title: 'پیکربندی سامانه مؤدیان', size: 'md', content: fb.root,
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ذخیره', { icon: 'save', variant: 'primary', onClick: () => {
          const v = fb.getValues();
          MO.setConfig({ ...v, enabled: !!v.enabled, autoSend: !!v.autoSend });
          notify.success('پیکربندی ذخیره شد');
          m.close(); render();
        } }),
      ],
    });
  }

  let holder;
  function render() {
    page.innerHTML = '';
    page.appendChild(pageHeader('سامانه مؤدیان — صورتحساب الکترونیکی', {
      icon: 'shield',
      subtitle: 'ساخت پیام رسمی صورتحساب، اعتبارسنجی، ارسال آنلاین و صف ارسال آفلاین',
      breadcrumb: ['سامانه', 'سامانه مؤدیان'],
      actions: [
        btn('پیکربندی اتصال', { icon: 'settings', variant: 'soft', onClick: openConfig }),
        btn('ارسال صورتحساب جدید', { icon: 'upload', variant: 'primary', onClick: openSend }),
      ],
    }));
    const cc = MO.config();
    page.appendChild(h('div.tip-box', {
      html: `${icon(cc.enabled && cc.apiKey ? 'check' : 'alert', 17)}<div>
        وضعیت اتصال: <b>${cc.enabled ? (cc.apiKey ? 'پیکربندی شده — حالت ' + (cc.mode === 'prod' ? 'عملیاتی' : 'آزمایشی') : 'فعال بدون کلید API') : 'غیرفعال'}</b>
        • نقطه پایان: <code dir="ltr">${E(MO.endpointUrl())}</code>
        <br>مبالغ پیام به <b>ریال</b> و تاریخ به میلادی ISO (+03:30) تبدیل می‌شود. بدون کلید/شبکه، ارسال‌ها در صف می‌مانند.
      </div>`,
    }));
    page.appendChild(kpis());
    page.appendChild(toolbar([
      { type: 'search', placeholder: 'جست‌وجو: شماره سند یا شناسه یکتا…', value: state.q, onInput: v => { state.q = v; refresh(); } },
      {
        type: 'select', label: 'وضعیت', value: state.status, placeholder: 'همه',
        options: [{ id: 'sent', label: 'ارسال شده' }, { id: 'pending', label: 'در انتظار' }, { id: 'failed', label: 'ناموفق' }],
        onChange: v => { state.status = v; refresh(); },
      },
      { type: 'spacer' },
      { type: 'group', items: [
        { label: 'تلاش مجدد همه در انتظار', icon: 'refresh', variant: 'ghost', size: 'sm', onClick: async () => {
          notify.info('در حال ارسال صف…');
          const res = await MO.retryAllPending();
          notify.success(`${L(res.filter(r => r.ok).length)} ارسال موفق از ${L(res.length)}`);
          render();
        } },
        { label: 'خروجی CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => {
          try { exportMouodianCSV({ type: state.status || 'all' }); notify.success('فایل CSV ساخته شد'); }
          catch (e) { notify.error('خطا: ' + (e.message || e)); }
        } },
        { label: 'خروجی XML', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => {
          try { exportMouodianXML({}); notify.success('فایل XML ساخته شد'); }
          catch (e) { notify.error('خطا: ' + (e.message || e)); }
        } },
      ] },
    ]));
    holder = h('div#mou-table');
    page.appendChild(card(null, holder));
    refresh();
  }

  function refresh() {
    if (!holder) return;
    holder.innerHTML = '';
    holder.appendChild(buildTable().el);
  }

  render();
  return page;
}
