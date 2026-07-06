<?php
/**
 * فاکتوریار — ابزار خط فرمان برای تولید هش گذرواژه و کلیدهای تصادفی
 *
 * استفاده:
 *   php make-password.php                     → یک گذرواژه تصادفی + هش آن
 *   php make-password.php "MyPass123"         → هش گذرواژه داده‌شده
 *   php make-password.php --key               → تولید کلید API تصادفی (۶۴ نویسه)
 *   php make-password.php --verify "pass" "hash"
 */

declare(strict_types=1);

$arg = $argv[1] ?? '';

if ($arg === '--key') {
    echo "API_KEY      : " . bin2hex(random_bytes(32)) . PHP_EOL;
    echo "TOKEN_SECRET : " . bin2hex(random_bytes(32)) . PHP_EOL;
    exit(0);
}

if ($arg === '--verify') {
    $pass = $argv[2] ?? '';
    $hash = $argv[3] ?? '';
    echo password_verify($pass, $hash) ? "✓ گذرواژه با هش مطابقت دارد" . PHP_EOL : "✗ مطابقت ندارد" . PHP_EOL;
    exit(0);
}

if ($arg === '' || $arg === '--random') {
    $alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*';
    $pass = '';
    for ($i = 0; $i < 16; $i++) {
        $pass .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    }
    echo 'گذرواژه پیشنهادی : ' . $pass . PHP_EOL;
} else {
    $pass = $arg;
}

echo 'هش (bcrypt)   : ' . password_hash($pass, PASSWORD_BCRYPT, ['cost' => 11]) . PHP_EOL;
echo PHP_EOL . 'برای به‌روزرسانی در phpMyAdmin:' . PHP_EOL;
echo "  UPDATE fk_users SET password_hash='<هش بالا>' WHERE username='admin';" . PHP_EOL;
