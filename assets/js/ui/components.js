/**
 * فاکتوریار — اجزای رابط کاربری (دکمه، کارت، جدول، فرم، مودال، توست)
 */
import { h, append, el, clear, icon, options, escapeHtml } from '../utils/dom.js';
import { money, num, toFa, getNumberSettings, toNumber } from '../utils/numbers.js';
import { jFormat, todayJ, pad, calendarGrid, WEEK_DAYS_SHORT, J_MONTHS, parseJalali, toGregorian, jMonthLength } from '../utils/jalaali.js';
import { debounce } from '../utils/helpers.js';
import { labeledField, makeClickable, ariaLabel } from '../utils/a11y.js';

const L = v => getNumberSettings().faDigits ? toFa(v) : String(v);

/* ---------------- دکمه ---------------- */
export function btn(label, { icon: ic = '', variant = 'soft', size = 'md', onClick, type = 'button', disabled = false, title = '', class: cls = '' } = {}) {
  const b = h(`button.btn.btn-${variant}.btn-${size}` + (cls ? '.' + cls.split(' ').join('.') : ''), { type, title: title || label });
  if (disabled) b.disabled = true;
  if (ic) b.innerHTML = icon(ic, size === 'sm' ? 15 : 17);
  if (label) b.appendChild(h('span', { text: label }));
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

export function iconBtn(ic, title, onClick, variant = 'ghost') {
  const b = h(`button.icon-btn.${variant}`, { type: 'button', title, 'aria-label': title });
  b.innerHTML = icon(ic, 17);
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

export function btnGroup(items) {
  const g = h('div.btn-group');
  items.forEach(i => g.appendChild(btn(i.label, i)));
  return g;
}

/* ---------------- کارت و هدر صفحه ---------------- */
export function pageHeader(title, { subtitle = '', actions = [], icon: ic = '', breadcrumb = [] } = {}) {
  const head = h('header.page-head');
  const right = h('div.ph-right');
  if (ic) right.innerHTML = `<span class="ph-ic">${icon(ic, 22)}</span>`;
  const txt = h('div.ph-text');
  if (breadcrumb.length) txt.appendChild(h('nav.crumb', { html: breadcrumb.map((b, i) => `${i ? '<span class="sep">/</span>' : ''}<span>${escapeHtml(b)}</span>`).join('') }));
  txt.appendChild(h('h1', { text: title }));
  if (subtitle) txt.appendChild(h('p.sub', { text: subtitle }));
  right.appendChild(txt);
  head.appendChild(right);
  const left = h('div.ph-actions');
  (Array.isArray(actions) ? actions : [actions]).forEach(a => { if (a) left.appendChild(a.nodeType ? a : btn(a.label, a)); });
  head.appendChild(left);
  return head;
}

export function card(title, bodyNode, { actions = [], class: cls = '', collapsible = false, footer = null } = {}) {
  const c = h('div.card' + (cls ? '.' + cls.split(' ').join('.') : ''));
  if (title || actions.length) {
    const hd = h('div.card-head');
    hd.appendChild(h('h3', { text: title || '' }));
    const acts = h('div.card-actions');
    actions.forEach(a => acts.appendChild(a.nodeType ? a : btn(a.label, a)));
    hd.appendChild(acts);
    c.appendChild(hd);
    if (collapsible) {
      hd.style.cursor = 'pointer';
      hd.addEventListener('click', () => c.classList.toggle('collapsed'));
    }
  }
  const bd = h('div.card-body');
  append(bd, bodyNode);
  c.appendChild(bd);
  if (footer) { const f = h('div.card-foot'); append(f, footer); c.appendChild(f); }
  return c;
}

export function kpi({ title, value, sub = '', icon: ic = 'chart', color = 'primary', trend = null, spark = '', onClick }) {
  const c = h('div.kpi' + (onClick ? '.clickable' : ''), { onclick: onClick || null });
  c.innerHTML = `
    <div class="kpi-ic ${color}">${icon(ic, 20)}</div>
    <div class="kpi-body">
      <div class="kpi-title">${escapeHtml(title)}</div>
      <div class="kpi-value">${value}</div>
      <div class="kpi-sub">
        ${sub ? `<span>${escapeHtml(sub)}</span>` : ''}
        ${trend !== null && trend !== undefined ? `<span class="trend ${trend >= 0 ? 'up' : 'down'}">${trend >= 0 ? '▲' : '▼'} ${L(Math.abs(Math.round(trend * 10) / 10))}٪</span>` : ''}
      </div>
    </div>
    ${spark ? `<div class="kpi-spark">${spark}</div>` : ''}`;
  return c;
}

export function statGrid(nodes, cols = 4) {
  const g = h('div.stat-grid');
  g.style.setProperty('--cols', cols);
  nodes.filter(Boolean).forEach(n => g.appendChild(n.nodeType ? n : el(String(n))));
  return g;
}

export function badge(text, kind = 'neutral') {
  return h(`span.badge.b-${kind}`, { text: String(text ?? '') });
}

export function statusBadge(status) {
  const map = {
    confirmed: ['تأییدشده', 'success'], draft: ['پیش‌نویس', 'warning'], cancelled: ['باطل‌شده', 'danger'],
    ok: ['موجود', 'success'], low: ['رو به اتمام', 'warning'], critical: ['بحرانی', 'danger'], out: ['ناموجود', 'muted'],
    online: ['متصل', 'success'], offline: ['قطع', 'muted'], error: ['خطا', 'danger'], syncing: ['در حال همگام‌سازی', 'warning'],
  };
  const [label, kind] = map[status] || [status, 'neutral'];
  return badge(label, kind);
}

export function emptyState(msg = 'داده‌ای یافت نشد', { icon: ic = 'info', action = null } = {}) {
  const e = h('div.empty');
  e.innerHTML = `<div class="empty-ic">${icon(ic, 40)}</div><p>${escapeHtml(msg)}</p>`;
  if (action) e.appendChild(action.nodeType ? action : btn(action.label, action));
  return e;
}

export function spinner(text = 'در حال بارگذاری…') {
  return h('div.loading', { html: `<span class="spin"></span><span>${escapeHtml(text)}</span>` });
}

/* ---------------- توست ---------------- */
let toastRoot = null;
export function toast(message, kind = 'info', ms = 3200) {
  if (!toastRoot) {
    toastRoot = h('div.toast-root');
    toastRoot.setAttribute('aria-live', 'polite');
    toastRoot.setAttribute('aria-atomic', 'true');
    document.body.appendChild(toastRoot);
  }
  const icons = { success: 'check', error: 'alert', warning: 'alert', info: 'info' };
  const t = h(`div.toast.t-${kind}`);
  t.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  t.innerHTML = `<span class="t-ic">${icon(icons[kind] || 'info', 17)}</span><div class="t-msg">${message}</div>`;
  const close = h('button.t-close', { html: icon('x', 14), onclick: () => remove() });
  t.appendChild(close);
  toastRoot.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  let timer = setTimeout(remove, ms);
  t.addEventListener('mouseenter', () => clearTimeout(timer));
  t.addEventListener('mouseleave', () => { timer = setTimeout(remove, 1200); });
  function remove() {
    clearTimeout(timer);
    t.classList.remove('show');
    setTimeout(() => t.remove(), 260);
  }
  return remove;
}
export const notify = {
  success: (m) => toast(m, 'success'),
  error: (m) => toast(m, 'error', 5200),
  warn: (m) => toast(m, 'warning', 4200),
  info: (m) => toast(m, 'info'),
};

/* ---------------- مودال ---------------- */
// v1.5.2: modal اکنون focus trap دارد (رفع WCAG 2.4.3)
export function modal({ title = '', content, footer = null, size = 'md', onClose, class: cls = '' }) {
  const back = h('div.modal-backdrop' + (cls ? '.' + cls.split(' ').join('.') : ''));
  // رفع aria-dialog-name: هر مودال یک titleId یکتا می‌گیرد و با aria-labelledby به h3 عنوان متصل می‌شود
  const titleId = 'modal-title-' + Math.random().toString(36).slice(2, 10);
  const box = h(`div.modal.m-${size}`, { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId });
  if (!title) box.setAttribute('aria-label', 'مودال');
  const head = h('div.modal-head');
  const titleEl = h('h3', { html: title || 'مودال' });
  titleEl.id = titleId;
  head.appendChild(titleEl);
  head.appendChild(iconBtn('x', 'بستن', close));
  const body = h('div.modal-body');
  append(body, content);
  box.appendChild(head); box.appendChild(body);
  if (footer) { const f = h('div.modal-foot'); append(f, footer); box.appendChild(f); }
  back.appendChild(box);
  document.body.appendChild(back);
  requestAnimationFrame(() => back.classList.add('open'));
  document.body.classList.add('modal-open');

  function close() {
    back.classList.remove('open');
    document.body.classList.remove('modal-open');
    setTimeout(() => back.remove(), 220);
    if (onClose) onClose();
  }
  back.addEventListener('mousedown', e => { if (e.target === back) close(); });
  const esc = e => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } };
  document.addEventListener('keydown', esc);
  // Focus Trap: کلید Tab داخل مودال می‌چرخد (نقد C-12)
  box.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const focusables = [...box.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter(x => !x.disabled && x.getClientRects().length);
    if (!focusables.length) return;
    const first = focusables[0], last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  const firstInput = box.querySelector('input:not([type=hidden]),select,textarea');
  if (firstInput) setTimeout(() => firstInput.focus(), 120);
  return { close, box, body };
}

export function confirmDialog({ title = 'تأیید عملیات', message = '', confirmText = 'تأیید', cancelText = 'انصراف', danger = false, details = '' }) {
  return new Promise(resolve => {
    let done = false;
    const m = modal({
      title, size: 'sm',
      content: h('div.confirm-body', { html: `<p>${message}</p>${details ? `<div class="confirm-details">${details}</div>` : ''}` }),
      footer: [
        btn(cancelText, { variant: 'ghost', onClick: () => { done = true; m.close(); resolve(false); } }),
        btn(confirmText, { variant: danger ? 'danger' : 'primary', onClick: () => { done = true; m.close(); resolve(true); } }),
      ],
      onClose: () => { if (!done) resolve(false); },
    });
  });
}

export function promptDialog({ title = 'ورود مقدار', label = '', value = '', placeholder = '', type = 'text', confirmText = 'تأیید' }) {
  return new Promise(resolve => {
    const input = h('input.inp', { type, value, placeholder });
    let done = false;
    const m = modal({
      title, size: 'sm',
      content: h('div.field', {}, [h('label', { text: label }), input]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => { done = true; m.close(); resolve(null); } }),
        btn(confirmText, { variant: 'primary', onClick: submit }),
      ],
      onClose: () => { if (!done) resolve(null); },
    });
    function submit() { done = true; m.close(); resolve(input.value); }
    input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  });
}

/* ---------------- فرم‌ساز ---------------- */
export function formBuilder(fields, values = {}, opts = {}) {
  const state = { ...values };
  const refs = {};
  const root = h('form.fm', { onsubmit: e => e.preventDefault() });
  const cols = opts.columns || 2;
  root.style.setProperty('--fm-cols', cols);

  fields.forEach(f => {
    if (f.type === 'section') {
      root.appendChild(h('div.fm-section', { html: `<span>${icon('list', 15)}</span> ${escapeHtml(f.label)}` , colspan: 'all'}));
      return;
    }
    if (f.type === 'html') {
      const d = h('div.fm-html', { html: f.html });
      d.style.gridColumn = '1 / -1';
      root.appendChild(d);
      return;
    }
    const wrap = h('div.field' + (f.full ? '.full' : '') + (f.class ? '.' + f.class.split(' ').join('.') : ''));
    // رفع نقد A-25: افزودن for/id برای دسترس‌پذیری (WCAG 1.3.1)
    const fieldId = 'fm-' + f.name + '-' + Math.random().toString(36).slice(2, 8);
    if (f.label) {
      const lbl = h('label', { html: escapeHtml(f.label) + (f.required ? ' <span class="req">*</span>' : '') });
      lbl.setAttribute('for', fieldId);
      wrap.appendChild(lbl);
    }

    let input;
    const val = state[f.name] !== undefined ? state[f.name] : (f.value !== undefined ? f.value : '');
    switch (f.type) {
      case 'select':
        input = h('select.inp', { name: f.name, id: fieldId });
        append(input, options(f.options || [], f.valueKey || 'id', f.labelKey || 'label', val, f.placeholder));
        break;
      case 'textarea':
        input = h('textarea.inp', { name: f.name, id: fieldId, rows: f.rows || 3, placeholder: f.placeholder || '' });
        input.value = val ?? '';
        break;
      case 'switch':
        input = h('label.switch');
        input.innerHTML = `<input type="checkbox" name="${f.name}" id="${fieldId}"><span class="slider"></span><span class="switch-label">${escapeHtml(f.onLabel || 'فعال')}</span>`;
        input.querySelector('input').checked = val === true || val === 'true' || val === 1;
        break;
      case 'date':
        input = datePicker({ name: f.name, id: fieldId, value: val, min: f.min, max: f.max });
        break;
      case 'number':
        input = h('input.inp.num-inp', { type: 'text', name: f.name, id: fieldId, inputmode: 'decimal', placeholder: f.placeholder || '' });
        input.value = val === '' || val === null || val === undefined ? '' : (f.money ? String(toNumber(val)) : String(val));
        if (f.money || f.localized !== false) attachMoneyPreview(input, wrap, f);
        break;
      case 'image':
        input = imagePicker(f.name, val);
        break;
      default:
        input = h('input.inp', { type: f.type || 'text', name: f.name, id: fieldId, placeholder: f.placeholder || '', autocomplete: f.autocomplete || 'off' });
        input.value = val ?? '';
    }
    if (f.required && input.tagName !== 'LABEL') input.required = true;
    if (f.readonly) { input.readOnly = true; input.classList.add('readonly'); }
    if (f.disabled) { input.disabled = true; }
    if (f.onChange) input.addEventListener('change', e => f.onChange(e.target.value, getValues()));
    if (f.onInput) input.addEventListener('input', debounce(e => f.onInput(e.target.value, getValues()), f.debounce || 200));
    refs[f.name] = input;
    wrap.appendChild(input);
    if (f.hint) wrap.appendChild(h('small.hint', { html: f.hint }));
    if (f.error) wrap.appendChild(h('small.err', { text: f.error }));
    root.appendChild(wrap);
  });

  function readValue(input, f) {
    if (f && f.type === 'switch') return input.querySelector('input').checked;
    if (input.dataset && input.dataset.dateValue !== undefined) return input.dataset.dateValue || input.value;
    const raw = input.value;
    if (f && (f.type === 'number' || f.money)) return raw === '' ? '' : toNumber(raw);
    return raw;
  }

  function getValues() {
    const out = {};
    for (const f of fields) {
      if (!f.name || !refs[f.name]) continue;
      out[f.name] = readValue(refs[f.name], f);
    }
    return out;
  }

  function setValues(patch) {
    for (const [k, v] of Object.entries(patch)) {
      const input = refs[k];
      if (!input) continue;
      const f = fields.find(x => x.name === k);
      if (f && f.type === 'switch') input.querySelector('input').checked = !!v;
      else if (f && f.type === 'date') { input.dataset.dateValue = v; const t = input.querySelector('input'); if (t) t.value = v; }
      else input.value = v ?? '';
    }
    Object.assign(state, patch);
  }

  function validate() {
    const errs = [];
    const vals = getValues();
    for (const f of fields) {
      if (!f.name) continue;
      const v = vals[f.name];
      if (f.required && (v === '' || v === null || v === undefined)) errs.push({ field: f.name, msg: `${f.label} الزامی است` });
      else if (f.validate) {
        const r = f.validate(v, vals);
        if (r) errs.push({ field: f.name, msg: r });
      }
    }
    root.querySelectorAll('.field.invalid').forEach(n => n.classList.remove('invalid'));
    for (const e of errs) {
      const input = refs[e.field];
      if (input) {
        const wrap = input.closest('.field');
        if (wrap) {
          wrap.classList.add('invalid');
          let m = wrap.querySelector('small.err');
          if (!m) { m = h('small.err'); wrap.appendChild(m); }
          m.textContent = e.msg;
        }
      }
    }
    return errs.length ? errs : null;
  }

  return { root, getValues, setValues, validate, refs, fields };
}

function attachMoneyPreview(input, wrap, f) {
  let prev = wrap.querySelector('.money-preview');
  if (!prev) { prev = h('small.money-preview'); wrap.appendChild(prev); }
  const upd = () => {
    const v = toNumber(input.value);
    prev.textContent = v ? money(v) : '';
    prev.classList.toggle('show', !!v);
  };
  input.addEventListener('input', upd);
  upd();
}

/* ---------------- انتخابگر تاریخ شمسی (بازطراحی‌شده) ---------------- */
export function datePicker({ name = 'date', value = '', min = '', max = '', placeholder = 'انتخاب تاریخ', clearable = true } = {}) {
  const wrap = h('div.date-picker');
  wrap.dataset.dateValue = value || '';
  const input = h('input.inp.dp-input', { type: 'text', name, placeholder, autocomplete: 'off', role: 'combobox', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
  input.value = value || '';
  const btnOpen = h('button.dp-btn', { type: 'button', html: icon('calendar', 16), title: 'انتخاب تاریخ', 'aria-label': 'بازکردن تقویم' });
  wrap.append(input, btnOpen);

  let jy, jm;
  const parsed0 = parseJalali(value);
  const t0 = todayJ();
  jy = parsed0 ? parsed0.jy : t0.jy;
  jm = parsed0 ? parsed0.jm : t0.jm;

  let pop = null;

  function commit(v, fire = true) {
    let nv = v || '';
    // گارد: مقدار نامعتبر/خارج از دامنه هرگز وارد چرخه نشود (جلوگیری از کرش)
    if (nv && !parseJalali(nv)) {
      input.classList.add('invalid-date');
      return;
    }
    input.classList.remove('invalid-date');
    const changed = wrap.dataset.dateValue !== nv;
    wrap.dataset.dateValue = nv;
    input.value = nv;
    input.setAttribute('aria-expanded', 'false');
    // فقط وقتی مقدار واقعاً عوض شده رویداد بفرست تا حلقه commit↔parseInput شکل نگیرد
    if (fire && changed) input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function parseInput() {
    const raw = String(input.value || '').trim();
    if (!raw) { commit(''); return true; }
    const p = parseJalali(raw);
    if (p) { commit(`${p.jy}/${pad(p.jm)}/${pad(p.jd)}`); return true; }
    // نامعتبر: مقدار قبلی حفظ و فقط علامت‌گذاری می‌شود
    input.classList.add('invalid-date');
    input.title = 'تاریخ نامعتبر است؛ قالب مورد قبول: ۱۴۰۵/۰۷/۱۶';
    return false;
  }
  input.addEventListener('change', parseInput);
  input.addEventListener('blur', parseInput);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { parseInput(); }
    if (e.key === 'Escape') closePop();
    if (e.key === 'ArrowDown' && !pop) { e.preventDefault(); openPop(); }
  });

  function inRange(ds) {
    if (min && cmpJ(ds, min) < 0) return false;
    if (max && cmpJ(ds, max) > 0) return false;
    return true;
  }
  function cmpJ(a, b) {
    const x = parseJalali(a), y = parseJalali(b);
    return (x.jy - y.jy) || (x.jm - y.jm) || (x.jd - y.jd);
  }

  function openPop() {
    closePop();
    pop = h('div.dp-pop', { role: 'dialog', 'aria-label': 'انتخاب تاریخ شمسی' });
    document.body.appendChild(pop);
    draw();
    position();
    input.setAttribute('aria-expanded', 'true');
    setTimeout(() => {
      document.addEventListener('mousedown', onOutside, true);
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', position);
      window.addEventListener('scroll', position, true);
    }, 0);
  }

  function onOutside(e) {
    if (pop && !pop.contains(e.target) && !wrap.contains(e.target)) closePop();
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); closePop(); }
  }

  function closePop() {
    if (!pop) return;
    pop.remove(); pop = null;
    input.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', position);
    window.removeEventListener('scroll', position, true);
  }

  function position() {
    if (!pop) return;
    const r = wrap.getBoundingClientRect();
    const pw = pop.offsetWidth || 300, ph = pop.offsetHeight || 340;
    let top = r.bottom + 6;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
    // در RTL لبه راست popup با لبه راست فیلد تراز می‌شود
    let left = r.right - pw;
    if (left < 8) left = 8;
    if (left + pw > window.innerWidth - 8) left = window.innerWidth - pw - 8;
    pop.style.top = top + 'px';
    pop.style.left = left + 'px';
  }

  function draw() {
    if (!pop) return;
    pop.innerHTML = '';
    const cur = wrap.dataset.dateValue || '';
    const today = jFormat(new Date());

    /* سربرگ: ماه و سال انتخاب‌پذیر + ناوبری */
    const head = h('div.dp-head');
    const mSel = h('select.dp-sel', { 'aria-label': 'ماه' });
    J_MONTHS.forEach((mn, i) => {
      const o = h('option', { value: String(i + 1), text: mn });
      if (i + 1 === jm) o.selected = true;
      mSel.appendChild(o);
    });
    mSel.addEventListener('change', () => { jm = +mSel.value; draw(); });
    const ySel = h('select.dp-sel', { 'aria-label': 'سال' });
    const base = (parsed0 || t0).jy;
    for (let y = base - 12; y <= base + 8; y++) {
      const o = h('option', { value: String(y), text: L(y) });
      if (y === jy) o.selected = true;
      ySel.appendChild(o);
    }
    ySel.addEventListener('change', () => { jy = +ySel.value; draw(); });
    const navNext = h('button.dp-nav', { type: 'button', html: icon('next', 15), title: 'ماه بعد', 'aria-label': 'ماه بعد' });
    const navPrev = h('button.dp-nav', { type: 'button', html: icon('back', 15), title: 'ماه قبل', 'aria-label': 'ماه قبل' });
    navNext.addEventListener('click', () => { jm++; if (jm > 12) { jm = 1; jy++; } draw(); });
    navPrev.addEventListener('click', () => { jm--; if (jm < 1) { jm = 12; jy--; } draw(); });
    head.append(navNext, h('div.dp-title', {}, [mSel, ySel]), navPrev);
    pop.appendChild(head);

    /* شبکه روزها */
    const grid = h('div.dp-grid');
    WEEK_DAYS_SHORT.forEach((d, i) => grid.appendChild(h(`span.dp-dow${i === 6 ? '.we' : ''}`, { text: d })));
    const weeks = calendarGrid(jy, jm);
    weeks.flat().forEach(day => {
      if (!day) { grid.appendChild(h('span.dp-cell.empty')); return; }
      const ds = `${jy}/${pad(jm)}/${pad(day)}`;
      const cell = h('button.dp-cell', { type: 'button', text: L(day), 'aria-label': ds });
      if (ds === cur) cell.classList.add('sel');
      if (ds === today) cell.classList.add('today');
      if (WEEK_FRIDAY(jy, jm, day)) cell.classList.add('we');
      if (!inRange(ds)) { cell.disabled = true; cell.classList.add('dis'); }
      cell.addEventListener('click', () => { commit(ds); closePop(); });
      grid.appendChild(cell);
    });
    pop.appendChild(grid);

    /* پاورقی: میان‌برها */
    const foot = h('div.dp-foot');
    foot.appendChild(h('button.dp-act', { type: 'button', text: 'امروز', onclick: () => { commit(today); jy = parseJalali(today).jy; jm = parseJalali(today).jm; closePop(); } }));
    foot.appendChild(h('button.dp-act', { type: 'button', text: 'پایان ماه', onclick: () => { commit(`${jy}/${pad(jm)}/${pad(jMonthLength(jy, jm))}`); closePop(); } }));
    if (clearable) foot.appendChild(h('button.dp-act.warn', { type: 'button', text: 'پاک کردن', onclick: () => { commit(''); closePop(); } }));
    foot.appendChild(h('span.dp-selnow', { text: cur ? `انتخاب: ${L(cur)}` : 'تاریخی انتخاب نشده' }));
    pop.appendChild(foot);
  }

  btnOpen.addEventListener('click', () => (pop ? closePop() : openPop()));
  wrap._closePop = closePop;
  return wrap;
}

function WEEK_FRIDAY(jy, jm, jd) {
  const d = toGregorian(jy, jm, jd);
  return d.getDay() === 5;
}

/* ---------------- انتخابگر تصویر ---------------- */
function imagePicker(name, value) {
  const wrap = h('div.img-picker');
  const preview = h('div.img-prev', { html: value ? `<img src="${value}" alt="پیش‌نمایش"/>` : '<span>بدون تصویر</span>' });
  const hidden = h('input', { type: 'hidden', name, value: value || '' });
  const file = h('input', { type: 'file', accept: 'image/*' });
  file.style.display = 'none';
  const pick = btn('انتخاب تصویر', { variant: 'soft', size: 'sm', icon: 'upload', onClick: () => file.click() });
  const removeBtn = btn('حذف', { variant: 'ghost', size: 'sm', icon: 'trash', onClick: () => { hidden.value = ''; preview.innerHTML = '<span>بدون تصویر</span>'; } });
  file.addEventListener('change', async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const { compressImage } = await import('../utils/files.js');
      const data = await compressImage(reader.result, 360);
      hidden.value = data;
      preview.innerHTML = `<img src="${data}" alt="پیش‌نمایش"/>`;
    };
    reader.readAsDataURL(f);
  });
  wrap.append(preview, hidden, file, h('div.img-actions', {}, [pick, removeBtn]));
  return wrap;
}

/* ---------------- جدول داده ---------------- */
export function dataTable(config) {
  const {
    columns = [], rows = [], rowKey = 'id', pageSize = 15, empty = 'داده‌ای یافت نشد',
    onRowClick, actions = [], selectable = false, onSelect, summary = null, dense = false,
    maxHeight = '', id = '',
  } = config;

  let sortKey = config.sortKey || null, sortDir = config.sortDir || -1;
  let page = 1, selected = new Set();

  const wrap = h('div.dt-wrap' + (dense ? '.dense' : ''), { id });
  if (maxHeight) wrap.style.setProperty('--dt-max', maxHeight);
  const scroll = h('div.dt-scroll');
  const table = h('table.dt');
  scroll.appendChild(table);
  wrap.appendChild(scroll);
  const pager = h('div.dt-pager');
  wrap.appendChild(pager);
  const selBar = h('div.dt-selbar');
  wrap.appendChild(selBar);

  function currentRows() {
    let r = [...rows];
    if (sortKey) {
      const col = columns.find(c => c.key === sortKey);
      const val = col && col.sortValue ? col.sortValue : (x => x[sortKey]);
      r.sort((a, b) => {
        const x = val(a), y = val(b);
        if (x === y) return 0;
        return (x > y ? 1 : -1) * sortDir;
      });
    }
    return r;
  }

  function draw() {
    clear(table);
    const data = currentRows();
    const pages = Math.max(1, Math.ceil(data.length / pageSize));
    page = Math.min(page, pages);
    const slice = pageSize === Infinity ? data : data.slice((page - 1) * pageSize, page * pageSize);

    const thead = h('thead');
    const trh = h('tr');
    if (selectable) {
      const th = h('th.c.sel-col');
      const cb = h('input', { type: 'checkbox' });
      cb.checked = slice.length > 0 && slice.every(r => selected.has(r[rowKey]));
      cb.addEventListener('change', () => {
        slice.forEach(r => cb.checked ? selected.add(r[rowKey]) : selected.delete(r[rowKey]));
        onSelect && onSelect([...selected]);
        drawSelBar(); draw();
      });
      th.appendChild(cb); trh.appendChild(th);
    }
    columns.forEach(c => {
      const th = h(`th.${c.align === 'left' ? 'l' : c.align === 'center' ? 'c' : c.align === 'none' ? '' : 'n'}` + (c.sortable === false ? '' : '.sortable'), { html: escapeHtml(c.label || '') });
      if (c.width) th.style.width = c.width;
      if (c.sortable !== false) {
        th.addEventListener('click', () => {
          if (sortKey === c.key) sortDir = -sortDir; else { sortKey = c.key; sortDir = c.dir || -1; }
          draw();
        });
        if (sortKey === c.key) th.innerHTML += ` <span class="sort-ind">${sortDir > 0 ? '▲' : '▼'}</span>`;
      }
      trh.appendChild(th);
    });
    const hasActions = typeof actions === 'function' ? true : actions.length > 0;
    if (hasActions) trh.appendChild(h('th.c', { html: 'عملیات', style: 'width:1%' }));
    thead.appendChild(trh);
    table.appendChild(thead);

    const tbody = h('tbody');
    if (!slice.length) {
      const tr = h('tr');
      const actCount = (typeof actions === 'function' ? 1 : (actions.length ? 1 : 0));
      const td = h('td.c', { colspan: String(columns.length + actCount + (selectable ? 1 : 0)) });
      td.appendChild(emptyState(empty, { icon: 'list' }));
      tr.appendChild(td); tbody.appendChild(tr);
    }
    slice.forEach((r, i) => {
      const tr = h('tr' + (r.__class ? '.' + r.__class.split(' ').join('.') : '') + (selected.has(r[rowKey]) ? '.selected' : ''));
      if (selectable) {
        const td = h('td.c.sel-col');
        const cb = h('input', { type: 'checkbox' });
        cb.checked = selected.has(r[rowKey]);
        cb.addEventListener('change', () => {
          cb.checked ? selected.add(r[rowKey]) : selected.delete(r[rowKey]);
          onSelect && onSelect([...selected]);
          drawSelBar();
          tr.classList.toggle('selected', cb.checked);
        });
        td.appendChild(cb); tr.appendChild(td);
      }
      columns.forEach(c => {
        let v;
        try { v = c.value ? c.value(r, i) : r[c.key]; } catch { v = ''; }
        const td = h(`td.${c.align === 'left' ? 'l' : c.align === 'center' ? 'c' : c.align === 'none' ? '' : 'n'}` + (c.class ? '.' + c.class.split(' ').join('.') : ''));
        if (v instanceof Node) td.appendChild(v);
        else td.innerHTML = (v === undefined || v === null || v === '') ? '<span class="mut">—</span>' : String(v);
        if (c.title) td.title = typeof c.title === 'function' ? c.title(r) : c.title;
        tr.appendChild(td);
      });
      const rowActs = typeof actions === 'function' ? (actions(r) || []) : actions;
      if (rowActs.length) {
        const td = h('td.c.row-actions');
        const list = rowActs.filter(a => !a.show || (typeof a.show === 'function' ? a.show(r) : a.show));
        list.forEach(a => {
          const t = typeof a.title === 'function' ? a.title(r) : (a.title || a.label || '');
          const b = h(`button.act-btn.${a.variant || 'ghost'}`, { type: 'button', title: t, 'aria-label': t, html: icon(a.icon || 'eye', 16) });
          b.addEventListener('click', e => { e.stopPropagation(); a.onClick && a.onClick(r, e); });
          td.appendChild(b);
        });
        tr.appendChild(td);
      }
      if (onRowClick) { tr.style.cursor = 'pointer'; tr.addEventListener('click', () => onRowClick(r)); }
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    if (summary) {
      const tfoot = h('tfoot');
      const tr = h('tr');
      columns.forEach((c, idx) => {
        const v = Array.isArray(summary) ? summary[idx] : (summary[c.key] !== undefined ? summary[c.key] : '');
        tr.appendChild(h(`td.${c.align === 'left' ? 'l' : c.align === 'center' ? 'c' : 'n'}${idx === 0 ? '.b' : ''}`, { html: v === '' || v === undefined ? '' : String(v) }));
      });
      if (selectable) tr.insertBefore(h('td'), tr.firstChild);
      if (typeof actions === 'function' ? true : actions.length) tr.appendChild(h('td'));
      tfoot.appendChild(tr);
      table.appendChild(tfoot);
    }

    // صفحه‌بندی
    clear(pager);
    if (pageSize !== Infinity && pages > 1) {
      pager.appendChild(h('span.dt-info', { text: `${L(page)} از ${L(pages)} صفحه — ${L(data.length)} ردیف` }));
      const nav = h('div.dt-nav');
      nav.appendChild(iconBtn('back', 'صفحه بعد', () => { if (page < pages) { page++; draw(); } }, 'soft'));
      const nums = [];
      const start = Math.max(1, Math.min(page - 2, pages - 4));
      for (let i = start; i < start + 5 && i <= pages; i++) nums.push(i);
      nums.forEach(n => {
        const b = h('button.pg' + (n === page ? '.active' : ''), { type: 'button', text: L(n) });
        b.addEventListener('click', () => { page = n; draw(); });
        nav.appendChild(b);
      });
      nav.appendChild(iconBtn('next', 'صفحه قبل', () => { if (page > 1) { page--; draw(); } }, 'soft'));
      pager.appendChild(nav);
    } else {
      pager.appendChild(h('span.dt-info', { text: `${L(data.length)} ردیف` }));
    }
    drawSelBar();
  }

  function drawSelBar() {
    clear(selBar);
    if (!selected.size) { selBar.classList.remove('show'); return; }
    selBar.classList.add('show');
    selBar.appendChild(h('span', { text: `${L(selected.size)} مورد انتخاب شده` }));
    (config.bulkActions || []).forEach(a => {
      selBar.appendChild(btn(a.label, { icon: a.icon, variant: a.variant || 'soft', size: 'sm', onClick: () => a.onClick([...selected], () => { selected.clear(); draw(); }) }));
    });
    selBar.appendChild(btn('لغو انتخاب', { variant: 'ghost', size: 'sm', onClick: () => { selected.clear(); draw(); } }));
  }

  draw();
  return {
    el: wrap, redraw: draw,
    setRows(newRows) { rows.length = 0; newRows.forEach(r => rows.push(r)); page = 1; draw(); },
    getSelected: () => [...selected],
    clearSelection: () => { selected.clear(); draw(); },
  };
}

/* ---------------- نوار ابزار ---------------- */
export function toolbar(items) {
  const t = h('div.toolbar');
  items.forEach(i => {
    if (!i) return;
    if (i.nodeType) { t.appendChild(i); return; }
    if (i.type === 'search') {
      const s = h('div.search-box');
      s.innerHTML = icon('search', 16);
      const inp = h('input', { type: 'text', placeholder: i.placeholder || 'جست‌وجو…', value: i.value || '' });
      inp.addEventListener('input', debounce(() => i.onInput && i.onInput(inp.value), i.debounce || 250));
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') i.onInput && i.onInput(inp.value); });
      s.appendChild(inp);
      if (i.id) s.id = i.id;
      t.appendChild(s);
      return;
    }
    if (i.type === 'select') {
      const sel = buildMiniSelect(i);
      t.appendChild(sel);
      return;
    }
    if (i.type === 'spacer') { t.appendChild(h('div.spacer')); return; }
    if (i.type === 'label') { t.appendChild(h('span.tb-label', { html: i.html || escapeHtml(i.text || '') })); return; }
    if (i.type === 'group') { const g = h('div.tb-group'); i.items.forEach(x => g.appendChild(x.nodeType ? x : btn(x.label, x))); t.appendChild(g); return; }
    t.appendChild(btn(i.label, i));
  });
  return t;
}

function buildMiniSelect(cfg) {
  const wrap = h('div.mini-select');
  if (cfg.label) wrap.appendChild(h('label', { text: cfg.label }));
  const s = h('select.inp');
  append(s, options(cfg.options || [], cfg.valueKey || 'id', cfg.labelKey || 'label', cfg.value, cfg.placeholder));
  s.addEventListener('change', () => cfg.onChange && cfg.onChange(s.value));
  wrap.appendChild(s);
  return wrap;
}

/* ---------------- تب ---------------- */
export function tabs(items, activeKey, onChange) {
  const root = h('div.tabs');
  items.forEach(it => {
    const b = h('button.tab' + (it.key === activeKey ? '.active' : ''), { type: 'button', html: (it.icon ? icon(it.icon, 15) : '') + `<span>${escapeHtml(it.label)}</span>${it.badge !== undefined ? `<em>${L(it.badge)}</em>` : ''}` });
    b.addEventListener('click', () => {
      root.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      onChange && onChange(it.key);
    });
    root.appendChild(b);
  });
  return root;
}

/* ---------------- بخش خالی/بارگذاری ---------------- */
export function section(title, node, opts = {}) { return card(title, node, opts); }

export { L };
