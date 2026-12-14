/**
 * فاکتوریار — تنظیمات سامانه
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { settings, setSettings, repo, query, log } from '../data/db.js';
import { money, toNumber } from '../utils/numbers.js';
import { jFormat, todayJ } from '../utils/jalaali.js';
import { pageHeader, card, btn, notify, formBuilder, tabs, L, confirmDialog, emptyState } from '../ui/components.js';
import { applyTheme, ACCENTS, setAccent, setDensity, setFontSize, toggleTheme, currentMode } from '../ui/theme.js';
import { applySettingsToUI } from '../app.js';
import { UNITS } from '../data/defaults.js';
import { compressImage, pickFileBinary } from '../utils/files.js';
import { uploadCloudBackup, downloadCloudBackup } from '../services/cloud-backup.js';

const E = escapeHtml;

const SECTIONS = [
  { key: 'company', label: 'اطلاعات شرکت', icon: 'building' },
  { key: 'locale', label: 'زبان، ارز و اعداد', icon: 'percent' },
  { key: 'tax', label: 'مالیات', icon: 'percent' },
  { key: 'numbering', label: 'شماره‌گذاری اسناد', icon: 'list' },
  { key: 'print', label: 'قالب چاپ و فاکتور', icon: 'print' },
  { key: 'inventory', label: 'انبار و بهایابی', icon: 'box' },
  { key: 'reminders', label: 'یادآورها', icon: 'clock' },
  { key: 'theme', label: 'ظاهر و تم', icon: 'sun' },
  { key: 'backup', label: 'پشتیبان‌گیری', icon: 'cloud' },
  { key: 'security', label: 'امنیت و کاربران', icon: 'lock' },
];

export default async function settingsView(params = {}) {
  let active = params.tab || 'company';
  const page = h('div.page');

  page.appendChild(pageHeader('تنظیمات سامانه', {
    icon: 'settings',
    subtitle: 'پیکربندی اطلاعات شرکت، محاسبات، چاپ، ظاهر و پشتیبان‌گیری',
    breadcrumb: ['سامانه', 'تنظیمات'],
    actions: [btn('پیش‌نمایش فاکتور نمونه', { icon: 'print', variant: 'soft', onClick: previewSampleInvoice })],
  }));

  page.appendChild(tabs(SECTIONS.map(s => ({ key: s.key, label: s.label, icon: s.icon })), active, k => { active = k; render(); }));
  const holder = h('div');
  page.appendChild(holder);

  function render() {
    holder.innerHTML = '';
    const builder = BUILDERS[active] || BUILDERS.company;
    holder.appendChild(builder());
  }

  /* ---------- سازنده فرم عمومی ---------- */
  function settingsForm({ title, subtitle, fields, values, onSave, columns = 2, extra = null, saveLabel = 'ذخیره تنظیمات' }) {
    const fb = formBuilder(fields, values, { columns });
    const body = h('div', {}, [
      subtitle ? h('div.tip-box', { html: `${icon('info', 17)}<div>${subtitle}</div>`, style: 'margin-bottom:14px' }) : null,
      fb.root,
      extra,
    ]);
    return card(title, body, {
      actions: [
        btn('بازنشانی به پیش‌فرض', { icon: 'refresh', variant: 'ghost', onClick: async () => { const ok = await confirmDialog({ title: 'بازنشانی', message: 'مقادیر این بخش به حالت پیش‌فرض برگردد؟', danger: true, confirmText: 'بازنشانی' }); if (ok && onSave) onSave(null, true); } }),
        btn(saveLabel, { icon: 'save', variant: 'primary', onClick: () => {
          const errs = fb.validate();
          if (errs) { notify.error(errs[0].msg); return; }
          onSave(fb.getValues());
        } }),
      ],
    });
  }

  const BUILDERS = {
    /* ---------- اطلاعات شرکت ---------- */
    company() {
      const st = settings();
      const c = st.company;
      const logoPrev = h('div.img-prev', { html: c.logo ? `<img src="${c.logo}" alt="لوگو"/>` : '<span>بدون لوگو</span>', style: 'width:110px;height:110px' });
      const stampPrev = h('div.img-prev', { html: c.stamp ? `<img src="${c.stamp}" alt="مهر"/>` : '<span>بدون مهر</span>', style: 'width:110px;height:110px' });

      const logoActions = h('div.img-actions', {}, [
        btn('انتخاب لوگو', { icon: 'upload', size: 'sm', variant: 'soft', onClick: async () => {
          try {
            const f = await pickFileBinary('image/*');
            if (!f) return;
            const data = await compressImage(f.dataUrl, 360);
            logoPrev.innerHTML = `<img src="${data}" alt="لوگو"/>`;
            logoPrev.dataset.value = data;
            notify.success('لوگو بارگذاری شد — ذخیره را بزنید');
          } catch (e) { notify.error(e.message); }
        } }),
        btn('حذف', { icon: 'trash', size: 'sm', variant: 'ghost', onClick: () => { logoPrev.innerHTML = '<span>بدون لوگو</span>'; logoPrev.dataset.value = ''; } }),
      ]);
      const stampActions = h('div.img-actions', {}, [
        btn('انتخاب مهر/امضا', { icon: 'upload', size: 'sm', variant: 'soft', onClick: async () => {
          try {
            const f = await pickFileBinary('image/*');
            if (!f) return;
            const data = await compressImage(f.dataUrl, 360);
            stampPrev.innerHTML = `<img src="${data}" alt="مهر"/>`;
            stampPrev.dataset.value = data;
            notify.success('مهر بارگذاری شد — ذخیره را بزنید');
          } catch (e) { notify.error(e.message); }
        } }),
        btn('حذف', { icon: 'trash', size: 'sm', variant: 'ghost', onClick: () => { stampPrev.innerHTML = '<span>بدون مهر</span>'; stampPrev.dataset.value = ''; } }),
      ]);

      return settingsForm({
        title: 'اطلاعات شرکت (در سربرگ فاکتور چاپ می‌شود)',
        subtitle: 'این اطلاعات در بالای فاکتور، گزارش‌ها و فایل‌های خروجی نمایش داده می‌شود. شناسه ملی و کد اقتصادی برای صورتحساب‌های رسمی الزامی است.',
        columns: 2,
        fields: [
          { name: 'name', label: 'نام تجاری / برند', required: true, full: true },
          { name: 'legalName', label: 'نام حقوقی (ثبتی)', full: true },
          { name: 'nationalId', label: 'شناسه ملی شرکت' },
          { name: 'economicCode', label: 'کد اقتصادی' },
          { name: 'regNo', label: 'شماره ثبت' },
          { name: 'phone', label: 'تلفن' },
          { name: 'mobile', label: 'تلفن همراه' },
          { name: 'fax', label: 'دورنگار' },
          { name: 'email', label: 'ایمیل' },
          { name: 'website', label: 'وب‌سایت' },
          { name: 'postalCode', label: 'کد پستی' },
          { name: 'slogan', label: 'شعار / متن تبلیغاتی' },
          { name: 'address', label: 'نشانی کامل', type: 'textarea', full: true, rows: 2 },
        ],
        values: { ...c },
        extra: h('div.grid-2', { style: 'margin-top:16px' }, [
          h('div.field', {}, [h('label', { text: 'لوگو' }), logoPrev, logoActions]),
          h('div.field', {}, [h('label', { text: 'مهر و امضا' }), stampPrev, stampActions]),
        ]),
        onSave: (v) => {
          if (!v) { notify.info('بازنشانی انجام نشد — مقادیر پیش‌فرض در کد تعریف شده‌اند'); return; }
          setSettings({ company: { ...v, logo: logoPrev.dataset.value !== undefined ? logoPrev.dataset.value : c.logo, stamp: stampPrev.dataset.value !== undefined ? stampPrev.dataset.value : c.stamp } });
          log('ویرایش تنظیمات شرکت', 'settings', '', v.name);
          applySettingsToUI();
          notify.success('اطلاعات شرکت ذخیره شد');
        },
      });
    },

    /* ---------- زبان و ارز ---------- */
    locale() {
      const l = settings().locale;
      return settingsForm({
        title: 'زبان، واحد پول و نمایش اعداد',
        subtitle: 'نمایش ارقام فارسی یا لاتین، واحد پول و تعداد ارقام اعشار در همه بخش‌های سامانه اعمال می‌شود.',
        fields: [
          { name: 'currency', label: 'واحد پول (نمایشی)', type: 'select', options: [{ id: 'تومان', label: 'تومان' }, { id: 'ریال', label: 'ریال' }, { id: 'هزار تومان', label: 'هزار تومان' }], valueKey: 'id', labelKey: 'label' },
          { name: 'displayUnit', label: 'واحد محاسباتی', type: 'select', options: [{ id: 'toman', label: 'تومان (مقادیر را تومان وارد می‌کنم)' }, { id: 'rial', label: 'ریال' }], valueKey: 'id', labelKey: 'label' },
          { name: 'faDigits', label: 'نمایش ارقام', type: 'select', options: [{ id: 'true', label: 'فارسی (۱۲۳۴۵۶۷۸۹۰)' }, { id: 'false', label: 'لاتین (1234567890)' }], valueKey: 'id', labelKey: 'label' },
          { name: 'decimals', label: 'ارقام اعشار مبلغ', type: 'number', localized: false },
          { name: 'roundTo', label: 'گردکردن به ضریب', type: 'number', localized: false, hint: 'مثلاً ۱۰ یعنی گرد به نزدیک‌ترین ۱۰ تومان' },
          { name: 'wordsInAmount', label: 'نمایش مبلغ به حروف', type: 'switch', onLabel: 'در فاکتور چاپی نمایش داده شود' },
          { name: 'fiscalYear', label: 'سال مالی جاری', type: 'number', localized: false, hint: 'برای شماره‌گذاری اسناد' },
          { name: 'startMonth', label: 'ماه شروع سال مالی', type: 'number', localized: false },
          { name: 'lockUntil', label: 'قفل دوره مالی تا تاریخ', type: 'date', full: true, hint: 'تا این تاریخ هیچ ثبت/ویرایش/ابطالی مجاز نیست (برای بستن حساب‌ها). خالی = بدون قفل' },
        ],
        values: { ...l, faDigits: String(l.faDigits !== false), wordsInAmount: !!l.wordsInAmount, fiscalYear: settings().fiscal.year, startMonth: settings().fiscal.startMonth, lockUntil: settings().fiscal.lockUntil || '' },
        onSave: (v) => {
          setSettings({
            locale: { ...v, faDigits: v.faDigits === 'true' || v.faDigits === true, wordsInAmount: !!v.wordsInAmount, decimals: toNumber(v.decimals), roundTo: toNumber(v.roundTo) || 1 },
            fiscal: { year: toNumber(v.fiscalYear) || todayJ().jy, startMonth: toNumber(v.startMonth) || 1, lockUntil: v.lockUntil || '' },
          });
          applySettingsToUI();
          log('ویرایش تنظیمات زبان/ارز', 'settings', '', v.currency);
          notify.success('تنظیمات ذخیره شد');
          render();
        },
      });
    },

    /* ---------- مالیات ---------- */
    tax() {
      const t = settings().tax;
      return settingsForm({
        title: 'مالیات بر ارزش افزوده',
        subtitle: 'نرخ پیش‌فرض برای کالاهای جدید. در هر ردیف فاکتور نیز قابل تغییر است.',
        columns: 2,
        fields: [
          { name: 'vatEnabled', label: 'محاسبه مالیات', type: 'switch', onLabel: 'فعال است' },
          { name: 'vatRate', label: 'نرخ پیش‌فرض (٪)', type: 'number', localized: false, required: true },
          { name: 'vatName', label: 'عنوان در فاکتور', full: true },
          { name: 'roundVat', label: 'گردکردن مالیات', type: 'switch', onLabel: 'به نزدیک‌ترین واحد پول' },
        ],
        values: { ...t, vatEnabled: !!t.vatEnabled, roundVat: t.roundVat !== false },
        onSave: v => {
          setSettings({ tax: { ...v, vatEnabled: !!v.vatEnabled, vatRate: toNumber(v.vatRate), roundVat: !!v.roundVat } });
          log('ویرایش تنظیمات مالیات', 'settings', '', v.vatRate + '%');
          notify.success('تنظیمات مالیات ذخیره شد');
          render();
        },
      });
    },

    /* ---------- شماره‌گذاری ---------- */
    numbering() {
      const st = settings();
      const types = [
        ['sale', 'فاکتور فروش'], ['purchase', 'فاکتور خرید'], ['sale_return', 'مرجوعی فروش'],
        ['purchase_return', 'مرجوعی خرید'], ['proforma', 'پیش‌فاکتور'], ['production', 'برگه تولید'],
        ['receipt', 'رسید دریافت'], ['payment', 'حواله پرداخت'], ['expense', 'سند هزینه'],
      ];
      const rows = types.map(([key, label]) => {
        const cfg = st.numbering[key] || {};
        const counters = (query.all('counters') , st.numbering[key]);
        const seqInfo = Object.entries((st.countersCache || {}));
        return `<tr>
          <td class="l"><b>${E(label)}</b><div class="small mut">${E(key)}</div></td>
          <td><input class="inp num-pattern" data-k="${key}" data-f="pattern" value="${E(cfg.pattern || '')}" dir="ltr" style="text-align:left"></td>
          <td><input class="inp num-prefix" data-k="${key}" data-f="prefix" value="${E(cfg.prefix || '')}" style="max-width:90px"></td>
          <td><input class="inp num-pad" data-k="${key}" data-f="pad" value="${cfg.pad || 4}" style="max-width:70px;text-align:center"></td>
          <td class="c"><label class="switch"><input type="checkbox" class="num-reset" data-k="${key}" ${cfg.resetYearly !== false ? 'checked' : ''}><span class="slider"></span></label></td>
          <td class="c"><span class="badge b-primary mono" dir="ltr">${E(sampleNumber(cfg))}</span></td>
        </tr>`;
      }).join('');

      const table = h('div.dt-wrap', {
        html: `<div class="dt-scroll"><table class="dt">
          <thead><tr><th class="l">نوع سند</th><th class="l">الگو</th><th class="c">پیشوند</th><th class="c">ارقام</th><th class="c">شمارش سالانه</th><th class="c">نمونه</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
          <div class="tip-box" style="margin-top:12px">${icon('info', 17)}<div>
            متغیرهای قابل استفاده در الگو: <code>{year}</code> سال شمسی، <code>{month}</code> ماه، <code>{day}</code> روز، <code>{seq}</code> شمارنده، <code>{seq:5}</code> شمارنده با ۵ رقم، <code>{prefix}</code> پیشوند.
          </div></div>`,
      });

      function sampleNumber(cfg) {
        const j = todayJ();
        const pad = cfg.pad || 4;
        return String(cfg.pattern || '{prefix}-{year}-{seq}').replace(/\{(\w+)(?::(\d+))?\}/g, (_, n, w) => {
          if (n === 'year') return String(j.jy);
          if (n === 'month') return String(j.jm).padStart(2, '0');
          if (n === 'day') return String(j.jd).padStart(2, '0');
          if (n === 'prefix') return cfg.prefix || '';
          if (n === 'seq') return String(1).padStart(w ? +w : pad, '0');
          return '';
        });
      }

      return card('الگوی شماره‌گذاری اسناد', table, {
        actions: [btn('ذخیره الگوها', {
          icon: 'save', variant: 'primary',
          onClick: () => {
            const numbering = { ...settings().numbering };
            table.querySelectorAll('[data-k]').forEach(inp => {
              const k = inp.dataset.k, f = inp.dataset.f;
              if (!numbering[k]) numbering[k] = {};
              numbering[k][f] = f === 'pad' ? toNumber(inp.value) || 4 : inp.value;
            });
            table.querySelectorAll('.num-reset').forEach(inp => { numbering[inp.dataset.k].resetYearly = inp.checked; });
            setSettings({ numbering });
            log('ویرایش شماره‌گذاری اسناد', 'settings', '', '');
            notify.success('الگوهای شماره‌گذاری ذخیره شد');
            render();
          },
        })],
      });
    },

    /* ---------- چاپ ---------- */
    print() {
      const p = settings().print;
      return settingsForm({
        title: 'قالب چاپ و فاکتور',
        subtitle: 'تنظیمات برگه چاپی فاکتور، گزارش‌ها و رسیدها.',
        columns: 2,
        fields: [
          { name: 'paper', label: 'اندازه کاغذ پیش‌فرض', type: 'select', options: [{ id: 'A4', label: 'A4' }, { id: 'A5', label: 'A5' }, { id: '80mm', label: 'رسید حرارتی ۸ سانتی‌متری' }, { id: 'letter', label: 'Letter' }], valueKey: 'id', labelKey: 'label' },
          { name: 'copies', label: 'تعداد نسخه چاپی', type: 'number', localized: false },
          { name: 'showLogo', label: 'نمایش لوگو', type: 'switch', onLabel: 'بله' },
          { name: 'showStamp', label: 'نمایش مهر شرکت', type: 'switch', onLabel: 'بله' },
          { name: 'showSignature', label: 'نمایش محل امضا', type: 'switch', onLabel: 'بله' },
          { name: 'showBarcode', label: 'نمایش شناسه یکتا', type: 'switch', onLabel: 'بله' },
          { name: 'showTaxId', label: 'نمایش شناسه ملی و کد اقتصادی', type: 'switch', onLabel: 'بله' },
          { name: 'showAmountInWords', label: 'نمایش مبلغ به حروف', type: 'switch', onLabel: 'بله' },
          { name: 'showFooterText', label: 'نمایش متن پانویس', type: 'switch', onLabel: 'بله' },
          { name: 'footerText', label: 'متن پانویس فاکتور', type: 'textarea', full: true, rows: 2 },
          { name: 'legalText', label: 'متن حقوقی', type: 'textarea', full: true, rows: 2 },
        ],
        values: { ...p, showLogo: !!p.showLogo, showStamp: !!p.showStamp, showSignature: !!p.showSignature, showBarcode: !!p.showBarcode, showTaxId: !!p.showTaxId, showAmountInWords: !!p.showAmountInWords, showFooterText: !!p.showFooterText },
        extra: h('div.row-flex', { style: 'margin-top:14px' }, [
          btn('پیش‌نمایش فاکتور نمونه', { icon: 'eye', variant: 'soft', onClick: previewSampleInvoice }),
        ]),
        onSave: v => {
          setSettings({ print: { ...v, copies: toNumber(v.copies) || 1, showLogo: !!v.showLogo, showStamp: !!v.showStamp, showSignature: !!v.showSignature, showBarcode: !!v.showBarcode, showTaxId: !!v.showTaxId, showAmountInWords: !!v.showAmountInWords, showFooterText: !!v.showFooterText } });
          log('ویرایش تنظیمات چاپ', 'settings', '', v.paper);
          notify.success('تنظیمات چاپ ذخیره شد');
        },
      });
    },

    /* ---------- انبار و بهایابی ---------- */
    inventory() {
      const st = settings();
      const inv = st.inventory, cost = st.costing;
      return settingsForm({
        title: 'انبار، موجودی و بهایابی',
        subtitle: 'سیاست کنترل موجودی و روش محاسبه بهای تمام‌شده کالای فروش‌رفته.',
        columns: 2,
        fields: [
          { type: 'section', label: 'بهایابی' },
          { name: 'method', label: 'روش بهایابی', type: 'select', options: [{ id: 'movingAverage', label: 'میانگین موزون متحرک (پیشنهادی)' }, { id: 'fixed', label: 'بهای ثابت / استاندارد (قیمت خرید کالا)' }], valueKey: 'id', labelKey: 'label', full: true },
          { name: 'allowNegativeStock', label: 'موجودی منفی', type: 'switch', onLabel: 'مجاز باشد' },
          { name: 'blockOversell', label: 'جلوگیری از فروش بیش از موجودی', type: 'switch', onLabel: 'سند ثبت نشود' },
          { name: 'warnOversell', label: 'هشدار کسری موجودی', type: 'switch', onLabel: 'نمایش هشدار' },
          { type: 'section', label: 'عملیات انبار' },
          { name: 'defaultWarehouseId', label: 'انبار پیش‌فرض', type: 'select', options: repo.warehouses().map(w => ({ id: w.id, label: w.name })), valueKey: 'id', labelKey: 'label', placeholder: '— انتخاب —', full: true },
          { name: 'unit', label: 'واحد پیش‌فرض کالا', type: 'select', options: UNITS.map(u => ({ id: u, label: u })), valueKey: 'id', labelKey: 'label' },
          { name: 'lowStockAlert', label: 'هشدار نقطه سفارش در داشبورد', type: 'switch', onLabel: 'نمایش داده شود' },
          { name: 'showStockInForm', label: 'نمایش موجودی در فرم فاکتور', type: 'switch', onLabel: 'نمایش داده شود' },
        ],
        values: { ...inv, ...cost },
        onSave: v => {
          setSettings({
            inventory: {
              defaultWarehouseId: v.defaultWarehouseId, unit: v.unit || 'عدد',
              lowStockAlert: !!v.lowStockAlert, showStockInForm: !!v.showStockInForm,
              warnOversell: !!v.warnOversell, blockOversell: !!v.blockOversell,
            },
            costing: { method: v.method || 'movingAverage', allowNegativeStock: !!v.allowNegativeStock },
          });
          log('ویرایش تنظیمات انبار', 'settings', '', v.method);
          notify.success('تنظیمات انبار ذخیره شد');
          render();
        },
      });
    },

    /* ---------- یادآورها ---------- */
    reminders() {
      const r = settings().reminders || {};
      return settingsForm({
        title: 'یادآورها و سررسیدها',
        subtitle: 'یادآورها در زنگوله نوار بالا و داشبورد نمایش داده می‌شوند: چک‌های نزدیک سررسید/معوق، فاکتورهای سررسید گذشته، کالاهای رو به اتمام و یادآوری پشتیبان‌گیری.',
        columns: 2,
        fields: [
          { name: 'enabled', label: 'فعال‌بودن یادآورها', type: 'switch', onLabel: 'فعال' },
          { name: 'chequeDays', label: 'هشدار چک‌ها (چند روز پیش از سررسید)', type: 'number', localized: false },
          { name: 'invoiceDays', label: 'هشدار فاکتورهای سررسید (چند روز)', type: 'number', localized: false },
          { name: 'backupDays', label: 'یادآوری پشتیبان (چند روز پس از آخرین)', type: 'number', localized: false },
          { name: 'stockAlert', label: 'هشدار کالاهای رو به اتمام', type: 'switch', onLabel: 'نمایش داده شود' },
        ],
        values: { enabled: r.enabled !== false, chequeDays: r.chequeDays ?? 7, invoiceDays: r.invoiceDays ?? 7, backupDays: r.backupDays ?? 7, stockAlert: r.stockAlert !== false },
        onSave: v => {
          setSettings({ reminders: { enabled: !!v.enabled, chequeDays: toNumber(v.chequeDays) || 7, invoiceDays: toNumber(v.invoiceDays) || 7, backupDays: toNumber(v.backupDays) || 7, stockAlert: !!v.stockAlert } });
          log('ویرایش تنظیمات یادآورها', 'settings', '', '');
          notify.success('تنظیمات یادآورها ذخیره شد');
          render();
        },
      });
    },

    /* ---------- ظاهر ---------- */
    theme() {
      const t = settings().theme;
      const accents = h('div.accent-grid');
      ACCENTS.forEach(a => {
        const d = h('button.accent-dot' + (a.id.toLowerCase() === String(t.accent || '').toLowerCase() ? '.active' : ''), { type: 'button', title: a.name, style: `background:${a.id}`, onclick: () => { setAccent(a.id); notify.success('رنگ اصلی تغییر کرد: ' + a.name); render(); } });
        accents.appendChild(d);
      });

      const modeBox = h('div.row-flex', {}, [
        btn('تم روز', { icon: 'sun', variant: currentMode() === 'light' ? 'primary' : 'soft', onClick: () => { setSettings({ theme: { mode: 'light' } }); applyTheme({ mode: 'light' }); render(); } }),
        btn('تم شب', { icon: 'moon', variant: currentMode() === 'dark' ? 'primary' : 'soft', onClick: () => { setSettings({ theme: { mode: 'dark' } }); applyTheme({ mode: 'dark' }); render(); } }),
        btn('تغییر سریع', { icon: 'refresh', variant: 'ghost', onClick: () => { toggleTheme(); render(); } }),
      ]);

      const fontBox = h('div.row-flex', {}, [
        btn('کوچک‌تر', { size: 'sm', variant: 'soft', onClick: () => { setFontSize(Math.max(12, toNumber(t.fontSize) - 1)); render(); } }),
        h('span.badge', { text: 'اندازه فونت: ' + L(t.fontSize || 14) }),
        btn('بزرگ‌تر', { size: 'sm', variant: 'soft', onClick: () => { setFontSize(Math.min(19, toNumber(t.fontSize) + 1)); render(); } }),
      ]);

      const densityBox = h('div.btn-group', {}, [
        btn('فشرده', { size: 'sm', variant: t.density === 'compact' ? 'primary' : 'ghost', onClick: () => { setDensity('compact'); render(); } }),
        btn('معمولی', { size: 'sm', variant: !t.density || t.density === 'comfortable' ? 'primary' : 'ghost', onClick: () => { setDensity('comfortable'); render(); } }),
      ]);

      return card('ظاهر و تم', h('div.stack', { style: 'gap:18px' }, [
        settingRow('حالت نمایش', 'تم روشن برای محیط‌های پرنور و تم تیره برای کار در شب.', modeBox),
        settingRow('رنگ اصلی سامانه', 'رنگ دکمه‌ها، نمودارها و عناصر تأکیدی.', accents),
        settingRow('اندازه فونت', 'تأثیر بر همه متن‌های سامانه.', fontBox),
        settingRow('چگالی رابط', 'حالت فشرده فضای بیشتری برای جداول فراهم می‌کند.', densityBox),
        settingRow('پیش‌نمایش', 'نمونه‌ای از اجزای رابط با تنظیمات فعلی.', h('div', {
          html: `<div class="row-flex">
            <button class="btn btn-primary">دکمه اصلی</button>
            <button class="btn btn-soft">دکمه نرم</button>
            <button class="btn btn-outline">دکمه حاشیه‌دار</button>
            <span class="badge b-success">موفق</span><span class="badge b-warning">هشدار</span><span class="badge b-danger">خطر</span>
            <span>${money(1250000)}</span>
          </div>`,
        })),
      ]));
    },

    /* ---------- پشتیبان ---------- */
    backup() {
      const b = settings().backup;
      const cloud = settings().cloud || {};
      return h('div.stack', {}, [
        settingsForm({
          title: 'پشتیبان‌گیری خودکار',
          subtitle: 'داده‌ها در حافظه محلی مرورگر نگهداری می‌شوند؛ پشتیبان‌گیری منظم از آن‌ها ضروری است.',
          columns: 2,
          fields: [
            { name: 'autoBackup', label: 'پشتیبان‌گیری خودکار داخلی', type: 'switch', onLabel: 'فعال' },
            { name: 'autoBackupHours', label: 'فاصله زمانی (ساعت)', type: 'number', localized: false },
            { name: 'keepCount', label: 'تعداد نسخه نگهداری‌شده', type: 'number', localized: false },
            { name: 'remindHours', label: 'یادآوری پشتیبان‌گیری (ساعت)', type: 'number', localized: false },
          ],
          values: { ...b },
          onSave: v => {
            setSettings({ backup: { ...v, autoBackup: !!v.autoBackup, autoBackupHours: toNumber(v.autoBackupHours) || 24, keepCount: toNumber(v.keepCount) || 5, remindHours: toNumber(v.remindHours) || 168 } });
            log('ویرایش تنظیمات پشتیبان', 'settings', '', '');
            notify.success('تنظیمات پشتیبان‌گیری ذخیره شد');
          },
        }),
        renderCloudBackupSection(cloud),
      ]);
    },

    /* ---------- امنیت ---------- */
    security() {
      const s = settings().security;
      const users = query.all('users');
      return h('div.stack', {}, [
        settingsForm({
          title: 'ورود و دسترسی',
          subtitle: '⚠ در حالت «کاملاً محلی»، کنترل دسترسی فقط در سطح رابط کاربری است و داده در مرورگر قابل دسترسی می‌باشد. برای امنیت واقعی، لایه سرور PHP را فعال کنید.',
          columns: 2,
          fields: [
            { name: 'requireLogin', label: 'درخواست ورود هنگام شروع', type: 'switch', onLabel: 'فعال' },
            { name: 'lockMinutes', label: 'قفل خودکار پس از بی‌کاری (دقیقه)', type: 'number', localized: false, hint: 'صفر = غیرفعال' },
            { name: 'activeUserId', label: 'کاربر فعال', type: 'select', options: users.map(u => ({ id: u.id, label: `${u.name} (${u.role})` })), valueKey: 'id', labelKey: 'label', placeholder: '— کاربر محلی —' },
          ],
          values: { ...s },
          onSave: v => {
            setSettings({ security: { ...v, requireLogin: !!v.requireLogin, lockMinutes: toNumber(v.lockMinutes) } });
            log('ویرایش تنظیمات امنیت', 'settings', '', '');
            notify.success('ذخیره شد');
            render();
          },
        }),
        card('کاربران تعریف‌شده', users.length ? h('div.mini-list', {}, users.map(u => h('div.mini-item', {
          html: `<span class="mi-ic">${icon('user', 16)}</span>
                 <span class="mi-body"><b>${E(u.name)}</b><small>${E(u.username)} • نقش: ${E(u.role)}</small></span>
                 <span class="mi-side">${u.active === false ? '<span class="badge b-muted">غیرفعال</span>' : '<span class="badge b-success">فعال</span>'}</span>`,
        }))) : emptyState('کاربری تعریف نشده است'), {
          actions: [btn('مدیریت کاربران', { icon: 'lock', size: 'sm', variant: 'soft', onClick: () => navigateUsers() })],
        }),
      ]);
    },
  };

  function settingRow(title, desc, control) {
    return h('div.setting-row', {}, [
      h('div.sr-body', {}, [h('b', { text: title }), h('small', { text: desc })]),
      h('div.sr-ctrl', {}, [control]),
    ]);
  }

  /* ---------- پشتیبان‌گیری ابری (S3-compatible با رمزنگاری E2E) ---------- */
  function renderCloudBackupSection(cloud) {
    const collect = () => {
      const get = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
      const getChk = id => { const el = document.getElementById(id); return el ? el.checked : false; };
      return {
        endpoint: get('cloud-endpoint'),
        bucket: get('cloud-bucket'),
        accessKey: get('cloud-access-key'),
        secretKey: get('cloud-secret-key'),
        passphrase: get('cloud-passphrase'),
        auto: getChk('cloud-auto'),
      };
    };
    const saveCfg = (cfg) => {
      setSettings({ cloud: cfg });
      log('ویرایش تنظیمات پشتیبان ابری', 'settings', '', '');
    };
    return card('پشتیبان‌گیری ابری', h('div.stack', {}, [
      h('p.mut', { text: 'پشتیبان رمزنگاری‌شده‌ی end-to-end روی فضای ابری شما (S3-compatible). رمز رمزنگاری هرگز به سرور ارسال نمی‌شود — با PBKDF2 (۱۰۰٬۰۰۰ دور) به کلید AES-GCM تبدیل می‌شود.' }),
      h('div.field', {}, [
        h('label', { for: 'cloud-endpoint', text: 'نشانی S3' }),
        h('input.inp', { id: 'cloud-endpoint', type: 'url', placeholder: 'https://s3.amazonaws.com', value: cloud.endpoint || '', 'aria-label': 'نشانی S3' }),
      ]),
      h('div.field', {}, [
        h('label', { for: 'cloud-bucket', text: 'نام Bucket' }),
        h('input.inp', { id: 'cloud-bucket', type: 'text', placeholder: 'my-faktoryar-backups', value: cloud.bucket || '', 'aria-label': 'نام Bucket' }),
      ]),
      h('div.field', {}, [
        h('label', { for: 'cloud-access-key', text: 'کلید دسترسی (Access Key)' }),
        h('input.inp', { id: 'cloud-access-key', type: 'password', value: cloud.accessKey || '', 'aria-label': 'کلید دسترسی' }),
      ]),
      h('div.field', {}, [
        h('label', { for: 'cloud-secret-key', text: 'کلید مخفی (Secret Key)' }),
        h('input.inp', { id: 'cloud-secret-key', type: 'password', value: cloud.secretKey || '', 'aria-label': 'کلید مخفی' }),
      ]),
      h('div.field', {}, [
        h('label', { for: 'cloud-passphrase', text: 'رمز رمزنگاری (E2E)' }),
        h('input.inp', { id: 'cloud-passphrase', type: 'password', placeholder: 'رمزی که فقط شما می‌دانید', 'aria-label': 'رمز رمزنگاری' }),
      ]),
      h('div.field.row', {}, [
        h('label.switch', {}, [
          h('input', { type: 'checkbox', id: 'cloud-auto', checked: cloud.auto || false, 'aria-label': 'پشتیبان خودکار روزانه ابری' }),
          h('span.slider', {}),
          h('span.switch-label', { text: 'پشتیبان خودکار روزانه ابری' }),
        ]),
      ]),
      h('div.row.gap', {}, [
        btn('ذخیره تنظیمات', { size: 'sm', variant: 'primary', onClick: () => { saveCfg(collect()); notify.success('تنظیمات ابری ذخیره شد'); } }),
        btn('پشتیبان الان', { size: 'sm', variant: 'soft', onClick: async () => {
          const cfg = collect();
          if (!cfg.endpoint || !cfg.passphrase) { notify.error('نشانی S3 و رمز رمزنگاری الزامی است'); return; }
          try {
            const dbData = query.all ? null : null; // exportAll از io
            const io = await import('../services/io.js');
            const data = io.exportAll ? io.exportAll() : null;
            if (!data) { notify.error('داده‌ای برای پشتیبان نیست'); return; }
            const r = await uploadCloudBackup(data, cfg.passphrase, cfg.endpoint, cfg.bucket, cfg.accessKey, cfg.secretKey);
            const newCfg = { ...cfg, lastBackup: new Date().toISOString(), lastSize: r.size };
            saveCfg(newCfg);
            notify.success(`پشتیبان آپلود شد (${Math.round(r.size / 1024)}KB)`);
          } catch (e) { notify.error('خطا: ' + (e.message || e)); }
        } }),
        btn('بازیابی از ابر', { size: 'sm', variant: 'ghost', onClick: async () => {
          const cfg = collect();
          if (!cfg.endpoint || !cfg.passphrase) { notify.error('نشانی S3 و رمز رمزنگاری الزامی است'); return; }
          if (!await confirmDialog('بازیابی', 'داده‌ی فعلی با نسخه‌ی ابری جایگزین شود؟ این عمل قابل بازگشت نیست.')) return;
          try {
            const url = `${cfg.endpoint}/${cfg.bucket}/faktoryar-backup-latest.enc`;
            const data = await downloadCloudBackup(url, cfg.passphrase);
            const io = await import('../services/io.js');
            if (io.importAll) io.importAll(data);
            notify.success('بازیابی موفق — صفحه بارگذاری مجدد می‌شود');
            setTimeout(() => location.reload(), 1500);
          } catch (e) { notify.error('خطا: ' + (e.message || e)); }
        } }),
      ]),
      cloud.lastBackup ? h('p.hint', { text: `آخرین پشتیبان ابری: ${jFormat(new Date(cloud.lastBackup))} — ${cloud.lastSize ? Math.round(cloud.lastSize / 1024) + 'KB' : ''}` }) : null,
    ].filter(Boolean)));
  }

  render();
  return page;
}

function navigateUsers() { location.hash = '#/users'; }

/* ---------- پیش‌نمایش فاکتور نمونه ---------- */
export async function previewSampleInvoice() {
  const { invoiceHTML, preview } = await import('../services/print.js');
  const st = settings();
  const items = [
    { code: 'FG-4001', name: 'صندلی اداری کارشناسی مدل آریا', unit: 'عدد', qty: 4, price: 3650000, discountPercent: 5, taxRate: toNumber(st.tax.vatRate), discountTotal: 0, net: 0, vat: 0, total: 0 },
    { code: 'FG-6002', name: 'میز کارشناسی MDF مدل رادین', unit: 'عدد', qty: 2, price: 6250000, discountPercent: 0, taxRate: toNumber(st.tax.vatRate), discountTotal: 0, net: 0, vat: 0, total: 0 },
    { code: 'SV-8001', name: 'خدمات نصب و مونتاژ در محل', unit: 'خدمت', qty: 1, price: 450000, discountPercent: 0, taxRate: toNumber(st.tax.vatRate), discountTotal: 0, net: 0, vat: 0, total: 0 },
  ];
  const { computeDoc } = await import('../domain/costing.js');
  const calc = computeDoc(items, { discountPercent: 3, extraCost: 380000, extraCostLabel: 'هزینه حمل', paid: 10000000 });
  const sample = {
    id: 'sample', docNumber: 'F-' + todayJ().jy + '-0001', taxUid: '27901234567890123456789',
    type: 'sale', status: 'confirmed', date: jFormat(new Date()), dueDate: '',
    partyId: '__sample__', warehouseId: '__sample__',
    items: calc.rows, paymentMethod: 'transfer', accountId: '',
    note: 'پیش‌فرض: تحویل در محل مشتری', description: 'سفارش شماره ۱۴۰۵-۰۲۳',
    calc: { sumGross: calc.sumGross, totalDiscount: calc.totalDiscount, discountPercent: 3, discountAmount: 0, totalNet: calc.totalNet, totalVat: calc.totalVat, extraCost: calc.extraCost, extraCostLabel: calc.extraCostLabel, total: calc.total, paid: calc.paid, balance: calc.balance, totalQty: calc.totalQty },
  };
  // طرف حساب و انبار نمونه برای پیش‌نمایش
  const sampleRefs = {
    party: { name: 'شرکت نمونه خریدار (آزمون)', nationalId: '140055321879', economicCode: '411256987412', phone: '021-88776655', mobile: '09121234567', address: 'تهران، خیابان نمونه، کوچه آزمون، پلاک ۱۲', postalCode: '1969764311' },
    warehouse: 'انبار مرکزی',
  };
  const html = invoiceHTML(sample, sampleRefs);
  preview(html, { title: 'پیش‌نمایش فاکتور نمونه (با تنظیمات چاپ جاری)' });
}
