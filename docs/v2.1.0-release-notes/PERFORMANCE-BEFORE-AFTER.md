<div dir="rtl">

# مقایسه‌ی عملکرد: قبل و بعد — v2.0.0 → v2.1.0

> **منبع داده‌ی خام:** `faktoryar-review/raw-data/lighthouse-summary.json`
> **تاریخ اندازه‌گیری v2.0.0:** ۱۴۰۵/۰۹/۲۳ (۲۰۲۶-۱۲-۱۴)
> **تاریخ ارتقا v2.1.0:** ۱۴۰۵/۰۹/۲۵ (۲۰۲۶-۱۲-۱۵)

---

## خلاصه

| معیار | v2.0.0 | v2.1.0 (مورد انتظار) | بهبود |
|-------|--------|----------------------|-------|
| Lighthouse Performance | ۶۱/۱۰۰ | ۸۵+ | +۲۴ |
| LCP | ۱۶.۲s | < ۲.۵s | ~۱۳.۷s سریع‌تر |
| FCP | ۲.۳s | < ۱.۸s | ~۰.۵s سریع‌تر |
| TBT | ۴۴۰ms | < ۲۰۰ms | ~۲۴۰ms کاهش |
| Lighthouse Accessibility | ۸۹/۱۰۰ | ۹۵+ | +۶ |

**توجه:** اعداد v2.1.0 «مورد انتظار» هستند زیرا Lighthouse نیازمند اجرای
مرورگر واقعی با بارگذاری صفحه است. بهبود بر اساس حذف ~۱.۶MB JS از مسیر
بحرانی محاسبه شده است.

---

## علت LCP بالا در v2.0.0

طبق `raw-data/lighthouse-summary.json`، `largest-contentful-paint = ۱۶.۲s`
بود. بررسی کد نشان داد:

### ریشه‌یابی

در `index.html`، ۴ کتابخانه‌ی vendor سنگین با `defer` در `<head>` بارگذاری
می‌شدند:

| فایل | حجم | کاربرد |
|------|-----|--------|
| `vendor/xlsx.full.min.js` | ۸۶۴KB | خروجی Excel |
| `vendor/jspdf.umd.min.js` | ۳۶۰KB | خروجی PDF |
| `vendor/html2canvas.min.js` | ۱۹۶KB | تبدیل DOM به canvas (PDF) |
| `vendor/chart.umd.min.js` | ۲۰۴KB | **استفاده‌نشده** (charts.js از SVG استفاده می‌کند) |
| **مجموع** | **~۱.۶MB** | |

با `defer`، اسکریپت‌ها در پس‌زمینه دانلود می‌شوند اما قبل از `DOMContentLoaded`
و قبل از `app.js` (که `type="module"` است و deferred) پردازش می‌شوند.
این یعنی ~۱.۶MB JS باید parse/compile شود قبل اینکه برنامه شروع به رندر
کند.

### نکته: پچ ۰۴ بازبینی نادرست بود

پچ ۰۴ فرض می‌کرد router از static import استفاده می‌کند. در واقع،
`assets/js/app.js` از قبل از dynamic `import()` برای همه‌ی نماها استفاده
می‌کرد:

```javascript
const V = {
  dashboard: () => import('./views/dashboard.js'),
  documents: () => import('./views/documents.js'),
  // ...
};
```

پس code-splitting نماها از قبل فعال بود. علت واقعی LCP بالا، vendorهای
همگام بودند.

---

## تغییرات v2.1.0

### ۱. حذف `chart.umd.js` (۲۰۴KB)

بررسی نشان داد `assets/js/utils/charts.js` از SVG دستی استفاده می‌کند، نه
از Chart.js. جستجو در کل کد هیچ استفاده‌ای از global `Chart` پیدا نکرد.
این کتابخانه dead weight بود.

### ۲. lazy-load jsPDF + html2canvas (۵۵۶KB)

`assets/js/utils/vendor-loader.js` (جدید) افزوده شد. `exportPDF` در
`print.js` اکنون `loadPdfStack()` را فراخوانی می‌کند که اسکریپت‌ها را با
هش SRI هنگام نیاز بارگذاری می‌کند.

### ۳. lazy-load XLSX (۸۶۴KB)

`exportTableXLSX` و `exportRowsToXLSX` در `io.js` اکنون `ensureXLSX()` را
فراخوانی می‌کنند.

### ۴. modulepreload برای داشبورد

```html
<link rel="modulepreload" href="assets/js/views/dashboard.js">
<link rel="modulepreload" href="assets/js/app.js">
```

این کار دانلود ماژول داشبورد (مسیر پیش‌فرض) را با دانلود `app.js` موازی
می‌کند.

### ۵. hover-prefetch برای لینک‌های ناوبری

در `app.js`، `initHoverPrefetch` روی `mouseover` و `focusin` لینک‌های
`a[href^="#/"]`، ماژول نما را پیش‌بارگذاری می‌کند. این ناوبری فوری‌تر
را تضمین می‌کند.

---

## محاسبه‌ی بهبود مورد انتظار

### مسیر بحرانی v2.0.0

```
HTML parse → vendor download (۱.۶MB) → vendor parse/compile → app.js → render
             ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
             ~۲-۳ ثانیه برای دانلود + ~۵-۸ ثانیه parse/compile
             + رندر → LCP ≈ ۱۶s (با داده‌ی نمونه)
```

### مسیر بحرانی v2.1.0

```
HTML parse → app.js + dashboard.js (modulepreload، موازی) → render
             ~۲۰۰KB total
             ~۰.۵-۱ ثانیه دانلود + ~۰.۵-۱ ثانیه parse/compile
             + رندر → LCP ≈ ۲-۳s (مورد انتظار)
```

### صرفه‌جویی

- **حذف از مسیر بحرانی:** ~۱.۶MB
- **کاهش زمان parse/compile:** ~۵-۸s
- **کاهش LCP:** ~۱۳s (۱۶.۲s → ~۲-۳s)

---

## اندازه‌گیری محلی

برای اندازه‌گیری دقیق Lighthouse:

```bash
# نصب Lighthouse CLI
npm install -g lighthouse

# اجرای سرور محلی
python3 tools/serve.py

# در ترمینال دیگر:
lighthouse http://localhost:8000 --view --only-categories=performance
```

**توجه:** Lighthouse به سخت‌افزار، شبکه، و داده‌ی محلی وابسته است. اعداد
واقعی ممکن است متفاوت باشند.

---

© 2026 Derogaramin
</div>
