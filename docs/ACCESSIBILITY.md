<div dir="rtl">

# دسترس‌پذیری WCAG 2.1 AA — فاکتوریار v1.6.0

## قابلیت‌های پیاده‌سازی‌شده

### v1.5.1 — برچسب و نقش
- جفت `label for/id` برای همه‌ی فیلدها.
- `role="button"` و `tabindex="0"` روی المان‌های قابل کلیک غیر-button.
- فعال‌سازی کیبورد: Enter و Space روی cardها.

### v1.5.2 — اعلان و کنتراست
- `aria-live="polite"` روی toast (WCAG 4.1.3).
- Focus trap در modal (WCAG 2.4.3).
- کنتراست متن به 4.5:1 (WCAG 1.4.3).
- پشتیبانی از `prefers-contrast: high`.

### v1.6.0 — آزمون خودکار
- axe-core در CI برای بررسی خودکار نقض‌ها.
- آزمون غیربحرانی (continue-on-error) در فاز اول.

</div>
