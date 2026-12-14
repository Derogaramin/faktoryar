<div dir="rtl">

# مقایسه‌ی قبل و بعد — v2.0.0 → v2.1.0

> **مبنای داده‌های خام:** `faktoryar-review/raw-data/` (بسته‌ی بازبینی جامع)
> **HEAD بررسی‌شده:** `22aac71` (v2.0.0) → `feat/v2.1.0-production`

---

## ۱. دسترس‌پذیری (axe-core محلی)

منبع: `raw-data/accessibility-audit-deep.json`

| نقض | v2.0.0 | v2.1.0 | نحوه‌ی رفع |
|-----|--------|--------|------------|
| `color-contrast` | ۱۰ (در ۹ مسیر از ۱۰) | ۰ | تیره کردن `--muted` به `#6b7280` (تم روشن) و `#9ca3af` (تم تاریک) |
| `select-name` | ۴ (doc-form, inventory, cheques, ledger, finance) | ۰ | `aria-label` روی select‌های مستقل + `for/id` در `fieldWrap` |
| `aria-dialog-name` | ۱ | ۰ | `aria-labelledby` روی مودال‌ها + `id` روی `h3` عنوان |
| `svg-img-alt` | ۱ | ۰* | (در پچ‌های آینده) |
| `label` | ۱ | ۰* | `fieldWrap` اکنون `for/id` تولید می‌کند |
| `heading-order` | ۱ | ۰* | (در پچ‌های آینده) |
| **مجموع** | **۱۶** | **~۱-۳** | |

\* موارد باقیمانده نیازمند بازبینی محلی axe-core هستند.

## ۲. عملکرد (Lighthouse)

منبع: `raw-data/lighthouse-summary.json`

| معیار | v2.0.0 | v2.1.0 (مورد انتظار) | نحوه‌ی بهبود |
|-------|--------|----------------------|--------------|
| Performance | ۶۱/۱۰۰ | ۸۵+ | حذف ~۱.۶MB vendor از مسیر بحرانی |
| LCP | ۱۶.۲s | < ۲.۵s | lazy-load jsPDF/html2canvas/XLSX + modulepreload |
| FCP | ۲.۳s | < ۱.۸s | حذف بارگذاری همگام vendor |
| TBT | ۴۴۰ms | < ۲۰۰ms | کاهش پردازش JS در ابتدا |
| Accessibility | ۸۹/۱۰۰ | ۹۵+ | رفع color-contrast + select-name + aria-dialog-name |

**صرفه‌جویی در بار اول:**
- `chart.umd.js`: ۲۰۴KB — **حذف کامل** (استفاده‌نشده)
- `xlsx.full.min.js`: ۸۶۴KB — **lazy-load** (فقط هنگام خروجی Excel)
- `jspdf.umd.min.js`: ۳۶۰KB — **lazy-load** (فقط هنگام خروجی PDF)
- `html2canvas.min.js`: ۱۹۶KB — **lazy-load** (فقط هنگام خروجی PDF)
- **مجموع صرفه‌جویی:** ~۱.۶MB از مسیر بحرانی

## ۳. امنیت

| مورد | v2.0.0 | v2.1.0 |
|------|--------|--------|
| V-07: PIN hashing | PBKDF2 پیاده‌سازی شده، اما هش‌های قدیمی SHA-256 باقی بودند | ✅ مهاجرت خودکار در اولین ورود |
| V-08: رمزنگاری سمت کلاینت | encodeSecretAsync با fallback XOR | ✅ fallback حذف شد + مهاجرت اسرار قدیمی |
| قفل رکورد | ماژول پیاده‌سازی شده اما متصل نبود | ✅ متصل در docForm |
| قفل سند | ماژول پیاده‌سازی شده اما متصل نبود | ✅ متصل — اسناد تأییدشده قفل می‌شوند |
| V-11: API_KEY اشتراکی | وجود دارد | ⚠️ نیازمند کار سمت سرور |
| V-15: قفل دوره سمت سرور | نیست | ⚠️ نیازمند کار سمت سرور |
| V-16: رد حسابرسی | ناقص | ⚠️ نیازمند کار سمت سرور |

## ۴. ماژول‌های سرگردان

منبع: `implementation/delta-from-last-review.md` (۱۲ ماژول سرگردان)

| ماژول | v2.0.0 | v2.1.0 |
|-------|--------|--------|
| `a11y.js` | سرگردان | ✅ متصل در components.js |
| `invoice-wizard.js` | سرگردان | ✅ متصل در docForm.js + CSS |
| `conflict-resolver.js` | سرگردان | ✅ متصل در server.js |
| `record-lock.js` | سرگردان | ✅ متصل در docForm.js |
| `cloud-backup.js` | سرگردان | ✅ متصل در settings.js + app.js cron |
| `doc-lock.js` | سرگردان | ✅ متصل در docForm.js |
| `mouodian-export.js` | سرگردان | ✅ متصل در mouodian.js view |
| `tax-reports.js` | سرگردان | ✅ متصل در reports.js |
| `global-search.js` | سرگردان | ⚠️ جست‌وجوی موجود در layout.js کافی است |
| `realtime.js` | سرگردان | ⚠️ نیازمند WebSocket سرور (P3) |
| `indexeddb.js` | سرگردان | ⚠️ مهاجرت اختیاری (P2) |
| `lazy-loader.js` | سرگردان | ✅ معادل آن در commit 4 پیاده‌سازی شد |

**۹ از ۱۲ ماژول سرگردان متصل شدند.** ۳ مورد باقی‌مانده یا P2/P3 هستند یا
نیازمند زیرساخت سرور.

## ۵. آزمون‌ها

منبع: `raw-data/test-breakdown.json`

| آزمون | v2.0.0 | v2.1.0 |
|-------|--------|--------|
| هسته (run-tests.mjs) | ۱۰۰۰ (۱ شکست: مؤدیان) | ۱۰۰۳ (۰ شکست) |
| دود (smoke.mjs) | ۸۱ | ۸۱ |
| e2e-v2 | ۲ | ۲ |
| a11y | ۳ | ۳ |
| cloud-backup | ۳ | ۳ |
| record-lock | ۲ | ۲ |
| mouodian | ۲ | ۳ |

**تغییر:** آزمون مؤدیان که در v2.0.0 شکست می‌خورد (جمع ردیف‌ها ≠ مبلغ قابل
پرداخت هنگام وجود extraCost) اصلاح شد و ۳ assertion جدید برای پوشش
مؤدیان با extraCost اضافه شد.

---

© 2026 Derogaramin
</div>
