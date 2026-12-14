/**
 * فاکتوریار — نشست کاربر: ورود، خروج، قفل خودکار و اجرای سطح دسترسی
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { query, settings, setSettings, cmd, log } from '../data/db.js';
import { btn, modal, notify, L } from './components.js';
import { USER_ROLES, PERMISSIONS, ROUTE_PERMISSIONS } from '../data/defaults.js';
import { jFormat } from '../utils/jalaali.js';
import { verifyPin, hashPin } from '../utils/sha256.js';

const E = escapeHtml;
let idleTimer = null;
let idleCleanup = null;
let lastActivity = Date.now();
const IDLE_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'wheel'];

/** کاربر فعال جاری */
export function currentUser() {
  const id = settings().security.activeUserId;
  return id ? query.find('users', id) : null;
}

/** نقش کاربر جاری — در حالت محلی (بدون کاربر) دسترسی کامل است */
export function currentRole() {
  const u = currentUser();
  if (!u) return 'admin';
  return USER_ROLES[u.role] ? u.role : 'viewer';
}

/**
 * بررسی دسترسی به یک «کلید عملیات» (نه مسیر):
 *  - '*'          → دسترسی کامل
 *  - کلید دقیق    → مجاز
 *  - کلید با ':view' → با دسترسی کاملِ پایه هم مجاز است (مشاهده زیرمجموعه کامل است)
 *  - کلید بدون ':view' → داشتن فقط ':view' کافی نیست (برای ویرایش/حذف)
 */
export function can(key) {
  const perms = PERMISSIONS[currentRole()] || [];
  if (perms.includes('*')) return true;
  if (perms.includes(key)) return true;
  if (String(key).endsWith(':view')) {
    const base = String(key).slice(0, -5);
    return perms.includes(base);
  }
  return false;
}

/** بررسی دسترسی به یک مسیر (route) */
export function canRoute(route) {
  const perms = PERMISSIONS[currentRole()] || [];
  if (perms.includes('*')) return true;
  const key = ROUTE_PERMISSIONS[route] || ROUTE_PERMISSIONS[String(route).split('?')[0]];
  if (!key) return true;               // مسیر بدون محدودیت
  if (perms.includes(key)) return true;
  const base = key.split(':')[0];
  return perms.includes(base) || perms.includes(base + ':view');
}

/** آیا ورود اجباری است و کاربری وارد نشده؟ */
export function loginRequired() {
  return !!settings().security.requireLogin && !currentUser();
}

/** پنجره ورود کاربر */
export function showLogin({ onDone = null, canSkip = false } = {}) {
  const users = query.where('users', u => u.active !== false);
  const body = h('div.login-box');

  if (!users.length) {
    body.appendChild(h('div.tip-box', {
      html: `${icon('alert', 17)}<div>هیچ کاربری تعریف نشده است. برای استفاده از کنترل دسترسی،
      ابتدا در بخش «کاربران و دسترسی» یک کاربر بسازید.</div>`,
    }));
  } else {
    const list = h('div.login-users');
    users.forEach(u => {
      const b = h('button.login-user', { type: 'button' });
      b.innerHTML = `<span class="lu-avatar">${icon('user', 18)}</span>
        <span class="lu-body"><b>${E(u.name)}</b><small>${E(u.username || '')} • ${E(USER_ROLES[u.role]?.label || u.role || '')}</small></span>
        <span class="lu-badge" title="سطح دسترسی">${L(USER_ROLES[u.role]?.level || 0)}</span>`;
      b.addEventListener('click', () => askPin(u));
      list.appendChild(b);
    });
    body.appendChild(list);
    body.appendChild(h('div.tip-box', {
      html: `${icon('info', 17)}<div>با انتخاب کاربر، رمز عبور پرسیده می‌شود (اگر تعریف شده باشد).
        <br>⚠ در حالت <b>محلی</b> این کنترل فقط در سطح رابط کاربری است؛ برای امنیت واقعی لایه سرور را فعال کنید.</div>`,
      style: 'margin-top:12px',
    }));
  }

  const footer = [
    canSkip ? btn('ادامه به‌صورت کاربر محلی', { variant: 'ghost', onClick: () => { m.close(); onDone && onDone(false); } }) : null,
    btn('مدیریت کاربران', { icon: 'lock', variant: 'soft', onClick: () => { m.close(); location.hash = '#/users'; } }),
  ].filter(Boolean);

  const m = modal({
    title: 'ورود به فاکتوریار',
    size: 'sm',
    content: body,
    footer,
    onClose: () => { if (loginRequired()) setTimeout(() => showLogin({ onDone, canSkip }), 150); },
  });

  function askPin(user) {
    if (!user.pinHash) return doLogin(user);
    const inp = h('input.inp', { type: 'password', placeholder: 'رمز عبور / PIN', autocomplete: 'current-password' });
    const pm = modal({
      title: `رمز عبور — ${E(user.name)}`, size: 'sm',
      content: h('div.field', {}, [h('label', { text: 'رمز عبور' }), inp]),
      footer: [
        btn('بازگشت', { variant: 'ghost', onClick: () => pm.close() }),
        btn('ورود', { variant: 'primary', icon: 'lock', onClick: check }),
      ],
    });
    function check() {
      if (verifyPin(String(inp.value), user.id, user.pinHash)) {
        // مهاجرت: اگر pinHash قدیمی (SHA-256 تک‌مرحله‌ای) است، با PBKDF2 دوباره هش کن
        if (user.pinHash && !user.pinHash.startsWith('pbkdf2$')) {
          const newHash = hashPin(String(inp.value), user.id);
          cmd.update('users', user.id, { pinHash: newHash }, { silent: true });
          log('مهاجرت هش PIN به PBKDF2', 'users', user.id, user.name);
        }
        pm.close(); doLogin(user);
      }
      else { notify.error('رمز عبور نادرست است'); inp.value = ''; inp.focus(); }
    }
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') check(); });
    setTimeout(() => inp.focus(), 90);
  }

  function doLogin(user) {
    setSettings({ security: { activeUserId: user.id } });
    cmd.update('users', user.id, { lastLogin: new Date().toISOString(), loginCount: (user.loginCount || 0) + 1 }, { silent: true });
    log('ورود کاربر', 'users', user.id, user.name);
    m.close();
    notify.success(`خوش آمدید ${user.name}`);
    document.dispatchEvent(new CustomEvent('user-changed', { detail: { user } }));
    onDone && onDone(true);
  }

  return m;
}

/** خروج از حساب کاربری */
export function logout({ silent = false } = {}) {
  const u = currentUser();
  if (u) log('خروج کاربر', 'users', u.id, u.name);
  setSettings({ security: { activeUserId: '' } });
  stopIdleWatch();
  document.dispatchEvent(new CustomEvent('user-changed', { detail: { user: null } }));
  if (!silent) notify.info('از حساب کاربری خارج شدید');
  if (loginRequired()) setTimeout(() => showLogin({ canSkip: false }), 200);
}

/** قفل خودکار پس از بی‌کاری */
export function startIdleWatch() {
  stopIdleWatch();
  const minutes = Number(settings().security.lockMinutes || 0);
  if (!minutes || !currentUser()) return;
  lastActivity = Date.now();
  const onActivity = () => { lastActivity = Date.now(); };
  IDLE_EVENTS.forEach(ev => document.addEventListener(ev, onActivity, { passive: true }));
  idleCleanup = onActivity;
  idleTimer = setInterval(() => {
    if ((Date.now() - lastActivity) / 60000 >= minutes) {
      stopIdleWatch();
      showLock();
    }
  }, 15000);
}

export function stopIdleWatch() {
  if (idleTimer) { clearInterval(idleTimer); idleTimer = null; }
  if (idleCleanup) { IDLE_EVENTS.forEach(ev => document.removeEventListener(ev, idleCleanup)); idleCleanup = null; }
}

/** صفحه قفل */
export function showLock() {
  const u = currentUser();
  logout({ silent: true });
  const box = h('div.lock-screen');
  box.innerHTML = `
    <div class="lock-card">
      <span class="lock-ic">${icon('lock', 40)}</span>
      <h2>سامانه قفل شده است</h2>
      <p class="mut">به دلیل بی‌کاری، نشست کاربری پایان یافت${u ? ` (کاربر: <b>${E(u.name)}</b>)` : ''}.<br>برای ادامه دوباره وارد شوید.</p>
      <div class="lock-time mut small">${L(jFormat(new Date(), true))}</div>
    </div>`;
  document.body.appendChild(box);
  box.querySelector('.lock-card').appendChild(btn('ورود مجدد', { icon: 'lock', variant: 'primary', onClick: open }));
  function open() {
    showLogin({ canSkip: !settings().security.requireLogin, onDone: () => box.remove() });
  }
  setTimeout(open, 250);
  return box;
}

/** راه‌اندازی در شروع برنامه */
export function initAuth() {
  if (loginRequired()) showLogin({ canSkip: false });
  else startIdleWatch();
  document.addEventListener('user-changed', () => startIdleWatch());
}

/**
 * درخواست PIN از کاربر با یک مودال کوچک (Promise<boolean>).
 * اگر کاربر pinHash نداشته باشد، بلافاصله true برمی‌گرداند (بدون پرسش).
 * این تابع برای استفاده در چندین نقطه (showUserMenu، showLogin، ...) استخراج شده
 * تا یک منبع واحد برای احراز هویت محلی پیش از تعویض کاربر داشته باشیم (رفع V-02).
 */
export function promptPin(user) {
  return new Promise(resolve => {
    if (!user || !user.pinHash) { resolve(true); return; }
    const inp = h('input.inp', { type: 'password', placeholder: 'رمز عبور / PIN', autocomplete: 'current-password' });
    const pm = modal({
      title: `رمز عبور — ${E(user.name)}`, size: 'sm',
      content: h('div.field', {}, [h('label', { text: 'رمز عبور' }), inp]),
      footer: [
        btn('بازگشت', { variant: 'ghost', onClick: () => { pm.close(); resolve(false); } }),
        btn('ورود', { variant: 'primary', icon: 'lock', onClick: check }),
      ],
      onClose: () => resolve(false),
    });
    function check() {
      if (verifyPin(String(inp.value), user.id, user.pinHash)) {
        // مهاجرت هش قدیمی به PBKDF2
        if (user.pinHash && !user.pinHash.startsWith('pbkdf2$')) {
          const newHash = hashPin(String(inp.value), user.id);
          cmd.update('users', user.id, { pinHash: newHash }, { silent: true });
          log('مهاجرت هش PIN به PBKDF2', 'users', user.id, user.name);
        }
        pm.close(); resolve(true);
      }
      else { notify.error('رمز عبور نادرست است'); inp.value = ''; inp.focus(); }
    }
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') check(); });
    setTimeout(() => inp.focus(), 90);
  });
}

/** منوی کاربر (کلیک روی تراشه کاربر در نوار بالا) */
export function showUserMenu(anchor) {
  const u = currentUser();
  const users = query.where('users', x => x.active !== false);
  const body = h('div', {}, [
    h('div.kv-list', {
      html: [
        ['کاربر جاری', u ? `<b>${E(u.name)}</b>` : 'کاربر محلی (بدون احراز هویت)'],
        ['نقش', u ? E(USER_ROLES[u.role]?.label || u.role) : 'دسترسی کامل'],
        ['سطح دسترسی', u ? L(USER_ROLES[u.role]?.level || 0) : L(100)],
        ['زمان ورود', u && u.lastLogin ? L(u.lastLogin) : '—'],
        ['ورود اجباری', settings().security.requireLogin ? 'فعال' : 'غیرفعال'],
        ['قفل خودکار', Number(settings().security.lockMinutes) ? `پس از ${L(settings().security.lockMinutes)} دقیقه` : 'غیرفعال'],
      ].map(([k, v]) => `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`).join(''),
    }),
    h('h4', { text: 'تغییر کاربر', style: 'margin:14px 0 6px' }),
    h('div.login-users', {}, users.map(x => {
      const b = h(`button.login-user${u && u.id === x.id ? '.current' : ''}`, { type: 'button' });
      b.innerHTML = `<span class="lu-avatar">${icon('user', 16)}</span>
        <span class="lu-body"><b>${E(x.name)}</b><small>${E(USER_ROLES[x.role]?.label || x.role)}</small></span>`;
      b.addEventListener('click', async () => {
        // رفع V-02: پیش از تعویض کاربر، PIN پرسیده می‌شود. پیش از این، هر کسی
        // که به رابط دسترسی داشت می‌توانست بدون احراز هویت به هر کاربری (از جمله
        // admin) سوییچ کند. اکنون promptPin این خلأ را پر می‌کند.
        if (x.id !== (u && u.id)) {
          const ok = await promptPin(x);
          if (!ok) { m.close(); return; }
        }
        m.close();
        setSettings({ security: { activeUserId: x.id } });
        log('تغییر کاربر', 'users', x.id, x.name);
        document.dispatchEvent(new CustomEvent('user-changed', { detail: { user: x } }));
        notify.success(`کاربر فعال: ${x.name}`);
        location.reload();
      });
      return b;
    })),
  ]);

  const m = modal({
    title: 'نشست کاربری', size: 'sm', content: body,
    footer: [
      btn('بستن', { variant: 'ghost', onClick: () => m.close() }),
      btn('مدیریت کاربران', { icon: 'lock', variant: 'soft', onClick: () => { m.close(); location.hash = '#/users'; } }),
      u || settings().security.activeUserId
        ? btn('خروج از حساب', { icon: 'back', variant: 'danger', onClick: () => { m.close(); logout(); setTimeout(() => location.reload(), 400); } })
        : btn('ورود', { icon: 'lock', variant: 'primary', onClick: () => { m.close(); showLogin({ onDone: () => location.reload() }); } }),
    ],
  });
  return m;
}

export { USER_ROLES, PERMISSIONS, ROUTE_PERMISSIONS };
