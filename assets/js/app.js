/**
 * فاکتوریار — راه‌انداز برنامه
 * ترتیب: بارگذاری داده → اعمال تنظیمات → ساخت پوسته → ثبت مسیرها → شروع
 */
import { init as initDB, settings, setSettings, on, query, repo, countAll, log } from './data/db.js';
import { load as loadStore, storageInfo, onLoad as onStoreEvent, getPrefs, setPrefs, APP_VERSION, STORAGE_KEY, saveDraft, loadDraft, clearDraft } from './data/store.js';
import { setNumberSettings, money } from './utils/numbers.js';
import { initTheme, applyTheme } from './ui/theme.js';
import { buildLayout, refreshTopbar, openGlobalSearch } from './ui/layout.js';
import { registerRoutes, setNotFound, setTarget, start, navigate, render, getRoute, setBeforeEach } from './router.js';
import { modal, btn, notify, toast, L } from './ui/components.js';
import { h, icon, onKey } from './utils/dom.js';
import { autoBackupIfDue } from './services/io.js';
import { startAutoSync, syncState } from './services/server.js';
import { ensureSeed, hasAnyData } from './data/seed.js';
import { initAuth, canRoute, currentUser, showUserMenu } from './ui/auth.js';
import { initHardware } from './services/hardwareBus.js';
import { initMobileMenu } from './ui/mobile-menu.js';
import { showNotification } from './ui/notifications.js';
import { isLegacyEncoded, migrateSecret } from './utils/secret.js';
import { migrateLargeCollections } from './data/indexeddb.js';

/* ---------- ویوها (بارگذاری تنبل برای سرعت) ---------- */
const V = {
  dashboard: () => import('./views/dashboard.js'),
  documents: () => import('./views/documents.js'),
  docForm: () => import('./views/docForm.js'),
  inventory: () => import('./views/inventory.js'),
  movements: () => import('./views/movements.js'),
  stockOps: () => import('./views/stockOps.js'),
  stocktake: () => import('./views/stocktake.js'),
  production: () => import('./views/production.js'),
  bom: () => import('./views/bom.js'),
  finance: () => import('./views/finance.js'),
  cheques: () => import('./views/cheques.js'),
  ledger: () => import('./views/ledger.js'),
  assets: () => import('./views/assets.js'),
  mouodian: () => import('./views/mouodian.js'),
  reports: () => import('./views/reports.js'),
  settings: () => import('./views/settings.js'),
  data: () => import('./views/data.js'),
  users: () => import('./views/users.js'),
  logs: () => import('./views/logs.js'),
  guide: () => import('./views/guide.js'),
  about: () => import('./views/about.js'),
  basics: () => import('./views/basics.js'),
  hardware: () => import('./views/hardware.js'),
  installments: () => import('./views/installments.js'),
  crm: () => import('./views/crm.js'),
  letters: () => import('./views/letters.js'),
  notFound: () => import('./views/notFound.js'),
};

/**
 * ساخت هندلر مسیر
 * @param {Function} loader بارگیرنده پویای ماژول نما
 * @param {string} fn نام تابع خروجی (پیش‌فرض default)
 * @param {Object} [extraParams] پارامترهای ثابتی که با پارامترهای مسیر ادغام می‌شوند
 */
const wrap = (loader, fn = 'default', extraParams = null) => async (params, key) => {
  const mod = await loader();
  const merged = extraParams ? { ...extraParams, ...(params || {}) } : params;
  return (mod[fn] || mod.default)(merged, key);
};

const ROUTES = {
  dashboard: wrap(V.dashboard),

  sale: wrap(V.documents, 'documentsView'),
  purchase: wrap(V.documents, 'documentsView'),
  sale_return: wrap(V.documents, 'documentsView'),
  purchase_return: wrap(V.documents, 'documentsView'),
  proforma: wrap(V.documents, 'documentsView'),
  'doc-form': wrap(V.docForm),

  inventory: wrap(V.inventory, 'inventoryView'),
  movements: wrap(V.movements),
  'stock-ops': wrap(V.stockOps),
  stocktake: wrap(V.stocktake),
  warehouses: wrap(V.basics, 'warehousesView'),

  production: wrap(V.production, 'productionView'),
  bom: wrap(V.bom),

  finance: wrap(V.finance, 'financeView'),
  cheques: wrap(V.cheques),
  ledger: wrap(V.ledger),
  assets: wrap(V.assets),
  mouodian: wrap(V.mouodian),
  expenses: wrap(V.finance, 'expensesView'),
  accounts: wrap(V.basics, 'accountsView'),

  'report-pnl': wrap(V.reports, 'pnlView'),
  'report-sales': wrap(V.reports, 'salesReportView'),
  'report-purchases': wrap(V.reports, 'purchaseReportView'),
  'report-inventory': wrap(V.reports, 'inventoryReportView'),
  'report-accounts': wrap(V.reports, 'accountsReportView'),
  'report-products': wrap(V.reports, 'productsReportView'),
  'report-vat': wrap(V.reports, 'vatReportView'),
  'report-cash': wrap(V.reports, 'cashReportView'),
  'report-production': wrap(V.reports, 'productionReportView'),
  'report-compare': wrap(V.reports, 'compareView'),

  products: wrap(V.basics, 'productsView'),
  categories: wrap(V.basics, 'categoriesView'),
  parties: wrap(V.basics, 'partiesView'),
  customers: wrap(V.basics, 'customersView'),
  suppliers: wrap(V.basics, 'suppliersView'),

  settings: wrap(V.settings),
  hardware: wrap(V.hardware),
  installments: wrap(V.installments),
  loans: wrap(V.installments, 'default', { tab: 'loans' }),
  crm: wrap(V.crm),
  letters: wrap(V.letters),
  data: wrap(V.data),
  users: wrap(V.users),
  logs: wrap(V.logs),
  guide: wrap(V.guide),
  about: wrap(V.about, 'aboutView'),
};

/* ---------- اعمال تنظیمات روی ابزارها ---------- */
export function applySettingsToUI() {
  const st = settings();
  setNumberSettings({
    faDigits: st.locale.faDigits !== false,
    currency: st.locale.currency || 'تومان',
    decimals: Number(st.locale.decimals || 0),
  });
  applyTheme(st.theme);
  document.documentElement.lang = 'fa';
  document.documentElement.dir = 'rtl';
  refreshTopbar();
}

/* ---------- راه‌اندازی ---------- */
async function boot() {
  loadStore();
  initDB();

  const st = settings();
  if (!st.server.deviceId) setSettings({ server: { deviceId: 'dev-' + Math.random().toString(36).slice(2, 10) } });

  const content = buildLayout();
  setTarget(content);
  registerRoutes(ROUTES);
  setNotFound(async () => {
    const m = await V.notFound();
    return m.default(getRoute());
  });

  initTheme();
  applySettingsToUI();

  // رفع نقد A-32: راه‌اندازی منوی موبایل و اعلان‌ها
  initMobileMenu();

  // گارد دسترسی: اگر کاربر جاری اجازه مسیر را نداشته باشد، رندر انجام نمی‌شود
  setBeforeEach((route) => {
    if (canRoute(route.key)) return true;
    const u = currentUser();
    notify.error(`دسترسی به این بخش برای نقش «${u ? (u.role || '') : '—'}» مجاز نیست.`);
    if (!getRoute() || getRoute() === route.key) navigate('dashboard', {}, { replace: true });
    return false;
  });

  bindShortcuts();
  bindDataEvents();
  initAuth();
  initHoverPrefetch();

  // راه‌اندازی سخت‌افزار (بارکدخوان کیبوردی سراسری)
  initHardware();

  start();
  hideBoot();

  // اگر داده‌ای وجود ندارد و کاربر قبلاً خوش‌آمدگویی را ندیده، نمایش بده
  // (با prefs.welcomeSeen جلوی نمایش مکرر را می‌گیریم)
  if (!hasAnyData() && !getPrefs().welcomeSeen) {
    setPrefs({ welcomeSeen: true, welcomeSeenAt: new Date().toISOString() });
    setTimeout(showWelcome, 500);
  } else {
    autoBackupIfDue();
    remindBackupIfNeeded();
  }

  if (syncState().enabled && syncState().autoSync) startAutoSync();
  initCloudBackupCron();
  migrateLegacySecrets();
  initSentry();
  initIndexedDBMigration();

  // نقد ۰۱-۵-۵: listener قبلی beforeunload که location.hash را در
  // 'faktoryar_lastRoute' ذخیره می‌کرد، حذف شد. جستجو در کل کد نشان داد هیچ
  // getItem('faktoryar_lastRoute') وجود نداشت — این کد مرده بود و فقط در هر
  // بار بستن تب، یک نوشتن اضافی روی localStorage ایجاد می‌کرد.

  console.log('%cفاکتوریار', 'background:#2f6df6;color:#fff;padding:4px 10px;border-radius:6px;font-weight:700', `نسخه ${APP_VERSION} آماده است.`);
}

/* ---------- پنهان‌کردن صفحه راه‌اندازی ---------- */
function hideBoot() {
  const b = document.getElementById('boot');
  if (!b) return;
  b.classList.add('hide');
  setTimeout(() => b.remove(), 600);
}

/* ---------- خوش‌آمدگویی ---------- */
function showWelcome() {
  const m = modal({
    title: 'به فاکتوریار خوش آمدید 👋',
    size: 'md',
    content: h('div.welcome', {
      html: `
      <p>«فاکتوریار» یک سامانه حسابداری خرید، فروش، تولید و انبار است که <b>بدون سرور</b> و کاملاً روی مرورگر شما اجرا می‌شود و داده‌ها در حافظه محلی (<code>localStorage</code>) نگهداری می‌شوند.</p>
      <div class="wel-cards">
        <div class="wel-card"><span>${icon('database', 20)}</span><b>۱) داده نمونه</b><small>یک کسب‌وکار فرضی با کالا، مشتری، فاکتور و گزارش‌های کامل — برای آشنایی سریع.</small></div>
        <div class="wel-card"><span>${icon('settings', 20)}</span><b>۲) شروع از صفر</b><small>ابتدا اطلاعات شرکت، انبار و کالاها را وارد کنید و سپس فاکتور بزنید.</small></div>
        <div class="wel-card"><span>${icon('upload', 20)}</span><b>۳) وارد کردن داده</b><small>از فایل JSON/CSV/Excel موجود خود داده‌ها را وارد کنید (بخش «داده و پشتیبان»).</small></div>
      </div>
      <p class="mut small">⚠ چون داده فقط در این مرورگر ذخیره می‌شود، <b>پشتیبان‌گیری منظم</b> فراموش نشود. برای چندکاربرگی می‌توانید لایه سرور PHP را فعال کنید.</p>`,
    }),
    footer: [
      btn('شروع از صفر', { variant: 'ghost', onClick: () => { m.close(); navigate('settings'); } }),
      btn('وارد کردن داده', { variant: 'soft', icon: 'upload', onClick: () => { m.close(); navigate('data'); } }),
      btn('بارگذاری داده نمونه', { variant: 'primary', icon: 'sparkles', onClick: () => {
        ensureSeed({ force: true });
        applySettingsToUI();
        m.close();
        notify.success('داده نمونه بارگذاری شد');
        navigate('dashboard');
      } }),
    ],
  });
}

function remindBackupIfNeeded() {
  const st = settings();
  const prefs = getPrefs();
  const hours = st.backup.remindHours || 168;
  const last = prefs.lastBackupRemind ? Date.parse(prefs.lastBackupRemind) : 0;
  if (Date.now() - last > hours * 3600000) {
    setPrefs({ lastBackupRemind: new Date().toISOString() });
    setTimeout(() => {
      toast(`از آخرین پشتیبان‌گیری شما مدتی گذشته است. <button class="t-link" id="bkNow">همین حالا پشتیبان بگیر</button>`, 'warning', 9000);
      document.getElementById('bkNow')?.addEventListener('click', async () => {
        const io = await import('./services/io.js');
        io.backupFull();
        notify.success('فایل پشتیبان دانلود شد');
      });
    }, 2500);
  }
}

/* ---------- میان‌برها ---------- */
function bindShortcuts() {
  onKey('ctrl+k', () => openGlobalSearch());
  onKey('ctrl+n', () => navigate('doc-form', { type: 'sale', new: 1 }));
  onKey('ctrl+shift+n', () => navigate('doc-form', { type: 'purchase', new: 1 }));
  onKey('f2', () => openGlobalSearch());
  onKey('ctrl+d', () => navigate('dashboard'));
  onKey('ctrl+/', () => navigate('guide'));
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const quick = ['dashboard', 'sale', 'purchase', 'inventory', 'finance', 'report-pnl', 'settings', 'data', 'guide'];
  keys.forEach((k, i) => onKey('alt+' + k, () => navigate(quick[i]), { allowInInput: true }));
}

/* ---------- پیش‌بارگذاری ماژول‌ها هنگام hover ---------- */
const prefetched = new Set();
function prefetchView(viewKey) {
  const loader = V[viewKey];
  if (!loader || prefetched.has(viewKey)) return;
  prefetched.add(viewKey);
  // Trigger the dynamic import so the module is cached before navigation
  loader().catch(() => { prefetched.delete(viewKey); });
}
function initHoverPrefetch() {
  // روی hover/focus لینک‌های ناوبری، ماژول نما را پیش‌بارگذاری کن
  document.addEventListener('mouseover', (e) => {
    const link = e.target.closest && e.target.closest('a[href^="#/"]');
    if (!link) return;
    const key = link.getAttribute('href').replace(/^#\/?/, '').split('?')[0].split('/')[0];
    if (V[key]) prefetchView(key);
  }, { passive: true });
  document.addEventListener('focusin', (e) => {
    const link = e.target.closest && e.target.closest('a[href^="#/"]');
    if (!link) return;
    const key = link.getAttribute('href').replace(/^#\/?/, '').split('?')[0].split('/')[0];
    if (V[key]) prefetchView(key);
  }, { passive: true });
}

/* ---------- مهاجرت اختیاری به IndexedDB برای داده‌های بزرگ ---------- */
async function initIndexedDBMigration() {
  // اگر تنظیم useIndexedDB فعال باشد و داده‌های بزرگی داریم، مهاجرت می‌دهد.
  // این مهاجرت اختیاری است و در صورت شکست، داده‌های localStorage حفظ می‌شوند.
  try {
    const st = settings();
    if (!(st.indexeddb || {}).enabled) return;
    const result = await migrateLargeCollections();
    if (result && result.migrated) {
      log('مهاجرت به IndexedDB', 'data', '', result.migrated + ' رکورد');
    }
  } catch (e) {
    console.warn('[indexeddb] مهاجرت ناموفق:', e.message);
  }
}

/* ---------- Sentry: خطاهای سمت کلاینت ---------- */
let sentryLoaded = false;
async function initSentry() {
  // Sentry فقط در محیط عملیاتی و اگر DSN تنظیم شده باشد فعال می‌شود.
  // DSN از localStorage (fk_settings.sentryDsn) خوانده می‌شود.
  try {
    const st = settings();
    const dsn = (st.sentry || {}).dsn;
    if (!dsn || location.hostname.includes('localhost') || location.protocol === 'file:') return;
    // dynamic import — Sentry فقط هنگام نیاز بارگذاری می‌شود
    const Sentry = await import('https://browser.sentry-cdn.com/7.100.0/build/esm/index.js').catch(() => null);
    if (!Sentry || !Sentry.init) return;
    Sentry.init({
      dsn,
      release: 'faktoryar@' + APP_VERSION,
      environment: 'production',
      tracesSampleRate: 0.1,
      replaysSessionSampleRate: 0.01,
      replaysOnErrorSampleRate: 1.0,
    });
    sentryLoaded = true;
    // global error handler
    window.addEventListener('error', (e) => {
      if (sentryLoaded && e.error) Sentry.captureException(e.error);
    });
    window.addEventListener('unhandledrejection', (e) => {
      if (sentryLoaded && e.reason) Sentry.captureException(e.reason);
    });
    log('Sentry فعال شد', 'monitoring', '', dsn.slice(0, 20) + '...');
  } catch (e) {
    console.warn('[sentry] فعال‌سازی ناموفق:', e.message);
  }
}

/** گزارش خطا به Sentry (اگر فعال باشد) یا console */
export function reportError(error, context = {}) {
  if (sentryLoaded && window.Sentry) {
    try { window.Sentry.captureException(error, { extra: context }); } catch {}
  }
  console.error('[error]', error, context);
}

/** گزارش اطلاعات به Sentry */
export function reportInfo(message, data = {}) {
  if (sentryLoaded && window.Sentry) {
    try { window.Sentry.captureMessage(message, 'info', { extra: data }); } catch {}
  } else {
    console.info('[info]', message, data);
  }
}

/* ---------- مهاجرت اسرار قدیمی XOR به WebCrypto AES-GCM ---------- */
async function migrateLegacySecrets() {
  try {
    const st = settings();
    const deviceId = (st.server || {}).deviceId || 'local';
    let migrated = 0;
    // مهاجرت رمز سرور
    if (st.server && st.server.passwordEnc && isLegacyEncoded(st.server.passwordEnc)) {
      try {
        st.server.passwordEnc = await migrateSecret(st.server.passwordEnc, deviceId);
        migrated++;
      } catch (e) { console.warn('[migrate] رمز سرور مهاجرت نشد:', e.message); }
    }
    // مهاجرت کلید/رمز SMS
    if (st.sms) {
      if (st.sms.apiKeyEnc && isLegacyEncoded(st.sms.apiKeyEnc)) {
        try { st.sms.apiKeyEnc = await migrateSecret(st.sms.apiKeyEnc, deviceId); migrated++; } catch (e) { /* best-effort */ }
      }
      if (st.sms.passwordEnc && isLegacyEncoded(st.sms.passwordEnc)) {
        try { st.sms.passwordEnc = await migrateSecret(st.sms.passwordEnc, deviceId); migrated++; } catch (e) { /* best-effort */ }
      }
    }
    if (migrated > 0) {
      setSettings({ server: st.server, sms: st.sms });
      log('مهاجرت اسرار قدیمی به WebCrypto', 'security', '', migrated + ' راز');
    }
  } catch (e) {
    console.warn('[migrate] مهاجرت اسرار ناموفق:', e.message);
  }
}

/* ---------- پشتیبان خودکار ابری (cron) ---------- */
function initCloudBackupCron() {
  // بررسی هر ساعت؛ اگر پشتیبان خودکار ابری فعال باشد و بیش از ۲۴ ساعت از
  // آخرین پشتیبان بگذرد، پشتیبان جدید آپلود می‌کند.
  const CLOUD_BACKUP_INTERVAL = 24 * 60 * 60 * 1000; // ۲۴ ساعت
  const CHECK_INTERVAL = 60 * 60 * 1000; // بررسی هر ساعت

  setInterval(async () => {
    const st = settings();
    const cloud = st.cloud || {};
    if (!cloud.auto || !cloud.endpoint || !cloud.passphrase) return;

    const lastBackup = cloud.lastBackup ? new Date(cloud.lastBackup) : null;
    if (lastBackup && Date.now() - lastBackup.getTime() < CLOUD_BACKUP_INTERVAL) return;

    try {
      const { uploadCloudBackup } = await import('./services/cloud-backup.js');
      const io = await import('./services/io.js');
      const data = io.exportAll ? io.exportAll() : null;
      if (!data) return;
      const r = await uploadCloudBackup(data, cloud.passphrase, cloud.endpoint, cloud.bucket, cloud.accessKey, cloud.secretKey);
      setSettings({ cloud: { ...cloud, lastBackup: new Date().toISOString(), lastSize: r.size } });
      log('پشتیبان خودکار ابری موفق', 'backup', '', r.size + 'B');
    } catch (e) {
      console.error('[cloud-backup] خطا در پشتیبان خودکار:', e);
      log('خطا در پشتیبان خودکار ابری', 'backup', '', e.message || String(e));
    }
  }, CHECK_INTERVAL);
}

/* ---------- رویدادهای داده ---------- */
function bindDataEvents() {
  on('*', () => { /* ذخیره‌سازی خودکار توسط store انجام می‌شود */ });
  onStoreEvent((event) => {
    if (event === 'quota') refreshTopbar();
    if (event === 'restored' || event === 'reset') { applySettingsToUI(); render(); }
  });
  on('settings', () => { applySettingsToUI(); });
  document.addEventListener('server-status', () => refreshTopbar());
  document.addEventListener('theme-changed', () => refreshTopbar());
  document.addEventListener('user-changed', () => { refreshTopbar(); render(); });

  // ارسال خودکار صورتحساب به سامانه مؤدیان پس از تأیید فاکتور فروش
  on('change:documents', (e) => {
    if (!e || e.action !== 'confirm' || !e.record) return;
    const st = settings();
    if (!st.mouodian?.enabled || !st.mouodian?.autoSend) return;
    if (!['sale', 'sale_return'].includes(e.record.type)) return;
    import('./services/mouodian.js').then(MO => {
      MO.send(e.record).then(res => {
        if (res.ok) notify.success(`صورتحساب ${e.record.docNumber} به سامانه مؤدیان ارسال شد`);
        else notify.warn(`صورتحساب ${e.record.docNumber} در صف ارسال مؤدیان قرار گرفت`);
      }).catch(() => {});
    });
  });

  // منوی کاربر با کلیک روی تراشه کاربر
  document.addEventListener('click', e => {
    const chip = e.target.closest('#userChip');
    if (chip) showUserMenu(chip);
  });

  // تغییر داده در تب/پنجره دیگر (نقد C-11)
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    const t = toast('داده سامانه در پنجره/تب دیگری تغییر کرد. برای دیدن تغییرات، صفحه را تازه‌سازی کنید. <button class="t-link" id="reloadTab">تازه‌سازی</button>', 'warning', 12000);
    setTimeout(() => document.getElementById('reloadTab')?.addEventListener('click', () => location.reload()), 30);
  });

  // هشدار پرشدن حافظه
  onStoreEvent((ev, payload) => {
    if (ev === 'quota' && payload && payload.size) {
      const info = storageInfo();
      if (info.percent > 85) notify.warn(`فضای ذخیره‌سازی محلی ${L(Math.round(info.percent))}٪ پر شده است — پشتیبان‌گیری و همگام‌سازی با سرور توصیه می‌شود.`);
    }
  });
}

/* ---------- API عمومی (برای کنسول و تست) ---------- */
window.Faktoryar = {
  version: APP_VERSION,
  settings, setSettings, query, repo, countAll, storageInfo,
  navigate, render, notify, money,
  get seed() { return ensureSeed; },
  async exportAll() { const io = await import('./services/io.js'); return io.exportAll ? io.exportAll() : null; },
  async backup() { const io = await import('./services/io.js'); io.backupFull(); },
  log,
};

/**
 * راه‌اندازی خودکار فقط در محیط واقعی مرورگر انجام می‌شود
 * (در آزمون‌های headless، تابع boot به‌صورت دستی فراخوانی می‌شود).
 */
if (typeof document !== 'undefined' && document.getElementById('app')) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => boot().catch(onBootError));
  else boot().catch(onBootError);
}

function onBootError(e) {
  hideBoot();
  console.error(e);
  document.getElementById('content')?.replaceChildren(h('div.page', {}, [
    h('div.card.error-card', {}, h('div.card-body', { html: `<h3>خطای راه‌اندازی</h3><p>${e.message}</p><pre>${String(e.stack || '')}</pre>` })),
  ]));
}

export { boot };
