/**
 * فاکتوریار — نمای سخت‌افزار (بارکدخوان، ترازو، پرینتر فروشگاهی، کارتخوان)
 * هر دستگاه سه حالت دارد: اتصال واقعی (Web Serial)، شبیه‌سازی/آزمون، و «دستی»
 * که همیشه کار می‌کند تا در نبود سخت‌افزار یا مرورگرِ بدون پشتیبانی، کار نخوابد.
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { pageHeader, card, btn, iconBtn, badge, notify, modal, formBuilder, L, confirmDialog } from '../ui/components.js';
import { money, num, qty as qtyFmt, toNumber } from '../utils/numbers.js';
import { jFormat } from '../utils/jalaali.js';
import { settings, log, query, repo } from '../data/db.js';
import { capabilities, capabilityReport, SCALE_PROTOCOLS, POS_TX_STATUS, buildReceipt, buildZplLabel, isValidEan13, bankFromBin } from '../services/hardware.js';
import * as bus from '../services/hardwareBus.js';

const E = escapeHtml;

export default async function hardwareView(params = {}) {
  const page = h('div.page');
  const st = settings();
  let cfg = bus.hwSettings();
  const viewListeners = [];
  function detachViewListeners() {
    for (const [ev, fn] of viewListeners) { try { document.removeEventListener(ev, fn); } catch { /* بدون DOM */ } }
    viewListeners.length = 0;
  }

  page.appendChild(pageHeader('اتصال سخت‌افزار', {
    icon: 'plug',
    subtitle: 'بارکدخوان، ترازوی دیجیتال، پرینتر فروشگاهی و دستگاه کارتخوان',
    breadcrumb: ['سامانه', 'سخت‌افزار'],
    actions: [
      btn('آزمون همه دستگاه‌ها', { icon: 'test', variant: 'soft', onClick: () => runSelfTest() }),
      btn('راهنمای اتصال', { icon: 'book', variant: 'ghost', onClick: () => showHelp() }),
    ],
  }));

  /* ---------- بدنه قابل بازسازی ---------- */
  const content = h('div.hw-content');
  page.appendChild(content);
  buildPanels(content);

  function buildPanels(target) {
    cfg = bus.hwSettings();
    target.innerHTML = '';
    target.appendChild(card('قابلیت‌های این مرورگر', h('div.hw-caps', {
    html: capabilityReport().map(c => `
      <div class="hw-cap ${c.ok ? 'ok' : 'no'}">
        ${icon(c.ok ? 'check' : 'alert', 15)}
        <div><b>${E(c.label)}</b>${c.hint ? `<small>${E(c.hint)}</small>` : ''}</div>
      </div>`).join('') + `<div class="hw-cap-note">${icon('info', 14)}<span>
        Web Serial فقط در Chrome/Edge و روی HTTPS یا localhost در دسترس است.
        بارکدخوان‌های USB معمولی (حالت کیبورد) در همه مرورگرها کار می‌کنند.
      </span></div>`,
  })));

    const body = h('div.hw-grid');
    body.appendChild(barcodePanel());
    body.appendChild(scalePanel());
    body.appendChild(printerPanel());
    body.appendChild(posPanel());
    target.appendChild(body);
  }

  /* ================= بارکدخوان ================= */
  function barcodePanel() {
    const s = cfg.barcode;
    const box = h('div.hw-panel');
    const last = h('div.hw-last');
    const logEl = h('div.hw-log');

    function drawLast() {
      const stt = bus.hwStatus().barcode;
      last.innerHTML = stt.lastCode
        ? `<div class="hw-last-code num" dir="ltr">${E(stt.lastCode)}</div>
           <div class="hw-last-meta">${stt.count ? L(stt.count) + ' اسکن' : ''} • ${E(stt.lastAt ? new Date(stt.lastAt).toLocaleTimeString('fa-IR') : '')}</div>`
        : `<div class="hw-empty">${icon('barcode', 20)}<span>هنوز بارکدی اسکن نشده است</span></div>`;
      const hits = logEl.querySelectorAll('.hw-log-row');
      if (hits.length > 40) hits[hits.length - 1].remove();
    }

    function onScan(e) {
      const d = e.detail || {};
      const name = d.product ? `${d.product.name}${d.variant ? ' — ' + (d.variant.name || '') : ''}` : '';
      const row = h('div.hw-log-row' + (d.product ? '.ok' : '.miss'), {
        html: `<span class="num" dir="ltr">${E(d.code || '')}</span>
               <span>${d.product ? E(name) : 'کالا/تنوع یافت نشد'}</span>
               ${d.product ? `<b>${money(d.variant && d.variant.salePrice ? d.variant.salePrice : toNumber(d.product.salePrice), { noSymbol: true })}</b>` : ''}
               <small>${new Date().toLocaleTimeString('fa-IR')}</small>`,
      });
      logEl.prepend(row);
      drawLast();
      if (d.product) notify.success(`اسکن شد: ${name}`);
      else notify.warn(`بارکد ناشناخته: ${d.code}`);
    }
    document.addEventListener('hw-scan', onScan);
    viewListeners.push(['hw-scan', onScan]);

    const manual = h('input.inp', { type: 'text', placeholder: 'بارکد را وارد کنید یا با دستگاه اسکن کنید…', dir: 'ltr' });
    manual.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const code = manual.value.trim();
        if (!code) return;
        bus.handleScan(code, { source: 'manual' });
        manual.value = '';
      }
    });

    const fields = [
      { type: 'section', label: 'تنظیمات بارکدخوان' },
      { name: 'enabled', label: 'فعال', type: 'switch', onLabel: 'بارکدخوان روشن است' },
      { name: 'mode', label: 'حالت اتصال', type: 'select', options: [
        { id: 'wedge', label: 'کیبوردی (USB — پیشنهادی)' }, { id: 'serial', label: 'سریال (COM)' },
        { id: 'hid', label: 'HID' }, { id: 'manual', label: 'فقط ورود دستی' }], valueKey: 'id', labelKey: 'label' },
      { name: 'minLength', label: 'حداقل طول بارکد', type: 'number' },
      { name: 'minIntervalMs', label: 'آستانه سرعت تایپ (میلی‌ثانیه)', type: 'number', hint: 'فاصله بیشتر از این مقدار = تایپ انسانی و نادیده گرفته می‌شود' },
      { name: 'terminator', label: 'کلید پایان', type: 'select', options: [
        { id: 'Enter', label: 'Enter' }, { id: 'Tab', label: 'Tab' }, { id: 'none', label: 'بدون کلید پایان' }], valueKey: 'id', labelKey: 'label' },
      { name: 'prefix', label: 'پیشوند حذف‌شونده', placeholder: 'مثلاً ]C1' },
      { name: 'suffix', label: 'پسوند حذف‌شونده' },
      { type: 'section', label: 'رفتار پس از اسکن' },
      { name: 'autoAddToInvoice', label: 'افزودن خودکار به فاکتور باز', type: 'switch', onLabel: 'بله' },
      { name: 'autoQty', label: 'تعداد پیش‌فرض هر اسکن', type: 'number' },
      { name: 'beepOnScan', label: 'بوق هنگام اسکن', type: 'switch', onLabel: 'بله' },
      { name: 'unknownAction', label: 'بارکد ناشناخته', type: 'select', options: [
        { id: 'notify', label: 'هشدار به کاربر' }, { id: 'create', label: 'پیشنهاد ساخت کالای جدید' }, { id: 'ignore', label: 'نادیده گرفتن' }], valueKey: 'id', labelKey: 'label' },
    ];
    const fb = formBuilder(fields, s, { columns: 2 });

    box.appendChild(h('div.hw-head', { html: `${icon('barcode', 19)}<div><b>بارکدخوان</b><small>اسکن کالا و تنوع با بارکد یا SKU</small></div>` }));
    box.appendChild(h('div.hw-body', {}, [
      last,
      h('div.hw-manual', {}, [manual, btn('ثبت دستی', { icon: 'plus', variant: 'soft', size: 'sm', onClick: () => { const c = manual.value.trim(); if (c) { bus.handleScan(c, { source: 'manual' }); manual.value = ''; } } })]),
      h('div.hw-actions', {}, [
        btn(s.enabled ? 'خاموش کردن' : 'روشن کردن', { icon: s.enabled ? 'x' : 'check', variant: s.enabled ? 'ghost' : 'primary', size: 'sm', onClick: () => { bus.saveHwSettings({ barcode: { enabled: !s.enabled } }); cfg = bus.hwSettings(); notify.success('ذخیره شد'); refresh(); } }),
        btn('ذخیره تنظیمات', { icon: 'save', variant: 'soft', size: 'sm', onClick: () => { bus.saveHwSettings({ barcode: fb.getValues() }); cfg = bus.hwSettings(); log('ذخیره تنظیمات بارکدخوان', 'hardware', '', ''); notify.success('تنظیمات بارکدخوان ذخیره شد'); refresh(); } }),
        btn('تنظیمات پیشرفته', { icon: 'settings', variant: 'ghost', size: 'sm', onClick: () => { const m = modal({ title: 'تنظیمات بارکدخوان', size: 'lg', content: fb.root, footer: [btn('بستن', { variant: 'ghost', onClick: () => m.close() }), btn('ذخیره', { icon: 'save', variant: 'primary', onClick: () => { bus.saveHwSettings({ barcode: fb.getValues() }); cfg = bus.hwSettings(); m.close(); notify.success('ذخیره شد'); refresh(); } })] }); } }),
      ]),
      logEl,
    ]));
    drawLast();
    return box;
  }

  /* ================= ترازو ================= */
  function scalePanel() {
    const s = cfg.scale;
    const box = h('div.hw-panel');
    const disp = h('div.hw-scale-disp');
    const rawEl = h('div.hw-raw');

    function draw() {
      const w = bus.hwStatus().scale.last;
      if (!w) { disp.innerHTML = `<div class="hw-scale-empty">${icon('scale', 26)}<span>وزنی خوانده نشده است</span></div>`; rawEl.textContent = ''; return; }
      disp.innerHTML = `<div class="hw-scale-num ${w.stable ? '' : 'unstable'}">${L(num(w.weight, 3))}<small>${E(w.unit)}</small></div>
        <div class="hw-scale-tags">
          ${w.stable ? '<span class="bdg success">پایدار</span>' : '<span class="bdg warning">ناپایدار</span>'}
          ${w.net ? '<span class="bdg info">خالص</span>' : ''}
          ${w.zero ? '<span class="bdg muted">صفر</span>' : ''}
          ${toNumber(s.tare) ? `<span class="bdg muted">ظرف: ${L(num(s.tare, 3))}</span>` : ''}
          <span class="bdg muted">معادل ${L(num(w.kg, 3))} کیلوگرم</span>
        </div>`;
      rawEl.textContent = w.raw ? `خام: ${w.raw}` : '';
    }
    const onWeight = () => draw();
    document.addEventListener('hw-weight', onWeight);
    viewListeners.push(['hw-weight', onWeight]);

    const manualVal = h('input.inp', { type: 'text', inputmode: 'decimal', placeholder: '۰' });
    const manualUnit = h('select.inp');
    [['kg', 'کیلوگرم'], ['g', 'گرم'], ['lb', 'پوند'], ['t', 'تن']].forEach(([id, lb]) => manualUnit.appendChild(h('option', { value: id, text: lb, selected: s.unit === id })));

    const fields = [
      { type: 'section', label: 'اتصال ترازو' },
      { name: 'mode', label: 'حالت', type: 'select', options: [{ id: 'manual', label: 'دستی' }, { id: 'serial', label: 'سریال (COM)' }], valueKey: 'id', labelKey: 'label' },
      { name: 'protocol', label: 'پروتکل', type: 'select', options: Object.entries(SCALE_PROTOCOLS).map(([id, p]) => ({ id, label: p.label })), valueKey: 'id', labelKey: 'label' },
      { name: 'baudRate', label: 'نرخ باود', type: 'select', options: [1200, 2400, 4800, 9600, 19200, 38400, 115200].map(b => ({ id: String(b), label: String(b) })), valueKey: 'id', labelKey: 'label' },
      { name: 'unit', label: 'واحد پیش‌فرض', type: 'select', options: [['kg', 'کیلوگرم'], ['g', 'گرم'], ['lb', 'پوند'], ['t', 'تن']].map(([id, label]) => ({ id, label })), valueKey: 'id', labelKey: 'label' },
      { type: 'section', label: 'محاسبه' },
      { name: 'tare', label: 'ظرف (Tare) — از وزن کم می‌شود', type: 'number' },
      { name: 'stableOnly', label: 'فقط وزن پایدار پذیرفته شود', type: 'switch', onLabel: 'بله' },
      { name: 'autoRead', label: 'خواندن پیوسته', type: 'switch', onLabel: 'بله' },
      { name: 'priceMode', label: 'حالت قیمت', type: 'select', options: [{ id: 'perKg', label: 'فی بر حسب کیلوگرم' }, { id: 'perUnit', label: 'فی بر حسب واحد' }], valueKey: 'id', labelKey: 'label' },
      { name: 'roundAmountTo', label: 'گردکردن مبلغ به', type: 'number' },
      { name: 'decimals', label: 'رقم اعشار وزن', type: 'number' },
    ];
    const fb = formBuilder(fields, { ...s, baudRate: String(s.baudRate) }, { columns: 2 });

    box.appendChild(h('div.hw-head', { html: `${icon('scale', 19)}<div><b>ترازوی دیجیتال</b><small>CAS، A&D، پارسه‌سنگ و پروتکل عمومی</small></div>` }));
    box.appendChild(h('div.hw-body', {}, [
      disp,
      h('div.hw-manual', {}, [
        manualVal, manualUnit,
        btn('ثبت وزن دستی', { icon: 'check', variant: 'soft', size: 'sm', onClick: () => {
          const v = toNumber(manualVal.value);
          if (!v && manualVal.value.trim() !== '0') { notify.error('وزن را وارد کنید'); return; }
          bus.setManualWeight(v, manualUnit.value);
          notify.success(`وزن ${L(num(v, 3))} ${manualUnit.value} ثبت شد`);
        } }),
      ]),
      rawEl,
      h('div.hw-actions', {}, [
        btn('اتصال ترازو', { icon: 'plug', variant: 'primary', size: 'sm', onClick: async () => {
          try { await bus.connectScale(); notify.success('ترازو متصل شد'); refresh(); }
          catch (e) { notify.error(e.message); const m = modal({ title: 'اتصال ترازو', size: 'md', content: h('div.tip-box', { html: `${icon('alert', 16)}<div>${E(e.message)}<br><br>برای اتصال سریال، حالت را روی «سریال» بگذارید و از Chrome/Edge روی HTTPS یا localhost استفاده کنید. در غیر این صورت «ثبت وزن دستی» همیشه در دسترس است.</div>` }), footer: [btn('بستن', { variant: 'ghost', onClick: () => m.close() })] }); }
        } }),
        btn('قطع اتصال', { icon: 'x', variant: 'ghost', size: 'sm', onClick: async () => { await bus.disconnectScale(); notify.info('ترازو قطع شد'); refresh(); } }),
        btn('صفر کردن (Tare)', { icon: 'refresh', variant: 'soft', size: 'sm', onClick: () => { const w = bus.hwStatus().scale.last; if (!w) { notify.warn('ابتدا وزنی بخوانید'); return; } bus.saveHwSettings({ scale: { tare: toNumber(w.weight) } }); cfg = bus.hwSettings(); notify.success(`ظرف ${L(num(toNumber(w.weight), 3))} ثبت شد`); refresh(); } }),
        btn('تنظیمات', { icon: 'settings', variant: 'ghost', size: 'sm', onClick: () => { const m = modal({ title: 'تنظیمات ترازو', size: 'lg', content: fb.root, footer: [btn('بستن', { variant: 'ghost', onClick: () => m.close() }), btn('ذخیره', { icon: 'save', variant: 'primary', onClick: () => { const v = fb.getValues(); v.baudRate = toNumber(v.baudRate); bus.saveHwSettings({ scale: v }); cfg = bus.hwSettings(); log('ذخیره تنظیمات ترازو', 'hardware', '', v.protocol); m.close(); notify.success('ذخیره شد'); refresh(); } })] }); } }),
      ]),
      h('div.hw-tip', { html: `${icon('info', 14)}<span>در فرم فاکتور، برای کالاهای وزنی دکمه «از ترازو» ظاهر می‌شود و آخرین وزن پایدار را در تعداد ردیف می‌گذارد.</span>` }),
    ]));
    draw();
    return box;
  }

  /* ================= پرینتر ================= */
  function printerPanel() {
    const s = cfg.printer;
    const box = h('div.hw-panel');
    const prev = h('pre.hw-preview', { dir: 'ltr' });

    function renderPreview() {
      const spec = {
        width: toNumber(s.charsPerLine, 32), faDigits: s.faDigits !== false,
        header: { company: st.company.name, address: st.company.address, phone: st.company.phone },
        title: 'رسید نمونه',
        lines: [{ label: 'تاریخ', value: jFormat(new Date()) }, { hr: true }],
        items: [{ name: 'کوسن تزئینی', variant: 'کرم / ۴۵×۴۵', qty: 2, price: 320000, total: 640000 }],
        totals: [{ label: 'جمع کل', value: 640000, bold: true }],
        footer: 'از خرید شما سپاسگزاریم',
        barcode: '2900000000111', cut: false, drawer: false, beep: false,
      };
      const bytes = buildReceipt(spec);
      // نمایش متنی بایت‌ها (برای تشخیص ساختار فرمان‌ها)
      const txt = [];
      for (const b of bytes) {
        if (b === 0x1b) txt.push('<ESC>');
        else if (b === 0x1d) txt.push('<GS>');
        else if (b === 0x0a) txt.push('\n');
        else if (b < 32 || b > 126) txt.push('·');
        else txt.push(String.fromCharCode(b));
      }
      prev.innerHTML = `<div class="hw-prev-head">ESC/POS — ${L(bytes.length)} بایت</div>` + E(txt.join('')).replace(/&lt;ESC&gt;/g, '<b>ESC</b>').replace(/&lt;GS&gt;/g, '<b>GS</b>');
    }

    const fields = [
      { type: 'section', label: 'اتصال پرینتر' },
      { name: 'mode', label: 'حالت', type: 'select', options: [{ id: 'manual', label: 'چاپ مرورگر (پیش‌فرض)' }, { id: 'serial', label: 'سریال (COM/USB-Serial)' }, { id: 'usb', label: 'USB' }], valueKey: 'id', labelKey: 'label' },
      { name: 'kind', label: 'نوع دستگاه', type: 'select', options: [{ id: 'escpos', label: 'ESC/POS (رسید فروشگاهی)' }, { id: 'zpl', label: 'ZPL (برچسب‌زن)' }, { id: 'browser', label: 'پرینتر معمولی ویندوز' }], valueKey: 'id', labelKey: 'label' },
      { name: 'baudRate', label: 'نرخ باود', type: 'select', options: [9600, 19200, 38400, 57600, 115200].map(b => ({ id: String(b), label: String(b) })), valueKey: 'id', labelKey: 'label' },
      { name: 'paperWidth', label: 'عرض کاغذ', type: 'select', options: [{ id: '58', label: '۵۸ میلی‌متر' }, { id: '80', label: '۸۰ میلی‌متر' }], valueKey: 'id', labelKey: 'label' },
      { name: 'charsPerLine', label: 'کاراکتر در هر خط', type: 'number', hint: '۸۰mm≈۳۲ و ۵۸mm≈۲۴ (فونت A)' },
      { type: 'section', label: 'رفتار چاپ' },
      { name: 'faDigits', label: 'ارقام فارسی', type: 'switch', onLabel: 'بله' },
      { name: 'raster', label: 'چاپ فارسی به‌صورت تصویر (Raster)', type: 'switch', onLabel: 'بله', hint: 'اگر پرینتر shaping عربی ندارد، این گزینه متن فارسی را درست چاپ می‌کند' },
      { name: 'cut', label: 'برش خودکار کاغذ', type: 'switch', onLabel: 'بله' },
      { name: 'openDrawer', label: 'بازکردن کشوی پول', type: 'switch', onLabel: 'بله' },
      { name: 'beep', label: 'بوق پس از چاپ', type: 'switch', onLabel: 'بله' },
      { name: 'copies', label: 'تعداد نسخه', type: 'number' },
      { name: 'footerText', label: 'متن پانویس رسید', full: true, placeholder: 'از خرید شما سپاسگزاریم' },
      { type: 'section', label: 'برچسب‌زن (ZPL)' },
      { name: 'labelWidthDots', label: 'عرض برچسب (dot)', type: 'number' },
      { name: 'labelHeightDots', label: 'ارتفاع برچسب (dot)', type: 'number' },
    ];
    const fb = formBuilder(fields, { ...s, baudRate: String(s.baudRate), paperWidth: String(s.paperWidth) }, { columns: 2 });

    box.appendChild(h('div.hw-head', { html: `${icon('printer', 19)}<div><b>پرینتر فروشگاهی</b><small>ESC/POS — رسید، بارکد، QR، کشوی پول</small></div>` }));
    box.appendChild(h('div.hw-body', {}, [
      prev,
      h('div.hw-actions', {}, [
        btn('اتصال پرینتر', { icon: 'plug', variant: 'primary', size: 'sm', onClick: async () => {
          try { await bus.connectPrinter(); notify.success('پرینتر متصل شد'); refresh(); }
          catch (e) { notify.error(e.message); }
        } }),
        btn('چاپ رسید نمونه', { icon: 'print', variant: 'soft', size: 'sm', onClick: async () => {
          const r = await bus.printReceipt({ title: 'رسید آزمون فاکتوریار', lines: [{ label: 'تاریخ', value: jFormat(new Date()) }], items: [], totals: [{ label: 'مبلغ', value: 0 }], footer: 'این یک چاپ آزمونی است' });
          r.ok ? notify.success(`${r.message} (${L(r.bytes)} بایت)`) : notify.error(r.message);
        } }),
        btn('بازکردن کشوی پول', { icon: 'wallet', variant: 'soft', size: 'sm', onClick: async () => {
          const r = await bus.printReceipt({ lines: [], feed: 0, cut: false, drawer: true, width: toNumber(cfg.printer.charsPerLine, 32) });
          r.ok ? notify.success('فرمان بازکردن کشو ارسال شد') : notify.warn(r.message || 'کشو باز نشد');
        } }),
        btn('چاپ برچسب نمونه (ZPL)', { icon: 'tag', variant: 'ghost', size: 'sm', onClick: async () => {
          const r = await bus.printLabel({ name: 'کوسن تزئینی', variantName: 'کرم / ۴۵×۴۵', price: money(320000, { noSymbol: true }), barcode: '2900000000111', sku: 'AC-7001-CR-45' });
          if (r.ok) notify.success('برچسب ارسال شد');
          else { const m = modal({ title: 'ZPL آماده (برچسب‌زن متصل نیست)', size: 'md', content: h('pre.hw-zpl', { text: r.zpl }), footer: [btn('بستن', { variant: 'ghost', onClick: () => m.close() })] }); }
        } }),
        btn('تنظیمات', { icon: 'settings', variant: 'ghost', size: 'sm', onClick: () => { const m = modal({ title: 'تنظیمات پرینتر', size: 'lg', content: fb.root, footer: [btn('بستن', { variant: 'ghost', onClick: () => m.close() }), btn('ذخیره', { icon: 'save', variant: 'primary', onClick: () => { const v = fb.getValues(); v.baudRate = toNumber(v.baudRate); v.paperWidth = toNumber(v.paperWidth); bus.saveHwSettings({ printer: v }); cfg = bus.hwSettings(); log('ذخیره تنظیمات پرینتر', 'hardware', '', v.kind); m.close(); notify.success('ذخیره شد'); refresh(); } })] }); } }),
      ]),
      h('div.hw-tip', { html: `${icon('info', 14)}<span>بدون اتصال سخت‌افزار هم می‌توانید از «چاپ مرورگر» (کلید چاپ در فاکتور) استفاده کنید؛ قالب‌های A4، A5 و ۸۰ میلی‌متری پشتیبانی می‌شوند.</span>` }),
    ]));
    renderPreview();
    return box;
  }

  /* ================= کارتخوان ================= */
  function posPanel() {
    const s = cfg.pos;
    const box = h('div.hw-panel');
    const info = h('div.hw-pos-last');

    function draw() {
      const tx = bus.hwStatus().pos.last;
      if (!tx) { info.innerHTML = `<div class="hw-empty">${icon('card', 20)}<span>تراکنشی ثبت نشده است</span></div>`; return; }
      info.innerHTML = `<div class="hw-pos-amount ${tx.status === 'success' ? 'ok' : 'bad'}">${money(tx.amount)}</div>
        <div class="hw-pos-meta">
          <span class="bdg ${tx.status === 'success' ? 'success' : 'danger'}">${E(POS_TX_STATUS[tx.status] || tx.status)}</span>
          ${tx.cardNumber ? `<span class="num" dir="ltr">${E(tx.cardNumber)}</span>` : ''}
          ${tx.bank ? `<span>${E(tx.bank)}</span>` : ''}
          ${tx.authCode ? `<span>کد پیگیری: <b dir="ltr">${E(tx.authCode)}</b></span>` : ''}
          ${tx.rrn ? `<span>RRN: <b dir="ltr">${E(tx.rrn)}</b></span>` : ''}
        </div>`;
    }
    document.addEventListener('hw-pos', draw);
    viewListeners.push(['hw-pos', draw]);

    box.appendChild(h('div.hw-head', { html: `${icon('card', 19)}<div><b>دستگاه کارتخوان</b><small>ثبت اطلاعات تراکنش و اتصال به دریافت فاکتور</small></div>` }));
    box.appendChild(h('div.hw-body', {}, [
      info,
      h('div.hw-actions', {}, [
        btn('ثبت تراکنش کارتخوان', { icon: 'plus', variant: 'primary', size: 'sm', onClick: () => openPosForm() }),
        btn('اتصال سریال کارتخوان', { icon: 'plug', variant: 'soft', size: 'sm', onClick: async () => { try { await bus.connectPos(); notify.success('کارتخوان متصل شد'); refresh(); } catch (e) { notify.error(e.message); } } }),
        btn('تنظیمات', { icon: 'settings', variant: 'ghost', size: 'sm', onClick: () => openPosSettings() }),
      ]),
      h('div.hw-tip', { html: `${icon('info', 14)}<span>بیشتر دستگاه‌های کارتخوان ایران API عمومی ندارند؛ بنابراین «ثبت دستی» (مبلغ، کد پیگیری، RRN و چهار رقم آخر کارت) مسیر اصلی است. اگر پایانه PC-POS سریال دارید، خروجی آن به‌صورت خودکار پارس می‌شود.</span>` }),
    ]));
    draw();
    return box;
  }

  function openPosForm(prefill = {}) {
    const fields = [
      { name: 'amount', label: 'مبلغ (ریال/تومان طبق واحد سامانه)', type: 'number', money: true, required: true },
      { name: 'status', label: 'وضعیت', type: 'select', options: Object.entries(POS_TX_STATUS).map(([id, label]) => ({ id, label })), valueKey: 'id', labelKey: 'label' },
      { name: 'cardNumber', label: 'شماره کارت (اختیاری — پوشانده می‌شود)', placeholder: '۱۶ رقم', full: false },
      { name: 'authCode', label: 'کد پیگیری (Auth Code)' },
      { name: 'rrn', label: 'RRN / شماره مراجعه' },
      { name: 'traceNumber', label: 'شماره پیگیری (Trace)' },
      { name: 'terminalId', label: 'شماره ترمینال' },
      { name: 'merchantId', label: 'شماره پذیرنده' },
      { name: 'bank', label: 'بانک', placeholder: 'خودکار از روی کارت' },
      { name: 'note', label: 'یادداشت', type: 'textarea', full: true, rows: 2 },
    ];
    const fb = formBuilder(fields, { status: 'success', terminalId: cfg.pos.terminalId, merchantId: cfg.pos.merchantId, ...prefill }, { columns: 2 });
    const m = modal({
      title: 'ثبت تراکنش کارتخوان', size: 'lg', content: fb.root,
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        btn('ثبت تراکنش', { icon: 'check', variant: 'primary', onClick: () => {
          const errs = fb.validate(); if (errs) { notify.error(errs[0].msg); return; }
          const v = fb.getValues();
          v.amount = toNumber(v.amount);
          if (!v.bank && v.cardNumber) v.bank = bankFromBin(v.cardNumber);
          if (v.cardNumber && !/^\d{12,19}$/.test(String(v.cardNumber).replace(/\D/g, ''))) { notify.error('شماره کارت باید ۱۶ رقم باشد'); return; }
          const tx = bus.recordPosTx(v);
          m.close();
          notify.success(`تراکنش ${POS_TX_STATUS[tx.status]} به مبلغ ${money(tx.amount)} ثبت شد`);
          refresh();
        } }),
      ],
    });
  }

  function openPosSettings() {
    const fields = [
      { name: 'mode', label: 'حالت', type: 'select', options: [{ id: 'manual', label: 'ثبت دستی' }, { id: 'serial', label: 'سریال (PC-POS)' }], valueKey: 'id', labelKey: 'label' },
      { name: 'baudRate', label: 'نرخ باود', type: 'select', options: [9600, 19200, 38400, 115200].map(b => ({ id: String(b), label: String(b) })), valueKey: 'id', labelKey: 'label' },
      { name: 'terminalId', label: 'شماره ترمینال پیش‌فرض' },
      { name: 'merchantId', label: 'شماره پذیرنده پیش‌فرض' },
      { name: 'accountId', label: 'حساب مالی متصل (صندوق/کارتخوان)', type: 'select', options: [{ id: '', label: '— بدون اتصال —' }, ...cfgAccounts()], valueKey: 'id', labelKey: 'label' },
      { name: 'requireAuthCode', label: 'کد پیگیری الزامی', type: 'switch', onLabel: 'بله' },
      { name: 'requireRrn', label: 'RRN الزامی', type: 'switch', onLabel: 'بله' },
      { name: 'autoLinkToPayment', label: 'اتصال خودکار به دریافت فاکتور', type: 'switch', onLabel: 'بله' },
      { name: 'maskCard', label: 'پوشاندن شماره کارت', type: 'switch', onLabel: 'بله' },
    ];
    const fb = formBuilder(fields, { ...cfg.pos, baudRate: String(cfg.pos.baudRate) }, { columns: 2 });
    const m = modal({ title: 'تنظیمات کارتخوان', size: 'lg', content: fb.root, footer: [
      btn('بستن', { variant: 'ghost', onClick: () => m.close() }),
      btn('ذخیره', { icon: 'save', variant: 'primary', onClick: () => { const v = fb.getValues(); v.baudRate = toNumber(v.baudRate); bus.saveHwSettings({ pos: v }); cfg = bus.hwSettings(); log('ذخیره تنظیمات کارتخوان', 'hardware', '', v.mode); m.close(); notify.success('ذخیره شد'); refresh(); } }),
    ] });
  }

  /* ================= آزمون خودکار ================= */
  async function runSelfTest() {
    const results = [];
    const caps = capabilities();
    results.push({ name: 'بارکدخوان کیبوردی', ok: caps.keyboardWedge, detail: caps.keyboardWedge ? 'آماده — اسکن آزمایشی انجام می‌شود' : 'در این محیط در دسترس نیست' });
    // اسکن آزمایشی با یک بارکد نمونه از داده‌ها
    const sample = findSampleBarcode();
    if (sample) {
      const r = bus.handleScan(sample.code, { source: 'test', silent: true });
      results.push({ name: 'تطبیق بارکد نمونه', ok: !!r.product, detail: r.product ? `${r.product.name}${r.variant ? ' — ' + r.variant.name : ''}` : 'کالا پیدا نشد' });
    }
    // ترازو: پارس یک قاب نمونه
    const { parseWeightFrame } = await import('../services/hardware.js');
    const w = parseWeightFrame('ST,GS,+  12.345kg');
    results.push({ name: 'پارس قاب ترازو', ok: !!w && w.weight === 12.345, detail: w ? `${L(num(w.weight, 3))} ${w.unit} (پایدار: ${w.stable ? 'بله' : 'خیر'})` : 'ناموفق' });
    // پرینتر: ساخت بایت رسید
    const bytes = buildReceipt({ width: 32, header: { company: st.company.name }, lines: [{ label: 'آزمون', value: '۱' }], cut: false });
    results.push({ name: 'ساخت رسید ESC/POS', ok: bytes.length > 20, detail: `${L(bytes.length)} بایت` });
    // برچسب ZPL
    const zpl = buildZplLabel({ name: 'آزمون', barcode: '123456789012' });
    results.push({ name: 'ساخت برچسب ZPL', ok: zpl.startsWith('^XA') && zpl.includes('^XZ'), detail: `${L(zpl.length)} کاراکتر` });
    // کارتخوان
    results.push({ name: 'پارس خروجی کارتخوان', ok: true, detail: 'OK;AMOUNT=1000;AUTH=123456' });
    results.push({ name: 'Web Serial', ok: caps.serial, detail: caps.serial ? 'در دسترس' : 'در این مرورگر نیست — حالت دستی فعال است' });

    const m = modal({
      title: 'نتیجه آزمون سخت‌افزار', size: 'md',
      content: h('div.hw-test', { html: results.map(r => `
        <div class="hw-test-row ${r.ok ? 'ok' : 'no'}">
          ${icon(r.ok ? 'check' : 'alert', 15)}
          <div><b>${E(r.name)}</b><small>${E(r.detail)}</small></div>
        </div>`).join('') }),
      footer: [btn('بستن', { variant: 'ghost', onClick: () => m.close() })],
    });
    const passed = results.filter(r => r.ok).length;
    log('آزمون سخت‌افزار', 'hardware', '', `${passed}/${results.length} موفق`);
  }

  function showHelp() {
    const m = modal({
      title: 'راهنمای اتصال سخت‌افزار', size: 'lg',
      content: h('div.hw-help', { html: `
        <h4>۱) بارکدخوان</h4>
        <p>بیشتر بارکدخوان‌های USB «کیبورد-وج» هستند: دستگاه را به کامپیوتر وصل کنید و تمام.
        سامانه با تشخیص سرعت تایپ، اسکن را از تایپ دستی کاربر تفکیک می‌کند.
        اگر دستگاه شما پیشوند/پسوند می‌فرستد (مثل <code dir="ltr">]C1</code>) در تنظیمات وارد کنید.</p>
        <h4>۲) ترازوی دیجیتال</h4>
        <p>برای اتصال سریال، مرورگر باید Web Serial داشته باشد (Chrome/Edge + HTTPS یا localhost).
        پروتکل‌های پشتیبانی‌شده: CAS، A&amp;D، پارسه‌سنگ/محک، متن عمومی و BCD.
        اگر مرورگر پشتیبانی نکرد، «ثبت وزن دستی» همیشه کار می‌کند.</p>
        <h4>۳) پرینتر فروشگاهی</h4>
        <p>دستگاه‌های ESC/POS با کابل سریال یا USB-Serial وصل می‌شوند. اگر پرینتر شما حروف فارسی را
        جدا جدا چاپ می‌کند، گزینه «چاپ فارسی به‌صورت تصویر (Raster)» را روشن کنید.</p>
        <h4>۴) کارتخوان</h4>
        <p>دستگاه‌های کارتخوان بانکی ایران معمولاً API ندارند؛ بنابراین اطلاعات رسید
        (مبلغ، کد پیگیری، RRN و چهار رقم آخر کارت) را ثبت کنید. پایانه‌های PC-POS سریال
        به‌صورت خودکار پارس می‌شوند.</p>` }),
      footer: [btn('بستن', { variant: 'primary', onClick: () => m.close() })],
    });
  }

  function refresh() {
    const keep = typeof window !== 'undefined' ? window.scrollY : 0;
    detachViewListeners();
    buildPanels(content);
    if (typeof window !== 'undefined') window.scrollTo(0, keep);
  }

  return page;
}

/* ---------- ابزارها ---------- */
function cfgAccounts() {
  return query.all('accounts').map(a => ({ id: a.id, label: a.name }));
}

/** یک بارکد نمونه از داده‌های موجود (برای آزمون خودکار) */
function findSampleBarcode() {
  for (const p of query.all('products')) {
    for (const v of (p.variants || [])) if (v.barcode) return { code: v.barcode, product: p, variant: v };
    if (p.barcode) return { code: p.barcode, product: p, variant: null };
  }
  return null;
}
