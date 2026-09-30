<div dir="rtl">

# 📚 فهرست مستندات پروژه (DOCS_INDEX)

این سند نقشه دسترسی به همه مستندات پروژه **فاکتوریار** است.

---

## 📖 مستندات اصلی

| سند | محتوا | مخاطب |
|-----|-------|-------|
| [README.md](README.md) | معرفی پروژه، شروع سریع، امکانات | همه |
| [CHANGELOG.md](CHANGELOG.md) | سند تغییرات هر نسخه | کاربران، توسعه‌دهندگان |
| [ROADMAP.md](ROADMAP.md) | نقشه‌ی راه نسخه‌های آینده (v1.4.2 → v2.0.0) | همه |
| [CONTRIBUTING.md](CONTRIBUTING.md) | راهنمای مشارکت در پروژه | توسعه‌دهندگان |
| [RELEASE_PROCESS.md](RELEASE_PROCESS.md) | فرایند نسخه‌گذاری و انتشار | نگهدارندگان |
| [VERSION_DIFFERENCES.md](VERSION_DIFFERENCES.md) | تحلیل تفاوت‌های میان نسخه‌ها | تحلیل‌گران، توسعه‌دهندگان |
| [TESTING.md](TESTING.md) | راهنمای آزمون‌ها | توسعه‌دهندگان |
| [ARCHITECTURE_OVERVIEW.md](ARCHITECTURE_OVERVIEW.md) | مرور معماری | معماران، توسعه‌دهندگان |
| [LICENSE](LICENSE) | مجوز MIT | همه |

---

## 📂 مستندات فنی (در `docs/`)

| سند | محتوا |
|-----|-------|
| [`docs/ANALYSIS.md`](docs/ANALYSIS.md) | تحلیل جامع: نیازمندی‌ها، نقش‌ها، مدل داده، قواعد محاسباتی، ریسک‌ها، نقشه راه |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | معماری فنی، الگوهای طراحی، ساختار ماژول‌ها، جریان داده |
| [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) | راهنمای کاربری گام‌به‌گام همه بخش‌ها + پرسش‌های متداول |
| [`docs/API.md`](docs/API.md) | مرجع کامل REST API سمت سرور |
| [`docs/INSTALL_SERVER.md`](docs/INSTALL_SERVER.md) | راهنمای نصب لایه سرور (هاست اشتراکی، VPS، Nginx، Docker) |
| [`docs/CRITIQUE.md`](docs/CRITIQUE.md) | سند نقد و بررسی: ۳۱ یافته با شدت، وضعیت رفع، محدودیت‌های ذاتی |

---

## 🚀 شروع سریع

### اجرای محلی
```bash
git clone https://github.com/Derogaramin/faktoryar.git
cd faktoryar
python3 -m http.server 8080
# مرورگر: http://localhost:8080
```

### اجرای آزمون‌ها
```bash
bash tests/run-all.sh
```

### اتصال به سرور (اختیاری)
برای چندکاربرگی، چنددستگاهی، پشتیبان ابری و امنیت واقعی، لایه سرور PHP را
راه‌اندازی کنید. جزئیات: [`docs/INSTALL_SERVER.md`](docs/INSTALL_SERVER.md).

---

## 🗺 نقشه یادگیری

### اگر کاربر هستید
1. [`README.md`](README.md) — شروع سریع و امکانات.
2. [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) — راهنمای گام‌به‌گام.
3. [`CHANGELOG.md`](CHANGELOG.md) — آخرین تغییرات.

### اگر توسعه‌دهنده هستید
1. [`README.md`](README.md) — معرفی.
2. [`ARCHITECTURE_OVERVIEW.md`](ARCHITECTURE_OVERVIEW.md) — مرور معماری.
3. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — جزئیات فنی.
4. [`CONTRIBUTING.md`](CONTRIBUTING.md) — راهنمای مشارکت.
5. [`TESTING.md`](TESTING.md) — راهنمای آزمون.
6. [`VERSION_DIFFERENCES.md`](VERSION_DIFFERENCES.md) — تحلیل تکامل پروژه.

### اگر نگهدارنده هستید
1. [`RELEASE_PROCESS.md`](RELEASE_PROCESS.md) — فرایند انتشار.
2. [`CONTRIBUTING.md`](CONTRIBUTING.md) — قواعد مشارکت.
3. [`CHANGELOG.md`](CHANGELOG.md) — نگهداری سند تغییرات.
4. [`docs/CRITIQUE.md`](docs/CRITIQUE.md) — یافته‌های نقد و رفع.

### اگر تحلیل‌گر هستید
1. [`docs/ANALYSIS.md`](docs/ANALYSIS.md) — تحلیل نیازمندی‌ها و مدل داده.
2. [`VERSION_DIFFERENCES.md`](VERSION_DIFFERENCES.md) — تحلیل تکامل.
3. [`docs/CRITIQUE.md`](docs/CRITIQUE.md) — ممیزی کد.
4. [`docs/API.md`](docs/API.md) — مرجع API.

---

## 📊 آمار پروژه

| شاخص | مقدار |
|------|-------|
| نسخه فعلی | v1.4.0 |
| تعداد نسخه‌های منتشرشده | ۱۵ |
| تعداد کامیت‌های اتمیک | ۱۵ + ۱ (مستندات) |
| پرونده‌های کد | ۱۴۲ |
| خطوط کد | ~۴۳٬۰۰۰ |
| آزمون‌های هسته | ۳۸۰ |
| آزمون‌های دود رابط | ۵۳ |
| ماژول‌های دامنه | ۱۴ |
| نماها | ۲۵+ |
| مستندات (خط) | ۲٬۵۹۷ + مستندات جدید |

---

## 🔗 پیوندها

- مخزن: https://github.com/Derogaramin/faktoryar
- Issues: https://github.com/Derogaramin/faktoryar/issues
- Releases: https://github.com/Derogaramin/faktoryar/releases
- CHANGELOG: [CHANGELOG.md](CHANGELOG.md)

</div>
