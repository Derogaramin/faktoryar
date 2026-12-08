/**
 * فاکتوریار — سرویس پیام‌رسانی (پنل پیامک و ایمیل)
 * ------------------------------------------------------------------
 * این ماژول دو لایه دارد:
 *  ۱) لایه «خالص» (بدون شبکه): قالب‌ها، جایگذاری متغیرها، صف ارسال،
 *     امضای درخواست هر ارائه‌دهنده و اعتبارسنجی — همه قابل آزمون در Node.
 *  ۲) لایه «انتقال»: ارسال واقعی از طریق سرور PHP فاکتوریار
 *     (server/api.php?action=send_sms / send_email) یا مستقیم از مرورگر
 *     وقتی کاربر کلید API را در تنظیمات گذاشته باشد (CORS لازم است).
 *
 * ارائه‌دهنده‌های پیامک: کاوه‌نگار، ملی‌پیامک، فراز اس‌ام‌اس، و «عمومی».
 * ایمیل: SMTP از طریق سرور PHP، یا mailto: به‌عنوان راه‌حل بدون سرور.
 *
 * امنیت: کلید API هرگز در خروجی/لاگ چاپ نمی‌شود و در پشتیبان مبهم می‌شود.
 */
import { query, cmd, settings, setSettings, log, touch, emit, repo } from '../data/db.js';
import { uid, compact } from '../utils/helpers.js';
import { toNumber, round } from '../utils/numbers.js';
import { jFormat, jFormatLong } from '../utils/jalaali.js';
import { encodeSecret, decodeSecret, isEncoded, maskSecret } from '../utils/secret.js';

/* ================================================================== */
/*                         تنظیمات و ثابت‌ها                            */
/* ================================================================== */

export const SMS_PROVIDERS = {
  kavenegar: { label: 'کاوه‌نگار', base: 'https://api.kavenegar.com/v1', auth: 'path', hint: 'کلید API از پنل کاوه‌نگار' },
  melipayamak: { label: 'ملی‌پیامک', base: 'https://rest.payamak-panel.com/api/SendSMS', auth: 'body', hint: 'نام کاربری + گذرواژه پنل' },
  farazsms: { label: 'فراز اس‌ام‌اس', base: 'https://ippanel.com/api/select', auth: 'body', hint: 'API Key پنل IPPanel' },
  generic: { label: 'عمومی (HTTP GET/POST)', base: '', auth: 'query', hint: 'سازگار با بیشتر پنل‌های ایرانی' },
  manual: { label: 'ارسال دستی (بدون پنل)', base: '', auth: 'none', hint: 'متن آماده کپی می‌شود و دستی می‌فرستید' },
};

export const EMAIL_TRANSPORTS = {
  server: { label: 'SMTP از طریق سرور فاکتوریار', hint: 'نیاز به پیکربندی server/config.php' },
  mailto: { label: 'mailto (برنامه ایمیل دستگاه)', hint: 'بدون نیاز به سرور — همیشه در دسترس' },
  manual: { label: 'دستی (کپی متن)', hint: 'متن آماده کپی می‌شود' },
};

export const MESSAGE_TYPES = {
  sms: { label: 'پیامک', icon: 'sms' },
  email: { label: 'ایمیل', icon: 'mail' },
};

export const MESSAGE_STATUS = {
  queued: { label: 'در صف ارسال', color: 'muted' },
  sending: { label: 'در حال ارسال', color: 'info' },
  sent: { label: 'ارسال شد', color: 'success' },
  delivered: { label: 'تحویل شد', color: 'success' },
  failed: { label: 'ناموفق', color: 'danger' },
  skipped: { label: 'رد شد', color: 'warning' },
  manual: { label: 'ارسال دستی', color: 'info' },
};

/** رویدادهایی که می‌توانند پیام خودکار بسازند */
export const MESSAGE_TRIGGERS = {
  invoice_created: { label: 'صدور فاکتور فروش' },
  invoice_confirmed: { label: 'تأیید فاکتور فروش' },
  invoice_due: { label: 'سررسید پرداخت فاکتور' },
  cheque_due: { label: 'سررسید چک' },
  cheque_bounced: { label: 'برگشت خوردن چک' },
  installment_due: { label: 'سررسید قسط' },
  installment_overdue: { label: 'معوق شدن قسط' },
  loan_due: { label: 'سررسید قسط وام' },
  stock_low: { label: 'هشدار موجودی کم' },
  birthday: { label: 'تولد مشتری' },
  campaign: { label: 'کمپین بازاریابی' },
  custom: { label: 'دلخواه' },
};

export const DEFAULT_MESSAGING_SETTINGS = {
  sms: {
    enabled: false,
    provider: 'manual',
    apiKey: '',           // مبهم‌سازی‌شده ذخیره می‌شود
    apiKeyEnc: '',
    rememberKey: true,
    sessionKeyOnly: false,
    username: '',
    passwordEnc: '',
    sender: '',           // شماره خط اختصاصی
    senderName: '',
    baseUrl: '',          // برای provider=generic
    method: 'POST',
    templateId: '',       // الگوی آماده پنل (کد تمپلیت)
    useTemplate: false,
    maxPerDay: 500,
    maxLength: 500,
    quietHours: { enabled: false, from: '22:00', to: '08:00' },
    autoRetry: 2,
  },
  email: {
    enabled: false,
    transport: 'mailto',
    from: '',
    fromName: '',
    replyTo: '',
    signature: '',
    host: '',             // برای transport=server (سمت PHP)
    maxPerDay: 200,
  },
  triggers: {
    invoice_confirmed: false,
    invoice_due: false,
    cheque_due: false,
    installment_due: false,
    installment_overdue: false,
    stock_low: false,
    birthday: false,
  },
  templates: [],
};

/* ================================================================== */
/*                        قالب‌ها و متغیرها                            */
/* ================================================================== */

/** متغیرهای قابل استفاده در قالب پیام */
export const TEMPLATE_VARS = {
  '{customer}': 'نام مشتری/طرف حساب',
  '{company}': 'نام شرکت شما',
  '{phone}': 'شماره تماس مشتری',
  '{invoice_no}': 'شماره فاکتور',
  '{invoice_date}': 'تاریخ فاکتور',
  '{due_date}': 'تاریخ سررسید',
  '{amount}': 'مبلغ',
  '{remaining}': 'مانده بدهی',
  '{paid}': 'مبلغ پرداخت‌شده',
  '{installment_no}': 'شماره قسط',
  '{installment_amount}': 'مبلغ قسط',
  '{contract_no}': 'شماره قرارداد اقساط',
  '{loan_no}': 'شماره وام',
  '{cheque_no}': 'شماره چک',
  '{product}': 'نام کالا',
  '{qty}': 'تعداد',
  '{tracking}': 'کد رهگیری',
  '{link}': 'پیوند مشاهده سند',
  '{days_left}': 'روزهای باقی‌مانده',
  '{days_late}': 'روزهای تأخیر',
  '{discount}': 'تخفیف',
  '{total}': 'جمع کل',
  '{today}': 'تاریخ امروز',
  '{greeting}': 'سلام بر اساس ساعت روز',
};

/** قالب‌های آماده پیامک */
export const SMS_TEMPLATES_PRESET = [
  {
    id: 'tpl_invoice', key: 'invoice_confirmed', label: 'صدور فاکتور',
    body: '{customer} گرامی، فاکتور {invoice_no} به مبلغ {amount} ثبت شد. مانده: {remaining} — {company}',
  },
  {
    id: 'tpl_due', key: 'invoice_due', label: 'یادآوری سررسید فاکتور',
    body: '{customer} گرامی، سررسید فاکتور {invoice_no} به مبلغ {amount} در تاریخ {due_date} است ({days_left} روز دیگر). {company}',
  },
  {
    id: 'tpl_overdue', key: 'installment_overdue', label: 'معوق شدن قسط',
    body: '{customer} گرامی، قسط {installment_no} قرارداد {contract_no} به مبلغ {installment_amount} {days_late} روز از سررسیدش گذشته است. لطفاً اقدام فرمایید. {company}',
  },
  {
    id: 'tpl_installment', key: 'installment_due', label: 'سررسید قسط',
    body: '{customer} گرامی، قسط {installment_no} به مبلغ {installment_amount} در تاریخ {due_date} سررسید می‌شود. {company}',
  },
  {
    id: 'tpl_cheque', key: 'cheque_due', label: 'سررسید چک',
    body: '{customer} گرامی، چک شماره {cheque_no} به مبلغ {amount} در تاریخ {due_date} سررسید می‌شود. {company}',
  },
  {
    id: 'tpl_thanks', key: 'custom', label: 'تشکر از خرید',
    body: '{customer} گرامی، از خرید شما سپاسگزاریم. کد رهگیری: {tracking} — {company}',
  },
  {
    id: 'tpl_promo', key: 'campaign', label: 'اطلاع‌رسانی تخفیف',
    body: '{customer} گرامی، تخفیف ویژه {discount} برای شما فعال شد. تا {due_date} اعتبار دارد. {company}',
  },
];

/** قالب‌های آماده ایمیل */
export const EMAIL_TEMPLATES_PRESET = [
  {
    id: 'tpl_mail_invoice', key: 'invoice_confirmed', label: 'ارسال فاکتور',
    subject: 'فاکتور {invoice_no} — {company}',
    body: 'با سلام {customer} گرامی،\n\nفاکتور شماره {invoice_no} مورخ {invoice_date} به مبلغ {amount} برای شما ثبت گردید.\nمانده قابل پرداخت: {remaining}\nسررسید: {due_date}\n\nبا تشکر\n{company}',
  },
  {
    id: 'tpl_mail_statement', key: 'invoice_due', label: 'صورت‌حساب و یادآوری',
    subject: 'یادآوری سررسید — {company}',
    body: 'با سلام {customer} گرامی،\n\nبه استحضار می‌رساند سررسید پرداخت مبلغ {amount} در تاریخ {due_date} است.\nمانده حساب: {remaining}\n\nدر صورت پرداخت، این پیام را نادیده بگیرید.\n{company}',
  },
];

/** نرمال‌سازی یک قالب پیام */
export function normalizeTemplate(t = {}, type = 'sms') {
  return compact({
    id: String(t.id || uid('tpl_')),
    type: MESSAGE_TYPES[t.type] ? t.type : type,
    key: String(t.key || MESSAGE_TRIGGERS[t.key] ? t.key : 'custom'),
    label: String(t.label || '').trim(),
    body: String(t.body || ''),
    subject: String(t.subject || ''),
    panelTemplateId: String(t.panelTemplateId || ''),   // کد تمپلیت سمت پنل (کاوه‌نگار و…)
    tokens: String(t.tokens || ''),
    active: t.active === undefined ? true : !!t.active,
    createdAt: t.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

/**
 * جایگذاری متغیرها در متن قالب
 * متغیرهای ناشناخته به‌صورت خالی جایگزین می‌شوند تا پیام نصفه نرود.
 * @param {string} template
 * @param {Object} vars
 * @param {Object} opts {keepUnknown:boolean}
 */
export function renderTemplate(template, vars = {}, opts = {}) {
  let out = String(template || '');
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'صبح بخیر' : hour < 17 ? 'وقت بخیر' : 'عصر بخیر';
  const base = {
    '{today}': jFormat(now),
    '{greeting}': greeting,
    '{company}': (settings().company || {}).name || '',
  };
  const all = { ...base, ...vars };
  out = out.replace(/\{([a-zA-Z0-9_]+)\}/g, (m, key) => {
    const k = `{${key}}`;
    if (all[k] !== undefined && all[k] !== null && all[k] !== '') return String(all[k]);
    return opts.keepUnknown ? m : '';
  });
  // پاکسازی فاصله‌های اضافی ناشی از متغیرهای خالی
  return out.replace(/[ \t]{2,}/g, ' ').replace(/\s+([،.;:!?])/g, '$1').replace(/^[،.\s]+/, '').trim();
}

/** شمارش کاراکتر و بخش‌های پیامک (۷۰ فارسی / ۱۶۰ لاتین در هر بخش) */
export function smsSegments(text) {
  const s = String(text || '');
  const len = [...s].length;
  if (!len) return { chars: 0, segments: 0, encoding: 'none' };
  // اگر همه کاراکترها لاتین/عدد باشند، GSM-7 (۱۶۰) وگرنه UCS-2 (۷۰)
  const isAscii = /^[\x00-\x7F]*$/.test(s);
  const per = isAscii ? 160 : 70;
  const perMulti = isAscii ? 153 : 67;
  return {
    chars: len,
    encoding: isAscii ? 'GSM-7' : 'UCS-2',
    perSegment: per,
    segments: len <= per ? 1 : Math.ceil(len / perMulti),
  };
}

/**
 * نرمال‌سازی شماره موبایل ایران به قالب +989xxxxxxxxx
 * ارقام فارسی/عربی هم پذیرفته می‌شوند (کاربران اغلب با کیبورد فارسی تایپ می‌کنند).
 */
export function normalizeMobile(input) {
  let s = String(input || '')
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\d+]/g, '');
  s = s.replace(/^0098/, '+98').replace(/^98/, '+98').replace(/^0/, '+98');
  if (!s.startsWith('+')) s = '+98' + s.replace(/^\+/, '');
  // ۰۹xxxxxxxxx → +989xxxxxxxxx
  if (/^\+980/.test(s)) s = '+98' + s.slice(4);
  const digits = s.replace(/\D/g, '');
  if (digits.length !== 12 || !digits.startsWith('989')) return '';
  return s;
}

export function isValidMobile(input) { return !!normalizeMobile(input); }

/** اعتبارسنجی ایمیل */
export function isValidEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || '').trim()); }

/** فهرست گیرندگان از رشته (با جداکننده‌های رایج) */
export function parseRecipients(input, kind = 'sms') {
  const parts = String(input || '').split(/[\s,;،\n\t]+/).map(x => x.trim()).filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const p of parts) {
    const v = kind === 'email' ? p.toLowerCase() : (normalizeMobile(p) || p);
    if (seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

/* ================================================================== */
/*                    ساخت درخواست هر ارائه‌دهنده                       */
/* ================================================================== */

/**
 * ساخت درخواست HTTP برای ارائه‌دهنده پیامک (خالص — بدون ارسال)
 * @returns {{url:string, method:string, headers:Object, body:Object|null, masked:Object}}
 */
export function buildSmsRequest(cfg, { to, message, templateId = '' } = {}) {
  const provider = SMS_PROVIDERS[cfg.provider] ? cfg.provider : 'generic';
  const recipients = Array.isArray(to) ? to : parseRecipients(to, 'sms');
  const text = String(message || '');
  const apiKey = cfg.apiKey || '';
  const masked = { provider, to: recipients, chars: smsSegments(text).chars, hasKey: !!apiKey };

  if (provider === 'kavenegar') {
    if (!apiKey) throw new Error('کلید API کاوه‌نگار تنظیم نشده است');
    const base = String(cfg.baseUrl || SMS_PROVIDERS.kavenegar.base).replace(/\/+$/, '');
    if (templateId || cfg.useTemplate) {
      // ارسال با الگوی آماده پنل (token)
      const url = `${base}/${encodeURIComponent(apiKey)}/verify/token.json`;
      return { url, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: { receptor: recipients.join(','), token: text, template: templateId || cfg.templateId || '' }, masked };
    }
    const url = `${base}/${encodeURIComponent(apiKey)}/sms/send.json`;
    return { url, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: { receptor: recipients.join(','), sender: cfg.sender || '', message: text }, masked };
  }

  if (provider === 'melipayamak') {
    const base = String(cfg.baseUrl || SMS_PROVIDERS.melipayamak.base).replace(/\/+$/, '');
    const url = templateId || cfg.useTemplate ? `${base}/BaseServiceNumber.aspx` : `${base}/SendSMS.aspx`;
    return {
      url, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: {
        UserName: cfg.username || '', Password: cfg.password || '',
        RecipientNumbers: recipients, MessageBody: text,
        SenderNumber: cfg.sender || '', TypeId: '1',
        ...(templateId || cfg.useTemplate ? { TemplateId: templateId || cfg.templateId || '', Text: text } : {}),
      }, masked,
    };
  }

  if (provider === 'farazsms') {
    const base = String(cfg.baseUrl || SMS_PROVIDERS.farazsms.base).replace(/\/+$/, '');
    const url = templateId || cfg.useTemplate ? `${base}/v2/verify/send` : `${base}/send/webservice/single`;
    return {
      url, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: templateId || cfg.useTemplate
        ? { recipient: recipients[0] || '', token: text, template: templateId || cfg.templateId || '' }
        : { to: recipients, body: text, from: cfg.sender || '' },
      masked,
    };
  }

  if (provider === 'manual') {
    return { url: '', method: 'NONE', headers: {}, body: null, masked: { ...masked, manual: true } };
  }

  // عمومی
  const base = String(cfg.baseUrl || '').replace(/\/+$/, '');
  if (!base) throw new Error('برای ارائه‌دهنده «عمومی»، نشانی API را وارد کنید');
  const params = { to: recipients.join(','), message: text, from: cfg.sender || '', apikey: apiKey };
  const qs = new URLSearchParams(params).toString();
  return String(cfg.method || 'POST').toUpperCase() === 'GET'
    ? { url: `${base}?${qs}`, method: 'GET', headers: {}, body: null, masked }
    : { url: base, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: params, masked };
}

/**
 * ساخت درخواست ایمیل
 * @returns {{url:string, method:string, headers:Object, body:Object|null, mailto:string}}
 */
export function buildEmailRequest(cfg, { to, subject = '', body = '', cc = '', bcc = '', attachments = [] } = {}) {
  const recipients = Array.isArray(to) ? to : parseRecipients(to, 'email');
  if (!recipients.length) throw new Error('گیرنده ایمیل مشخص نشده است');
  const bad = recipients.filter(r => !isValidEmail(r));
  if (bad.length) throw new Error('ایمیل نامعتبر: ' + bad.join('، '));

  const mailto = `mailto:${recipients.join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const transport = EMAIL_TRANSPORTS[cfg.transport] ? cfg.transport : 'mailto';
  if (transport === 'mailto' || transport === 'manual') return { url: '', method: 'NONE', headers: {}, body: null, mailto, recipients, masked: { transport, to: recipients } };

  return {
    url: '',                 // از طریق server/api.php?action=send_email
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      to: recipients, cc: parseRecipients(cc, 'email'), bcc: parseRecipients(bcc, 'email'),
      from: cfg.from || '', fromName: cfg.fromName || '', replyTo: cfg.replyTo || '',
      subject, body, attachments: attachments.length ? attachments.length : 0,
    },
    mailto, recipients,
    masked: { transport, to: recipients },
  };
}

/** بررسی «ساعات سکوت» (مزاحم نشدن در شب) */
export function inQuietHours(cfg, at = new Date()) {
  const q = cfg && cfg.quietHours;
  if (!q || !q.enabled) return false;
  const cur = at.getHours() * 60 + at.getMinutes();
  const [fh, fm] = String(q.from || '22:00').split(':').map(x => toNumber(x));
  const [th, tm] = String(q.to || '08:00').split(':').map(x => toNumber(x));
  const from = fh * 60 + fm, to = th * 60 + tm;
  return from <= to ? (cur >= from && cur < to) : (cur >= from || cur < to);
}

/* ================================================================== */
/*                          صف و ثبت پیام‌ها                            */
/* ================================================================== */

/** خواندن تنظیمات پیام‌رسانی (کلید API مبهم‌زدایی می‌شود) */
export function messagingSettings() {
  const st = settings();
  const raw = st.messaging || {};
  const deviceId = (st && st.server && st.server.deviceId) || (raw.sms && raw.sms.deviceId) || 'local';
  const sms = { ...DEFAULT_MESSAGING_SETTINGS.sms, ...(raw.sms || {}) };
  // کلید API ذخیره‌شده → رمزگشایی
  if (!sms.apiKey && sms.apiKeyEnc) {
    try { sms.apiKey = decodeSecret(sms.apiKeyEnc, deviceId); } catch { sms.apiKey = ''; }
  }
  if (!sms.password && sms.passwordEnc) {
    try { sms.password = decodeSecret(sms.passwordEnc, deviceId); } catch { sms.password = ''; }
  }
  return {
    sms,
    email: { ...DEFAULT_MESSAGING_SETTINGS.email, ...(raw.email || {}) },
    triggers: { ...DEFAULT_MESSAGING_SETTINGS.triggers, ...(raw.triggers || {}) },
    templates: Array.isArray(raw.templates) && raw.templates.length ? raw.templates : defaultTemplates(),
  };
}

/** قالب‌های پیش‌فرض (وقتی کاربر چیزی نساخته است) */
export function defaultTemplates() {
  return [
    ...SMS_TEMPLATES_PRESET.map(t => normalizeTemplate({ ...t, type: 'sms' }, 'sms')),
    ...EMAIL_TEMPLATES_PRESET.map(t => normalizeTemplate({ ...t, type: 'email' }, 'email')),
  ];
}

/**
 * ذخیره تنظیمات پیام‌رسانی.
 * ⚠ کلید API و گذرواژه هرگز به‌صورت متن روشن ذخیره نمی‌شوند؛
 *   فیلد خالی = «تغییر نکرد» (مقدار قبلی پاک نمی‌شود).
 */
export function saveMessagingSettings(patch = {}) {
  const cur = messagingSettings();
  const st = settings();
  const deviceId = (st.server && st.server.deviceId) || 'local';
  const smsIn = { ...(patch.sms || {}) };
  const emailIn = { ...(patch.email || {}) };
  const out = {
    sms: { ...cur.sms, ...smsIn },
    email: { ...cur.email, ...emailIn },
    triggers: { ...cur.triggers, ...(patch.triggers || {}) },
    templates: Array.isArray(patch.templates) ? patch.templates : cur.templates,
  };

  // --- امنیت کلید API ---
  const warnings = [];
  if ('apiKey' in smsIn) {
    const v = String(smsIn.apiKey || '').trim();
    if (!v) {
      // خالی = تغییر نکرد؛ مقدار ذخیره‌شده حفظ می‌شود
      delete out.sms.apiKey;
      out.sms.apiKey = cur.sms.apiKey || '';
    } else if (v !== cur.sms.apiKey) {
      if (out.sms.sessionKeyOnly) {
        out.sms.apiKey = v; out.sms.apiKeyEnc = '';
        warnings.push('کلید API فقط برای این نشست در حافظه می‌ماند و ذخیره نمی‌شود.');
      } else {
        out.sms.apiKeyEnc = encodeSecret(v, deviceId);
        out.sms.apiKey = '';
      }
    }
  }
  if ('password' in smsIn) {
    const v = String(smsIn.password || '').trim();
    if (!v) { out.sms.password = cur.sms.password || ''; delete out.sms.passwordEnc; out.sms.passwordEnc = (st.messaging?.sms || {}).passwordEnc || ''; }
    else if (v !== cur.sms.password) { out.sms.passwordEnc = encodeSecret(v, deviceId); out.sms.password = ''; }
  }
  // در ذخیره‌سازی هم متن روشن نگه داشته نمی‌شود
  const persisted = JSON.parse(JSON.stringify(out));
  if (persisted.sms.apiKeyEnc) persisted.sms.apiKey = '';
  if (persisted.sms.passwordEnc) persisted.sms.password = '';
  if (persisted.sms.sessionKeyOnly) { persisted.sms.apiKeyEnc = ''; }

  setSettings({ messaging: persisted });
  log('ذخیره تنظیمات پیام‌رسانی', 'settings', '', `ارائه‌دهنده: ${persisted.sms.provider}`);
  return { saved: persisted, warnings, live: out };
}

/** نمایش امن کلید API برای رابط کاربری */
export function secretSummary() {
  const c = messagingSettings();
  const raw = settings().messaging || {};
  return {
    apiKey: raw.sms && raw.sms.apiKeyEnc ? maskSecret(decodeSafe(raw.sms.apiKeyEnc)) : '',
    hasStoredKey: !!(raw.sms && raw.sms.apiKeyEnc),
    hasSessionKey: !!c.sms.apiKey,
    password: raw.sms && raw.sms.passwordEnc ? 'ذخیره شده' : '',
    hasStoredPassword: !!(raw.sms && raw.sms.passwordEnc),
    sender: c.sms.sender || '',
  };
}
function decodeSafe(enc) { try { return decodeSecret(enc, (settings().server || {}).deviceId || 'local'); } catch { return ''; } }

/* ---------------- ثبت پیام در لاگ ---------------- */

/** نرمال‌سازی یک رکورد پیام */
export function normalizeMessage(m = {}) {
  return compact({
    id: String(m.id || uid('msg_')),
    type: MESSAGE_TYPES[m.type] ? m.type : 'sms',
    to: Array.isArray(m.to) ? m.to : parseRecipients(m.to, m.type === 'email' ? 'email' : 'sms'),
    cc: Array.isArray(m.cc) ? m.cc : parseRecipients(m.cc || '', 'email'),
    subject: String(m.subject || ''),
    body: String(m.body || ''),
    templateId: String(m.templateId || ''),
    trigger: MESSAGE_TRIGGERS[m.trigger] ? m.trigger : 'custom',
    partyId: String(m.partyId || ''),
    refType: String(m.refType || ''),
    refId: String(m.refId || ''),
    status: MESSAGE_STATUS[m.status] ? m.status : 'queued',
    provider: String(m.provider || ''),
    providerId: String(m.providerId || ''),
    segments: toNumber(m.segments, 0),
    cost: round(toNumber(m.cost, 0)),
    error: String(m.error || ''),
    sentAt: m.sentAt || '',
    createdAt: m.createdAt || new Date().toISOString(),
    note: String(m.note || ''),
  });
}

/** افزودن پیام به لاگ */
export function logMessage(data = {}) {
  const rec = normalizeMessage(data);
  cmd.add('messages', rec, { silent: true });
  touch(true);
  emit('change:messages', { action: 'add', record: rec });
  return rec;
}

export function updateMessage(id, patch = {}) {
  const rec = cmd.update('messages', id, patch, { silent: true });
  touch(true);
  emit('change:messages', { action: 'update', record: rec });
  return rec;
}

/** فهرست پیام‌ها با فیلتر */
export function listMessages({ type = '', status = '', partyId = '', trigger = '', q = '', from = '', to = '', limit = 200 } = {}) {
  let items = query.all('messages');
  if (type) items = items.filter(m => m.type === type);
  if (status) items = items.filter(m => Array.isArray(status) ? status.includes(m.status) : m.status === status);
  if (partyId) items = items.filter(m => m.partyId === partyId);
  if (trigger) items = items.filter(m => m.trigger === trigger);
  if (from) items = items.filter(m => String(m.createdAt) >= String(from));
  if (to) items = items.filter(m => String(m.createdAt) <= String(to));
  if (q) {
    const t = String(q).toLowerCase();
    items = items.filter(m => (m.body || '').toLowerCase().includes(t) || (m.subject || '').toLowerCase().includes(t) || (m.to || []).join(',').includes(t));
  }
  return items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, toNumber(limit, 200));
}

/** آمار پیام‌ها */
export function messageStats() {
  const all = query.all('messages');
  const s = { total: all.length, sms: 0, email: 0, sent: 0, failed: 0, queued: 0, segments: 0, today: 0 };
  const today = new Date().toISOString().slice(0, 10);
  for (const m of all) {
    if (m.type === 'sms') s.sms++; else s.email++;
    if (['sent', 'delivered', 'manual'].includes(m.status)) s.sent++;
    else if (m.status === 'failed') s.failed++;
    else s.queued++;
    s.segments += toNumber(m.segments, 0);
    if (String(m.createdAt || '').startsWith(today)) s.today++;
  }
  return s;
}

/** شمارش ارسال امروز (برای سقف روزانه) */
export function sentToday(type = 'sms') {
  const today = new Date().toISOString().slice(0, 10);
  return query.where('messages', m => m.type === type && String(m.createdAt || '').startsWith(today) && m.status !== 'failed').length;
}

/* ================================================================== */
/*                            ارسال واقعی                              */
/* ================================================================== */

/**
 * ارسال پیامک
 * @param {Object} o {to, body, templateId, trigger, partyId, refType, refId, note, dryRun}
 * @returns {Promise<Object>} رکورد پیام
 */
export async function sendSMS(o = {}) {
  const cfg = messagingSettings().sms;
  const recipients = Array.isArray(o.to) ? o.to.map(x => normalizeMobile(x) || x).filter(Boolean) : parseRecipients(o.to, 'sms');
  const body = String(o.body || '');
  const seg = smsSegments(body);

  const rec = logMessage({
    type: 'sms', to: recipients, body, templateId: o.templateId || '',
    trigger: o.trigger || 'custom', partyId: o.partyId || '', refType: o.refType || '', refId: o.refId || '',
    provider: cfg.provider, segments: seg.segments, status: 'queued', note: o.note || '',
  });

  // کنترل‌های پیش از ارسال
  if (!cfg.enabled) return failMessage(rec.id, 'پنل پیامک غیرفعال است — از بخش تنظیمات فعال کنید.');
  if (!recipients.length) return failMessage(rec.id, 'گیرنده معتبری مشخص نشده است.');
  if (recipients.some(r => !isValidMobile(r))) return failMessage(rec.id, 'شماره موبایل نامعتبر: ' + recipients.filter(r => !isValidMobile(r)).join('، '));
  if (!body.trim()) return failMessage(rec.id, 'متن پیام خالی است.');
  if (seg.chars > toNumber(cfg.maxLength, 500)) return failMessage(rec.id, `متن پیام (${seg.chars} کاراکتر) از حد مجاز (${cfg.maxLength}) بلندتر است.`);
  if (toNumber(cfg.maxPerDay) && sentToday('sms') >= toNumber(cfg.maxPerDay)) return failMessage(rec.id, `سقف ارسال روزانه (${cfg.maxPerDay} پیامک) پر شده است.`);
  if (inQuietHours(cfg)) return failMessage(rec.id, `ارسال در ساعات سکوت (${cfg.quietHours.from} تا ${cfg.quietHours.to}) مجاز نیست.`, 'skipped');

  // حالت دستی: متن آماده کپی می‌شود
  if (cfg.provider === 'manual') {
    const r = updateMessage(rec.id, { status: 'manual', sentAt: new Date().toISOString() });
    log('ارسال دستی پیامک', 'messages', r.id, r.to.join(','));
    return r;
  }

  if (o.dryRun) return updateMessage(rec.id, { status: 'queued', note: (rec.note ? rec.note + ' — ' : '') + 'آزمون (ارسال نشد)' });

  // ساخت درخواست
  let req;
  try { req = buildSmsRequest({ ...cfg, apiKey: cfg.apiKey }, { to: recipients, message: body, templateId: o.templateId || '' }); }
  catch (e) { return failMessage(rec.id, e.message); }

  updateMessage(rec.id, { status: 'sending' });
  const attempts = Math.max(1, toNumber(cfg.autoRetry, 1) + 1);
  let lastErr = '';
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await transport(req, cfg);
      const parsed = parseSmsResponse(cfg.provider, res);
      if (parsed.ok) {
        const r = updateMessage(rec.id, { status: 'sent', providerId: parsed.id, sentAt: new Date().toISOString(), error: '' });
        log('ارسال پیامک', 'messages', r.id, `${r.to.join(',')} — ${parsed.id || ''}`);
        return r;
      }
      lastErr = parsed.error || 'پنل پیامک خطا داد';
      if (parsed.fatal) break;
    } catch (e) {
      lastErr = e.message || String(e);
      if (/ CORS|network|Failed to fetch|fetch/i.test(lastErr)) break;   // تلاش مجدد بی‌فایده است
    }
    if (i < attempts - 1) await sleep(700 * (i + 1));
  }
  return failMessage(rec.id, lastErr || 'ارسال ناموفق بود');
}

/**
 * ارسال ایمیل
 */
export async function sendEmail(o = {}) {
  const cfg = messagingSettings().email;
  const recipients = Array.isArray(o.to) ? o.to.filter(isValidEmail) : parseRecipients(o.to, 'email').filter(isValidEmail);
  const subject = String(o.subject || '');
  const body = String(o.body || '');

  const rec = logMessage({
    type: 'email', to: recipients, cc: o.cc || [], subject, body, templateId: o.templateId || '',
    trigger: o.trigger || 'custom', partyId: o.partyId || '', refType: o.refType || '', refId: o.refId || '',
    provider: cfg.transport, status: 'queued', note: o.note || '',
  });

  if (!cfg.enabled) return failMessage(rec.id, 'ارسال ایمیل غیرفعال است — از بخش تنظیمات فعال کنید.');
  if (!recipients.length) return failMessage(rec.id, 'گیرنده ایمیل معتبری مشخص نشده است.');
  if (!subject.trim()) return failMessage(rec.id, 'موضوع ایمیل خالی است.');
  if (toNumber(cfg.maxPerDay) && sentToday('email') >= toNumber(cfg.maxPerDay)) return failMessage(rec.id, `سقف ارسال روزانه ایمیل (${cfg.maxPerDay}) پر شده است.`);

  let req;
  try { req = buildEmailRequest(cfg, { to: recipients, subject, body, cc: o.cc, bcc: o.bcc }); }
  catch (e) { return failMessage(rec.id, e.message); }

  if (cfg.transport === 'mailto') {
    if (o.dryRun) return updateMessage(rec.id, { status: 'queued', note: 'mailto آماده شد' });
    if (typeof window !== 'undefined') { try { window.location.href = req.mailto; } catch { /* ignore */ } }
    return updateMessage(rec.id, { status: 'manual', sentAt: new Date().toISOString(), note: 'برنامه ایمیل دستگاه باز شد' });
  }
  if (cfg.transport === 'manual') {
    return updateMessage(rec.id, { status: 'manual', sentAt: new Date().toISOString() });
  }
  if (o.dryRun) return updateMessage(rec.id, { status: 'queued', note: 'آزمون (ارسال نشد)' });

  // ارسال از طریق سرور PHP فاکتوریار
  updateMessage(rec.id, { status: 'sending' });
  try {
    const srv = await import('./server.js');
    const res = await srv.callRaw('send_email', req.body);
    if (res && res.ok !== false) {
      const r = updateMessage(rec.id, { status: 'sent', providerId: String((res && res.messageId) || ''), sentAt: new Date().toISOString(), error: '' });
      log('ارسال ایمیل', 'messages', r.id, r.to.join(','));
      return r;
    }
    return failMessage(rec.id, (res && (res.error || res.message)) || 'سرور ایمیل خطا داد');
  } catch (e) {
    return failMessage(rec.id, e.message || String(e));
  }
}

/** ثبت شکست */
function failMessage(id, error, status = 'failed') {
  const r = updateMessage(id, { status, error: String(error || '').slice(0, 400) });
  log(status === 'skipped' ? 'رد پیام' : 'شکست ارسال پیام', 'messages', id, String(error).slice(0, 120));
  return r;
}

/**
 * لایه انتقال HTTP.
 * اگر سرور فاکتوریار پیکربندی شده باشد، درخواست از طریق آن پروکسی می‌شود
 * (بدون مشکل CORS و بدون افشای کلید در مرورگر)؛ وگرنه مستقیم.
 */
async function transport(req, cfg) {
  if (typeof fetch !== 'function') throw new Error('در این محیط امکان ارسال HTTP وجود ندارد');
  const viaServer = !!(settings().server || {}).enabled && !cfg.directSend;
  if (viaServer) {
    const srv = await import('./server.js');
    return await srv.callRaw('send_sms', {
      provider: cfg.provider, url: req.url, method: req.method,
      headers: req.headers, body: req.body,
      apiKey: cfg.apiKey || '', username: cfg.username || '', password: cfg.password || '',
    });
  }
  const init = { method: req.method === 'GET' ? 'GET' : 'POST', headers: { ...(req.headers || {}) }, cache: 'no-store' };
  if (req.method !== 'GET' && req.body) {
    const ct = (req.headers || {})['Content-Type'] || '';
    init.body = /json/i.test(ct) ? JSON.stringify(req.body)
      : new URLSearchParams(Object.entries(req.body).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v)])).toString();
  }
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  if (ctrl) { init.signal = ctrl.signal; const t = setTimeout(() => ctrl.abort(), 20000); if (t && t.unref) t.unref(); }
  const res = await fetch(req.url, init);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = null; }
  return { ok: res.ok, status: res.status, data, text };
}

/**
 * تفسیر پاسخ ارائه‌دهنده (خالص و قابل آزمون)
 * @returns {{ok:boolean, id?:string, error?:string, fatal?:boolean}}
 */
export function parseSmsResponse(provider, res = {}) {
  const status = toNumber(res.status, 0);
  const data = res.data;
  const text = String(res.text || '');

  if (provider === 'kavenegar') {
    if (data && data.return) {
      const st = toNumber(data.return.status);
      if (st === 200 || st === 201) return { ok: true, id: String((data.entries && data.entries[0]) || data.return.message || '') };
      return { ok: false, error: `${data.return.status} — ${data.return.message || 'خطای کاوه‌نگار'}`, fatal: st === 401 || st === 403 };
    }
    return { ok: false, error: text.slice(0, 200) || `HTTP ${status}`, fatal: status === 401 || status === 403 };
  }
  if (provider === 'melipayamak') {
    if (data) {
      const ok = data.IsSuccessful === true || data.IsSuccessful === 'true' || toNumber(data.Status) === 200 || toNumber(data.StrRetStatus) === 'Success';
      if (ok) return { ok: true, id: String(data.StrRetStatus || data.Id || (data.Value && data.Value[0]) || '') };
      return { ok: false, error: String(data.StrRetStatus || data.Message || 'خطای ملی‌پیامک'), fatal: /unauthorized|invalid user/i.test(String(data.StrRetStatus || '')) };
    }
    return { ok: false, error: text.slice(0, 200) || `HTTP ${status}` };
  }
  if (provider === 'farazsms') {
    if (data) {
      const st = String(data.status || '');
      if (st === 'OK' || st === '200' || data.success === true) return { ok: true, id: String(data.data || data.id || '') };
      return { ok: false, error: String(data.message || data.error || 'خطای فراز اس‌ام‌اس') };
    }
    return { ok: false, error: text.slice(0, 200) || `HTTP ${status}` };
  }
  // عمومی
  if (data && (data.ok === true || data.success === true || data.status === 'success' || toNumber(data.code) === 200)) {
    return { ok: true, id: String(data.id || data.messageId || data.trackingId || '') };
  }
  if (res.ok === true && status >= 200 && status < 300 && !data) return { ok: true, id: '' };
  if (data && (data.error || data.message)) return { ok: false, error: String(data.error || data.message) };
  return { ok: false, error: text.slice(0, 200) || `HTTP ${status}`, fatal: status === 401 || status === 403 };
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ================================================================== */
/*                        ارسال خودکار (تریگرها)                        */
/* ================================================================== */

/**
 * متغیرهای قالب را از یک موجودیت می‌سازد
 * @param {string} trigger کلید تریگر
 * @param {Object} ctx داده‌های زمینه
 */
export function buildVars(trigger, ctx = {}) {
  const st = settings();
  const party = ctx.partyId ? repo.party(ctx.partyId) : (ctx.party || null);
  const doc = ctx.doc || (ctx.docId ? query.find('documents', ctx.docId) : null);
  const v = {
    '{customer}': (party && party.name) || ctx.customer || 'مشتری گرامی',
    '{phone}': (party && (party.mobile || party.phone)) || ctx.phone || '',
    '{company}': (st.company || {}).name || '',
    '{today}': jFormat(new Date()),
  };
  if (doc) {
    v['{invoice_no}'] = doc.docNumber || '';
    v['{invoice_date}'] = doc.date || '';
    v['{due_date}'] = doc.dueDate || '';
    v['{amount}'] = money0(doc.calc && doc.calc.total);
    v['{remaining}'] = money0(doc.calc && doc.calc.balance);
    v['{paid}'] = money0(doc.calc && doc.calc.paid);
    v['{total}'] = money0(doc.calc && doc.calc.total);
    v['{discount}'] = money0(doc.calc && doc.calc.totalDiscount);
    v['{tracking}'] = doc.taxUid || doc.id || '';
    v['{qty}'] = String((doc.items || []).length);
    v['{product}'] = (doc.items || []).map(i => i.name).filter(Boolean).slice(0, 3).join('، ');
  }
  if (ctx.contract) {
    v['{contract_no}'] = ctx.contract.docNumber || '';
    v['{installment_no}'] = String(ctx.installmentNo || '');
    v['{installment_amount}'] = money0(ctx.installmentAmount);
  }
  if (ctx.loan) {
    v['{loan_no}'] = ctx.loan.docNumber || '';
    v['{installment_no}'] = String(ctx.installmentNo || '');
    v['{installment_amount}'] = money0(ctx.installmentAmount);
  }
  if (ctx.cheque) {
    v['{cheque_no}'] = ctx.cheque.chequeNo || ctx.cheque.docNumber || '';
    v['{amount}'] = money0(ctx.cheque.amount);
    v['{due_date}'] = ctx.cheque.dueDate || v['{due_date}'] || '';
  }
  if (ctx.amount !== undefined) v['{amount}'] = money0(ctx.amount);
  if (ctx.remaining !== undefined) v['{remaining}'] = money0(ctx.remaining);
  if (ctx.dueDate) v['{due_date}'] = ctx.dueDate;
  if (ctx.daysLeft !== undefined) v['{days_left}'] = String(ctx.daysLeft);
  if (ctx.daysLate !== undefined) v['{days_late}'] = String(ctx.daysLate);
  if (ctx.discount !== undefined) v['{discount}'] = typeof ctx.discount === 'string' ? ctx.discount : money0(ctx.discount);
  if (ctx.link) v['{link}'] = ctx.link;
  if (ctx.product) v['{product}'] = ctx.product;
  if (ctx.installmentNo) v['{installment_no}'] = String(ctx.installmentNo);
  if (ctx.installmentAmount !== undefined) v['{installment_amount}'] = money0(ctx.installmentAmount);
  return v;
}

function money0(v) {
  const n = round(toNumber(v));
  const st = settings();
  const s = st.locale && st.locale.thousandSep === false ? String(n) : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  return (st.locale && st.locale.faDigits === false) ? s : s.replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

/** یافتن قالب فعال برای یک تریگر */
export function templateFor(trigger, type = 'sms') {
  const list = messagingSettings().templates.filter(t => t.active !== false && t.type === type && t.key === trigger);
  return list[0] || null;
}

/**
 * اجرای یک تریگر: ساخت و (در صورت فعال بودن) ارسال پیام
 * @returns {Promise<Array>} رکوردهای پیام
 */
export async function fireTrigger(trigger, ctx = {}) {
  const cfg = messagingSettings();
  if (!cfg.triggers[trigger]) return [];
  const out = [];
  const partyId = ctx.partyId || (ctx.doc && ctx.doc.partyId) || (ctx.contract && ctx.contract.partyId) || (ctx.loan && ctx.loan.partyId) || '';
  const party = partyId ? repo.party(partyId) : null;
  const vars = buildVars(trigger, ctx);

  const smsTpl = templateFor(trigger, 'sms');
  if (smsTpl && cfg.sms.enabled && party && (party.mobile || party.phone)) {
    const to = normalizeMobile(party.mobile || party.phone);
    if (to) {
      out.push(await sendSMS({ to, body: renderTemplate(smsTpl.body, vars), templateId: smsTpl.panelTemplateId || '', trigger, partyId, refType: ctx.refType || '', refId: ctx.refId || '' }));
    }
  }
  const mailTpl = templateFor(trigger, 'email');
  if (mailTpl && cfg.email.enabled && party && party.email) {
    out.push(await sendEmail({ to: party.email, subject: renderTemplate(mailTpl.subject, vars), body: renderTemplate(mailTpl.body, vars) + (cfg.email.signature ? '\n\n' + cfg.email.signature : ''), trigger, partyId, refType: ctx.refType || '', refId: ctx.refId || '' }));
  }
  return out;
}

/** پیش‌نمایش یک تریگر بدون ارسال (برای رابط کاربری) */
export function previewTrigger(trigger, ctx = {}) {
  const vars = buildVars(trigger, ctx);
  const smsTpl = templateFor(trigger, 'sms');
  const mailTpl = templateFor(trigger, 'email');
  return {
    vars,
    sms: smsTpl ? { body: renderTemplate(smsTpl.body, vars), ...smsSegments(renderTemplate(smsTpl.body, vars)) } : null,
    email: mailTpl ? { subject: renderTemplate(mailTpl.subject, vars), body: renderTemplate(mailTpl.body, vars) } : null,
  };
}

/** صف ارسال: ارسال همه پیام‌های در صف */
export async function flushQueue({ limit = 20 } = {}) {
  const queued = query.where('messages', m => m.status === 'queued' || m.status === 'sending').slice(0, toNumber(limit, 20));
  const out = [];
  for (const m of queued) {
    if (m.type === 'sms') out.push(await sendSMS({ to: m.to, body: m.body, trigger: m.trigger, partyId: m.partyId, refType: m.refType, refId: m.refId, templateId: m.templateId }));
    else out.push(await sendEmail({ to: m.to, subject: m.subject, body: m.body, trigger: m.trigger, partyId: m.partyId, refType: m.refType, refId: m.refId }));
  }
  return out;
}

/** آزمون اتصال پنل (بدون ارسال واقعی) */
export async function testSmsConnection() {
  const cfg = messagingSettings().sms;
  const steps = [];
  const isManual = cfg.provider === 'manual';
  steps.push({ name: 'پیکربندی', ok: !!cfg.enabled, detail: cfg.enabled ? `ارائه‌دهنده: ${(SMS_PROVIDERS[cfg.provider] || {}).label || cfg.provider}` : 'پنل پیامک غیرفعال است' });
  const hasCred = cfg.provider === 'melipayamak' ? !!(cfg.username && cfg.password) : (isManual || !!cfg.apiKey);
  steps.push({ name: 'اعتبارنامه', ok: hasCred, detail: isManual ? 'حالت دستی — نیازی به کلید نیست' : (hasCred ? 'کلید/نام کاربری موجود است' : 'کلید API یا نام کاربری/گذرواژه تنظیم نشده') });
  if (!steps[0].ok || !steps[1].ok) return { ok: false, steps };
  if (isManual) {
    steps.push({ name: 'ساخت درخواست', ok: true, detail: 'حالت دستی — درخواست شبکه‌ای ساخته نمی‌شود' });
    steps.push({ name: 'ارسال', ok: true, detail: 'متن آماده کپی/ارسال دستی می‌شود' });
    return { ok: true, steps };
  }
  let req = null;
  try { req = buildSmsRequest({ ...cfg, apiKey: cfg.apiKey }, { to: normalizeMobile('09121234567') || '9121234567', message: 'آزمون اتصال فاکتوریار' }); steps.push({ name: 'ساخت درخواست', ok: !!req.url, detail: req.url || '—' }); }
  catch (e) { steps.push({ name: 'ساخت درخواست', ok: false, detail: e.message }); return { ok: false, steps }; }
  try {
    const res = await transport(req, cfg);
    const parsed = parseSmsResponse(cfg.provider, res);
    steps.push({ name: 'ارسال آزمون', ok: parsed.ok, detail: parsed.ok ? `شناسه: ${parsed.id || '—'}` : (parsed.error || 'ناموفق') });
    return { ok: parsed.ok, steps };
  } catch (e) {
    steps.push({ name: 'ارسال آزمون', ok: false, detail: e.message });
    return { ok: false, steps };
  }
}

/** مهاجرت تنظیمات قدیمی پیام‌رسانی (رمزنگاری کلیدها) */
export function migrateMessagingSecrets(db) {
  const m = db && db.settings && db.settings.messaging;
  if (!m || !m.sms) return false;
  const deviceId = (db.settings.server && db.settings.server.deviceId) || 'local';
  let changed = false;
  if (m.sms.apiKey && !isEncoded(m.sms.apiKey)) {
    m.sms.apiKeyEnc = encodeSecret(m.sms.apiKey, deviceId);
    m.sms.apiKey = '';
    changed = true;
  }
  if (m.sms.password && !isEncoded(m.sms.password)) {
    m.sms.passwordEnc = encodeSecret(m.sms.password, deviceId);
    m.sms.password = '';
    changed = true;
  }
  return changed;
}
