#!/usr/bin/env bash
# =====================================================================
#  فاکتوریار — اسکریپت استقرار (deploy.sh)
# ---------------------------------------------------------------------
#  این اسکریپت عملیات رایج استقرار را دربر می‌گیرد:
#    init      — ساخت فایل .env با اسرار تصادفی
#    build     — ساخت تصویر Docker
#    up        — راه‌اندازی کانتینرها (web + db)
#    down      — توقف و حذف کانتینرها
#    logs      — نمایش لاگ‌ها
#    psql/mysql— ورود به پایگاه داده
#    backup    — پشتیبان از پایگاه داده
#    restore   — بازیابی از فایل پشتیبان
#    health    — بررسی سلامت اندپوینت‌ها
#    update    — به‌روزرسانی تصویر و راه‌اندازی مجدد
#    selftest  — اجرای آزمون‌های خودکاری قبل از استقرار
#
#  استفاده:
#     ./deploy.sh init
#     ./deploy.sh up
#     ./deploy.sh health
#
#  پیش‌نیازها: docker, docker compose, openssl, curl
# =====================================================================
set -euo pipefail

# ─────────────── پیکربندی ───────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"   # ریشه‌ی پروژه faktoryar
ENV_FILE="$SCRIPT_DIR/.env"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.yml"

# رنگ‌ها
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BLUE='\033[0;34m'; NC='\033[0m'
log()  { echo -e "${BLUE}[deploy]${NC} $*"; }
ok()   { echo -e "${GREEN}✓${NC} $*"; }
warn() { echo -e "${YELLOW}⚠${NC} $*"; }
err()  { echo -e "${RED}✗${NC} $*" >&2; }

# بررسی پیش‌نیازها
check_prereqs() {
    local missing=0
    for cmd in docker openssl curl; do
        if ! command -v "$cmd" >/dev/null 2>&1; then
            err "دستور '$cmd' نصب نیست. ابتدا آن را نصب کنید."
            missing=1
        fi
    done
    # docker compose (نسخه‌ی پلاگین v2) یا docker-compose (نسخه‌ی قدیمی)
    if ! docker compose version >/dev/null 2>&1 && ! command -v docker-compose >/dev/null 2>&1; then
        err "docker compose در دسترس نیست."
        missing=1
    fi
    [ "$missing" -ne 0 ] && exit 1
}

# alias سازگار برای docker compose
dc() {
    if docker compose version >/dev/null 2>&1; then
        docker compose "$@"
    else
        docker-compose "$@"
    fi
}

random_hex() { openssl rand -hex "${1:-16}"; }

# ─────────────── init: ساخت .env ───────────────
cmd_init() {
    log "ساخت فایل .env با اسرار تصادفی …"
    if [ -f "$ENV_FILE" ]; then
        warn "فایل .env از قبل وجود دارد. برای بازنویسی از --force استفاده کنید."
        [ "${FORCE:-0}" = "1" ] || { read -rp "بازنویسی شود؟ (y/N) " ans; [ "$ans" = "y" ] || exit 0; }
    fi
    cat > "$ENV_FILE" <<EOF
# ===== فاکتوریار — متغیرهای محیطی استقرار =====
# این فایل را هرگز در مخزن git commit نکنید!

# ───── پورت‌ها ─────
WEB_PORT=8080
PMA_PORT=8081
DB_PORT=3306

# ───── پایگاه داده ─────
DB_NAME=faktoryar
DB_USER=faktoryar
DB_PASSWORD=$(random_hex 24)
DB_ROOT_PASSWORD=$(random_hex 32)

# ───── اسرار امنیتی سرور ─────
# این مقادیر را در کلاینت (بخش «داده، پشتیبان و سرور») نیز وارد کنید
API_KEY=$(random_hex 32)
TOKEN_SECRET=$(random_hex 32)

# ───── رفتار ─────
REMOVE_INSTALL_PHP=1
EOF
    chmod 600 "$ENV_FILE"
    ok ".env ساخته شد (دسترسی 600)"
    log "مقادیر مهم (برای ورود به کلاینت):"
    grep -E '^(API_KEY|TOKEN_SECRET|DB_PASSWORD|DB_USER)=' "$ENV_FILE" | sed 's/=/: /'
}

# ─────────────── build ───────────────
cmd_build() {
    log "ساخت تصویر Docker (context: $PROJECT_ROOT) …"
    docker build -f "$SCRIPT_DIR/Dockerfile" -t faktoryar:1.4.0 "$PROJECT_ROOT"
    ok "تصویر ساخته شد: faktoryar:1.4.0"
}

# ─────────────── up ───────────────
cmd_up() {
    [ -f "$ENV_FILE" ] || { err "فایل .env وجود ندارد. اول './deploy.sh init' را اجرا کنید."; exit 1; }
    log "راه‌اندازی کانتینرها …"
    dc -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d
    ok "کانتینرها بالا آمدند"
    cmd_health
}

# ─────────────── down ───────────────
cmd_down() {
    log "توقف کانتینرها …"
    dc -f "$COMPOSE_FILE" --env-file "$ENV_FILE" down
    ok "کانتینرها متوقف شدند"
}

# ─────────────── logs ───────────────
cmd_logs() {
    dc -f "$COMPOSE_FILE" --env-file "$ENV_FILE" logs -f --tail=100 "${1:-}"
}

# ─────────────── mysql ───────────────
cmd_mysql() {
    source "$ENV_FILE"
    docker exec -it faktoryar-db mysql -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME"
}

# ─────────────── backup ───────────────
cmd_backup() {
    source "$ENV_FILE"
    local ts name
    ts="$(date +%Y%m%d-%H%M%S)"
    name="faktoryar-${ts}.sql.gz"
    log "پشتیبان‌گیری از پایگاه داده → $SCRIPT_DIR/backups/$name"
    mkdir -p "$SCRIPT_DIR/backups"
    docker exec faktoryar-db mysqldump \
        -u"$DB_USER" -p"$DB_PASSWORD" \
        --single-transaction --default-character-set=utf8mb4 \
        --routines --triggers "$DB_NAME" \
        | gzip > "$SCRIPT_DIR/backups/$name"
    local size; size=$(du -h "$SCRIPT_DIR/backups/$name" | cut -f1)
    ok "پشتیبان ساخته شد ($size): backups/$name"

    # نگه‌داشتن ۷ نسخه‌ی آخر
    (cd "$SCRIPT_DIR/backups" && ls -t faktoryar-*.sql.gz | tail -n +8 | xargs -r rm --)
    log "پشتیبان‌های قدیمی پاک شدند (۷ نسخه نگه داشته شد)"
}

# ─────────────── restore ───────────────
cmd_restore() {
    [ -z "${1:-}" ] && { err "استفاده: ./deploy.sh restore <file.sql.gz>"; exit 1; }
    local file="$1"
    [ -f "$file" ] || { err "فایل وجود ندارد: $file"; exit 1; }
    source "$ENV_FILE"
    warn "این عملیات داده‌های فعلی را جایگزین می‌کند. ادامه؟ (y/N)"
    read -r ans; [ "$ans" = "y" ] || exit 0
    log "بازیابی از $file …"
    gunzip -c "$file" | docker exec -i faktoryar-db mysql -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME"
    ok "بازیابی کامل شد"
}

# ─────────────── health ───────────────
cmd_health() {
    source "$ENV_FILE"
    log "بررسی سلامت …"
    local fail=0

    # وب
    if curl -fsS "http://localhost:${WEB_PORT}/" >/dev/null 2>&1; then
        ok "وب: در دسترس (port $WEB_PORT)"
    else
        err "وب: پاسخ نمی‌دهد"
        fail=1
    fi

    # API ping
    local pong
    if pong=$(curl -fsS "http://localhost:${WEB_PORT}/server/api.php?action=ping" 2>/dev/null); then
        if echo "$pong" | grep -q '"ok":true'; then
            ok "API: ping موفق"
        else
            warn "API: پاسخ دریافت شد اما ok نیست: $pong"
            fail=1
        fi
    else
        err "API: ping ناموفق"
        fail=1
    fi

    # DB
    if docker exec faktoryar-db mysqladmin ping -u"$DB_USER" -p"$DB_PASSWORD" --silent 2>/dev/null; then
        ok "پایگاه داده: زنده"
    else
        err "پایگاه داده: پاسخ نمی‌دهد"
        fail=1
    fi
    return "$fail"
}

# ─────────────── update ───────────────
cmd_update() {
    log "به‌روزرسانی پروژه از git …"
    (cd "$PROJECT_ROOT" && git pull --ff-only origin main)
    cmd_build
    cmd_down
    cmd_up
    ok "به‌روزرسانی کامل شد"
}

# ─────────────── selftest ───────────────
cmd_selftest() {
    log "اجرای آزمون‌های خودکاری قبل از استقرار …"
    (cd "$PROJECT_ROOT" && bash tests/run-all.sh) || { err "آزمون‌ها ناموفق بودند — استقرار لغو شد"; exit 1; }
    ok "همه‌ی آزمون‌ها سبز"
}

# ─────────────── کمک ───────────────
cmd_help() {
    cat <<'USAGE'
فاکتوریار — اسکریپت استقرار

استفاده:
  ./deploy.sh <command> [args]

دستورات:
  init            ساخت .env با اسرار تصادفی
  build           ساخت تصویر Docker
  up              راه‌اندازی کانتینرها
  down            توقف کانتینرها
  logs [service]  نمایش لاگ‌ها (با -f)
  mysql           ورود به MySQL کلاینت
  backup          پشتیبان از پایگاه داده (با gzip، نگه‌داری ۷ نسخه)
  restore <file>  بازیابی از فایل پشتیبان
  health          بررسی سلامت اندپوینت‌ها
  update          git pull + rebuild + restart
  selftest        اجرای آزمون‌ها قبل از استقرار
  help            این پیام

نمونه:
  ./deploy.sh init
  ./deploy.sh up
  ./deploy.sh backup
USAGE
}

# ─────────────── dispatcher ───────────────
main() {
    local cmd="${1:-help}"
    shift || true
    check_prereqs
    case "$cmd" in
        init)     cmd_init "$@" ;;
        build)    cmd_build "$@" ;;
        up)       cmd_up "$@" ;;
        down)     cmd_down "$@" ;;
        logs)     cmd_logs "$@" ;;
        mysql)    cmd_mysql "$@" ;;
        backup)   cmd_backup "$@" ;;
        restore)  cmd_restore "$@" ;;
        health)   cmd_health "$@" ;;
        update)   cmd_update "$@" ;;
        selftest) cmd_selftest "$@" ;;
        help|-h|--help) cmd_help ;;
        *) err "دستور ناشناخته: $cmd"; cmd_help; exit 1 ;;
    esac
}

main "$@"
