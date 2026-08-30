# =====================================================================
#  فاکتوریار — Dockerfile عملیاتی (Apache + PHP 8.2 + mod_rewrite)
# ---------------------------------------------------------------------
#  این Dockerfile کل برنامه کلاینت (index.html, assets, vendor, sw.js,
#  manifest.webmanifest) را به‌همراه لایه سرور PHP در یک کانتینر واحد
#  سرو می‌کند. پایگاه داده MySQL/MariaDB در کانتینر جداگانه اجرا می‌شود
#  (به docker-compose.yml مراجعه کنید).
#
#  ساخت (با build context = ریشه پروژه):
#     cd /path/to/faktoryar
#     docker build -f deploy/Dockerfile -t faktoryar:1.4.0 .
#
#  اجرا (برای آزمایش سریع):
#     docker run --rm -p 8080:80 \
#        -e DB_HOST=host.docker.internal -e DB_USER=faktoryar \
#        -e DB_PASS=secret faktoryar:1.4.0
#
#  تصویر پایه: php:8.2-apache (Debian Bookworm) — نسخه رسمی و پایدار
# =====================================================================
FROM php:8.2-apache AS base

LABEL org.opencontainers.image.title="faktoryar" \
      org.opencontainers.image.description="سامانه حسابداری فارسی خرید/فروش/تولید/انبار" \
      org.opencontainers.image.version="1.4.0" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="https://github.com/Derogaramin/faktoryar"

# ---------- ۱) افزونه‌های سیستم و PHP ----------
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libzip-dev libonig-dev libxml2-dev libcurl4-openssl-dev \
        default-mysql-client curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && docker-php-ext-install \
        pdo_mysql mysqli zip mbstring xml curl opcache bcmath

# ---------- ۲) ماژول‌های آپاچی موردنیاز ----------
RUN a2enmod rewrite headers deflate expires

# ---------- ۳) تنظیمات PHP (php.ini) ----------
RUN { \
      echo 'memory_limit = 256M'; \
      echo 'upload_max_filesize = 64M'; \
      echo 'post_max_size = 64M'; \
      echo 'max_execution_time = 300'; \
      echo 'max_input_time = 300'; \
      echo 'default_charset = "UTF-8"'; \
      echo 'mbstring.language = Persian'; \
      echo 'mbstring.internal_encoding = UTF-8'; \
      echo 'date.timezone = "Asia/Tehran"'; \
      echo 'expose_php = Off'; \
      echo 'display_errors = Off'; \
      echo 'log_errors = On'; \
      echo 'error_log = /var/log/apache2/php_error.log'; \
      echo 'error_reporting = E_ALL & ~E_DEPRECATED & ~E_STRICT'; \
      echo 'opcache.enable = 1'; \
      echo 'opcache.memory_consumption = 128'; \
      echo 'opcache.max_accelerated_files = 10000'; \
      echo 'opcache.revalidate_freq = 60'; \
      echo 'opcache.validate_timestamps = 0'; \
      echo 'realpath_cache_size = 4096K'; \
      echo 'realpath_cache_ttl = 600'; \
    } > /usr/local/etc/php/conf.d/faktoryar.ini

# ---------- ۴) کپی کد برنامه ----------
# Build context باید ریشه‌ی پروژه باشد؛ فایل deploy/.dockerignore فایل‌های
# غیرضروری (مستندات، tests، node_modules، …) را فیلتر می‌کند.
COPY . /var/www/html/

# ---------- ۵) نصب اسکریپت ورود و پیکربندی آپاچی ----------
COPY deploy/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
COPY deploy/apache-vhost.conf    /etc/apache2/sites-available/000-default.conf
COPY deploy/apache.htaccess      /var/www/html/.htaccess
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# ---------- ۶) مالکیت و مجوزها ----------
RUN chown -R www-data:www-data /var/www/html \
    && chmod -R 755 /var/www/html \
    && chmod 770 /var/www/html/server \
    && mkdir -p /var/www/html/server/.ratelimit \
    && chown -R www-data:www-data /var/www/html/server/.ratelimit

# ---------- ۷) Healthcheck ----------
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS "http://localhost/server/check.php?health=1" || exit 1

# ---------- ۸) پورت و دستور آغاز ----------
EXPOSE 80
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["apache2-foreground"]
