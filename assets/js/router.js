/**
 * فاکتوریار — مسیریاب هش (Hash Router)
 */
const routes = new Map();
let current = { key: '', params: {} };
let notFound = null;
let renderTarget = null;
let beforeEach = null;

export function registerRoutes(map) {
  for (const [k, v] of Object.entries(map)) routes.set(k, v);
}

export function setNotFound(fn) { notFound = fn; }
export function setTarget(el) { renderTarget = el; }
export function setBeforeEach(fn) { beforeEach = fn; }

export function parseHash(hash = location.hash) {
  const raw = String(hash || '').replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const key = (path || 'dashboard').replace(/\/+$/, '');
  const params = {};
  if (qs) for (const pair of qs.split('&')) {
    const [k, v = ''] = pair.split('=');
    params[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
  }
  return { key, params };
}

export function navigate(key, params = {}, { replace = false } = {}) {
  const qs = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const hash = '#/' + key + (qs ? '?' + qs : '');
  if (replace) location.replace(hash);
  else if (location.hash === hash) render();
  else location.hash = hash;
}

export function getRoute() { return current.key; }
export function getParams() { return current.params; }

export function buildUrl(key, params = {}) {
  const qs = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return '#/' + key + (qs ? '?' + qs : '');
}

export async function render() {
  const parsed = parseHash();
  current = parsed;
  const view = routes.get(parsed.key) || routes.get(String(parsed.key).split('/')[0]) || notFound;
  const target = renderTarget || document.getElementById('content');
  if (!target) return;

  if (beforeEach) {
    const allow = await beforeEach(parsed);
    if (allow === false) return;
  }

  target.innerHTML = '';
  target.scrollTop = 0;
  const loader = document.createElement('div');
  loader.className = 'view-loading';
  loader.innerHTML = '<span class="spin"></span><span>در حال بارگذاری…</span>';
  target.appendChild(loader);

  try {
    const node = await view(parsed.params, parsed.key);
    target.innerHTML = '';
    if (node) target.appendChild(node);
    document.dispatchEvent(new CustomEvent('view-rendered', { detail: parsed }));
  } catch (e) {
    console.error(e);
    target.innerHTML = `<div class="page"><div class="card error-card"><div class="card-body">
      <h3>خطا در نمایش این بخش</h3>
      <p class="mut">${String(e.message || e)}</p>
      <pre class="err-trace">${String(e.stack || '').slice(0, 900)}</pre>
      <p><button class="btn btn-primary" onclick="location.hash='#/dashboard'">بازگشت به داشبورد</button></p>
    </div></div></div>`;
  }
}

export function start() {
  window.addEventListener('hashchange', render);
  render();
}

export function listRoutes() { return [...routes.keys()]; }
