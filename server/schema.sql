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
  `id`            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username`      VARCHAR(64)  NOT NULL,
  `name`          VARCHAR(120) NOT NULL DEFAULT '',
  `password_hash` VARCHAR(255) NOT NULL,
  `role`          ENUM('admin','accountant','warehouse','sales','viewer') NOT NULL DEFAULT 'viewer',
  `email`         VARCHAR(160) DEFAULT NULL,
  `active`        TINYINT(1)   NOT NULL DEFAULT 1,
  `last_login_at` DATETIME     DEFAULT NULL,
  `login_count`   INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='کاربران مجاز API';

-- کاربر پیش‌فرض: admin / Faktoryar@1404  (حتماً پس از نصب تغییر دهید)
INSERT INTO `fk_users` (`username`, `name`, `password_hash`, `role`, `active`) VALUES
('admin', 'مدیر سیستم', '$2b$11$XRhTf7fOkVM/yHCkuhegmudtljOvQJEeNf8Ds2mHX6XffN9SBmB7C', 'admin', 1),
('accountant', 'حسابدار', '$2b$11$XRhTf7fOkVM/yHCkuhegmudtljOvQJEeNf8Ds2mHX6XffN9SBmB7C', 'accountant', 1);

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

SET FOREIGN_KEY_CHECKS = 1;

-- =====================================================================
--  راهنمای سریع
-- =====================================================================
-- • تغییر رمز کاربر پیش‌فرض (در PHP):
--     php -r "echo password_hash('رمز_جدید', PASSWORD_BCRYPT);"
--   سپس:
--     UPDATE fk_users SET password_hash='...' WHERE username='admin';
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
