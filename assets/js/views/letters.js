/**
 * فاکتوریار — نمای مکاتبات اداری
 * مدیریت نامه‌های ورودی، خروجی، ارجاع، پاسخ و پیگیری
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, log, touch, emit } from '../data/db.js';
import { money, num, toNumber, round, percent } from '../utils/numbers.js';
import { jFormat, daysBetween } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, iconBtn, badge, modal, formBuilder, confirmDialog, notify, emptyState, tabs, statGrid, kpi, L } from '../ui/components.js';
import * as LET from '../domain/letters.js';
import { navigate } from '../router.js';
import { exportRowsCSV } from '../services/io.js';

const E = escapeHtml;

const DIRECTION_OPTIONS = Object.entries(LET.LETTER_DIRECTIONS).map(([id, s]) => ({ id, label: s.label, color: s.color }));
const STATUS_OPTIONS = Object.entries(LET.LETTER_STATUS).map(([id, s]) => ({ id, label: s.label, color: s.color }));
const PRIORITY_OPTIONS = Object.entries(LET.LETTER_PRIORITY).map(([id, s]) => ({ id, label: s.label, color: s.color }));
const TYPE_OPTIONS = Object.entries(LET.LETTER_TYPES).map(([id, s]) => ({ id, label: s.label }));

const PRIORITY_COLORS = { low: 'mut', normal: 'info', high: 'warning', urgent: 'danger' };

const partyOptions = () => [{ id: '', label: '— انتخاب —' }, ...repo.parties().map(p => ({ id: p.id, label: p.name }))];

export default async function lettersView(params = {}) {
  const page = h('div.page');
  let active = params.tab || 'all';
  const state = { q: '', direction: '', status: '', priority: '', type: '' };

  page.appendChild(pageHeader('مکاتبات اداری', {
    icon: 'mail',
    subtitle: 'مدیریت نامه‌های ورودی، خروجی، ارجاع، پاسخ و پیگیری',
    breadcrumb: ['سامانه', 'مکاتبات'],
    actions: [
      btn('نامه جدید', { icon: 'plus', variant: 'primary', onClick: () => openLetterForm() }),
      btn('نامه معوق', { icon: 'alert', variant: 'soft', onClick: () => { active = 'overdue'; render(); } }),
    ],
  }));

  function kpis() {
    const s = LET.letterStats();
    const overdue = LET.overdueLetters();
    return statGrid([
      kpi({ title: 'کل نامه‌ها', value: L(s.total), sub: `${s.inbound} ورودی • ${s.outbound} خروجی`, icon: 'mail', color: 'primary', onClick: () => { active = 'all'; render(); } }),
      kpi({ title: 'در جریان', value: L(s.inProgress), sub: `نیازمند اقدام`, icon: 'clock', color: 'warning', onClick: () => { active = 'inprogress'; render(); } }),
      kpi({ title: 'معوق', value: L(overdue.length), sub: 'پاسخ داده نشده', icon: 'alert', color: overdue.length ? 'danger' : 'success', onClick: () => { active = 'overdue'; render(); } }),
      kpi({ title: 'پاسخ داده شده', value: L(s.answered), sub: `این ماه`, icon: 'check', color: 'success', onClick: () => { active = 'answered'; render(); } }),
    ], 4);
  }

  function render() {
    page.innerHTML = '';
    page.appendChild(kpis());
    const t = tabs([
      { key: 'all', label: `همه (${LET.listLetters().length})`, icon: 'mail' },
      { key: 'inbound', label: 'ورودی', icon: 'inbox' },
      { key: 'outbound', label: 'خروجی', icon: 'send' },
      { key: 'inprogress', label: 'در جریان', icon: 'clock' },
      { key: 'overdue', label: 'معوق', icon: 'alert' },
      { key: 'answered', label: 'پاسخ داده شده', icon: 'check' },
    ], active, (id) => { active = id; state.status = ''; state.direction = ''; render(); });
    page.appendChild(t);
    page.appendChild(renderList());
  }

  function getList() {
    if (active === 'inprogress') return LET.listLetters({ ...state, status: 'in_progress' });
    if (active === 'answered') return LET.listLetters({ ...state, status: 'answered' });
    if (active === 'overdue') return LET.overdueLetters();
    if (active === 'inbound') return LET.listLetters({ ...state, direction: 'inbound' });
    if (active === 'outbound') return LET.listLetters({ ...state, direction: 'outbound' });
    return LET.listLetters(state);
  }

  function renderList() {
    const wrap = h('div');
    const all = getList();

    wrap.appendChild(toolbar([
      { type: 'search', placeholder: 'جست‌وجوی شماره، موضوع، فرستنده...', value: state.q, onInput: v => { state.q = v; render(); } },
      { type: 'select', options: PRIORITY_OPTIONS, value: state.priority, placeholder: 'همه اولویت‌ها', onChange: v => { state.priority = v; render(); } },
      { type: 'select', options: TYPE_OPTIONS, value: state.type, placeholder: 'همه انواع', onChange: v => { state.type = v; render(); } },
      { type: 'spacer' },
      btn('خروجی CSV', { icon: 'download', variant: 'ghost', size: 'sm', onClick: () => exportLetters(all) }),
    ]));

    if (!all.length) {
      wrap.appendChild(emptyState('نامه‌ای ثبت نشده', { icon: 'mail', action: { label: 'نامه جدید', onClick: () => openLetterForm() } }));
      return wrap;
    }

    const columns = [
      { key: 'number', label: 'شماره', align: 'center', width: '110px', value: r => `<b class="num">${E(r.number)}</b>` },
      { key: 'direction', label: 'جهت', align: 'center', width: '80px', value: r => {
        const d = LET.LETTER_DIRECTIONS[r.direction] || {};
        return `<span class="badge" style="--bd:${d.color||'#888'}">${E(d.label || r.direction)}</span>`;
      }},
      { key: 'subject', label: 'موضوع', align: 'right', value: r => `<b>${E(r.subject)}</b>${r.partyId ? `<br><small class="mut">${E((repo.party(r.partyId)||{}).name || '')}</small>` : ''}` },
      { key: 'from', label: 'فرستنده', align: 'right', width: '150px', value: r => E(r.direction === 'inbound' ? (r.from || '—') : 'سازمان') },
      { key: 'to', label: 'گیرنده', align: 'right', width: '150px', value: r => E(r.direction === 'outbound' ? (r.to || '—') : 'سازمان') },
      { key: 'date', label: 'تاریخ', align: 'center', width: '110px', value: r => `<small>${E(jFormat(r.date))}</small>` },
      { key: 'priority', label: 'اولویت', align: 'center', width: '90px', value: r => `<span class="badge ${PRIORITY_COLORS[r.priority] || 'mut'}">${E((LET.LETTER_PRIORITY[r.priority]||{}).label || r.priority)}</span>` },
      { key: 'status', label: 'وضعیت', align: 'center', width: '100px', value: r => `<span class="badge" style="--bd:${(LET.LETTER_STATUS[r.status]||{}).color||'#888'}">${E((LET.LETTER_STATUS[r.status]||{}).label || r.status)}</span>` },
    ];

    wrap.appendChild(dataTable({
      columns,
      rows: all,
      rowActions: r => [
        { icon: 'eye', label: 'جزئیات', onClick: () => openLetterDetail(r) },
        { icon: 'edit', label: 'ویرایش', onClick: () => openLetterForm(r) },
        { icon: 'reply', label: 'پاسخ', onClick: () => openReplyForm(r) },
        { icon: 'trash', label: 'حذف', variant: 'danger', onClick: () => confirmDeleteLetter(r) },
      ],
    }));
    return wrap;
  }

  function openLetterForm(letter = null) {
    const isNew = !letter;
    const values = letter ? { ...letter } : { direction: 'outbound', date: jFormat(new Date()), priority: 'normal', status: 'draft', type: 'official' };
    if (isNew) {
      values.number = LET.peekLetterNumber(values.direction, values.date);
    }

    const fb = formBuilder([
      { name: 'number', label: 'شماره نامه', required: true, placeholder: 'خودکار تولید می‌شود' },
      { name: 'direction', label: 'جهت', type: 'select', options: DIRECTION_OPTIONS, required: true },
      { name: 'date', label: 'تاریخ', type: 'date', required: true },
      { name: 'type', label: 'نوع نامه', type: 'select', options: TYPE_OPTIONS },
      { name: 'priority', label: 'اولویت', type: 'select', options: PRIORITY_OPTIONS, required: true },
      { name: 'status', label: 'وضعیت', type: 'select', options: STATUS_OPTIONS, required: true },
      { name: 'partyId', label: 'طرف حساب مرتبط', type: 'select', options: partyOptions() },
      { name: 'from', label: 'فرستنده', placeholder: 'نام فرستنده' },
      { name: 'to', label: 'گیرنده', placeholder: 'نام گیرنده' },
      { name: 'subject', label: 'موضوع', required: true, full: true },
      { name: 'body', label: 'متن نامه', type: 'textarea', full: true, rows: 6 },
      { name: 'tags', label: 'برچسب‌ها', full: true, placeholder: 'با کاما جدا کنید' },
    ], values, { columns: 2 });

    const m = modal({
      title: `${isNew ? 'افزودن' : 'ویرایش'} نامه`,
      content: fb.root,
      size: 'lg',
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn(isNew ? 'ثبت نامه' : 'ذخیره تغییرات', { icon: 'save', variant: 'primary', onClick: () => {
          const errs = fb.validate();
          if (errs) { notify.error(errs[0].msg); return; }
          const data = fb.getValues();
          const saved = LET.saveLetter(data);
          log(isNew ? 'افزودن' : 'ویرایش', 'letters', saved.id, saved.subject);
          notify.success(isNew ? 'نامه ثبت شد' : 'تغییرات ذخیره شد');
          m.close();
          render();
        } }),
      ],
    });
  }

  function openLetterDetail(letter) {
    const thread = LET.threadOf(letter.id);
    const attachments = letter.attachments || [];

    const content = h('div.letter-detail');
    content.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px">
        <div>
          <h3 style="margin:0">${E(letter.subject)}</h3>
          <div class="mut small">شماره: <b class="num">${E(letter.number)}</b> • تاریخ: ${E(jFormat(letter.date))}</div>
        </div>
        <div style="display:flex;gap:6px">
          <span class="badge" style="--bd:${(LET.LETTER_DIRECTIONS[letter.direction]||{}).color||'#888'}">${E((LET.LETTER_DIRECTIONS[letter.direction]||{}).label || letter.direction)}</span>
          <span class="badge ${PRIORITY_COLORS[letter.priority] || 'mut'}">${E((LET.LETTER_PRIORITY[letter.priority]||{}).label || letter.priority)}</span>
          <span class="badge" style="--bd:${(LET.LETTER_STATUS[letter.status]||{}).color||'#888'}">${E((LET.LETTER_STATUS[letter.status]||{}).label || letter.status)}</span>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px">
        <div><small class="mut">فرستنده:</small> <b>${E(letter.from || '—')}</b></div>
        <div><small class="mut">گیرنده:</small> <b>${E(letter.to || '—')}</b></div>
        ${letter.partyId ? `<div><small class="mut">طرف حساب:</small> <b>${E((repo.party(letter.partyId)||{}).name || '—')}</b></div>` : ''}
        <div><small class="mut">نوع:</small> <b>${E((LET.LETTER_TYPES[letter.type]||{}).label || letter.type || '—')}</b></div>
        ${letter.assignedTo ? `<div><small class="mut">ارجاع به:</small> <b>${E(letter.assignedTo)}</b></div>` : ''}
        ${letter.dueDate ? `<div><small class="mut">سررسید:</small> <b>${E(jFormat(letter.dueDate))}</b></div>` : ''}
      </div>

      ${letter.body ? `<div class="card" style="margin-bottom:16px;white-space:pre-wrap">${E(letter.body)}</div>` : ''}

      ${attachments.length ? `
        <h4>ضمائم (${attachments.length})</h4>
        <div style="margin-bottom:16px">
          ${attachments.map(a => `<div style="padding:8px;border:1px solid var(--border);border-radius:6px;margin-bottom:4px">📎 ${E(a.name || a.fileName || 'فایل')} ${a.size ? `<small class="mut">(${E(a.size)})</small>` : ''}</div>`).join('')}
        </div>
      ` : ''}

      ${thread.length > 1 ? `
        <h4>تاریخچه مکاتبه (${thread.length})</h4>
        <div style="margin-top:8px">
          ${thread.map(t => `
            <div style="padding:10px;border:1px solid var(--border);border-radius:8px;margin-bottom:8px">
              <div style="display:flex;justify-content:space-between">
                <b>${E(t.subject)}</b>
                <small class="mut">${E(jFormat(t.date))}</small>
              </div>
              <div class="mut small">شماره: ${E(t.number)}</div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;

    const m = modal({
      title: 'جزئیات نامه',
      content,
      size: 'lg',
      footer: [
        btn('بستن', { variant: 'ghost', onClick: () => m.close() }),
        btn('پاسخ', { icon: 'reply', variant: 'soft', onClick: () => { m.close(); openReplyForm(letter); } }),
        btn('ویرایش', { icon: 'edit', variant: 'primary', onClick: () => { m.close(); openLetterForm(letter); } }),
      ],
    });
  }

  function openReplyForm(letter) {
    const replyData = {
      direction: letter.direction === 'inbound' ? 'outbound' : 'inbound',
      date: jFormat(new Date()),
      subject: `پاسخ: ${letter.subject}`,
      partyId: letter.partyId,
      type: letter.type,
      priority: letter.priority,
      status: 'sent',
      parentId: letter.id,
    };
    replyData.number = LET.peekLetterNumber(replyData.direction, replyData.date);

    const fb = formBuilder([
      { name: 'number', label: 'شماره نامه', required: true },
      { name: 'date', label: 'تاریخ', type: 'date', required: true },
      { name: 'subject', label: 'موضوع', required: true, full: true },
      { name: 'from', label: 'فرستنده' },
      { name: 'to', label: 'گیرنده' },
      { name: 'body', label: 'متن پاسخ', type: 'textarea', full: true, rows: 6 },
    ], replyData, { columns: 2 });

    const m = modal({
      title: `پاسخ به نامه: ${letter.number}`,
      content: fb.root,
      size: 'lg',
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ارسال پاسخ', { icon: 'send', variant: 'primary', onClick: () => {
          const errs = fb.validate();
          if (errs) { notify.error(errs[0].msg); return; }
          const data = fb.getValues();
          LET.replyLetter(letter.id, data);
          LET.setLetterStatus(LET.listLetters({ q: data.number })[0]?.id || '', 'sent');
          notify.success('پاسخ ثبت شد');
          m.close();
          render();
        } }),
      ],
    });
  }

  function confirmDeleteLetter(letter) {
    confirmDialog({
      title: 'حذف نامه',
      message: `آیا از حذف نامه «${letter.subject}» مطمئن هستید؟`,
      danger: true,
      onConfirm: () => {
        LET.removeLetter(letter.id);
        log('حذف', 'letters', letter.id, letter.subject);
        notify.success('نامه حذف شد');
        render();
      },
    });
  }

  function exportLetters(letters) {
    const rows = letters.map(l => ({
      'شماره': l.number,
      'جهت': (LET.LETTER_DIRECTIONS[l.direction]||{}).label || l.direction,
      'موضوع': l.subject,
      'فرستنده': l.from || '',
      'گیرنده': l.to || '',
      'تاریخ': jFormat(l.date),
      'اولویت': (LET.LETTER_PRIORITY[l.priority]||{}).label || l.priority,
      'وضعیت': (LET.LETTER_STATUS[l.status]||{}).label || l.status,
      'نوع': (LET.LETTER_TYPES[l.type]||{}).label || l.type,
    }));
    exportRowsCSV(rows, `letters-${jFormat(new Date())}.csv`);
  }

  render();
  return page;
}
