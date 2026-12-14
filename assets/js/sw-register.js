/**
 * فاکتوریار — ثبت Service Worker
 * رفع V-20: انتقال از inline script به فایل external برای حذف 'unsafe-inline' از CSP.
 * فقط روی http(s) کار می‌کند — در file:// ثبت نمی‌شود.
 */
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js', { scope: './' })
      .then(function (reg) {
        reg.addEventListener('updatefound', function () {
          var w = reg.installing;
          if (!w) return;
          w.addEventListener('statechange', function () {
            if (w.state === 'installed' && navigator.serviceWorker.controller) {
              var el = document.createElement('div');
              el.className = 'sw-update';
              el.innerHTML = '<span>نسخه جدید فاکتوریار آماده است.</span>' +
                '<button type="button" onclick="location.reload()">بارگذاری مجدد</button>';
              document.body.appendChild(el);
            }
          });
        });
      })
      .catch(function (e) { console.warn('ثبت Service Worker ناموفق بود:', e); });
  });
}
