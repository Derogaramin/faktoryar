/**
 * فاکتوریار — نمای ۴۰۴ و درباره سامانه
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { card, btn, pageHeader, L } from '../ui/components.js';
import { navigate } from '../router.js';
import { NAV } from '../ui/layout.js';
import { APP_VERSION } from '../data/store.js';
import { settings, countAll } from '../data/db.js';
import { storageInfo } from '../data/store.js';

const E = escapeHtml;

export default function notFound(params = {}, key = '') {
  const route = typeof params === 'string' ? params : (key || '');
  const page = h('div.page');
  page.appendChild(card('بخش یافت نشد', h('div.empty', {
    html: `<div class="empty-ic">${icon('alert', 46)}</div>
      <h2>مسیر «${E(route || '—')}» وجود ندارد</h2>
      <p class="mut">ممکن است نشانی را اشتباه وارد کرده باشید یا این بخش تغییر نام داده باشد.</p>`,
  }), {
    actions: [
      btn('داشبورد', { icon: 'dashboard', variant: 'primary', onClick: () => navigate('dashboard') }),
      btn('راهنما', { icon: 'book', variant: 'soft', onClick: () => navigate('guide') }),
    ],
  }));

  const grid = h('div.quick-grid');
  NAV.flatMap(g => g.items).slice(0, 14).forEach(it => {
    const b = h('button.quick-item', { type: 'button', onclick: () => navigate(it.key) });
    b.innerHTML = `<span class="qi-ic">${icon(it.icon, 20)}</span><span>${E(it.label)}</span>`;
    grid.appendChild(b);
  });
  page.appendChild(card('رفتن به بخش‌های سامانه', grid));
  return page;
}

export async function aboutView() {
  const st = settings();
  const info = storageInfo();
  const counts = countAll();

  const page = h('div.page');
  page.appendChild(pageHeader('درباره فاکتوریار', {
    icon: 'info',
    subtitle: 'سامانه حسابداری خرید، فروش، تولید و انبار — نسخه ' + L(APP_VERSION),
    breadcrumb: ['سامانه', 'درباره'],
    actions: [btn('راهنمای کاربری', { icon: 'book', variant: 'primary', onClick: () => navigate('guide') })],
  }));

  page.appendChild(card('معرفی', h('div.doc-content', {
    html: `
    <p><b>فاکتوریار</b> یک وب‌اپلیکیشن کامل حسابداری کسب‌وکارهای کوچک و متوسط است که <b>بدون نیاز به سرور</b> و به‌صورت کاملاً محلی در مرورگر اجرا می‌شود.
    تمام داده‌ها در حافظه محلی مرورگر (<code>localStorage</code>) نگهداری می‌شوند و در صورت نیاز از طریق لایه <b>PHP + MySQL</b> با سرور همگام‌سازی می‌گردند.</p>

    <h3>امکانات کلیدی</h3>
    <ul>
      <li>🧾 صدور فاکتور فروش، خرید، مرجوعی و پیش‌فاکتور با محاسبه دقیق تخفیف و مالیات بر ارزش افزوده</li>
      <li>📦 مدیریت چند انباره، رسید و حواله، انتقال بین انبارها، انبارگردانی و کاردکس کالا</li>
      <li>🏭 مدیریت تولید با فرمول ساخت (BOM)، مصرف مواد، سربار و محاسبه بهای تمام‌شده</li>
      <li>💰 بهایابی انبار به روش <b>میانگین موزون متحرک</b></li>
      <li>📊 گزارش‌های سود و زیان، فروش، خرید، موجودی، حساب اشخاص، سن مطالبات، مالیات و گردش نقدی</li>
      <li>🖨 چاپ و خروجی PDF فاکتور و گزارش‌ها در قطع‌های A4، A5 و رسید حرارتی ۸ سانتی‌متری</li>
      <li>🔁 ورود و خروج داده در قالب <b>JSON، CSV، Excel و XML</b> (شامل XML صورتحساب)</li>
      <li>🌙 تم روز و شب، فونت فارسی وزیرمتن، تقویم شمسی، ارقام فارسی و رابط کاملاً راست‌به‌چپ</li>
      <li>☁️ همگام‌سازی اختیاری با سرور PHP و پشتیبان‌گیری ابری</li>
    </ul>

    <h3>فناوری‌ها</h3>
    <ul>
      <li>جاوااسکریپت خالص (ES Modules) بدون فریم‌ورک و بدون مرحله ساخت</li>
      <li>CSS با توکن‌های طراحی و پشتیبانی از تم روشن/تاریک</li>
      <li>کتابخانه‌های محلی: jsPDF، html2canvas، SheetJS (خروجی اکسل)، فونت وزیرمتن</li>
      <li>سمت سرور: PHP 8+ با PDO و MySQL/MariaDB (قابل مدیریت با phpMyAdmin)</li>
    </ul>

    <blockquote>این نرم‌افزار به‌صورت «همان‌گونه که هست» ارائه می‌شود. پیش از استفاده عملیاتی، حتماً <b>پشتیبان‌گیری منظم</b> انجام دهید و صحت گزارش‌ها را با دفاتر خود تطبیق دهید.</blockquote>
    `,
  })));

  page.appendChild(card('اطلاعات فنی و وضعیت سامانه', h('div.kv-list', {
    html: [
      ['نسخه برنامه', L(APP_VERSION)],
      ['نسخه ساختار داده', L(st.meta?.schemaVersion || 1)],
      ['حالت اجرا', st.server?.enabled ? 'متصل به سرور' : 'کاملاً محلی (localStorage)'],
      ['شناسه دستگاه', `<span class="mono small" dir="ltr">${E((st.server?.deviceId || '').slice(0, 22))}</span>`],
      ['حجم داده', info.appSizeText],
      ['مصرف سهمیه مرورگر', L(Math.round(info.percent)) + '٪ از ~۵ مگابایت'],
      ['تعداد کالاها', L(counts.products || 0)],
      ['تعداد اسناد', L(counts.documents || 0)],
      ['گردش‌های انبار', L(counts.movements || 0)],
      ['تراکنش‌های مالی', L(counts.finance || 0)],
      ['برگه‌های تولید', L(counts.production || 0)],
      ['آخرین به‌روزرسانی', new Date((st.meta?.updatedAt) || Date.now()).toLocaleString('fa-IR')],
    ].map(([k, v]) => `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`).join(''),
  })));

  page.appendChild(card('اجزای سامانه', h('div.doc-content', {
    html: `<table>
      <thead><tr><th>ماژول</th><th>مسیر</th><th>نقش</th></tr></thead>
      <tbody>
        <tr><td>لایه ذخیره‌سازی</td><td><code>data/store.js</code></td><td>تنها ماژول دارای دسترسی به localStorage + پشتیبان چرخشی</td></tr>
        <tr><td>لایه داده</td><td><code>data/db.js</code></td><td>CRUD عمومی، رویدادها، شماره‌گذاری اسناد، گزارش عملیات</td></tr>
        <tr><td>دامنه انبار</td><td><code>domain/inventory.js</code></td><td>گردش کالا، بهایابی میانگین موزون، انتقال و انبارگردانی</td></tr>
        <tr><td>دامنه اسناد</td><td><code>domain/documents.js</code></td><td>چرخه حیات فاکتور: پیش‌نویس → تأیید → ابطال</td></tr>
        <tr><td>دامنه مالی</td><td><code>domain/finance.js</code></td><td>دریافت/پرداخت/هزینه، مانده اشخاص، سن مطالبات</td></tr>
        <tr><td>دامنه تولید</td><td><code>domain/production.js</code></td><td>برگه تولید، BOM، بهای تمام‌شده</td></tr>
        <tr><td>گزارش‌ها</td><td><code>reports/index.js</code></td><td>سود و زیان، فروش، خرید، موجودی، تولید، داشبورد</td></tr>
        <tr><td>خدمات</td><td><code>services/*.js</code></td><td>ورود/خروج داده، چاپ و PDF، اتصال سرور</td></tr>
        <tr><td>رابط کاربری</td><td><code>ui/*.js</code> و <code>views/*.js</code></td><td>اجزا، پوسته، تم و نماهای هر بخش</td></tr>
        <tr><td>سمت سرور</td><td><code>server/*.php</code></td><td>REST API، احراز هویت، همگام‌سازی و پشتیبان‌گیری</td></tr>
      </tbody></table>`,
  })));

  return page;
}
