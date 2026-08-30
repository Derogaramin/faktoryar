#!/bin/sh
# =====================================================================
#  فاکتوریار — نقطه ورود کانتینر (docker-entrypoint.sh)
# ---------------------------------------------------------------------
#  وظایف:
#   1) تزریق متغیرهای محیطی به server/config.php در زمان آغاز کانتینر
#   2) انتظار برای در دسترس‌شدن پایگاه داده
#   3) اجرای schema.sql در صورت خالی بودن پایگاه داده (opt-in)
#   4) حذف خودکار install.php پس از نصب موفق (opt-in)
#   5) آغاز آپاچی
# =====================================================================
set -eu

CONFIG_FILE="/var/www/html/server/config.php"
SCHEMA_FILE="/var/www/html/server/schema.sql"
INSTALL_FILE="/var/www/html/server/install.php"

log() { printf '[entrypoint] %s\n' "$*"; }

# ---------- ۱) جایگذاری مقادیر config.php با متغیرهای محیطی ----------
# اگر env_var تنظیم شده باشد، مقدار متناظر در config.php جایگزین می‌شود.
replace_define() {
    key="$1"
    val="$2"
    if [ -z "$val" ]; then return 0; fi
    # escape single quotes for PHP
    esc_val=$(printf '%s' "$val" | sed "s/'/'\\\\''/g")
    if grep -q "^define('$key'," "$CONFIG_FILE"; then
        sed -i "s|^define('$key',.*|define('$key', '$esc_val');|" "$CONFIG_FILE"
        log "config: $key به‌روز شد"
    fi
}

if [ -f "$CONFIG_FILE" ]; then
    replace_define 'DB_HOST' "${DB_HOST:-}"
    replace_define 'DB_PORT' "${DB_PORT:-}"
    replace_define 'DB_NAME' "${DB_NAME:-faktoryar}"
    replace_define 'DB_USER' "${DB_USER:-}"
    replace_define 'DB_PASS' "${DB_PASS:-}"
    replace_define 'API_KEY' "${API_KEY:-}"
    replace_define 'TOKEN_SECRET' "${TOKEN_SECRET:-}"
fi

# ---------- ۲) انتظار برای پایگاه داده ----------
if [ "${WAIT_FOR_DB:-1}" = "1" ] && [ -n "${DB_HOST:-}" ]; then
    log "انتظار برای پایگاه داده ${DB_HOST}:${DB_PORT:-3306} …"
    max=30
    for i in $(seq 1 $max); do
        if mysqladmin ping -h "$DB_HOST" -P "${DB_PORT:-3306}" \
                -u "${DB_USER:-root}" --password="${DB_PASS:-}" --silent 2>/dev/null; then
            log "پایگاه داده در دسترس است (تلاش $i)"
            break
        fi
        log "  … تلاش $i/$max"
        sleep 2
    done
fi

# ---------- ۳) اجرای schema در صورت خالی بودن پایگاه داده ----------
if [ "${AUTO_INIT_DB:-0}" = "1" ] && [ -f "$SCHEMA_FILE" ]; then
    log "بررسی و اجرای schema.sql (در صورت نیاز) …"
    # حذف دو خط اول (CREATE DATABASE / USE) برای محیط کانتینری
    # چون پایگاه داده از قبل توسط docker-compose ساخته شده
    tail -n +3 "$SCHEMA_FILE" | mysql -h "${DB_HOST}" -P "${DB_PORT:-3306}" \
        -u "${DB_USER:-root}" --password="${DB_PASS:-}" "${DB_NAME:-faktoryar}" 2>/dev/null \
        && log "schema اعمال شد" \
        || log "هشدار: اعمال schema ناموفق بود (شاید از قبل اعمال شده)"
fi

# ---------- ۴) حذف install.php ----------
if [ "${REMOVE_INSTALL_PHP:-1}" = "1" ] && [ -f "$INSTALL_FILE" ]; then
    log "حذف install.php برای امنیت محیط عملیاتی"
    rm -f "$INSTALL_FILE"
fi

# ---------- ۵) آغاز آپاچی ----------
log "آغاز آپاچی …"
exec "$@"
