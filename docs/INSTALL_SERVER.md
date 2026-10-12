<div dir="rtl">

# 🛠 راهنمای نصب لایه سرور فاکتوریار (PHP + MySQL)

> لایه سرور **اختیاری** است. برنامه به‌صورت پیش‌فرض کاملاً محلی کار می‌کند.
> این لایه برای **دسترسی چندکاربره/چنددستگاهی، پشتیبان ابری و امنیت واقعی** اضافه می‌شود.

---

## ۰) پیش‌نیازها

| مورد | حداقل | توضیح |
|------|-------|-------|
| PHP | ۸.۰+ | با افزونه‌های `pdo_mysql`, `json`, `mbstring`, `zlib`, `openssl`, `hash` |
| MySQL / MariaDB | ۵.۷ / ۱۰.۳+ | با پشتیبانی `utf8mb4` و `JSON` |
| وب‌سرور | Apache ۲.۴+ یا Nginx | Apache با `mod_headers` و `mod_rewrite` توصیه می‌شود |
| فضای دیسک | ۱۰۰ مگابایت | برای برنامه + پایگاه داده |
| HTTPS | توصیه اکید | توکن و کلید API در هدر ارسال می‌شوند |

بررسی سریع افزونه‌ها:
```bash
php -m | grep -E "pdo_mysql|json|mbstring|zlib|openssl"
```

---

## ۱) نصب روی هاست اشتراکی (cPanel / DirectAdmin)

### گام ۱ — بارگذاری فایل‌ها
1. کل پوشه `faktoryar` را (یا حداقل پوشه `server` به‌همراه `assets`, `vendor`, `index.html`) با **File Manager** یا FTP در `public_html` بارگذاری کنید.
   - مثال: `public_html/faktoryar/`
2. مطمئن شوید `server/.htaccess` نیز بارگذاری شده است (در برخی کلاینت‌های FTP فایل‌های نقطه‌دار مخفی‌اند).

### گام ۲ — ساخت پایگاه داده
1. در cPanel → **MySQL® Databases**:
   - پایگاه داده: `faktoryar`
   - کاربر: `faktoryar_user` با رمز قوی
   - افزودن کاربر به پایگاه داده با دسترسی **ALL PRIVILEGES**
2. در **phpMyAdmin** → انتخاب پایگاه داده → تب **Import** → انتخاب `server/schema.sql` → **Go**
   - اگر اسکریپت `CREATE DATABASE` خطا داد (چون پایگاه داده از قبل ساخته شده)، آن دو خط اول را پاک کنید.

### گام ۳ — اجرای دستیار نصب (ساده‌ترین راه)
1. در مرورگر باز کنید:
   ```
   https://your-domain.com/faktoryar/server/install.php
   ```
2. **گام ۱** محیط را بررسی می‌کند (نسخه PHP، افزونه‌ها، دسترسی نوشتن).
3. **گام ۲** فرم پیکربندی را پر کنید:
   - میزبان: معمولاً `localhost` یا `127.0.0.1`
   - نام پایگاه داده / کاربر / رمز: مقادیر گام ۲
   - **کلید API** و **رمز امضای توکن**: به‌صورت خودکار تصادفی تولید شده‌اند — آن‌ها را ذخیره کنید
   - نام کاربری و گذرواژه مدیر
   - دامین‌های مجاز CORS
4. روی «اعمال پیکربندی و ساخت پایگاه داده» بزنید.
5. صفحه، **آدرس سرور، کلید API، نام کاربری و گذرواژه** را برای استفاده در کلاینت نمایش می‌دهد.
6. روی «آزمون `api.php?action=ping`» بزنید — باید `{"ok":true,...,"db":"ok"}` ببینید.

> 🔒 **پس از نصب، فایل `install.php` را حذف یا تغییرنام دهید.**

### گام ۴ — پیکربندی دستی (جایگزین گام ۳)
فایل `server/config.php` را ویرایش کنید:
```php
define('DB_HOST', 'localhost');
define('DB_NAME', 'faktoryar');
define('DB_USER', 'faktoryar_user');
define('DB_PASS', 'رمز_شما');
define('API_KEY', 'یک_رشته_۶۴_نویسه‌ای_تصادفی');
define('TOKEN_SECRET', 'یک_رشته_تصادفی_دیگر');
define('ALLOWED_ORIGINS', ['https://your-domain.com']);
define('DEBUG_MODE', false);
```
تولید کلیدهای تصادفی:
```bash
php server/make-password.php --key
```
ساخت کاربر مدیر:
```bash
php server/make-password.php "MyStrongPass"
# سپس در phpMyAdmin:
# UPDATE fk_users SET password_hash='<هش>' WHERE username='admin';
```

### گام ۵ — اتصال از برنامه
1. برنامه (`index.html`) را باز کنید.
2. به بخش **«داده، پشتیبان و سرور» ← تب «اتصال به سرور»** بروید.
3. مقادیر را وارد کنید:
   - **آدرس پوشه سرور:** `https://your-domain.com/faktoryar/server`
     (بدون `api.php` و بدون `/` انتهایی)
   - **کلید API:** همان مقدار `config.php`
   - **نام کاربری / گذرواژه:** کاربر سرور
4. «ذخیره پیکربندی» ← «آزمون اتصال» ← «ورود (دریافت توکن)».
5. «همگام‌سازی کامل» را بزنید تا همه داده‌های محلی روی سرور ذخیره شود.
6. در صورت نیاز «همگام‌سازی خودکار» را با فاصله زمانی دلخواه فعال کنید.

---

## ۲) نصب روی VPS با Apache

```bash
sudo apt update
sudo apt install apache2 php8.2 php8.2-mysql php8.2-mbstring php8.2-xml php8.2-zip mariadb-server -y

# کپی پروژه
sudo mkdir -p /var/www/faktoryar
sudo cp -r ./faktoryar/* /var/www/faktoryar/
sudo chown -R www-data:www-data /var/www/faktoryar
sudo chmod -R 755 /var/www/faktoryar
sudo chmod 770 /var/www/faktoryar/server   # برای پوشه rate-limit

# پایگاه داده
sudo mysql -e "CREATE DATABASE faktoryar CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
sudo mysql -e "CREATE USER 'faktoryar'@'localhost' IDENTIFIED BY 'رمز_قوی';"
sudo mysql -e "GRANT ALL PRIVILEGES ON faktoryar.* TO 'faktoryar'@'localhost'; FLUSH PRIVILEGES;"
sudo mysql faktoryar < /var/www/faktoryar/server/schema.sql
```

فایل `/etc/apache2/sites-available/faktoryar.conf`:
```apache
<VirtualHost *:80>
    ServerName faktoryar.example.com
    DocumentRoot /var/www/faktoryar

    <Directory /var/www/faktoryar>
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted
    </Directory>

    <Directory /var/www/faktoryar/server>
        AllowOverride All
        Require all granted
    </Directory>

    ErrorLog ${APACHE_LOG_DIR}/faktoryar_error.log
    CustomLog ${APACHE_LOG_DIR}/faktoryar_access.log combined
</VirtualHost>
```
```bash
sudo a2ensite faktoryar.conf && sudo a2enmod headers rewrite deflate
sudo systemctl reload apache2
```

---

## ۳) نصب با Nginx + PHP-FPM

`/etc/nginx/sites-available/faktoryar`:
```nginx
server {
    listen 80;
    server_name faktoryar.example.com;
    root /var/www/faktoryar;
    index index.html;
    charset utf-8;
    client_max_body_size 64M;

    # محافظت از فایل‌های حساس
    location ~* /(config\.php|db\.php|auth\.php|install\.php|schema\.sql|make-password\.php)$ {
        deny all;
        return 404;
    }

    location /server/ {
        try_files $uri $uri/ /server/api.php$is_args$args;
    }

    location ~ \.php$ {
        include snippets/fastcgi-php.conf;
        fastcgi_pass unix:/run/php/php8.2-fpm.sock;
        fastcgi_param HTTP_X_API_KEY $http_x_api_key;
        fastcgi_param HTTP_X_DEVICE_ID $http_x_device_id;
        fastcgi_param HTTP_AUTHORIZATION $http_authorization;
        fastcgi_read_timeout 300;
    }

    location ~ /\. { deny all; }

    gzip on;
    gzip_types application/json text/css application/javascript;
}
```
> ⚠ در Nginx، هدر `Authorization` به‌صورت پیش‌فرض به PHP منتقل نمی‌شود؛ سه خط `fastcgi_param` بالا الزامی است.

---

## ۴) نصب با Docker

`Dockerfile`:
```dockerfile
FROM php:8.2-apache
RUN docker-php-ext-install pdo_mysql mysqli \
 && a2enmod headers rewrite deflate
COPY . /var/www/html/
RUN chown -R www-data:www-data /var/www/html && chmod -R 755 /var/www/html \
 && chmod 770 /var/www/html/server
EXPOSE 80
```

`docker-compose.yml`:
```yaml
services:
  web:
    build: .
    ports: ["8080:80"]
    depends_on: [db]
    environment:
      - DB_HOST=db
  db:
    image: mariadb:11
    environment:
      MYSQL_ROOT_PASSWORD: rootpass
      MYSQL_DATABASE: faktoryar
      MYSQL_USER: faktoryar
      MYSQL_PASSWORD: dbpass
    volumes:
      - ./server/schema.sql:/docker-entrypoint-initdb.d/01-schema.sql:ro
      - dbdata:/var/lib/mysql
  phpmyadmin:
    image: phpmyadmin:5
    ports: ["8081:80"]
    environment:
      PMA_HOST: db
      PMA_USER: root
      PMA_PASSWORD: rootpass
    depends_on: [db]
volumes:
  dbdata:
```
```bash
docker compose up -d
# برنامه:   http://localhost:8080/index.html
# سرور:    http://localhost:8080/server/install.php
# phpMyAdmin: http://localhost:8081
```
سپس در `server/config.php`: `DB_HOST='db'`, `DB_USER='faktoryar'`, `DB_PASS='dbpass'`.

---

## ۵) HTTPS (Let's Encrypt)

```bash
sudo apt install certbot python3-certbot-apache -y
sudo certbot --apache -d faktoryar.example.com
sudo certbot renew --dry-run
```
پس از فعال‌سازی HTTPS، `ALLOWED_ORIGINS` را به `https://…` تغییر دهید.

---

## ۶) نگهداری و عملیات

### پشتیبان‌گیری از پایگاه داده
```bash
mysqldump -u faktoryar -p --single-transaction --default-character-set=utf8mb4 faktoryar \
  | gzip > faktoryar-$(date +%F).sql.gz
```
بازیابی:
```bash
gunzip < faktoryar-2026-10-08.sql.gz | mysql -u faktoryar -p faktoryar
```

### کارهای دوره‌ای (Cron)
```cron
# پاک‌سازی توکن‌های منقضی — هر روز ساعت ۳ بامداد
0 3 * * * mysql -u faktoryar -p'رمز' faktoryar -e "DELETE FROM fk_tokens WHERE expires_at < NOW()"

# پاک‌سازی فایل‌های rate-limit — هر روز
10 3 * * * find /var/www/faktoryar/server/.ratelimit -type f -mtime +1 -delete

# پشتیبان پایگاه داده — هر روز ساعت ۲
0 2 * * * mysqldump -u faktoryar -p'رمز' --single-transaction faktoryar | gzip > /backups/faktoryar-$(date +\%F).sql.gz
```

### بررسی سلامت
```bash
curl -s "https://your-domain.com/faktoryar/server/api.php?action=ping" | python3 -m json.tool
curl -s "https://your-domain.com/faktoryar/server/api.php?action=stats" -H "X-API-Key: YOUR_KEY" | python3 -m json.tool
```

---

## ۷) عیب‌یابی

| علامت | علت احتمالی | راه‌حل |
|-------|-------------|--------|
| `کلید API نامعتبر` | مقدار `X-API-Key` با `config.php` نمی‌خواند | کلید را دقیق کپی کنید؛ فاصله اضافی نداشته باشد |
| `خطا در اتصال به پایگاه داده` | مشخصات DB نادرست یا MySQL خاموش | `DB_HOST/DB_USER/DB_PASS/DB_NAME` را بررسی کنید؛ در هاست اشتراکی معمولاً `localhost` |
| `db: error` در پاسخ `ping` | پایگاه داده یا جداول ساخته نشده | `schema.sql` را Import کنید |
| `403 Forbidden` روی `api.php` | `.htaccess` یا مجوزهای پوشه | `chmod 755` و `AllowOverride All` |
| `401` روی عملیات نوشتن | توکن منقضی یا ارسال‌نشده | دوباره `login` کنید |
| `سطح دسترسی کافی نیست` | نقش کاربر پایین است | نقش را در `fk_users` به `admin`/`accountant` تغییر دهید |
| خطای CORS در کنسول مرورگر | دامین در فهرست مجاز نیست | دامین را به `ALLOWED_ORIGINS` اضافه کنید |
| `413 Payload Too Large` | پشتیبان بزرگ‌تر از `MAX_BODY_BYTES` | مقدار را در `config.php` و `client_max_body_size`/`post_max_size` افزایش دهید |
| همگام‌سازی رکوردها را برنمی‌گرداند | `device_id` یکسان | هر دستگاه باید `deviceId` یکتا داشته باشد (به‌صورت خودکار ساخته می‌شود) |
| `تعداد درخواست‌ها بیش از حد مجاز` | Rate limiting | `RATE_LIMIT_MAX` را افزایش دهید یا پوشه `.ratelimit` را پاک کنید |
| صفحه سفید در کلاینت | ماژول‌ها از `file://` بارگذاری نشده‌اند | برنامه را از طریق HTTP باز کنید |

**فعال‌سازی موقت تشخیص خطا:**
```php
define('DEBUG_MODE', true);   // فقط برای عیب‌یابی؛ سپس false کنید
```
و مشاهده لاگ:
```bash
tail -f /var/log/apache2/error.log      # یا /var/log/nginx/error.log
```

---

## ۸) ارتقا

1. از پایگاه داده و پوشه `server/` پشتیبان بگیرید.
2. فایل‌های جدید را جایگزین کنید (`config.php` را **بازنویسی نکنید** — فقط مقادیر جدید را اضافه کنید).
3. اگر `schema.sql` تغییر کرده بود، فقط دستورات `ALTER TABLE` مربوطه را اجرا کنید (Import کامل، داده‌ها را پاک می‌کند).
4. در کلاینت «همگام‌سازی کامل» را اجرا کنید.

---

## ۸-ب) چک‌لیست آزمون دستی اتصال سامانه مؤدیان (نقد C-22)

اتصال واقعی به سامانه مؤدیان بدون کلید رسمی و شبکه قابل آزمون خودکار نیست؛ این چک‌لیست را پس از استقرار اجرا کنید:

1. [ ] کلید API آزمایشی از محیط sandbox دریافت و در پیکربندی سامانه وارد شده است.
2. [ ] «آزمون اتصال» پاسخ `ok:true` و `db:ok` می‌دهد.
3. [ ] یک فاکتور فروش آزمایشی صادر و از بخش «سامانه مؤدیان» ارسال می‌شود.
4. [ ] در پاسخ، `referenceId` (کد رهگیری) برگردانده و در صف نمایش داده می‌شود.
5. [ ] پیام JSON ارسالی (دکمه «مشاهده پیام») با مبالغ **ریال** و تاریخ ISO با فاکتور چاپی مطابقت دارد.
6. [ ] با قطع شبکه، ارسال در صف «در انتظار» می‌ماند و پس از اتصال با «تلاش مجدد» ارسال می‌شود.
7. [ ] در پنل مؤدیان، صورتحساب ارسالی با وضعیت معتبر دیده می‌شود.

## ۹) چک‌لیست استقرار امن

- [ ] `DEBUG_MODE` روی `false`
- [ ] `API_KEY` و `TOKEN_SECRET` تصادفی و طولانی (۶۴ نویسه)
- [ ] گذرواژه کاربر پیش‌فرض تغییر کرده است
- [ ] `install.php` حذف شده است
- [ ] `ALLOWED_ORIGINS` به دامین واقعی محدود شده است
- [ ] HTTPS فعال و `HSTS` تنظیم شده است
- [ ] دسترسی وب به `config.php`, `db.php`, `auth.php`, `schema.sql` مسدود است
- [ ] پوشه `.ratelimit` قابل نوشتن توسط وب‌سرور است
- [ ] پشتیبان‌گیری خودکار پایگاه داده (Cron) فعال است
- [ ] کاربر MySQL فقط به پایگاه داده `faktoryar` دسترسی دارد (نه `root`)

</div>
