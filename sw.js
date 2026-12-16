/**
 * فاکتوریار — Service Worker
 * هدف: اجرای کاملاً آفلاین برنامه (پس از اولین بارگذاری) و بارگذاری سریع‌تر.
 *
 * سیاست‌ها:
 *  - ناوبری (HTML)        : شبکه‌ابتدا، بازگشت به کش
 *  - دارایی‌های ایستا      : کش‌ابتدا با به‌روزرسانی در پس‌زمینه (stale-while-revalidate)
 *  - درخواست‌های API سرور : همیشه شبکه (بدون کش) تا داده همگام‌سازی کهنه نشود
 */

const VERSION = 'faktoryar-v2.1.0';
const CACHE_APP = VERSION + '-app';
const CACHE_STATIC = VERSION + '-static';

/* دارایی‌های حیاتی که در زمان نصب کش می‌شوند */
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/css/style.css',
  './assets/css/print.css',
  './vendor/vazirmatn.css',
  './vendor/Vazirmatn-Regular.woff2',
  './vendor/Vazirmatn-Medium.woff2',
  './vendor/Vazirmatn-Bold.woff2',
  './vendor/Vazirmatn-Black.woff2',
  './assets/icons/icon.svg',
  './assets/js/app.js',
  './assets/js/sw-register.js',
  './assets/js/router.js',
  './assets/js/data/store.js',
  './assets/js/data/db.js',
  './assets/js/data/defaults.js',
  './assets/js/data/seed.js',
  './assets/js/utils/jalaali.js',
  './assets/js/utils/numbers.js',
  './assets/js/utils/helpers.js',
  './assets/js/utils/dom.js',
  './assets/js/utils/csv.js',
  './assets/js/utils/xml.js',
  './assets/js/utils/files.js',
  './assets/js/utils/charts.js',
  './assets/js/utils/barcode.js',
  './assets/js/utils/sha256.js',
  './assets/js/utils/secret.js',
  './assets/js/utils/a11y.js',
  './assets/js/utils/vendor-loader.js',
  './assets/js/domain/costing.js',
  './assets/js/domain/inventory.js',
  './assets/js/domain/documents.js',
  './assets/js/domain/finance.js',
  './assets/js/domain/production.js',
  './assets/js/reports/index.js',
  './assets/js/services/io.js',
  './assets/js/services/print.js',
  './assets/js/services/server.js',
  './assets/js/ui/components.js',
  './assets/js/ui/crud.js',
  './assets/js/ui/layout.js',
  './assets/js/ui/theme.js',
  './assets/js/ui/auth.js',
  './assets/js/views/dashboard.js',
  './assets/js/views/documents.js',
  './assets/js/views/docForm.js',
  './assets/js/views/basics.js',
  './assets/js/views/inventory.js',
  './assets/js/views/movements.js',
  './assets/js/views/stockOps.js',
  './assets/js/views/stocktake.js',
  './assets/js/views/production.js',
  './assets/js/views/bom.js',
  './assets/js/views/finance.js',
  './assets/js/views/reports.js',
  './assets/js/views/settings.js',
  './assets/js/views/data.js',
  './assets/js/views/users.js',
  './assets/js/views/logs.js',
  './assets/js/views/guide.js',
  './assets/js/views/about.js',
  './assets/js/views/notFound.js',
];

/* کتابخانه‌های سنگین و اختیاری — در پس‌زمینه کش می‌شوند.
   v2.1.0: chart.umd.min.js حذف شد (استفاده‌نشده). بقیه هنگام نیاز از vendor-loader.js بارگذاری می‌شوند. */
const LAZY_CACHE = [
  './vendor/jspdf.umd.min.js',
  './vendor/html2canvas.min.js',
  './vendor/xlsx.full.min.js',
];

/* ---------- نصب ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_APP);
    // افزودن تدریجی تا یک فایل ناموجود کل نصب را شکست ندهد
    await Promise.all(PRECACHE.map(async (url) => {
      try { await cache.add(new Request(url, { cache: 'reload' })); } catch { /* نادیده */ }
    }));
    const lazy = await caches.open(CACHE_STATIC);
    await Promise.all(LAZY_CACHE.map(async (url) => {
      try { await lazy.add(new Request(url, { cache: 'reload' })); } catch { /* نادیده */ }
    }));
    await self.skipWaiting();
  })());
});

/* ---------- فعال‌سازی و پاک‌سازی کش‌های قدیمی ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.startsWith('faktoryar-') && k !== CACHE_APP && k !== CACHE_STATIC)
      .map((k) => caches.delete(k)));
    await self.clients.claim();
    // اطلاع به صفحه برای نمایش پیام «نسخه جدید آماده است»
    const clients = await self.clients.matchAll({ type: 'window' });
    clients.forEach((c) => c.postMessage({ type: 'sw-activated', version: VERSION }));
  })());
});

/* ---------- واکشی ---------- */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // درخواست‌های سرور (API) همیشه از شبکه
  if (url.pathname.includes('/server/') || url.pathname.endsWith('api.php')) return;

  // ناوبری: شبکه‌ابتدا با بازگشت به کش (آفلاین کار می‌کند)
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE_APP);
        cache.put('./index.html', fresh.clone()).catch(() => {});
        return fresh;
      } catch {
        const cached = await caches.match('./index.html');
        return cached || Response.error();
      }
    })());
    return;
  }

  // فقط منابع هم‌ریشه
  if (url.origin !== self.location.origin) return;

  // دارایی‌های ایستا: کش‌ابتدا + به‌روزرسانی در پس‌زمینه
  event.respondWith((async () => {
    const cacheName = url.pathname.startsWith('/vendor/') || url.pathname.includes('/vendor/') ? CACHE_STATIC : CACHE_APP;
    const cache = await caches.open(cacheName);
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req)
      .then((res) => {
        if (res && (res.status === 200 || res.type === 'basic')) cache.put(req, res.clone()).catch(() => {});
        return res;
      })
      .catch(() => null);
    if (cached) { network.then((r) => r && r.status === 200 && cache.put(req, r.clone()).catch(() => {})); return cached; }
    const fresh = await network;
    return fresh || cached || Response.error();
  })());
});

/* ---------- پیام‌ها (به‌روزرسانی / پاک‌سازی کش) ---------- */
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'skip-waiting') self.skipWaiting();
  if (data.type === 'clear-cache') {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('faktoryar-')).map((k) => caches.delete(k)));
      const c = event.source;
      if (c && c.postMessage) c.postMessage({ type: 'cache-cleared' });
    })());
  }
  if (data.type === 'cache-now' && Array.isArray(data.urls)) {
    event.waitUntil((async () => {
      const cache = await caches.open(CACHE_STATIC);
      await Promise.all(data.urls.map(async (u) => { try { await cache.add(u); } catch {} }));
    })());
  }
});
