/**
 * فاکتوریار — آزمون یکپارچگی کلاینت ↔ سرور واقعی
 * ------------------------------------------------------------------
 * یک سرور PHP واقعی (api.php + auth.php بدون تغییر) را با SQLite بالا می‌آورد
 * و کلاینت واقعی (assets/js/services/server.js) را روی HTTP می‌آزماید:
 *   ping → verify → login → sync → me → backup → logout
 * به‌همراه سناریوی «هاست هدر Authorization را دور می‌ریزد» که علت اصلی
 * خطای «برای این عملیات باید وارد شوید (توکن معتبر نیست)» بود (نقد C-32).
 *
 * اجرا:  node tests/php/run-integration.mjs
 * نیاز:  php-cli (در صورت نبود، آزمون با کد ۰ و پیام رد‌شدن خارج می‌شود)
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

/* ---------- بررسی وجود php ---------- */
const phpCheck = spawnSync('php', ['-v'], { encoding: 'utf8' });
if (phpCheck.error || phpCheck.status !== 0) {
  console.log('⚠ php نصب نیست — آزمون یکپارچگی سرور رد شد (نصب: apt install php-cli php-sqlite3)');
  process.exit(0);
}

/* ---------- ساخت محیط آزمون ---------- */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-integration-'));
fs.copyFileSync(path.join(ROOT, 'server', 'api.php'), path.join(TMP, 'api.php'));
fs.copyFileSync(path.join(ROOT, 'server', 'auth.php'), path.join(TMP, 'auth.php'));
fs.copyFileSync(path.join(HERE, 'sqlite-db.php'), path.join(TMP, 'db.php'));
fs.copyFileSync(path.join(HERE, 'integration-config.php'), path.join(TMP, 'config.php'));
fs.writeFileSync(path.join(TMP, 'router.php'), `<?php\nrequire __DIR__ . '/api.php';\n`);

const API_KEY = 'INTEGRATION_TEST_KEY_0123456789abcdef0123456789abcdef';
const ADMIN = { username: 'admin', password: 'Admin@1404' };
const VIEWER = { username: 'viewer1', password: 'Viewer@1404' };

/* ---------- شبیه‌ساز محیط مرورگر ---------- */
const mem = new Map();
globalThis.localStorage = {
  get length() { return mem.size; },
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
  key: i => [...mem.keys()][i] ?? null,
};
globalThis.Blob = class Blob { constructor(p) { this.size = (p || []).reduce((a, x) => a + String(x).length, 0); } };
globalThis.CustomEvent = class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
const dispatched = [];
globalThis.document = { dispatchEvent: (e) => { dispatched.push(e.type); return true; }, addEventListener() {}, removeEventListener() {}, querySelector: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, setAttribute() {} }) };
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };

/* ---------- راه‌اندازی سرور ---------- */
async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
let phpLog = '';
const child = spawn('php', ['-S', `127.0.0.1:${PORT}`, 'router.php'], { cwd: TMP, stdio: ['ignore', 'ignore', 'pipe'] });
child.stderr.on('data', d => { phpLog += d.toString(); });
child.on('exit', (c) => { if (c !== 0 && c !== null && !done) console.log('  ⚠ سرور PHP با کد ' + c + ' بسته شد\n' + phpLog.slice(-1200)); });

async function waitForServer(timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api.php?action=ping`);
      if (r.ok) return true;
    } catch { /* هنوز بالا نیامده */ }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('سرور PHP بالا نیامد\n' + phpLog.slice(-1500));
}

/* ---------- چارچوب آزمون ---------- */
let pass = 0, fail = 0, done = false;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`); }
}
async function expectThrow(name, fn, matcher) {
  try {
    await fn();
    ok(name, false, 'انتظار خطا داشتیم ولی موفق بود');
    return null;
  } catch (e) {
    const good = matcher ? matcher(e) : true;
    ok(name, good, good ? '' : `خطای نامناسب: ${e.reason || ''} ${String(e.message).slice(0, 110)}`);
    return e;
  }
}

/** پوشش fetch برای شبیه‌سازی هاست‌هایی که هدرها را دور می‌ریزند */
function stripHeaders({ authorization = true, authToken = true, tokenInQuery = false } = {}) {
  const real = globalThis.fetch;
  globalThis.fetch = (u, opt = {}) => {
    const h = { ...(opt.headers || {}) };
    const tok = h['Authorization'] ? String(h['Authorization']).replace(/^Bearer\s+/i, '') : (h['X-Auth-Token'] || '');
    if (authorization) delete h['Authorization'];
    if (authToken) delete h['X-Auth-Token'];
    let url = String(u);
    if (tokenInQuery && tok) url += (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(tok);
    return real(url, { ...opt, headers: h });
  };
  return () => { globalThis.fetch = real; };
}

try {
  await waitForServer();
  console.log('═══════════════════════════════════════════════════════');
  console.log('  آزمون یکپارچگی کلاینت ↔ سرور واقعی (PHP)');
  console.log('  ' + BASE + '  (پایگاه داده: SQLite موقت)');
  console.log('═══════════════════════════════════════════════════════');

  const db = await import('../../assets/js/data/db.js');
  const srv = await import('../../assets/js/services/server.js');

  const cfg = (patch = {}) => db.setSettings({ server: {
    enabled: true, baseUrl: BASE, apiKey: API_KEY, rememberKey: true,
    username: '', password: '', passwordEnc: '', rememberPassword: false,
    token: '', tokenExp: '', role: '', status: 'off', net: 'unknown', auth: 'none',
    lastError: '', lastErrorAt: null, ...patch,
  } });

  // داده محلی برای همگام‌سازی
  db.cmd.add('products', { id: 'pr_int_1', code: 'P-1001', name: 'کالای آزمون یکپارچگی', price: 120000, unit: 'عدد' }, { silent: true });
  db.cmd.add('parties', { id: 'pa_int_1', name: 'مشتری آزمون', type: 'customer' }, { silent: true });
  db.getDB().meta.deviceId = 'dev-integration';

  /* ---- ۱. دسترس‌پذیری ---- */
  console.log('\n▌ دسترس‌پذیری و کلید API');
  cfg();
  const p = await srv.ping();
  ok('ping پاسخ می‌دهد', p && p.app === 'faktoryar-api' && p.version === '1.1.1-integration', JSON.stringify(p).slice(0, 120));
  ok('ping سلامت پایگاه داده را گزارش می‌کند', p.db === 'ok', String(p.db));
  ok('ping تأخیر را اندازه می‌گیرد', typeof p.latency === 'number' && p.latency >= 0);

  cfg({ apiKey: 'WRONG_KEY' });
  const keyErr = await expectThrow('کلید API نادرست رد می‌شود', () => srv.verifyKey(), e => e.status === 401 && e.reason === 'bad_api_key');
  ok('پیام خطای کلید API فارسی و روشن است', !!keyErr && /کلید API/.test(keyErr.message), String(keyErr && keyErr.message));

  cfg();
  const v = await srv.verifyKey();
  ok('کلید API درست پذیرفته می‌شود', v && v.apiKey === true);
  ok('verify وضعیت توکن را بدون خطا گزارش می‌کند', v && v.session && v.session.valid === false);

  /* ---- ۲. ورود ---- */
  console.log('\n▌ ورود و توکن نشست');
  const badLogin = await expectThrow('ورود با گذرواژه نادرست رد می‌شود', () => srv.login(ADMIN.username, 'wrong-pass'), e => e.status === 401);
  ok('پیام ورود ناموفق، نام کاربری/گذرواژه را یادآوری می‌کند', !!badLogin && /نام کاربری|گذرواژه/.test(badLogin.message));

  const lg = await srv.login(ADMIN.username, ADMIN.password);
  ok('ورود موفق توکن می‌دهد', !!lg.token && String(lg.token).includes('.'));
  ok('ورود موفق نقش کاربر را برمی‌گرداند', lg.user && lg.user.role === 'admin');
  ok('توکن در تنظیمات کلاینت ذخیره شد', db.settings().server.token === lg.token && srv.tokenState().auth === 'valid');
  ok('زمان انقضای توکن ذخیره شد', !!db.settings().server.tokenExp && new Date(db.settings().server.tokenExp) > new Date());
  ok('پس از ورود وضعیت auth=valid است', db.settings().server.auth === 'valid');

  const diag1 = await srv.diagnose();
  ok('diagnose روی سرور واقعی هر سه مرحله را موفق می‌کند', diag1.ok === true && diag1.stages.length === 3 && diag1.stages.every(s => s.ok),
    diag1.stages.map(s => `${s.key}:${s.ok ? 'ok' : s.detail}`).join(' | '));

  /* ---- ۳. همگام‌سازی بدون ورود (بازتولید خطای کاربر) ---- */
  console.log('\n▌ همگام‌سازی و احراز هویت خودکار');
  cfg();
  srv.clearSession();
  const noAuth = await expectThrow('همگام‌سازی بدون توکن و بدون اعتبارنامه رد می‌شود', () => srv.sync({}),
    e => e.status === 401 || e.reason === 'no_token');
  ok('پیام خطا کاربر را به «ورود به سرور» راهنمایی می‌کند', !!noAuth && /وارد|ورود/.test(noAuth.message), String(noAuth && noAuth.message));
  ok('خطا در lastError ثبت شد', String(db.settings().server.lastError || '').length > 5);
  ok('وضعیت خلاصه پس از خطای احراز هویت «auth» است', srv.summaryStatus() === 'auth');

  // همگام‌سازی با ورود خودکار (گذرواژه ذخیره‌شده)
  const { encodeSecret } = await import('../../assets/js/utils/secret.js');
  cfg({ username: ADMIN.username, rememberPassword: true, passwordEnc: encodeSecret(ADMIN.password, 'dev-integration') });
  const s1 = await srv.sync({});
  ok('همگام‌سازی با ورود خودکار موفق است', s1 && s1.sent >= 2, JSON.stringify(s1).slice(0, 160));
  ok('رکوردها به سرور رسیدند', s1.sent >= 2);
  ok('پس از همگام‌سازی موفق lastSyncAt ثبت شد', !!db.getDB().meta.lastSyncAt);
  ok('وضعیت پس از موفقیت online است', srv.summaryStatus() === 'online' && db.settings().server.lastError === '');

  const stats = await srv.serverStats();
  ok('آمار سرور رکوردهای همگام‌شده را نشان می‌دهد', stats.counts.products >= 1 && stats.counts.parties >= 1, JSON.stringify(stats.counts));
  ok('آمار سرور تعداد کاربران فعال را می‌دهد', stats.users >= 3);

  const list = await srv.listEntities('products', { limit: 10 });
  ok('listEntities رکورد همگام‌شده را برمی‌گرداند', Array.isArray(list.items) && list.items.some(x => x.id === 'pr_int_1'));

  /* ---- ۴. توکن منقضی/باطل → ورود خودکار و تکرار ---- */
  db.setSettings({ server: { token: 'STALE.TOKEN', tokenExp: new Date(Date.now() - 1000).toISOString(), auth: 'expired' } });
  const s2 = await srv.sync({});
  ok('پس از انقضای توکن، همگام‌سازی با ورود خودکار ادامه می‌یابد', s2 && typeof s2.sent === 'number');
  ok('توکن کهنه جایگزین شد', db.settings().server.token !== 'STALE.TOKEN' && srv.tokenState().auth === 'valid');

  // توکن از دید کلاینت معتبر، ولی سرور آن را باطل کرده است
  const goodTok = db.settings().server.token;
  await srv.logout();                                  // باطل‌سازی سمت سرور
  db.setSettings({ server: { token: goodTok, tokenExp: new Date(Date.now() + 3600e3).toISOString(), auth: 'valid' } });
  const s3 = await srv.sync({});
  ok('توکن باطل‌شده سمت سرور → ۴۰۱ → ورود خودکار → تکرار موفق', s3 && typeof s3.sent === 'number', String(db.settings().server.lastError));

  /* ---- ۵. هاستی که هدر Authorization را دور می‌ریزد ---- */
  console.log('\n▌ شبیه‌سازی هاست‌های مشکل‌دار (هدر Authorization حذف می‌شود)');
  await srv.login(ADMIN.username, ADMIN.password);
  let restore = stripHeaders({ authorization: true, authToken: false });
  let s4 = await srv.sync({});
  restore();
  ok('با حذف Authorization، هدر جایگزین X-Auth-Token کار را نجات می‌دهد', s4 && typeof s4.sent === 'number', String(db.settings().server.lastError));

  restore = stripHeaders({ authorization: true, authToken: true, tokenInQuery: true });
  let s5 = await srv.sync({});
  restore();
  ok('با حذف هر دو هدر، توکن از query string پذیرفته می‌شود', s5 && typeof s5.sent === 'number', String(db.settings().server.lastError));

  restore = stripHeaders({ authorization: true, authToken: true, tokenInQuery: false });
  const stripped = await expectThrow('بدون هیچ مسیر توکنی، خطای روشن برمی‌گردد', () => srv.sync({}), e => e.status === 401 || /توکن|وارد|ورود/.test(e.message));
  restore();
  ok('پیام خطا در این حالت هم راهنما دارد', !!stripped && String(stripped.message).length > 10, String(stripped && stripped.message));
  await srv.login(ADMIN.username, ADMIN.password);

  /* ---- ۶. سطح دسترسی ---- */
  console.log('\n▌ سطح دسترسی نقش‌ها');
  await srv.login(VIEWER.username, VIEWER.password);
  const lvl = await expectThrow('کاربر ناظر اجازه همگام‌سازی ندارد', () => srv.sync({}), e => e.status === 403 || e.reason === 'insufficient_role');
  ok('پیام خطای سطح دسترسی روشن است', !!lvl && /دسترسی/.test(lvl.message), String(lvl && lvl.message));

  /* ---- ۷. پشتیبان ابری ---- */
  console.log('\n▌ پشتیبان‌گیری ابری');
  await srv.login(ADMIN.username, ADMIN.password);
  const pb = await srv.pushBackup('آزمون یکپارچگی');
  ok('ارسال پشتیبان به سرور موفق است', pb && Number(pb.id) > 0 && Number(pb.size) > 100, JSON.stringify(pb).slice(0, 140));
  ok('پشتیبان فشرده شده است', Number(pb.compressedSize) > 0 && Number(pb.compressedSize) < Number(pb.size));
  const pulled = await srv.pullBackup(pb.id);
  ok('بازیابی پشتیبان از سرور موفق است', pulled === true);
  ok('داده بازیابی‌شده شامل رکوردهاست', db.query.all('products').some(x => x.id === 'pr_int_1'));

  /* ---- ۸. حل تعارض ---- */
  console.log('\n▌ حل تعارض و خروج');
  const beforeTs = db.query.find('products', 'pr_int_1').updatedAt;
  const rc = await srv.resolveConflict({ entity: 'products', id: 'pr_int_1' }, 'local');
  ok('resolveConflict(local) بدون خطا اجرا می‌شود (C-36)', rc === true);
  ok('زمان به‌روزرسانی نسخه محلی جلو افتاد', new Date(db.query.find('products', 'pr_int_1').updatedAt) >= new Date(beforeTs));

  const rec = await srv.getRecord('products', 'pr_int_1');
  ok('getRecord رکورد را از سرور می‌خواند', rec && rec.data && rec.data.id === 'pr_int_1');
  const rcSrv = await srv.resolveConflict({ entity: 'products', id: 'pr_int_1' }, 'server');
  ok('resolveConflict(server) رکورد را بازمی‌گرداند', rcSrv === true && !!db.query.find('products', 'pr_int_1'));

  await srv.logout({ clearPassword: true });
  ok('logout توکن را پاک می‌کند', db.settings().server.token === '' && srv.tokenState().auth === 'none');
  ok('logout گذرواژه ذخیره‌شده را پاک می‌کند', srv.hasSavedPassword() === false);
  const afterLogout = await expectThrow('پس از خروج، عملیات نیازمند توکن رد می‌شود', () => srv.pushBackup('x'), e => /وارد|ورود|توکن/.test(e.message));
  ok('پیام پس از خروج هم راهنما دارد', !!afterLogout);

  ok('رویداد server-status برای نوار بالا منتشر شد', dispatched.includes('server-status'));
} catch (e) {
  fail++;
  console.log('\n  ✗ خطای غیرمنتظره در آزمون یکپارچگی: ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n     ') : e));
  console.log('  --- لاگ سرور PHP ---\n' + phpLog.slice(-2000));
} finally {
  done = true;
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, 300).unref?.();
  console.log('\n═══════════════════════════════════════════════════════');
  console.log(`  نتیجه: ${pass} موفق، ${fail} ناموفق از ${pass + fail} آزمون یکپارچگی`);
  console.log('═══════════════════════════════════════════════════════');
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(fail ? 1 : 0);
}
