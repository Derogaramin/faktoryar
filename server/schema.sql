-- =====================================================================
--  فاکتوریار — ساختار پایگاه داده (MySQL 5.7+ / MariaDB 10.3+)
--  نحوه استفاده: در phpMyAdmin یک پایگاه داده با نام `faktoryar` و
--  collation = utf8mb4_unicode_ci بسازید، سپس این فایل را Import کنید.
-- =====================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;
SET time_zone = '+03:30';

CREATE DATABASE IF NOT EXISTS `faktoryar`
  DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `faktoryar`;

-- ---------------------------------------------------------------------
-- ۱) رکوردهای کسب‌وکار (ذخیره به‌صورت JSON برای انعطاف‌پذیری ساختار)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS `fk_records`;
CREATE TABLE `fk_records` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `entity`     VARCHAR(32)  NOT NULL COMMENT 'نوع موجودیت: products, documents, ...',
  `ext_id`     VARCHAR(64)  NOT NULL COMMENT 'شناسه رکورد در کلاینت',
  `payload`    LONGTEXT     NOT NULL COMMENT 'کل رکورد به‌صورت JSON',
  `name`       VARCHAR(255) DEFAULT NULL COMMENT 'نام/شماره برای جست‌وجوی سریع',
  `updated_at` DATETIME     NOT NULL,
  `created_at` DATETIME     NOT NULL,
  `device_id`  VARCHAR(64)  NOT NULL DEFAULT 'server',
  `deleted`    TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'حذف نرم برای همگام‌سازی',
  `rev`        INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_entity_ext` (`entity`, `ext_id`),
  KEY `ix_entity_updated` (`entity`, `updated_at`),
  KEY `ix_updated` (`updated_at`),
  KEY `ix_name` (`name`),
  KEY `ix_deleted` (`deleted`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='رکوردهای همگام‌شده از کلاینت‌ها';

-- ---------------------------------------------------------------------
-- ۲) کاربران سرور
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS `fk_users`;
CREATE TABLE `fk_users` (
  `id`                   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username`             VARCHAR(64)  NOT NULL,
  `name`                 VARCHAR(120) NOT NULL DEFAULT '',
  `password_hash`        VARCHAR(255) NOT NULL,
  `role`                 ENUM('admin','accountant','warehouse','sales','viewer') NOT NULL DEFAULT 'viewer',
  `email`                VARCHAR(160) DEFAULT NULL,
  `active`               TINYINT(1)   NOT NULL DEFAULT 1,
  `must_change_password` TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'اگر ۱ باشد، کاربر در اولین ورود مجبور به تغییر رمز می‌شود',
  `last_login_at`        DATETIME     DEFAULT NULL,
  `login_count`          INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at`           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `failed_login_count`   INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'رفع V-17: شمارش ورودهای ناموفق متوالی',
  `locked_until`         DATETIME     DEFAULT NULL COMMENT 'رفع V-17: قفل حساب پس از ۵ تلاش ناموفق (۱۵ دقیقه)',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='کاربران مجاز API';

-- نکته امنیتی (رفع V-03):
-- در نسخه‌های پیشین، دو کاربر پیش‌فرض (admin و accountant) با رمز سخت‌کدشده‌ی
-- Faktoryar@1404 در همین فایل INSERT می‌شدند. چون پروژه متن‌باز است، هر مهاجمی
-- آن رمز را می‌دانست. اکنون هیچ کاربر پیش‌فرضی ساخته نمی‌شود؛ install.php باید
-- در زمان نصب، رمز را از مدیر بگیرد (نه مقدار پیش‌فرض) و کاربر admin را با
-- پرچم must_change_password=1 بسازد.

-- ---------------------------------------------------------------------
-- ۳) توکن‌های نشست
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS `fk_tokens`;
CREATE TABLE `fk_tokens` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `token_hash` CHAR(64)     NOT NULL,
  `user_id`    INT UNSIGNED NOT NULL,
  `created_at` DATETIME     NOT NULL,
  `expires_at` DATETIME     NOT NULL,
  `revoked_at` DATETIME     DEFAULT NULL,
  `last_ip`    VARCHAR(45)  DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_token` (`token_hash`),
  KEY `ix_user` (`user_id`),
  KEY `ix_expires` (`expires_at`),
  CONSTRAINT `fk_tokens_user` FOREIGN KEY (`user_id`) REFERENCES `fk_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- ۴) گزارش همگام‌سازی
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS `fk_sync_log`;
CREATE TABLE `fk_sync_log` (
  `id`             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `device_id`      VARCHAR(64) NOT NULL,
  `sent_count`     INT UNSIGNED NOT NULL DEFAULT 0,
  `received_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at`     DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_device_time` (`device_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- ۵) پشتیبان‌های کامل (فشرده با gzip)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS `fk_backups`;
CREATE TABLE `fk_backups` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `device_id`   VARCHAR(64)  NOT NULL DEFAULT 'unknown',
  `note`        VARCHAR(255) DEFAULT NULL,
  `payload`     LONGBLOB     NOT NULL,
  `size_bytes`  INT UNSIGNED NOT NULL DEFAULT 0,
  `compressed`  TINYINT(1)   NOT NULL DEFAULT 1,
  `created_at`  DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_device_created` (`device_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- ۶) لاگ حسابرسی (رفع V-16)
-- ---------------------------------------------------------------------
-- در نسخه‌های پیشین، لاگ‌ها فقط در localStorage کلاینت ذخیره می‌شدند و قابل
-- دستکاری/حذف توسط مهاجم محلی بودند. این جدول برای ذخیره‌ی رویدادهای امنیتی
-- مهم (login، logout، failed_login، backup_pull، bulk_delete) سمت سرور است.
-- کلاینت در آینده با action=audit_log رویدادهای مهم را به این جدول می‌فرستد.
DROP TABLE IF EXISTS `fk_audit_log`;
CREATE TABLE `fk_audit_log` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `user_id`    INT UNSIGNED DEFAULT NULL COMMENT 'fk_users.id؛ NULL برای رویدادهای پیش از ورود',
  `username`   VARCHAR(64)  NOT NULL DEFAULT '' COMMENT 'نام کاربری در زمان رویداد (حتی اگر کاربر حذف شود)',
  `device_id`  VARCHAR(64)  NOT NULL DEFAULT 'unknown',
  `ip`         VARCHAR(45)  DEFAULT NULL,
  `action`     VARCHAR(48)  NOT NULL COMMENT 'login|logout|failed_login|backup_pull|backup_push|sync|bulk_delete|role_change|password_change',
  `entity`     VARCHAR(32)  DEFAULT NULL COMMENT 'نوع موجودیت در صورت مرتبط بودن',
  `entity_id`  VARCHAR(64)  DEFAULT NULL COMMENT 'شناسه رکورد در صورت مرتبط بودن',
  `detail`     TEXT         DEFAULT NULL COMMENT 'توضیحات اضافی JSON یا متن',
  `ok`         TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '1=موفق، 0=ناموفق (مثلاً failed_login)',
  PRIMARY KEY (`id`),
  KEY `ix_audit_user_time` (`user_id`, `at`),
  KEY `ix_audit_action_time` (`action`, `at`),
  KEY `ix_audit_at` (`at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='لاگ حسابرسی سمت سرور برای رویدادهای امنیتی مهم';

-- ---------------------------------------------------------------------
-- ۷) کلیدهای API مستقل برای هر کلاینت (رفع V-11)
-- ---------------------------------------------------------------------
-- در نسخه‌های پیشین، همه‌ی کلاینت‌ها از یک API_KEY ثابت استفاده می‌کردند. اگر
-- یک کلاینت به‌خطر بیفتد، کل سیستم به‌خطر می‌افتاد و راه ساده‌ای برای ابطال
-- per-client بدون عوض کردن کلید جهانی وجود نداشت.
--
-- این جدول کلیدهای مستقل را ذخیره می‌کند. API_KEY جهانی همچنان به‌عنوان
-- backward-compatible باقی می‌ماند، ولی کلاینت‌های جدید باید با issue_api_key
-- یک کلید مستقل دریافت کنند.
DROP TABLE IF EXISTS `fk_api_keys`;
CREATE TABLE `fk_api_keys` (
  `id`           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `key_hash`     CHAR(64)     NOT NULL COMMENT 'SHA-256 کلید به‌صورت hex؛ خود کلید هرگز ذخیره نمی‌شود',
  `key_prefix`   VARCHAR(12)  NOT NULL COMMENT '۶ نویسه‌ی اول کلید برای شناسایی در لاگ',
  `label`        VARCHAR(120) NOT NULL COMMENT 'توضیح کاربر: مثلاً «انبار مرکزی تهران»',
  `device_id`    VARCHAR(64)  DEFAULT NULL COMMENT 'شناسه‌ی دستگاه مرتبط (اختیاری)',
  `user_id`      INT UNSIGNED DEFAULT NULL COMMENT 'کاربر سازنده',
  `created_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at`   DATETIME     DEFAULT NULL COMMENT 'NULL = بدون انقضا',
  `revoked_at`   DATETIME     DEFAULT NULL,
  `last_used_at` DATETIME     DEFAULT NULL,
  `last_ip`      VARCHAR(45)  DEFAULT NULL,
  `use_count`    BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_key_hash` (`key_hash`),
  KEY `ix_apikeys_user` (`user_id`),
  KEY `ix_apikeys_prefix` (`key_prefix`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='کلیدهای API مستقل برای هر کلاینت (ابطال per-client)';

-- ---------------------------------------------------------------------
-- ۸) تنظیمات سرور — شامل قفل دوره مالی (رفع V-15)
-- ---------------------------------------------------------------------
-- در نسخه‌های پیشین، قفل دوره مالی فقط سمت کلاینت بررسی می‌شد
-- (assets/js/domain/period.js). یک کلاینت مخرب می‌توانست اسناد با تاریخ
-- قفل‌شده را به سرور push کند و سرور بدون بررسی می‌پذیرفت.
--
-- این جدول تنظیمات سرور را ذخیره می‌کند. فعلاً یک ردیف دارد (singleton)
-- با کلید 'global'. در نسخه‌های بعدی می‌تواند چندشاخه (per-tenant) شود.
DROP TABLE IF EXISTS `fk_settings`;
CREATE TABLE `fk_settings` (
  `id`              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `scope`           VARCHAR(48)  NOT NULL DEFAULT 'global' COMMENT 'دامنه‌ی تنظیمات (مثلاً global یا tenant_xxx)',
  `key_name`        VARCHAR(64)  NOT NULL COMMENT 'نام تنظیم',
  `value`           TEXT         NOT NULL COMMENT 'مقدار (JSON یا متن)',
  `updated_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `updated_by`      INT UNSIGNED DEFAULT NULL COMMENT 'fk_users.id',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_scope_key` (`scope`, `key_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='تنظیمات سرور (قفل دوره، نرخ ارز، ...)';

-- ردیف پیش‌فرض برای قفل دوره: خالی = بدون قفل
INSERT INTO `fk_settings` (`scope`, `key_name`, `value`) VALUES
  ('global', 'fiscal_lock_until', ''),
  ('global', 'fiscal_lock_note', ''),
  ('global', 'fiscal_lock_set_by', ''),
  ('global', 'fiscal_lock_set_at', '');

SET FOREIGN_KEY_CHECKS = 1;

-- =====================================================================
--  راهنمای سریع
-- =====================================================================
-- • ساخت اولین کاربر مدیر (پس از import این schema):
--     php -r "echo password_hash('رمز_شما', PASSWORD_BCRYPT);"
--   سپس:
--     INSERT INTO fk_users (username, name, password_hash, role, active, must_change_password)
--     VALUES ('admin', 'مدیر سیستم', '<هش>', 'admin', 1, 1);
--
-- • به‌جای دستی: install.php را اجرا کنید — رمز را از شما می‌گیرد و کاربر
--   admin را با پرچم must_change_password=1 می‌سازد.
--
-- • افزودن کاربر جدید:
--     INSERT INTO fk_users (username, name, password_hash, role, active)
--     VALUES ('user1', 'کاربر یک', '<هش>', 'accountant', 1);
--
-- • مشاهده تعداد رکوردها به تفکیک موجودیت:
--     SELECT entity, COUNT(*) FROM fk_records WHERE deleted=0 GROUP BY entity;
--
-- • پاک‌سازی توکن‌های منقضی:
--     DELETE FROM fk_tokens WHERE expires_at < NOW();
-- =====================================================================
