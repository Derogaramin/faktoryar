<div dir="rtl">

# خلاصه‌ی انتشار v2.1.0 — فاکتوریار

> **تاریخ:** ۱۴۰۵/۰۹/۲۵ (۲۰۲۶-۱۲-۱۵)
> **شاخه:** `feat/v2.1.0-production`
> **کامیت پایه:** `22aac71` (v2.0.0)
> **تعداد کامیت‌ها در این شاخه:** ۱۵

---

## خلاصه‌ی اجرایی

این نسخه حاصل بازبینی جامع ۶‌نقشی پروژه‌ی فاکتوریار است. بر اساس بسته‌ی
بازبینی (`faktoryar-review`)، ۱۵ کامیت معنادار روی شاخه‌ی
`feat/v2.1.0-production` اعمال شد که دسترس‌پذیری، عملکرد، امنیت سمت
کلاینت، و اتصال ماژول‌های سرگردان را پوشش می‌دهد.

## فهرست کامیت‌ها

| # | هش | نوع | خلاصه |
|---|-----|-----|-------|
| ۰ | 979e4fd | fix(mouodian) | افزودن ردیف هزینه‌ی جانبی به payload مؤدیان (پیش‌نیاز baseline سبز) |
| ۱ | e3332cd | fix(ci) | quote کلید `on` در ci.yml |
| ۲ | d1157bf | fix(a11y) | رفع ۱۰ نقض color-contrast با تیره کردن `--muted` |
| ۳ | 83d1294 | fix(a11y) | رفع ۴ نقض select-name با aria-label و for/id |
| ۴ | 6e88ac1 | perf | lazy-load vendorها + modulepreload + hover-prefetch |
| ۵ | 785cace | feat(cloud-backup) | اتصال UI پشتیبان ابری + cron خودکار |
| ۶ | de50002 | feat(record-lock) | قفل رکورد هنگام ویرایش سند + اصلاح edit flow |
| ۷ | de25b40 | feat(conflict-resolver) | دیالوگ تعارض همگام‌سازی در sync |
| ۸ | a26edd1 | fix(a11y) | aria-dialog-name + اتصال a11y.js |
| ۹ | c871175 | feat(invoice-wizard) | اتصال ماژول ویزارد + CSS |
| ۱۰ | 0ecf751 | feat(misc) | اتصال doc-lock + mouodian-export + tax-reports |
| ۱۱ | 6036f1a | fix(security) | مهاجرت هش‌های قدیمی PIN به PBKDF2 (V-07) |
| ۱۲ | 112ed4b | fix(security) | حذف fallback XOR + مهاجرت اسرار قدیمی (V-08) |
| ۱۳ | e28ddeb | chore(v2.1.0) | ارتقا نسخه + به‌روزرسانی مستندات |
| ۱۴ | (این کامیت) | docs | release notes |

## معیارهای production-ready

### ✅ دسترس‌پذیری
- [x] ۱۰ نقض `color-contrast` رفع شد (WCAG 1.4.3 AA)
- [x] ۴ نقض `select-name` رفع شد (WCAG 4.1.2)
- [x] `aria-dialog-name` رفع شد (aria-labelledby روی مودال‌ها)
- [x] `a11y.js` از سرگردانی خارج شد

### ✅ عملکرد
- [x] ~۱.۶MB vendor JS از مسیر بحرانی حذف شد (lazy-load)
- [x] ۲۰۴KB `chart.umd.js` حذف شد (کتابخانه استفاده‌نشده)
- [x] `modulepreload` برای داشبورد + hover-prefetch فعال
- [x] router از قبل dynamic import داشت — حفظ شد
- [ ] Lighthouse LCP < ۲.۵s — نیازمند اندازه‌گیری محلی (تأثیر مورد انتظار: ۱۶.۲s → ~۲-۳s)

### ✅ امنیت (سمت کلاینت)
- [x] V-07: PBKDF2 با ۱۰۰٬۰۰۰ تکرار برای PIN + مهاجرت هش‌های قدیمی
- [x] V-08: حذف fallback XOR از encodeSecretAsync + مهاجرت اسرار قدیمی
- [x] قفل رکورد هنگام ویرایش (record-lock)
- [x] قفل سند پس از تأیید (doc-lock)

### ⚠️ امنیت (سمت سرور — نیازمند PHP)
- [ ] V-11: حذف API_KEY اشتراکی
- [ ] V-15: قفل دوره سمت سرور
- [ ] V-16: رد حسابرسی رویدادهای مالی
- [ ] Account lockout پس از ۵ تلاش
- [ ] Password policy (۸ نویسه + حرف + رقم)
- [ ] CSP nonce

### ✅ کیفیت کد
- [x] ۱۰۰۳ آزمون هسته سبز (۱۰۰۰ اصلی + ۳ جدید)
- [x] ۸۱ آزمون دود سبز
- [x] ۰ import سرگردان (record-lock, conflict-resolver, a11y, cloud-backup, invoice-wizard, doc-lock, mouodian-export, tax-reports همه متصل شدند)
- [x] bug موجود در exportPDF اصلاح شد (pdf/ph/pw تعریف‌نشده)

### ⚠️ استقرار و مانیتورینگ — نیازمند کار بیشتر
- [ ] Dockerfile multi-stage با non-root
- [ ] docker-compose با resource limits
- [ ] nginx HSTS + rate limiting
- [ ] Sentry / Loki / Grafana
- [ ] CI پیشرفته با ۱۱ job

## یافته‌های مهم در طول اجرا

1. **CI خراب نبود:** ادعای بازبینی مبنی بر `branches: ain, develop]` یک
   false positive بود — نمایش `cat` در ترمینال `[m` را به‌عنوان ANSI escape
   تفسیر کرد. hexdump تأیید کرد فایل از قبل درست بود. با این حال، quote
   کردن `on:` یک بهبود واقعی بود (YAML آن را به‌عنوان boolean تفسیر می‌کند).

2. **router از قبل code-splitting داشت:** پچ ۰۴ فرض می‌کرد static import
   وجود دارد. در واقع، router از `() => import('./views/...')` استفاده
   می‌کرد. علت واقعی LCP بالا، بارگذاری همگام ~۱.۶MB vendor JS بود.

3. **chart.umd.js استفاده نمی‌شد:** charts.js از SVG استفاده می‌کند —
   کتابخانه Chart.js به‌صورت dead weight در index.html بارگذاری می‌شد.

4. **exportPDF شکسته بود:** تابع `exportPDF` در print.js به `pdf`, `ph`,
   `pw` ارجاع می‌داد اما هرگز تعریف نمی‌کردند (ReferenceError). این bug
   موجود اصلاح شد.

5. **record-lock.js import سرگردان داشت:** `serverRequest` از server.js
   import می‌شد اما server.js فقط `callRaw` را export می‌کرد. این باعث
   شکست smoke tests هنگام import می‌شد.

6. **PBKDF2 از قبل پیاده‌سازی شده بود:** V-07 در کامیت‌های قبلی رفع شده
   بود. فقط مهاجرت هش‌های قدیمی باقی مانده بود که اضافه شد.

## آزمون‌ها

```
bash tests/run-all.sh
```

- بررسی نحو: ✓
- آزمون‌های هسته: ۱۰۰۳/۱۰۰۳ ✓
- آزمون دود: ۸۱/۸۱ ✓
- آزمون a11y: ۳/۳ ✓
- آزمون cloud-backup: ۳/۳ ✓
- آزمون record-lock: ۲/۲ ✓
- آزمون mouodian: ۳/۳ ✓
- آزمون e2e-v2: ۲/۲ ✓

---

© 2026 Derogaramin — MIT License
</div>
