<div dir="rtl">

# 🚀 راهنمای استقرار فاکتوریار با Docker

این پوشه شامل پیکربندی‌های آماده‌ی استقرار **فاکتوریار v1.4.0** با Docker است؛
شامل کانتینر **Apache + PHP 8.2**، **MySQL 8.0** و **phpMyAdmin** (اختیاری).

---

## 📦 محتویات

| فایل | توضیح |
|------|-------|
| `Dockerfile` | تصویر Apache + PHP 8.2 با افزونه‌های موردنیاز (pdo_mysql, mbstring, zip, opcache) |
| `docker-compose.yml` | سه‌کانتینر: web + db + phpmyadmin (با پروفایل `admin`) |
| `apache-vhost.conf` | VirtualHost آپاچی با کش، gzip و محافظت از فایل‌های حساس |
| `apache.htaccess` | `.htaccess` ریشه با هدرهای امنیتی، CSP و قواعد SPA |
| `nginx.conf` | پیکربندی جایگزین Nginx + PHP-FPM |
| `docker-entrypoint.sh` | تزریق env vars به `config.php`، انتظار DB، اجرای schema، حذف install.php |
| `deploy.sh` | اسکریپت عملیات: init / build / up / backup / health / update |
| `.env.example` | نمونه‌ی متغیرهای محیطی (کپی به `.env`) |
| `.dockerignore` | جلوگیری از کپی فایل‌های غیرضروری به تصویر |

---

## ⚡ شروع سریع

```bash
# ۱) ورود به پوشه‌ی deploy
cd deploy

# ۲) ساخت فایل .env با اسرار تصادفی
./deploy.sh init

# ۳) ساخت تصویر و راه‌اندازی کانتینرها
./deploy.sh build
./deploy.sh up

# ۴) بررسی سلامت
./deploy.sh health
```

پس از بالا آمدن:

| سرویس | آدرس |
|-------|------|
| برنامه | http://localhost:8080 |
| API (ping) | http://localhost:8080/server/api.php?action=ping |
| phpMyAdmin | http://localhost:8081 *(نیاز به `--profile admin`)* |
| MySQL | localhost:3306 |

> برای فعال‌سازی phpMyAdmin:
> ```bash
> docker compose --env-file .env --profile admin up -d
> ```

---

## 🔐 اسرار و `config.php`

برنامه به `server/config.php` نیاز دارد که مقادیر `DB_HOST`, `DB_USER`, `DB_PASS`,
`API_KEY`, `TOKEN_SECRET` در آن تنظیم شده باشد. **دو راه** برای این کار:

### راه الف — خودکار (توصیه‌شده با Docker)
متغیرهای محیطی در `docker-compose.yml` تعریف شده‌اند و `docker-entrypoint.sh`
آن‌ها را در زمان آغاز کانتینر به `config.php` تزریق می‌کند. کافی است مقادیر را
در `.env` بگذارید.

### راه ب — دستی
فایل `server/config.php` را مستقیماً ویرایش کنید. این روش برای هاست اشتراکی یا
VPS بدون Docker مناسب است.

```bash
# تولید کلید تصادفی
openssl rand -hex 32
```

---

## 🗄 پشتیبان‌گیری و بازیابی

```bash
# پشتیبان (gzip، نگه‌داری ۷ نسخه)
./deploy.sh backup

# بازیابی
./deploy.sh restore backups/faktoryar-20251213-120000.sql.gz
```

پشتیبان‌ها در پوشه‌ی `deploy/backups/` ذخیره می‌شوند.

---

## 🔄 به‌روزرسانی

```bash
./deploy.sh update
```

این دستور `git pull`، rebuild تصویر و restart کانتینرها را در یک گام انجام می‌دهد.

---

## 🌐 راه‌اندازی HTTPS با Let's Encrypt

```bash
sudo apt install certbot
sudo certbot certonly --standalone -d faktoryar.example.com

# سپس در docker-compose.yml، پورت 443 را expose کنید و مسیر گواهی‌ها را
# به‌صورت volume به کانتینر وب بدهید. در apache-vhost.conf، خط‌های SSL
# را فعال کنید.
```

برای terminate ساده‌تر TLS، می‌توانید یک **reverse proxy** (Caddy, Traefik,
Nginx-Proxy-Manager) جلوی کانتینر وب قرار دهید.

---

## 🩺 مانیتورینگ

```bash
# لاگ زنده
./deploy.sh logs

# فقط لاگ وب
./deploy.sh logs web

# بررسی سلامت اندپوینت‌ها
./deploy.sh health

# ورود به MySQL
./deploy.sh mysql
```

اندپوینت `GET /server/check.php?health=1` برای healthcheck داخلی کانتینر و
ابزارهای مانیتورینگ بیرونی (Uptime Kuma, Prometheus blackbox) طراحی شده است.

---

## 🧱 معماری

```
       ┌──────────────────────────────────────────────┐
       │               Host (VPS / Server)             │
       │                                              │
       │   ┌────────────┐    ┌──────────────────┐    │
       │   │  Traefik/  │───►│  web (apache+php) │    │
       │   │  Caddy TLS │    │  :80  (internal)  │    │
       │   │  :443      │    └────────┬──────────┘    │
       │   └────────────┘             │                │
       │                              ▼                │
       │                    ┌──────────────────┐       │
       │                    │   db (mysql 8)   │       │
       │                    │   :3306          │       │
       │                    └────────┬─────────┘       │
       │                             │                 │
       │                    ┌────────▼─────────┐       │
       │                    │  volume db_data  │       │
       │                    └──────────────────┘       │
       │                                              │
       │   ┌──────────────────┐                       │
       │   │  phpmyadmin      │ (profile: admin)      │
       │   │  :8081           │                       │
       │   └──────────────────┘                       │
       └──────────────────────────────────────────────┘
```

---

## 📋 چک‌لیست استقرار عملیاتی

- [ ] `.env` ساخته و رمزهای قوی تنظیم شده‌اند (`./deploy.sh init`)
- [ ] `install.php` پس از نصب حذف شده (`REMOVE_INSTALL_PHP=1`)
- [ ] HTTPS فعال و HSTS تنظیم شده
- [ ] `ALLOWED_ORIGINS` در `config.php` به دامین واقعی محدود شده
- [ ] پشتیبان‌گیری خودکار (cron یا `./deploy.sh backup`) فعال
- [ ] پورت `DB_PORT` در محیط عملیاتی expose نشده
- [ ] phpMyAdmin فقط با `--profile admin` و در شبکه‌ی داخلی
- [ ] `DEBUG_MODE=false` در `config.php`
- [ ] کاربر پیش‌فرض `admin` با گذرواژه تغییر کرده (`Faktoryar@1404` حذف شده)
- [ ] مانیتورینگ روی `/server/check.php?health=1` تنظیم شده

---

## 🆘 رفع اشکال

| علامت | راه‌حل |
|-------|--------|
| `DB_PASSWORD in .env is required` | فایل `.env` نساخته‌اید؛ `./deploy.sh init` را اجرا کنید |
| کانتینر web نمی‌تواند به db وصل شود | `./deploy.sh logs web` را ببینید؛ منتظر `WAIT_FOR_DB` می‌ماند |
| `403 Forbidden` روی `/server/api.php` | `.htaccess` بارگذاری نشده یا `AllowOverride All` نیست |
| صفحه‌ی سفید در مرورگر | از `https://` یا `localhost` باز کنید (Service Worker نیاز دارد) |
| خطای CORS | `ALLOWED_ORIGINS` را به دامین خود محدود کنید |

---

## 📄 مجوز

MIT — © ۱۴۰۵ [Derogaramin](https://github.com/Derogaramin)

</div>
