/**
 * فاکتوریار — نمای CRM (مدیریت ارتباط با مشتری)
 * سه تب: سرنخ‌ها | فعالیت‌ها و وظایف | گزارش قیف فروش
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, log, touch, emit } from '../data/db.js';
import { money, num, toNumber, round, percent } from '../utils/numbers.js';
import { jFormat, daysBetween } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, iconBtn, badge, modal, formBuilder, confirmDialog, notify, emptyState, tabs, statGrid, kpi, L } from '../ui/components.js';
import * as CRM from '../domain/crm.js';
import { navigate } from '../router.js';
import { exportRowsCSV } from '../services/io.js';

const E = escapeHtml;

const STAGE_OPTIONS = Object.entries(CRM.PIPELINE_STAGES).map(([id, s]) => ({ id, label: s.label, color: s.color }));
const SOURCE_OPTIONS = Object.entries(CRM.LEAD_SOURCES).map(([id, s]) => ({ id, label: s.label }));
const ACTIVITY_TYPE_OPTIONS = Object.entries(CRM.ACTIVITY_TYPES).map(([id, s]) => ({ id, label: s.label }));
const TASK_STATUS_OPTIONS = Object.entries(CRM.TASK_STATUS).map(([id, s]) => ({ id, label: s.label }));
const SCORE_BAND_COLORS = { cold: 'mut', warm: 'warning', hot: 'success' };

const partyOptions = () => [{ id: '', label: '— انتخاب —' }, ...repo.parties().map(p => ({ id: p.id, label: p.name }))];

export default async function crmView(params = {}) {
  const page = h('div.page');
  let active = params.tab || 'leads';
  const state = { q: '', stage: '', source: '', owner: '' };

  page.appendChild(pageHeader('مدیریت ارتباط با مشتری (CRM)', {
    icon: 'users',
    subtitle: 'مدیریت سرنخ‌ها، فعالیت‌ها، وظایف و گزارش قیف فروش',
    breadcrumb: ['فروش و مشتریان', 'CRM'],
    actions: [
      btn('سرنخ جدید', { icon: 'plus', variant: 'primary', onClick: () => openLeadForm() }),
      btn('فعالیت جدید', { icon: 'activity', variant: 'soft', onClick: () => openActivityForm() }),
    ],
  }));

  function kpis() {
    const s = CRM.funnelStats();
    const tasks = CRM.openTasks();
    const overdue = tasks.filter(t => t.overdue);
    const followUps = CRM.needsFollowUp(7);
    return statGrid([
      kpi({ title: 'کل سرنخ‌ها', value: L(s.total), sub: `${s.open} باز • ${s.won} برنده`, icon: 'users', color: 'primary', onClick: () => { active = 'leads'; render(); } }),
      kpi({ title: 'ارزش قیف', value: money(s.value), sub: `میانگین ${money(s.avgDeal)} برای هر سرنخ`, icon: 'wallet', color: 'info' }),
      kpi({ title: 'وظایف باز', value: L(tasks.length), sub: `${overdue.length} معوق`, icon: 'clock', color: overdue.length ? 'danger' : 'success', onClick: () => { active = 'tasks'; render(); } }),
      kpi({ title: 'نیازمند پیگیری', value: L(followUps.length), sub: 'بدون فعالیت در ۷ روز اخیر', icon: 'alert', color: 'warning', onClick: () => { active = 'leads'; render(); } }),
    ], 4);
  }

  function render() {
    page.innerHTML = '';
    page.appendChild(kpis());
    const t = tabs([
      { key: 'leads', label: `سرنخ‌ها (${CRM.listLeads().length})`, icon: 'users' },
      { key: 'tasks', label: `وظایف و فعالیت‌ها (${CRM.openTasks().length})`, icon: 'check' },
      { key: 'funnel', label: 'قیف فروش', icon: 'chart' },
    ], active, (id) => { active = id; render(); });
    page.appendChild(t);

    if (active === 'leads') page.appendChild(renderLeads());
    else if (active === 'tasks') page.appendChild(renderTasks());
    else if (active === 'funnel') page.appendChild(renderFunnel());
  }

  /* ---------- سرنخ‌ها ---------- */
  function renderLeads() {
    const wrap = h('div');
    const all = CRM.listLeads({ stage: state.stage, source: state.source, q: state.q, owner: state.owner });
    const stages = Object.entries(CRM.PIPELINE_STAGES);

    wrap.appendChild(toolbar([
      { type: 'search', placeholder: 'جست‌وجوی نام، شرکت، تلفن...', value: state.q, onInput: v => { state.q = v; render(); } },
      { type: 'select', options: STAGE_OPTIONS, value: state.stage, placeholder: 'همه مراحل', onChange: v => { state.stage = v; render(); } },
      { type: 'select', options: SOURCE_OPTIONS, value: state.source, placeholder: 'همه منابع', onChange: v => { state.source = v; render(); } },
      { type: 'spacer' },
      btn('خروجی CSV', { icon: 'download', variant: 'ghost', size: 'sm', onClick: () => exportLeads(all) }),
    ]));

    if (!all.length) {
      wrap.appendChild(emptyState('سرنخی ثبت نشده', { icon: 'users', action: { label: 'سرنخ جدید', onClick: () => openLeadForm() } }));
      return wrap;
    }

    const columns = [
      { key: 'name', label: 'نام / شرکت', align: 'right', value: r => `<b>${E(r.name)}</b>${r.company ? `<br><small class="mut">${E(r.company)}</small>` : ''}` },
      { key: 'stage', label: 'مرحله', align: 'center', width: '120px', value: r => `<span class="badge" style="--bd:${(CRM.PIPELINE_STAGES[r.stage]||{}).color||'#888'}">${E((CRM.PIPELINE_STAGES[r.stage]||{}).label||r.stage)}</span>` },
      { key: 'value', label: 'ارزش', align: 'right', width: '130px', value: r => money(r.value || 0, { noSymbol: true }) },
      { key: 'score', label: 'امتیاز', align: 'center', width: '90px', value: r => {
        const sc = CRM.scoreBand(CRM.leadScore(r));
        return `<span class="badge ${SCORE_BAND_COLORS[sc] || 'mut'}">${sc}</span>`;
      }},
      { key: 'source', label: 'منبع', align: 'center', width: '110px', value: r => E((CRM.LEAD_SOURCES[r.source]||{}).label || r.source || '—') },
      { key: 'lastActivity', label: 'آخرین فعالیت', align: 'right', width: '130px', value: r => {
        const acts = CRM.listActivities(r.id);
        if (!acts.length) return '<span class="mut">—</span>';
        return `<small>${E(jFormat(acts[0].date))}</small>`;
      }},
      { key: 'actions', label: 'عملیات', align: 'center', width: '120px', value: r => '' },
    ];

    const table = dataTable({
      columns,
      rows: all,
      rowActions: r => [
        { icon: 'eye', label: 'جزئیات', onClick: () => openLeadDetail(r) },
        { icon: 'edit', label: 'ویرایش', onClick: () => openLeadForm(r) },
        { icon: 'activity', label: 'فعالیت', onClick: () => openActivityForm({ leadId: r.id }) },
        { icon: 'trash', label: 'حذف', variant: 'danger', onClick: () => confirmDeleteLead(r) },
      ],
    });
    wrap.appendChild(table);
    return wrap;
  }

  function openLeadForm(lead = null) {
    const isNew = !lead;
    const values = lead ? { ...lead } : {};
    const fb = formBuilder([
      { name: 'name', label: 'نام سرنخ', required: true, full: true, placeholder: 'مثلاً: علی رضایی یا شرکت آرین' },
      { name: 'company', label: 'نام شرکت', placeholder: 'اختیاری' },
      { name: 'stage', label: 'مرحله', type: 'select', options: STAGE_OPTIONS, required: true },
      { name: 'source', label: 'منبع سرنخ', type: 'select', options: SOURCE_OPTIONS },
      { name: 'value', label: 'ارزش تخمینی (ریال)', type: 'number', placeholder: '0' },
      { name: 'owner', label: 'مسئول پیگیری', placeholder: 'نام کارشناس فروش' },
      { name: 'phone', label: 'تلفن', placeholder: '۰۹۱۲...' },
      { name: 'email', label: 'ایمیل', type: 'email', placeholder: 'name@example.com' },
      { name: 'tags', label: 'برچسب‌ها', full: true, placeholder: 'با کاما جدا کنید: vip, تخفیف‌خورده' },
      { name: 'note', label: 'یادداشت', type: 'textarea', full: true, rows: 3 },
    ], values, { columns: 2 });

    const m = modal({
      title: `${isNew ? 'افزودن' : 'ویرایش'} سرنخ`,
      content: fb.root,
      size: 'lg',
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn(isNew ? 'افزودن' : 'ذخیره', { icon: 'save', variant: 'primary', onClick: () => {
          const errs = fb.validate();
          if (errs) { notify.error(errs[0].msg); return; }
          const data = fb.getValues();
          CRM.saveLead(data);
          log(isNew ? 'افزودن' : 'ویرایش', 'crm', data.id || '', data.name);
          notify.success(isNew ? 'سرنخ افزوده شد' : 'تغییرات ذخیره شد');
          m.close();
          render();
        } }),
      ],
    });
  }

  function openLeadDetail(lead) {
    const acts = CRM.listActivities(lead.id);
    const sc = CRM.leadScore(lead);
    const band = CRM.scoreBand(sc);
    const content = h('div.lead-detail');
    content.innerHTML = `
      <div class="lead-header" style="display:flex;gap:12px;align-items:center;margin-bottom:16px">
        <div style="flex:1">
          <h3 style="margin:0">${E(lead.name)}</h3>
          ${lead.company ? `<div class="mut">${E(lead.company)}</div>` : ''}
        </div>
        <span class="badge ${SCORE_BAND_COLORS[band]}" style="font-size:14px;padding:6px 12px">امتیاز: ${sc} (${band})</span>
      </div>
      <div class="lead-info" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:20px">
        <div><small class="mut">مرحله:</small> <b>${E((CRM.PIPELINE_STAGES[lead.stage]||{}).label || lead.stage)}</b></div>
        <div><small class="mut">منبع:</small> <b>${E((CRM.LEAD_SOURCES[lead.source]||{}).label || lead.source || '—')}</b></div>
        <div><small class="mut">ارزش:</small> <b>${money(lead.value || 0)}</b></div>
        <div><small class="mut">مسئول:</small> <b>${E(lead.owner || '—')}</b></div>
        <div><small class="mut">تلفن:</small> <b>${E(lead.phone || '—')}</b></div>
        <div><small class="mut">ایمیل:</small> <b>${E(lead.email || '—')}</b></div>
      </div>
      ${lead.note ? `<div class="card" style="margin-bottom:16px"><b>یادداشت:</b><br>${E(lead.note)}</div>` : ''}
      <h4>فعالیت‌ها (${acts.length})</h4>
      <div class="activities-list" style="margin-top:8px">
        ${acts.length ? acts.map(a => `
          <div class="activity-item" style="padding:10px;border:1px solid var(--border);border-radius:8px;margin-bottom:8px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <b>${E((CRM.ACTIVITY_TYPES[a.type]||{}).label || a.type)}</b>
              <small class="mut">${E(jFormat(a.date))}</small>
            </div>
            ${a.note ? `<div style="margin-top:4px">${E(a.note)}</div>` : ''}
            ${a.taskStatus ? `<div style="margin-top:4px"><span class="badge">${E((CRM.TASK_STATUS[a.taskStatus]||{}).label || a.taskStatus)}</span></div>` : ''}
          </div>
        `).join('') : '<div class="mut">هنوز فعالیتی ثبت نشده</div>'}
      </div>
    `;

    const m = modal({
      title: 'جزئیات سرنخ',
      content,
      size: 'lg',
      footer: [
        btn('فعالیت جدید', { icon: 'plus', variant: 'soft', onClick: () => { m.close(); openActivityForm({ leadId: lead.id }); } }),
        btn('ویرایش', { icon: 'edit', variant: 'ghost', onClick: () => { m.close(); openLeadForm(lead); } }),
        lead.partyId ? btn('مشاهده در طرف‌حساب', { icon: 'user', variant: 'ghost', onClick: () => { m.close(); navigate('parties', { id: lead.partyId }); } })
          : btn('تبدیل به مشتری', { icon: 'check', variant: 'primary', onClick: () => { m.close(); convertLead(lead); } }),
      ],
    });
  }

  function convertLead(lead) {
    const m = confirmDialog({
      title: 'تبدیل سرنخ به مشتری',
      message: `آیا می‌خواهید «${lead.name}» را به طرف‌حساب تبدیل کنید؟ این عمل قابل بازگشت نیست.`,
      onConfirm: () => {
        const party = CRM.convertToParty(lead.id);
        if (party) {
          notify.success('سرنخ به مشتری تبدیل شد');
          render();
        }
      },
    });
  }

  function confirmDeleteLead(lead) {
    confirmDialog({
      title: 'حذف سرنخ',
      message: `آیا از حذف «${lead.name}» مطمئن هستید؟ همه فعالیت‌ها نیز حذف می‌شوند.`,
      danger: true,
      onConfirm: () => {
        CRM.removeLead(lead.id);
        log('حذف', 'crm', lead.id, lead.name);
        notify.success('سرنخ حذف شد');
        render();
      },
    });
  }

  function exportLeads(leads) {
    const rows = leads.map(l => ({
      'نام': l.name,
      'شرکت': l.company || '',
      'مرحله': (CRM.PIPELINE_STAGES[l.stage]||{}).label || l.stage,
      'منبع': (CRM.LEAD_SOURCES[l.source]||{}).label || l.source,
      'ارزش': l.value || 0,
      'امتیاز': CRM.leadScore(l),
      'مسئول': l.owner || '',
      'تلفن': l.phone || '',
      'ایمیل': l.email || '',
    }));
    exportRowsCSV(rows, `crm-leads-${jFormat(new Date())}.csv`);
  }

  /* ---------- فعالیت‌ها و وظایف ---------- */
  function renderTasks() {
    const wrap = h('div');
    const tasks = CRM.openTasks();
    const overdue = tasks.filter(t => t.overdue);
    const all = tasks.sort((a, b) => (a.overdue ? -1 : 1) - (b.overdue ? -1 : 1) || (a.dueDate || '').localeCompare(b.dueDate || ''));

    if (overdue.length) {
      wrap.appendChild(h('div.alert.alert-danger', { html: `<b>⚠ ${overdue.length} وظیفه معوق</b> — لطفاً پیگیری کنید.` }));
    }

    if (!all.length) {
      wrap.appendChild(emptyState('وظیفه‌ای باز نیست', { icon: 'check', action: { label: 'فعالیت جدید', onClick: () => openActivityForm() } }));
      return wrap;
    }

    const columns = [
      { key: 'type', label: 'نوع', align: 'right', value: r => `<b>${E((CRM.ACTIVITY_TYPES[r.type]||{}).label || r.type)}</b>` },
      { key: 'lead', label: 'سرنخ', align: 'right', value: r => {
        const l = CRM.getLead(r.leadId);
        return l ? E(l.name) : '<span class="mut">حذف شده</span>';
      }},
      { key: 'note', label: 'یادداشت', align: 'right', value: r => E(r.note || '—') },
      { key: 'dueDate', label: 'سررسید', align: 'center', width: '130px', value: r => {
        if (!r.dueDate) return '<span class="mut">—</span>';
        const overdue = daysBetween(r.dueDate, jFormat(new Date())) < 0;
        return `<span class="${overdue ? 'text-danger' : ''}">${E(jFormat(r.dueDate))}</span>${overdue ? ' <small>(معوق)</small>' : ''}`;
      }},
      { key: 'status', label: 'وضعیت', align: 'center', width: '110px', value: r => `<span class="badge">${E((CRM.TASK_STATUS[r.taskStatus]||{}).label || r.taskStatus || 'باز')}</span>` },
    ];

    wrap.appendChild(dataTable({
      columns,
      rows: all,
      rowActions: r => [
        { icon: 'check', label: 'انجام شد', variant: 'success', onClick: () => {
          CRM.setTaskStatus(r.leadId, r.id, 'done');
          notify.success('وظیفه انجام شد');
          render();
        }},
        { icon: 'edit', label: 'ویرایش', onClick: () => openActivityForm({ id: r.leadId, activity: r }) },
      ],
    }));
    return wrap;
  }

  function openActivityForm(opts = {}) {
    const leadId = opts.leadId || (opts.activity && opts.activity.leadId) || '';
    const existing = opts.activity || {};
    const isNew = !existing.id;
    const lead = CRM.getLead(leadId);
    const values = { leadId, ...existing };

    const fb = formBuilder([
      { name: 'leadId', label: 'سرنخ', type: 'select', options: [{ id: '', label: '— انتخاب —' }, ...CRM.listLeads().map(l => ({ id: l.id, label: l.name + (l.company ? ' (' + l.company + ')' : '') }))], required: true },
      { name: 'type', label: 'نوع فعالیت', type: 'select', options: ACTIVITY_TYPE_OPTIONS, required: true },
      { name: 'date', label: 'تاریخ', type: 'date', required: true },
      { name: 'dueDate', label: 'سررسید (برای وظیفه)', type: 'date' },
      { name: 'note', label: 'یادداشت', type: 'textarea', full: true, rows: 2 },
    ], values, { columns: 2 });

    const m = modal({
      title: `${isNew ? 'افزودن' : 'ویرایش'} فعالیت`,
      content: fb.root,
      size: 'md',
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn(isNew ? 'افزودن' : 'ذخیره', { icon: 'save', variant: 'primary', onClick: () => {
          const errs = fb.validate();
          if (errs) { notify.error(errs[0].msg); return; }
          const data = fb.getValues();
          if (existing.id) {
            CRM.removeActivity(existing.leadId, existing.id);
          }
          CRM.addActivity(data);
          notify.success(isNew ? 'فعالیت افزوده شد' : 'تغییرات ذخیره شد');
          m.close();
          render();
        } }),
      ],
    });
  }

  /* ---------- قیف فروش ---------- */
  function renderFunnel() {
    const wrap = h('div');
    const stats = CRM.funnelStats();
    const stages = Object.entries(CRM.PIPELINE_STAGES);

    const funnel = h('div.funnel', { style: 'display:flex;flex-direction:column;gap:8px;margin-top:16px' });
    const maxCount = Math.max(...stages.map(([id]) => (stats.byStage[id] || { count: 0 }).count), 1);

    stages.forEach(([id, s], i) => {
      const stageStat = stats.byStage[id] || { count: 0, value: 0 };
      const width = Math.max(10, (stageStat.count / maxCount) * 100);
      const bar = h('div.funnel-stage', {
        style: `display:flex;align-items:center;gap:12px;padding:12px 16px;border-radius:8px;background:${s.color}22;border-right:4px solid ${s.color}`,
        html: `
          <div style="flex:1">
            <b>${E(s.label)}</b>
            <div class="mut small">${L(stageStat.count)} سرنخ • ${money(stageStat.value)}</div>
          </div>
          <div class="funnel-bar" style="width:${width}%;height:32px;background:${s.color};border-radius:4px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:bold">
            ${L(stageStat.count)}
          </div>
        `,
      });
      funnel.appendChild(bar);
    });
    wrap.appendChild(funnel);

    // نرخ تبدیل
    const convRates = h('div.card', { style: 'margin-top:20px' });
    convRates.innerHTML = `
      <h4 style="margin:0 0 12px">نرخ تبدیل</h4>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px">
        <div style="text-align:center">
          <div class="mut small">نرخ تبدیل کل</div>
          <div style="font-size:24px;font-weight:bold;color:var(--primary)">${percent(stats.total ? (stats.won / stats.total * 100) : 0, 1)}</div>
        </div>
        <div style="text-align:center">
          <div class="mut small">میانگین ارزش معامله</div>
          <div style="font-size:24px;font-weight:bold;color:var(--info)">${money(stats.avgDeal)}</div>
        </div>
        <div style="text-align:center">
          <div class="mut small">ارزش کل برنده</div>
          <div style="font-size:24px;font-weight:bold;color:var(--success)">${money(stats.wonValue)}</div>
        </div>
      </div>
    `;
    wrap.appendChild(convRates);

    return wrap;
  }

  render();
  return page;
}
