# =====================================================================
#  فاکتوریار — Dockerfile عملیاتی (multi-stage, Apache + PHP 8.2)
# ---------------------------------------------------------------------
#  رفع V-21: multi-stage build برای کاهش حجم تصویر نهایی.
#  رفع V-22: non-root USER (www-data) برای کاهش سطح حمله.
#  رفع V-18: upload_max_filesize = 8M (هماهنگ با MAX_BODY_BYTES و nginx).
#
#  ساخت (با build context = ریشه پروژه):
#     cd /path/to/faktoryar
#     docker build -f deploy/Dockerfile -t faktoryar:2.1.0 .
#
#  اجرا (برای آزمایش سریع):
#     docker run --rm -p 8080:8080 \
#        -e DB_HOST=host.docker.internal -e DB_USER=faktoryar \
#        -e DB_PASS=secret faktoryar:2.1.0
#
#  تصویر پایه: php:8.2-apache (Debian Bookworm) — نسخه رسمی و پایدار
# =====================================================================

# ─── مرحله ۱: builder (نصب وابستگی‌ها) ───
FROM php:8.6-apache AS builder

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libzip-dev libonig-dev libxml2-dev libcurl4-openssl-dev \
    && rm -rf /var/lib/apt/lists/* \
    && docker-php-ext-install \
        pdo_mysql mysqli zip mbstring xml curl opcache bcmath

# ─── مرحله ۲: runtime (تصویر نهایی سبک) ───
FROM php:8.6-apache AS runtime

LABEL org.opencontainers.image.title="faktoryar" \
      org.opencontainers.image.description="سامانه حسابداری فارسی خرید/فروش/تولید/انبار" \
      org.opencontainers.image.version="2.1.0" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="https://github.com/Derogaramin/faktoryar"

# ---------- ۱) افزونه‌های سیستم (فقط runtime) ----------
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        default-mysql-client curl ca-certificates libzip1 libonig5 libxml2 libcurl4 \
    && rm -rf /var/lib/apt/lists/*

# کپی اکستنشن‌های PHP از مرحله builder
COPY --from=builder /usr/local/lib/php/extensions/ /usr/local/lib/php/extensions/
COPY --from=builder /usr/local/etc/php/conf.d/ /usr/local/etc/php/conf.d/

# ---------- ۲) ماژول‌های آپاچی موردنیاز ----------
RUN a2enmod rewrite headers deflate expires

# ---------- ۳) تنظیمات PHP (php.ini) — رفع V-18: upload_max_filesize = 8M ----------
RUN { \
      echo 'memory_limit = 256M'; \
      echo 'upload_max_filesize = 8M'; \
      echo 'post_max_size = 8M'; \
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
COPY --chown=www-data:www-data . /var/www/html/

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
    CMD curl -fsS "http://localhost:8080/server/check.php?health=1" || exit 1

# ---------- ۸) پورت و دستور آغاز ----------
# رفع V-21: non-root USER — apache با www-data اجرا می‌شود
USER www-data
EXPOSE 8080
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["apache2-foreground"]
