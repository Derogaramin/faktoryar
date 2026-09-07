<div dir="rtl">

# 📦 بسته‌ی جامع بررسی پروژه‌ی فاکتوریار v1.4.0

> **تاریخ تولید:** ۲۰۲۶-۱۲-۱۳ (Asia/Tehran)
> **مخزن:** https://github.com/Derogaramin/faktoryar
> **روش:** کلون مخزن + نصب ۱۶ مهارت از ClawHub + تحلیل موازی ۶ نقش + شبیه‌سازی ۱۰۰۰ کاربر

---

## 📋 فهرست مطالب

### 📄 گزارش‌های تحلیلی (Markdown)

| شماره | فایل | نقش | خلاصه |
|-------|------|-----|-------|
| ۰۰ | [جمع‌بندی نهایی](00_جمع‌بندی_نهایی.md) | همه | نتیجه‌ی جامع + نقشه راه |
| ۰۱ | [توسعه — برنامه‌نویس](01_توسعه_برنامه‌نویس.md) | توسعه‌دهنده | مرور کد، معماری، بوی کد |
| ۰۲ | [امنیت — هکر](02_امنیت_هکر.md) | Pentester | ۲۰ آسیب‌پذیری OWASP |
| ۰۳ | [استقرار — کارشناس](03_استقرار_کارشناس.md) | DevOps | Docker، nginx، CI/CD |
| ۰۴ | [منتقد — طراحی](04_منتقد_طراحی.md) | منتقد UX | نقد بصری و تجربه |
| ۰۵ | [حسابدار — کارشناس](05_حسابدار_کارشناس.md) | حسابدار | صحت محاسبات، انطباق ایران |
| ۰۶ | [دسترس‌پذیری — کاربر نهایی](06_دسترس‌پذیری_کاربر_نهایی.md) | متخصص a11y | ممیزی WCAG 2.1 AA |
| ۰۷ | [شبیه‌سازی ۱۰۰۰ کاربر](07_شبیه‌سازی_۱۰۰۰_کاربر.md) | ۱۰۰۰ پرسونا | آمار، NPS، مضامین |
| ۰۸ | [تست بصری](08_تست_بصری_ابزارهای_دیداری.md) | QA بصری | Playwright + اسکرین‌شات |

### 🐳 فایل‌های استقرار (Docker)

| فایل | توضیح |
|------|-------|
| [Dockerfile](deploy/Dockerfile) | تصویر Apache + PHP 8.2 |
| [docker-compose.yml](deploy/docker-compose.yml) | web + db (MySQL 8) + phpmyadmin |
| [nginx.conf](deploy/nginx.conf) | جایگزین Nginx + PHP-FPM |
| [apache.htaccess](deploy/apache.htaccess) | هدرهای امنیتی، gzip، cache |
| [deploy.sh](deploy/deploy.sh) | اسکریپت استقرار (۱�۲ زیردستور) |
| [docker-entrypoint.sh](deploy/docker-entrypoint.sh) | تزریق env، انتظار DB |
| [apache-vhost.conf](deploy/apache-vhost.conf) | پیکربندی VirtualHost |
| [.env.example](deploy/.env.example) | متغیرهای محیطی نمونه |
| [.dockerignore](deploy/.dockerignore) | فیلتر build context |
| [README.md](deploy/README.md) | راهنمای فارسی استقرار |

### 📸 اسکرین‌شات‌های بصری

| فایل | توضیح |
|------|-------|
| [critic-dashboard.jpg](screenshots/critic-dashboard.jpg) | داشبورد مدیریتی (تم روشن) |
| [critic-docform.jpg](screenshots/critic-docform.jpg) | فرم صدور فاکتور |
| [critic-settings.jpg](screenshots/critic-settings.jpg) | صفحه تنظیمات |
| [critic-sales.jpg](screenshots/critic-sales.jpg) | داشبورد فروشنده |
| [critic-warehouse.jpg](screenshots/critic-warehouse.jpg) | داشبورد انباردار |
| [critic-dashboard-dark.jpg](screenshots/critic-dashboard-dark.jpg) | داشبورد (تم شب) |
| [critic-dashboard-mobile.jpg](screenshots/critic-dashboard-mobile.jpg) | داشبورد (موبایل) |

### 📊 داده‌ی خام

| فایل | توضیح |
|------|-------|
| [feedbacks.json](raw-data/feedbacks.json) | نظرات ۱۰۰۰ کاربر (JSON، ۱.۵MB) |
| [load-test.json](raw-data/load-test.json) | نتایج تست بار HTTP |

---

## 🎯 یافته‌های کلیدی

### امتیاز کلی: ۷.۳ / ۱۰

### ۵ مورد بحرانی (P0) — پیش از استقرار عملیاتی

1. **باگ COGS** — اختلاف ۴ ریالی در دو مسیر محاسبه (`reports/index.js` vs `reports/ledger.js`)
2. **باگ امنیتی PIN** — تعویض کاربر بدون PIN (`r.pin` به جای `r.pinHash` در `users.js:67`)
3. **رمز پیش‌فرض** — `Faktoryar@1404` سخت‌کد‌شده در `schema.sql:60-63`
4. **`CHANGE_ME`** — مقادیر پیش‌فرض در `config.php:17,23,26`
5. **CORS باز** — `ALLOWED_ORIGINS = ['*']` در `config.php:33`

### نقاط قوت

- آفلاین‌اول بودن (بدون وابستگی سرور)
- فارسی RTL کامل + تقویم شمسی + ارقام فارسی
- معماری ماژولار تمیز (۵ لایه)
- پوشش آزمون ۹۹.۹٪ (۹۹۹/۱۰۰۰)
- نبود وابستگی خارجی (همه در `vendor/`)
- متن‌باز و رایگان (MIT)

---

## 🚀 شروع سریع

### مطالعه‌ی گزارش‌ها

۱. با [۰۰_جمع‌بندی_نهایی.md](00_جمع‌بندی_نهایی.md) شروع کنید — خلاصه‌ی همه چیز
۲. سپس گزارش نقش مورد نظر را بخوانید
۳. برای جزئیات، به گزارش ۰۷ (شبیه‌سازی ۱۰۰۰ کاربر) مراجعه کنید

### استقرار با Docker

```bash
cd deploy
cp .env.example .env
# ویرایش .env با مقادیر امن
./deploy.sh init
./deploy.sh up
# برنامه: http://localhost:8080
# phpMyAdmin: http://localhost:8081
```

### تحلیل داده‌ی خام نظرات

```python
import json
with open('raw-data/feedbacks.json', encoding='utf-8') as f:
    feedbacks = json.load(f)
print(f"تعداد: {len(feedbacks)}")
print(f"امتیاز متوسط: {sum(f['rating'] for f in feedbacks)/len(feedbacks):.2f}")
```

---

## 📈 آمار تولید

| معیار | مقدار |
|-------|-------|
| تعداد گزارش Markdown | ۹ |
| تعداد فایل استقرار | ۱۰ |
| تعداد اسکرین‌شات | ۷ |
| تعداد مهارت‌های نصب‌شده | ۱۶ |
| تعداد کاربران شبیه‌سازی‌شده | ۱۰۰۰ |
| کل کلمات گزارش‌ها | ~۲۵٬۰۰۰ |
| آزمون‌های پروژه بررسی‌شده | ۱۰۰۰ (۹۹۹ موفق) |

---

© ۲۰۲۶ — تولیدشده با ۱۶ مهارت ClawHub + تحلیل موازی ۶ نقش + شبیه‌سازی ۱۰۰۰ کاربر

</div>
