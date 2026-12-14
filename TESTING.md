<div dir="rtl">

# 🧪 راهنمای آزمون (TESTING)

این سند راهنمای کامل آزمون‌های پروژه **فاکتوریار** است.

---

## 📋 فهرست آزمون‌ها

| فرمان | توضیح | تعداد آزمون | زمان اجرا |
|-------|-------|-------------|-----------|
| `bash tests/syntax.sh` | بررسی نحو همه ماژول‌های JS | — | ~۲ ثانیه |
| `node tests/run-tests.mjs` | آزمون‌های هسته | ۱۰۰۳ | ~۵ ثانیه |
| `node tests/smoke.mjs` | آزمون دود رابط کاربری (jsdom) | ۸۱ | ~۸ ثانیه |
| `node tests/e2e.mjs` | آزمون E2E (Puppeteer) | ۱۲ | ~۳۰ ثانیه |
| `node tests/php/run-integration.mjs` | آزمون یکپارچه‌سازی PHP | ۲۴ | ~۱۰ ثانیه |
| `bash tests/run-all.sh` | اجرای همه (به‌جز E2E) | ~۴۵۷ | ~۲۵ ثانیه |
| `tests/test.html` | اجرای آزمون‌ها در مرورگر | ۱۰۰۰+۵۳ | — |

---

## 🚀 اجرای سریع

```bash
# اجرای همه آزمون‌ها
bash tests/run-all.sh

# فقط آزمون هسته
node tests/run-tests.mjs

# فقط آزمون دود
node tests/smoke.mjs

# فقط بررسی نحو
bash tests/syntax.sh

# آزمون E2E (نیازمند Puppeteer)
node tests/e2e.mjs

# تولید پیش‌نمایش ایستا
node tests/smoke.mjs --preview
```

---

## 📂 ساختار پوشه آزمون

```
tests/
├── core-tests.js       # پیاده‌سازی آزمون‌های هسته (۱۰۰۰ آزمون)
├── run-tests.mjs       # اجراگر آزمون‌های هسته
├── smoke.mjs           # آزمون دود رابط (jsdom)
├── e2e.mjs             # آزمون E2E (Puppeteer)
├── test.html           # رابط گرافیکی مرورگر
├── run-all.sh          # اجرای همه
├── syntax.sh           # بررسی نحو
└── php/                # آزمون‌های PHP
    ├── auth-tests.php
    ├── fake-db.php
    ├── integration-config.php
    ├── run-integration.mjs
    └── sqlite-db.php
```

---

## 📊 پوشش آزمونی

### حوزه‌های پوشش‌داده‌شده در آزمون هسته

| حوزه | تعداد آزمون | نمونه |
|------|-------------|-------|
| تقویم جلالی | ~۲۰ | تبدیل، اعتبارسنجی، نگهبان دامنه |
| اعداد فارسی | ~۱۰ | تبدیل، ارقام، مبلغ به حروف |
| CSV/XML | ~۱۵ | تجزیه، ساخت، نگاشت ستون |
| فاکتور فروش | ~۲۵ | تخفیف، مالیات، مانده |
| فاکتور خرید | ~۲۰ | بهایابی، مرجوعی |
| انبار | ~۳۰ | رسید، حواله، انتقال، انبارگردانی |
| بهایابی | ~۱۵ | میانگین موزون، بهای تمام‌شده |
| اسناد | ~۲۰ | ثبت، ویرایش، حذف، قفل دوره |
| مالی | ~۲۵ | دریافت، پرداخت، هزینه |
| چک‌ها | ~۲۰ | ثبت، وصول، برگشت |
| تولید | ~۱۵ | BOM، ضایعات، بهای واحد |
| دارایی ثابت | ~۱۵ | استهلاک، فروش دارایی |
| گزارش‌ها | ~۳۰ | سود و زیان، گردش، ترازنامه |
| بارکد Code128 | ~۱۰ | رمزگذاری، رمزگشایی |
| سطح دسترسی | ~۱۵ | نقش‌ها، مسیرهای مجاز |
| قالب‌های چاپ | ~۲۰ | فاکتور، رسید، گزارش |
| SHA-256/PIN | ~۱۰ | هش، نمک، اعتبارسنجی |
| سامانه مؤدیان | ~۱۰ | ارسال، دریافت |
| نگهبان تقویم | ~۹ | تاریخ نامعتبر، جلوگیری کرش |
| پشتیبان | ~۱۵ | JSON، XML، بازیابی |
| سناریوی یکپارچه | ~۱۰ | داده نمونه ۶ ماهه |
| **جمع** | **۱۰۰۰** | — |

### حوزه‌های پوشش‌داده‌شده در آزمون دود

| حوزه | تعداد آزمون |
|------|-------------|
| رندر همه نماها | ۲۵ |
| داشبورد چهار نقش | ۴ |
| قالب‌های چاپ | ۸ |
| بازکردن فرم‌های CRUD | ۶ |
| تقویم تعاملی | ۳ |
| مرکز یادآورها | ۲ |
| گزارش مقایسه‌ای | ۲ |
| سایر | ۳ |
| **جمع** | **۵۳** |

---

## 🛠 نوشتن آزمون جدید

### آزمون هسته (در `tests/core-tests.js`)

```javascript
describe('domain/installments', () => {
  it('باید اقساط ماهانه را با بهره ساده محاسبه کند', () => {
    const installments = calcInstallments({
      principal: 12_000_000,
      months: 12,
      annualRate: 0.24,
    });
    assert.equal(installments.length, 12);
    assert.equal(installments[0].principal, 1_000_000);
    assert.equal(installments[0].interest, 240_000);
  });

  it('باید قسط معوق را شناسایی کند', () => {
    const overdue = getOverdueInstallments(loan, today);
    assert.equal(overdue.length, 2);
  });
});
```

### آزمون دود (در `tests/smoke.mjs`)

```javascript
describe('views/installments', () => {
  it('باید نمای اقساط را بدون خطا رندر کند', async () => {
    const dom = new JSDOM(`<!DOCTYPE html><div id="app"></div>`, { url: 'http://localhost/' });
    await renderView('installments', dom.window.document.getElementById('app'));
    const heading = dom.window.document.querySelector('h1');
    assert.ok(heading, 'عنوان باید رندر شود');
  });
});
```

### آزمون PHP (در `tests/php/`)

```php
<?php
// tests/php/installments-tests.php
declare(strict_types=1);
require __DIR__ . '/integration-config.php';

use Faktoryar\Tests\FakeDB;

$db = new FakeDB();
$db->installSchema();

// آزمون: اندپوینت اقساط باید ۲۰۰ برگرداند
$response = $api->handle('GET', '/installments', ['loan_id' => 1]);
assert($response->status === 200);
assert(is_array($response->body));
echo "✓ installments endpoint test passed\n";
```

---

## 🎯 قرارداد آزمون

### نام‌گذاری
- **توضیح** (describe): مسیر ماژول (مثل `domain/cheques`).
- **مورد** (it): شروع با فعل «باید» + توصیف رفتار مورد انتظار به فارسی.

### ساختار
- **ترتیب** (Arrange): داده و پیش‌نیاز.
- **اقدام** (Act): فراخوانی تابع.
- **اعلام** (Assert): بررسی نتیجه.

### اصول
- **خالص**: هر آزمون مستقل است؛ به آزمون دیگر وابسته نیست.
- **سریع**: هر آزمون کمتر از ۱۰۰ میلی‌ثانیه.
- **خوانا**: نام آزمون باید رفتار را توصیف کند.
- **تک‌هدف**: هر آزمون فقط یک رفتار را بررسی می‌کند.

---

## 🐛 رفع اشکال آزمون‌ها

### آزمون ناموفق

```bash
# اجرای فقط یک توضیح
node tests/run-tests.mjs --grep "domain/cheques"

# اجرای با خروجی پرحرف
node tests/run-tests.mjs --verbose
```

### خطاهای رایج

| خطا | دلیل | راه‌حل |
|-----|------|--------|
| `ReferenceError: X is not defined` | import نکرده‌اید | `import` را در ابتدای فایل اضافه کنید |
| `AssertionError: expected 5 but got 4` | منطق آزمون یا کد اشکال دارد | هر دو را بررسی کنید |
| `TypeError: ... is not a function` | ماژول صادر نشده | `export` را در ماژول بررسی کنید |
| `Timeout` | آزمون خیلی کند است | بهینه‌سازی یا افزایش timeout |

---

## 🔄 یکپارچه‌سازی مستمر (CI)

در آینده، GitHub Actions برای اجرای خودکار آزمون‌ها روی هر PR اضافه خواهد شد.
تا آن زمان، لطفاً پیش از PR، `bash tests/run-all.sh` را محلی اجرا کنید و
مطمئن شوید همه سبزند.

---

## 📈 پوشش کد

برای مشاهده پوشش کد:

```bash
# نصب c8
npm install -g c8

# اجرای آزمون با پوشش
c8 node tests/run-tests.mjs

# مشاهده گزارش
open coverage/index.html
```

هدف: حداقل ۸۰٪ پوشش برای ماژول‌های دامنه.

</div>

---

© ۱۴۰۵ [Derogaramin](https://github.com/Derogaramin) — مجوز MIT
