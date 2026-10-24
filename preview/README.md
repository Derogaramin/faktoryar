# پیش‌نمایش ایستا

این پوشه شامل **پیش‌نمایش ایستای HTML** برخی نماها و قالب چاپ فاکتور است
که با داده نمونه تولید شده‌اند (برای مرور سریع ظاهر سامانه بدون اجرای برنامه).

> ⚠ این فایل‌ها فقط «نمای ایستا» هستند و دکمه‌ها/فرم‌های آن‌ها کار نمی‌کنند.
> برای کار با سامانه، `index.html` را در ریشه پروژه باز کنید.

| فایل | محتوا |
|------|-------|
| `view-dashboard.html` | داشبورد مدیریتی (KPI، نمودارها، هشدارها) |
| `view-sale.html` | فهرست فاکتورهای فروش |
| `view-doc-form.html` | فرم صدور فاکتور فروش |
| `view-inventory.html` | موجودی انبار |
| `view-pnl.html` | گزارش سود و زیان |
| `view-report-sales.html` | گزارش فروش |
| `view-production.html` | برگه‌های تولید |
| `view-finance.html` | دریافت و پرداخت |
| `view-settings.html` | تنظیمات |
| `view-report-compare.html` | **گزارش مقایسه‌ای دو دوره** (جدید) |
| `view-dashboard-sales.html` | **داشبورد نقش فروشنده** (جدید) |
| `view-dashboard-warehouse.html` | **داشبورد نقش انباردار** (جدید) |
| `view-dashboard-viewer.html` | **داشبورد نقش مشاهده‌گر** (جدید) |
| `view-cheques.html` | چک‌ها و سررسیدها |
| `view-ledger.html` | دفتر کل و ترازنامه |
| `view-assets.html` | دارایی ثابت و استهلاک |
| `view-mouodian.html` | سامانه مؤدیان |
| `invoice-print.html` | قالب چاپ فاکتور (کاغذ سفید) |

## تولید مجدد
```bash
node tests/smoke.mjs --preview
```
