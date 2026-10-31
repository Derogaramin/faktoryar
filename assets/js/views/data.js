/**
 * فاکتوریار — مدیریت داده: پشتیبان‌گیری، بازیابی، ورود/خروج، داده نمونه و اتصال سرور
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { settings, setSettings, log, resetAll, importAll, query } from '../data/db.js';
import { storageInfo, listInternalBackups, restoreInternalBackup, pushInternalBackup, exportInternalBackup, setPrefs } from '../data/store.js';
import { toNumber } from '../utils/numbers.js';
import { jFormat } from '../utils/jalaali.js';
import { pageHeader, card, btn, notify, tabs, confirmDialog, modal, formBuilder, dataTable, emptyState, statGrid, kpi, L } from '../ui/components.js';
import * as io from '../services/io.js';
import * as srv from '../services/server.js';
import { seed, clearSeed, seedStats, hasAnyData } from '../data/seed.js';
import { applySettingsToUI } from '../app.js';

const E = escapeHtml;

export default async function dataView(params = {}) {
  let active = params.tab || 'local';
  let lastDiag = null;          // نتیجه آخرین «آزمون کامل اتصال» (پس از render() هم نگه داشته می‌شود)
  const page = h('div.page');

  page.appendChild(pageHeader('داده، پشتیبان و سرور', {
    icon: 'database',
    subtitle: 'پشتیبان‌گیری، بازیابی، ورود و خروج داده‌ها و همگام‌سازی با سرور PHP',
    breadcrumb: ['سامانه', 'داده و پشتیبان'],
    actions: [btn('پشتیبان‌گیری فوری', { icon: 'download', variant: 'primary', onClick: () => { io.backupFull(); io.internalBackup('دستی از رابط کاربری'); notify.success('فایل پشتیبان دانلود شد'); render(); } })],
  }));

  const info = storageInfo();
  page.appendChild(statGrid([
    kpi({ title: 'حجم داده سامانه', value: info.appSizeText, sub: `${L(Object.values(info.counts).reduce((a, b) => a + b, 0))} رکورد`, icon: 'database', color: 'primary' }),
    kpi({ title: 'مصرف سهمیه مرورگر', value: L(Math.round(info.percent)) + '٪', sub: 'حداکثر حدود ۵ مگابایت', icon: 'chart', color: info.percent > 80 ? 'danger' : info.percent > 50 ? 'warning' : 'success' }),
    kpi({ title: 'پشتیبان‌های داخلی', value: L(listInternalBackups().length), sub: 'در حافظه محلی نگهداری می‌شود', icon: 'cloud', color: 'info' }),
    kpi({ title: 'وضعیت سرور', value: srv.syncState().enabled ? (srv.syncState().status === 'online' ? 'متصل' : 'پیکربندی‌شده') : 'حالت محلی', sub: srv.syncState().lastSyncAt ? 'آخرین همگام‌سازی: ' + jFormat(new Date(srv.syncState().lastSyncAt), true) : 'بدون همگام‌سازی', icon: 'shield', color: srv.syncState().enabled ? 'success' : 'warning', onClick: () => { active = 'server'; render(); } }),
  ], 4));

  page.appendChild(tabs([
    { key: 'local', label: 'پشتیبان و بازیابی', icon: 'download' },
    { key: 'transfer', label: 'ورود و خروج داده', icon: 'swap' },
    { key: 'server', label: 'اتصال به سرور', icon: 'cloud' },
    { key: 'sample', label: 'داده نمونه', icon: 'star' },
    { key: 'danger', label: 'بازنشانی', icon: 'alert' },
  ], active, k => { active = k; render(); }));

  const holder = h('div');
  page.appendChild(holder);

  function render() {
    holder.innerHTML = '';
    holder.appendChild({ local: localPanel, transfer: transferPanel, server: serverPanel, sample: samplePanel, danger: dangerPanel }[active]() );
  }

  /* ================= پشتیبان و بازیابی ================= */
  function localPanel() {
    const wrap = h('div.stack');
    const backups = listInternalBackups();

    wrap.appendChild(card('پشتیبان‌گیری', h('div.doc-content', {
      html: `<p>فایل پشتیبان شامل <b>همه داده‌ها</b> (کالاها، اسناد، گردش انبار، تراکنش‌های مالی، تنظیمات و کاربران) است.
      این فایل را می‌توانید روی همان مرورگر یا مرورگر/دستگاه دیگری بازیابی کنید.</p>`,
    }), {
      actions: [
        btn('دانلود پشتیبان JSON', { icon: 'download', variant: 'primary', onClick: () => { io.backupFull(); io.internalBackup('دستی'); notify.success('دانلود شد'); render(); } }),
        btn('پشتیبان XML', { icon: 'file', variant: 'soft', onClick: () => { io.backupXML(); notify.success('فایل XML دانلود شد'); } }),
        btn('پشتیبان داخلی (بدون دانلود)', { icon: 'database', variant: 'outline', onClick: () => { pushInternalBackup('دستی از رابط کاربری'); notify.success('یک نسخه داخلی ذخیره شد'); render(); } }),
      ],
    }));

    wrap.appendChild(card('بازیابی از فایل', h('div.row-flex', {}, [
      btn('بازیابی از فایل JSON', {
        icon: 'upload', variant: 'primary',
        onClick: async () => {
          const ok = await confirmDialog({ title: 'بازیابی داده', message: 'همه داده‌های فعلی با محتوای فایل پشتیبان <b>جایگزین</b> می‌شود. ادامه می‌دهید؟', confirmText: 'انتخاب فایل و بازیابی', danger: true, details: 'پیشنهاد می‌شود ابتدا یک پشتیبان از وضعیت فعلی بگیرید.' });
          if (!ok) return;
          try {
            io.internalBackup('پیش از بازیابی');
            const res = await io.restoreFromJSONFile();
            if (!res) return;
            applySettingsToUI();
            notify.success('داده‌ها با موفقیت بازیابی شد');
            setTimeout(() => location.reload(), 900);
          } catch (e) { notify.error('خطا در بازیابی: ' + e.message); }
        },
      }),
      btn('بازیابی از فایل XML', {
        icon: 'upload', variant: 'soft',
        onClick: async () => {
          const ok = await confirmDialog({ title: 'بازیابی از XML', message: 'داده‌ها با محتوای فایل XML جایگزین می‌شود. ادامه؟', confirmText: 'انتخاب فایل', danger: true });
          if (!ok) return;
          try { io.internalBackup('پیش از بازیابی XML'); await io.restoreFromXMLFile(); applySettingsToUI(); notify.success('بازیابی شد'); setTimeout(() => location.reload(), 900); }
          catch (e) { notify.error(e.message); }
        },
      }),
      btn('ادغام (بدون جایگزینی کامل)', {
        icon: 'swap', variant: 'ghost',
        onClick: async () => {
          try {
            const { readJSONFile } = await import('../utils/files.js');
            const obj = await readJSONFile();
            if (!obj) return;
            const res = importAll(obj, 'merge');
            notify.success(`${L(res.added)} رکورد جدید افزوده و ${L(res.updated)} رکورد به‌روز شد`);
            setTimeout(() => location.reload(), 900);
          } catch (e) { notify.error(e.message); }
        },
      }),
    ])));

    wrap.appendChild(card('پشتیبان‌های داخلی (چرخشی در حافظه محلی)',
      backups.length ? dataTable({
        columns: [
          { key: 'at', label: 'زمان', align: 'center', width: '170px', value: r => `<span class="num">${jFormat(new Date(r.at), true)}</span>` },
          { key: 'note', label: 'شرح', align: 'left', value: r => E(r.note || '—') },
          { key: 'sizeText', label: 'حجم', align: 'center', width: '110px', value: r => E(r.sizeText) },
        ],
        rows: backups, pageSize: 10, dense: true,
        actions: [
          {
            icon: 'refresh', title: 'بازیابی این نسخه', variant: 'success',
            onClick: async r => {
              const ok = await confirmDialog({ title: 'بازیابی نسخه داخلی', message: `نسخه ${jFormat(new Date(r.at), true)} بازیابی شود؟ داده‌های فعلی جایگزین می‌شود.`, confirmText: 'بازیابی', danger: true });
              if (!ok) return;
              try { restoreInternalBackup(r.id); notify.success('بازیابی شد'); setTimeout(() => location.reload(), 900); }
              catch (e) { notify.error(e.message); }
            },
          },
          {
            icon: 'download', title: 'دانلود این نسخه',
            onClick: r => {
              try {
                const data = exportInternalBackup(r.id);
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url; a.download = `faktoryar-internal-${r.id}.json`;
                document.body.appendChild(a); a.click();
                setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1200);
                notify.success('نسخه داخلی دانلود شد');
              } catch (e) { notify.error(e.message); }
            },
          },
        ],
      }).el : emptyState('پشتیبان داخلی وجود ندارد', { icon: 'cloud' }), {
      actions: [btn('ایجاد نسخه جدید', { icon: 'plus', size: 'sm', variant: 'soft', onClick: () => { pushInternalBackup('دستی'); notify.success('ذخیره شد'); render(); } })],
    }));

    return wrap;
  }

  /* ================= ورود و خروج داده ================= */
  function transferPanel() {
    const wrap = h('div.stack');
    const tables = Object.entries(io.TABLES);

    wrap.appendChild(card('خروجی گرفتن از جدول‌ها', h('div.doc-content', {
      html: '<p>از هر جدول می‌توانید در قالب <b>CSV</b> (سازگار با اکسل فارسی)، <b>Excel</b> یا <b>XML</b> خروجی بگیرید. خروجی کامل همه جدول‌ها نیز در قالب یک فایل اکسل چندبرگی در دسترس است.</p>',
    }), {
      actions: [btn('خروجی اکسلِ همه جدول‌ها', { icon: 'download', variant: 'primary', onClick: () => { try { io.exportTableXLSX(tables.map(([k]) => k)); notify.success('فایل اکسل دانلود شد'); } catch (e) { notify.error(e.message); } } })],
    }));

    const list = h('div.dt-wrap');
    list.appendChild(dataTable({
      columns: [
        { key: 'label', label: 'جدول', align: 'left', value: r => `<b>${E(r.label)}</b>` },
        { key: 'count', label: 'تعداد رکورد', align: 'center', width: '110px', value: r => L(r.count) },
        { key: 'cols', label: 'ستون‌ها', align: 'center', width: '90px', value: r => L(r.columns) },
      ],
      rows: tables.map(([key, t]) => ({ key, label: t.label, count: t.rows().length, columns: t.columns.length })),
      pageSize: 20, dense: true, sortKey: 'count',
      actions: [
        { icon: 'download', title: 'خروجی CSV', variant: 'soft', onClick: r => { try { io.exportTableCSV(r.key); notify.success('CSV دانلود شد'); } catch (e) { notify.error(e.message); } } },
        { icon: 'file', title: 'خروجی XML', onClick: r => { try { io.exportTableXML(r.key); notify.success('XML دانلود شد'); } catch (e) { notify.error(e.message); } } },
        { icon: 'grid', title: 'خروجی اکسل', onClick: r => { try { io.exportTableXLSX([r.key]); notify.success('اکسل دانلود شد'); } catch (e) { notify.error(e.message); } } },
      ],
    }).el);
    wrap.appendChild(card('فهرست جدول‌ها', list));

    // ورود داده
    wrap.appendChild(card('ورود داده از فایل', h('div.doc-content', {
      html: `<div class="step-list">
        <div class="step"><div>فایل CSV یا Excel خود را انتخاب کنید (ستون اول باید عنوان باشد).</div></div>
        <div class="step"><div>ستون‌های فایل را به فیلدهای سامانه نگاشت کنید — نگاشت اولیه به‌صورت خودکار بر اساس نام ستون‌ها انجام می‌شود.</div></div>
        <div class="step"><div>روش ورود را انتخاب کنید: «افزودن یا به‌روزرسانی بر اساس کد»، «فقط موارد جدید» یا «فقط به‌روزرسانی».</div></div>
        <div class="step"><div>نتیجه (رکوردهای موفق و خطاها) نمایش داده می‌شود و داده‌ها بلافاصله قابل استفاده هستند.</div></div>
      </div>`,
    }), {
      actions: [
        btn('ورود کالاها', { icon: 'tag', variant: 'primary', onClick: () => importWizard('products') }),
        btn('ورود مشتریان/تأمین‌کنندگان', { icon: 'users', variant: 'soft', onClick: () => importWizard('parties') }),
        btn('ورود دسته‌بندی‌ها', { icon: 'grid', variant: 'ghost', onClick: () => importWizard('categories') }),
        btn('ورود انبارها', { icon: 'warehouse', variant: 'ghost', onClick: () => importWizard('warehouses') }),
        btn('ورود حساب‌های مالی', { icon: 'wallet', variant: 'ghost', onClick: () => importWizard('accounts') }),
        btn('ورود اسناد (فاکتورها) از CSV', { icon: 'invoice', variant: 'primary', onClick: importDocumentsWizard }),
        btn('ورود چک از CSV', { icon: 'clock', variant: 'soft', onClick: chequesImportWizard }),
      ],
    }));

    return wrap;
  }

  /* ---------- ویزارد ورود چک از CSV ---------- */
  async function chequesImportWizard() {
    const { pickFile } = await import('../utils/files.js');
    const file = await pickFile('.csv,text/csv');
    if (!file) return;
    const previewBox = h('div', { style: 'margin-top:12px' });
    let parsed = null;

    function analyze() {
      parsed = io.parseChequesCSV(file.content);
      previewBox.innerHTML = '';
      const { rows, errors } = parsed;
      previewBox.appendChild(h('div.status-tiles', {}, [
        h('div.status-tile', { html: `<span>چک شناسایی‌شده</span><b>${L(rows.length)}</b>` }),
        h('div.status-tile', { html: `<span>دریافتی / پرداختی</span><b>${L(rows.filter(r => r.kind === 'receivable').length)} / ${L(rows.filter(r => r.kind === 'payable').length)}</b>` }),
        h('div.status-tile', { html: `<span style="color:var(--danger)">خطاها</span><b style="color:var(--danger)">${L(errors.length)}</b>` }),
      ]));
      if (rows.length) {
        previewBox.appendChild(h('div.dt-scroll', { style: 'max-height:240px;margin-top:10px', html: `<table class="dt"><thead><tr>
          <th class="c">نوع</th><th class="c">شماره چک</th><th class="l">طرف حساب</th><th class="n">مبلغ</th><th class="c">صدور</th><th class="c">سررسید</th></tr></thead>
          <tbody>${rows.slice(0, 200).map(r => `<tr><td class="c">${r.kind === 'payable' ? 'پرداختی' : 'دریافتی'}</td><td class="c num">${L(r.chequeNo)}</td>
          <td class="l">${E(r.partyName)}</td><td class="n num">${money(r.amount, { noSymbol: true })}</td><td class="c num">${L(r.issueDate)}</td><td class="c num">${L(r.dueDate)}</td></tr>`).join('')}</tbody></table>` }));
      }
      if (errors.length) previewBox.appendChild(h('div', { style: 'margin-top:10px;max-height:140px;overflow:auto', html: errors.slice(0, 30).map(e => `<div class="small" style="color:var(--danger)">ردیف ${L(e.row)}: ${E(e.error)}</div>`).join('') }));
    }
    analyze();

    modal({
      title: `ورود چک از CSV — ${E(file.name)}`, size: 'xl',
      content: h('div', {}, [
        h('div.tip-box', { html: `${icon('info', 17)}<div>ستون‌های لازم: <code>شماره چک، نوع (دریافتی/پرداختی)، کد طرف، مبلغ، سررسید</code>؛ اختیاری: <code>شناسه صیاد، تاریخ صدور، بانک، شعبه، توضیح</code>.\n          تاریخ‌ها با جداکننده <code>/</code> یا <code>-</code> پذیرفته می‌شوند. این مرحله <b>پیش‌نمایش (dry-run)</b> است؛ چک‌ها با وضعیت «در صندوق» ثبت می‌شوند و اثر مالی ندارند.</div>`, style: 'margin-bottom:12px' }),
        previewBox,
      ]),
      footer: [
        btn('دانلود الگو', { icon: 'download', variant: 'ghost', onClick: async () => { const { downloadText } = await import('../utils/files.js'); downloadText(io.chequesCsvTemplate(), 'cheques-template.csv', 'text/csv;charset=utf-8'); } }),
        btn('انصراف', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() }),
        btn('ثبت چک‌های معتبر', {
          icon: 'upload', variant: 'primary',
          onClick: () => {
            if (!parsed || !parsed.rows.length) { notify.error('چک معتبری برای ثبت وجود ندارد'); return; }
            const res = io.importCheques(parsed.rows);
            const okc = res.filter(r => r.ok).length;
            notify.success(`${L(okc)} چک ثبت شد${res.length - okc ? ` — ${L(res.length - okc)} خطا` : ''}`);
            res.filter(r => !r.ok).slice(0, 5).forEach(r => notify.error(r.error));
            document.querySelector('.modal-backdrop')?.remove();
            render();
          },
        }),
      ],
    });
  }

  async function importWizard(entity) {
    const { importWizard: wiz } = await import('./basics.js');
    wiz(entity);
  }

  /* ---------- ویزارد ورود اسناد از CSV (نقد C-19) ---------- */
  async function importDocumentsWizard() {
    const { pickFile } = await import('../utils/files.js');
    const file = await pickFile('.csv,text/csv');
    if (!file) return;
    const typeSel = h('select.inp', {}, [
      h('option', { value: 'sale', text: 'پیش‌فرض: فاکتور فروش' }),
      h('option', { value: 'purchase', text: 'پیش‌فرض: فاکتور خرید' }),
    ]);
    const previewBox = h('div', { style: 'margin-top:12px' });
    let parsed = null;

    function analyze() {
      parsed = io.parseDocumentsCSV(file.content, { defaultType: typeSel.value });
      previewBox.innerHTML = '';
      const { docs, errors, warnings } = parsed;
      previewBox.appendChild(h('div.status-tiles', {}, [
        h('div.status-tile', { html: `<span>سند شناسایی‌شده</span><b>${L(docs.length)}</b>` }),
        h('div.status-tile', { html: `<span>ردیف اقلام</span><b>${L(docs.reduce((a, d) => a + d.items.length, 0))}</b>` }),
        h('div.status-tile', { html: `<span style="color:var(--danger)">خطاها</span><b style="color:var(--danger)">${L(errors.length)}</b>` }),
        h('div.status-tile', { html: `<span style="color:var(--warning)">هشدارها</span><b style="color:var(--warning)">${L(warnings.length)}</b>` }),
      ]));
      if (docs.length) {
        previewBox.appendChild(h('div.dt-scroll', { style: 'max-height:240px;margin-top:10px', html: `<table class="dt"><thead><tr>
          <th class="c">نوع</th><th class="c">تاریخ</th><th class="l">طرف حساب</th><th class="c">اقلام</th><th class="n">برآورد مبلغ</th></tr></thead>
          <tbody>${docs.map(d => `<tr><td class="c">${E({ sale: 'فروش', purchase: 'خرید', sale_return: 'مرجوعی فروش', purchase_return: 'مرجوعی خرید' }[d.type])}</td>
          <td class="c num">${L(d.date)}</td><td class="l">${E(repo.partyName(d.partyId))}</td><td class="c num">${L(d.items.length)}</td>
          <td class="n num">${money(d.items.reduce((a, i) => a + i.qty * i.price, 0), { noSymbol: true })}</td></tr>`).join('')}</tbody></table>` }));
      }
      if (errors.length) previewBox.appendChild(h('div', { style: 'margin-top:10px;max-height:140px;overflow:auto', html: errors.slice(0, 30).map(e => `<div class="small" style="color:var(--danger)">ردیف ${L(e.row)}: ${E(e.error)}</div>`).join('') }));
      if (warnings.length) previewBox.appendChild(h('div', { style: 'margin-top:8px', html: warnings.slice(0, 10).map(w => `<div class="small" style="color:var(--warning)">${E(w)}</div>`).join('') }));
    }

    typeSel.addEventListener('change', analyze);
    analyze();

    const confirmSel = h('select.inp', {}, [
      h('option', { value: 'draft', text: 'ثبت به‌صورت پیش‌نویس (بی‌خطر)' }),
      h('option', { value: 'confirm', text: 'ثبت و تأیید نهایی (اثر انباری/مالی)' }),
    ]);

    modal({
      title: `ورود اسناد از CSV — ${E(file.name)}`, size: 'xl',
      content: h('div', {}, [
        h('div.tip-box', { html: `${icon('info', 17)}<div>ستون‌های پشتیبانی‌شده: <code>سند، نوع، تاریخ، کد طرف، کد انبار، کد کالا، شرح کالا، تعداد، فی، تخفیف درصد، مالیات درصد، پرداختی، توضیح</code>.
          ردیف‌هایی با شماره سند یکسان به یک سند تبدیل می‌شوند. این مرحله <b>پیش‌نمایش (dry-run)</b> است و چیزی ثبت نمی‌کند.</div>`, style: 'margin-bottom:12px' }),
        h('div.row-flex', {}, [h('div.field', { style: 'flex:1' }, [h('label', { text: 'نوع پیش‌فرض سند' }), typeSel]), h('div.field', { style: 'flex:1' }, [h('label', { text: 'حالت ثبت' }), confirmSel])]),
        previewBox,
      ]),
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() }),
        btn('ثبت اسناد معتبر', {
          icon: 'upload', variant: 'primary',
          onClick: () => {
            if (!parsed || !parsed.docs.length) { notify.error('سند معتبری برای ثبت وجود ندارد'); return; }
            const doConfirm = confirmSel.value === 'confirm';
            if (doConfirm) {
              if (!window.confirm('اسناد با «تأیید نهایی» ثبت می‌شوند و اثر انباری/مالی فوری دارند. ادامه می‌دهید؟')) return;
            }
            const res = io.importDocuments(parsed.docs, { confirm: doConfirm });
            const okc = res.filter(r => r.ok).length;
            notify.success(`${L(okc)} سند ثبت شد${res.length - okc ? ` — ${L(res.length - okc)} خطا` : ''}`);
            res.filter(r => !r.ok).slice(0, 5).forEach(r => notify.error(r.error));
            document.querySelector('.modal-backdrop')?.remove();
            render();
          },
        }),
      ],
    });
  }

  /* ================= اتصال به سرور ================= */
  function serverPanel() {
    const wrap = h('div.stack');
    const c = settings().server;
    const s = srv.syncState();
    const t = s.token;

    /* ---------- کارت وضعیت ---------- */
    const STATUS_TEXT = {
      online: 'متصل به سرور', syncing: 'در حال همگام‌سازی…', error: 'خطا در اتصال',
      auth: 'نیازمند ورود به سرور', off: 'غیرفعال — حالت کاملاً محلی',
    };
    const AUTH_TEXT = { valid: 'توکن معتبر', expired: 'توکن منقضی شده', none: 'وارد نشده‌اید', error: 'ورود ناموفق' };
    const NET_TEXT = { online: 'در دسترس', error: 'بدون پاسخ', unknown: 'بررسی نشده' };

    const statusEl = h('div.sync-status', {
      html: `<span class="sync-dot ${E(s.status)}"></span>
        <div style="flex:1">
          <b>${E(STATUS_TEXT[s.status] || 'نامشخص')}</b>
          <div class="small mut">${s.enabled ? E(s.baseUrl || '— بدون آدرس —') : 'برای همگام‌سازی چنددستگاهی و پشتیبان ابری، سرور PHP را پیکربندی کنید.'}</div>
          <div class="conn-chips">
            <span class="cchip ${E(s.net)}" title="دسترس‌پذیری سرور (ping)">شبکه: ${E(NET_TEXT[s.net] || s.net)}</span>
            <span class="cchip ${E(s.auth)}" title="وضعیت توکن نشست">احراز هویت: ${E(AUTH_TEXT[s.auth] || s.auth)}</span>
            <span class="cchip ${s.lastSyncAt ? 'ok' : ''}" title="آخرین همگام‌سازی موفق">همگام‌سازی: ${s.lastSyncAt ? L(jFormat(new Date(s.lastSyncAt), true)) : 'انجام نشده'}</span>
            ${t.expiresAt ? `<span class="cchip" title="انقضای توکن">اعتبار توکن تا: ${L(jFormat(new Date(t.expiresAt), true))}</span>` : ''}
          </div>
        </div>
        <div class="small mut" style="text-align:left">
          ${s.username ? `<div>کاربر سرور: <b>${E(s.username)}</b></div><div>نقش: ${E(s.role || '—')}</div>` : '<div>کاربری وارد نشده</div>'}
          <div>${L(s.pending)} رکورد در انتظار ارسال</div>
        </div>`,
    });

    const isAuthErr = /وارد|توکن|احراز هویت/.test(s.lastError || '');
    const errBox = s.lastError
      ? h('div.err-box', { html: `${icon('alert', 17)}<div><b>آخرین خطا:</b> ${E(s.lastError)}
          ${s.lastErrorAt ? `<div class="small mut">${L(jFormat(new Date(s.lastErrorAt), true))}</div>` : ''}
          ${isAuthErr ? `<div class="small" style="margin-top:6px">راهنما: همگام‌سازی و پشتیبان ابری <b>نیاز به ورود</b> دارند. نام کاربری و گذرواژه سرور را در بخش «پیکربندی سرور» وارد کنید و «ورود به سرور» را بزنید.
            <br>کاربران سرور در جدول <code>fk_users</code> (با <code>server/install.php</code>) ساخته می‌شوند و از کاربران محلی سامانه جدا هستند.
            <br>اگر ورود موفق بود ولی همگام‌سازی هنوز «توکن معتبر نیست» می‌دهد، <code>server/check.php</code> را باز کنید: احتمالاً هدر <code>Authorization</code> توسط هاست حذف می‌شود.</div>` : ''}
          ${/کلید API/.test(s.lastError || '') ? '<div class="small" style="margin-top:6px">راهنما: مقدار <code>API_KEY</code> در <code>server/config.php</code> باید دقیقاً با «کلید API» در این فرم یکی باشد.</div>' : ''}
          ${/CORS|شبکه|بسترار/.test(s.lastError || '') ? '<div class="small" style="margin-top:6px">راهنما: اگر سامانه را با <code>file://</code> باز کرده‌اید، از <code>tools/serve.py</code> استفاده کنید؛ همچنین <code>ALLOWED_ORIGINS</code> در <code>config.php</code> را بررسی کنید.</div>' : ''}</div>` })
      : null;

    const diagBox = h('div#srv-diag');
    if (lastDiag && Array.isArray(lastDiag.stages) && lastDiag.stages.length) {
      diagBox.innerHTML = `<div class="diag-stages">${lastDiag.stages.map(st => `
        <div class="diag-stage ${st.ok ? 'ok' : (st.skipped ? 'skip' : 'fail')}">
          <span class="ds-ic">${st.ok ? '✓' : (st.skipped ? '–' : '✗')}</span>
          <div><b>${E(st.label)}</b><div class="small mut">${E(st.detail || '')}</div></div>
        </div>`).join('')}</div>`;
    }
    const logBox = h('div', { style: 'margin-top:12px;max-height:190px;overflow:auto;font-size:.78rem' });
    function push(msg, kind = '') {
      logBox.insertAdjacentHTML('afterbegin', `<div class="log-item"><span class="li-time">${L(new Date().toLocaleTimeString('fa-IR'))}</span><span ${kind ? `style="color:var(--${kind})"` : ''}>${msg}</span></div>`);
    }
    function renderStages(stages) {
      if (!stages || !stages.length) { diagBox.innerHTML = ''; return; }
      diagBox.innerHTML = `<div class="diag-stages">${stages.map(st => `
        <div class="diag-stage ${st.ok ? 'ok' : (st.skipped ? 'skip' : 'fail')}">
          <span class="ds-ic">${st.ok ? '✓' : (st.skipped ? '–' : '✗')}</span>
          <div><b>${E(st.label)}</b><div class="small mut">${E(st.detail || '')}</div></div>
        </div>`).join('')}</div>`;
    }

    /* ---------- عملیات‌ها ---------- */
    async function doTest() {
      push('در حال آزمون کامل اتصال (دسترسی ← کلید API ← ورود)…');
      diagBox.innerHTML = '<div class="empty-sm">در حال آزمون…</div>';
      const r = await srv.testConnection();
      lastDiag = r;
      renderStages(r.stages);
      if (r.ok) {
        push(`✓ اتصال کامل برقرار است — تأخیر ${L(r.latency)}ms`, 'success');
        notify.success('اتصال و احراز هویت موفق بود');
      } else {
        push('✗ ' + E(r.error), 'danger');
        notify.error(r.error || 'آزمون اتصال ناموفق بود');
      }
      render();
    }

    async function doLogin() {
      const v = fb.getValues();
      const user = String(v.username || '').trim();
      const pass = String(v.password || '');
      if (!user) { notify.error('نام کاربری سرور را وارد کنید'); return; }
      if (!pass && !srv.hasSavedPassword()) { notify.error('گذرواژه سرور را وارد کنید'); return; }
      try {
        push('در حال ورود به سرور…');
        srv.saveConfig(v);                                  // ابتدا پیکربندی ذخیره می‌شود
        const data = await srv.login(user, pass || (srv.credentials() || {}).password || '');
        push(`✓ ورود موفق — کاربر ${E((data.user && data.user.name) || user)} با نقش ${E((data.user && data.user.role) || '?')}`, 'success');
        notify.success('ورود به سرور موفق بود — اکنون می‌توانید همگام‌سازی کنید');
      } catch (e) {
        push('✗ ' + E(e.message), 'danger');
        notify.error(e.message);
      }
      render();
    }

    async function doLogout() {
      const ok = await confirmDialog({ title: 'خروج از سرور', message: 'توکن نشست باطل می‌شود و تا ورود دوباره، همگام‌سازی ممکن نیست. گذرواژه ذخیره‌شده نیز پاک شود؟', danger: true, confirmText: 'خروج و پاک‌کردن گذرواژه', cancelText: 'فقط خروج' });
      await srv.logout({ clearPassword: ok });
      srv.stopAutoSync();
      push(ok ? '✓ از سرور خارج شدید و گذرواژه ذخیره‌شده پاک شد' : '✓ از سرور خارج شدید', 'warning');
      notify.info('از سرور خارج شدید');
      render();
    }

    async function doSync(full) {
      try {
        push(full ? 'در حال همگام‌سازی کامل…' : 'در حال همگام‌سازی…');
        const r = await srv.sync({ full });
        push(`✓ همگام‌سازی انجام شد — ${L(r.sent)} رکورد ارسال، ${L(r.applied)} رکورد دریافت شد${r.conflicts && r.conflicts.length ? ` — ${L(r.conflicts.length)} تعارض` : ''}`, 'success');
        notify.success('همگام‌سازی انجام شد');
        if (r.conflicts && r.conflicts.length) showConflicts(r.conflicts);
        srv.startAutoSync();
      } catch (e) {
        push('✗ ' + E(e.message), 'danger');
        notify.error(e.message);
        if (srv.isAuthError(e)) lastDiag = null;
      }
      render();
    }

    /* ---------- فرم پیکربندی ---------- */
    const hasSaved = srv.hasSavedPassword();
    const fb = formBuilder([
      { name: 'enabled', label: 'فعال‌سازی اتصال به سرور', type: 'switch', onLabel: 'فعال' },
      { name: 'autoSync', label: 'همگام‌سازی خودکار', type: 'switch', onLabel: 'فعال' },
      { name: 'baseUrl', label: 'آدرس پوشه سرور', full: true, placeholder: 'https://example.com/faktoryar/server', hint: 'مسیری که فایل‌های پوشه <code>server/</code> در آن قرار دارند (بدون api.php)' },
      { name: 'apiKey', label: 'کلید API', full: true, hint: 'مقدار <code>API_KEY</code> در فایل <code>server/config.php</code>', placeholder: c.rememberKey === false && !c.apiKey ? 'در این نشست وارد کنید (ذخیره نمی‌شود)' : 'یک کلید طولانی و تصادفی' },
      { name: 'rememberKey', label: 'ذخیره کلید روی این دستگاه', type: 'switch', onLabel: 'ذخیره شود', hint: 'غیرفعال = کلید فقط در حافظه نشست جاری می‌ماند (امن‌تر)' },
      { name: 'intervalMinutes', label: 'فاصله همگام‌سازی (دقیقه)', type: 'number', localized: false },
      { name: 'username', label: 'نام کاربری سرور', hint: 'کاربر جدول <code>fk_users</code> — ساخته‌شده با <code>install.php</code>' },
      {
        name: 'password', label: 'گذرواژه سرور', type: 'password', autocomplete: 'new-password',
        placeholder: hasSaved ? '••••••••  (ذخیره شده — برای تغییر، مقدار جدید بنویسید)' : 'گذرواژه کاربر سرور',
        hint: hasSaved ? 'خالی گذاشتن = گذرواژه ذخیره‌شده تغییر نمی‌کند.' : 'برای همگام‌سازی باید وارد سرور شوید؛ گذرواژه فقط با روشن‌کردن گزینه زیر ذخیره می‌شود.',
      },
      { name: 'rememberPassword', label: 'ذخیره گذرواژه برای ورود خودکار', type: 'switch', onLabel: 'ذخیره شود', hint: '⚠ گذرواژه به‌شکل مبهم‌شده (نه رمزنگاری‌شده) در حافظه مرورگر می‌ماند. در دستگاه‌های مشترک خاموش نگه دارید.' },
    ], {
      ...c,
      password: '',                                  // هرگز مقدار ذخیره‌شده در فیلد نمایش داده نمی‌شود
      rememberKey: c.rememberKey !== false,
      rememberPassword: !!c.rememberPassword,
      intervalMinutes: toNumber(c.intervalMinutes) || 15,
    }, { columns: 2 });

    function saveCfg() {
      const r = srv.saveConfig(fb.getValues());
      r.warnings.forEach(w => push('⚠ ' + E(w), 'warning'));
      return r;
    }

    /* ---------- کارت‌ها ---------- */
    wrap.appendChild(card('وضعیت اتصال', h('div.stack', {}, [statusEl, errBox, diagBox]), {
      actions: [
        btn('آزمون کامل اتصال', { icon: 'shield', variant: 'soft', onClick: doTest }),
        btn('همگام‌سازی اکنون', { icon: 'refresh', variant: 'primary', onClick: async () => { saveCfg(); await doSync(false); } }),
        btn('همگام‌سازی کامل', { icon: 'database', variant: 'ghost', onClick: async () => { saveCfg(); await doSync(true); } }),
      ],
    }));

    wrap.appendChild(card('نشست سرور (احراز هویت)', h('div', {}, [
      h('div.tip-box', { html: `${icon('info', 17)}<div>همگام‌سازی، پشتیبان ابری و نوشتن روی سرور <b>نیاز به ورود</b> دارند؛ «آزمون اتصال» به‌تنهایی فقط دسترس‌پذیری را بررسی می‌کند.
        اگر گذرواژه را ذخیره کنید، ورود به‌صورت خودکار و پس از هر انقضای توکن انجام می‌شود.</div>`, style: 'margin-bottom:12px' }),
      h('div.kv-list', {}, [
        h('div.kv-item', { html: `<span>وضعیت توکن</span><b class="badge-inline ${E(s.auth)}">${E(AUTH_TEXT[s.auth] || s.auth)}</b>` }),
        h('div.kv-item', { html: `<span>کاربر سرور</span><b>${E(s.username || '—')}</b>` }),
        h('div.kv-item', { html: `<span>نقش</span><b>${E(s.role || '—')}</b>` }),
        h('div.kv-item', { html: `<span>انقضای توکن</span><b>${t.expiresAt ? L(jFormat(new Date(t.expiresAt), true)) : '—'}</b>` }),
        h('div.kv-item', { html: `<span>آخرین ورود</span><b>${s.lastLoginAt ? L(jFormat(new Date(s.lastLoginAt), true)) : '—'}</b>` }),
        h('div.kv-item', { html: `<span>گذرواژه ذخیره‌شده</span><b>${hasSaved ? 'بله (مبهم‌شده)' : 'خیر'}</b>` }),
      ]),
    ]), {
      actions: [
        btn('ورود به سرور', { icon: 'lock', variant: 'primary', onClick: doLogin }),
        btn('خروج', { icon: 'logout', variant: 'ghost', onClick: doLogout }),
      ],
    }));

    wrap.appendChild(card('پیکربندی سرور', h('div', {}, [
      h('div.tip-box', { html: `${icon('info', 17)}<div>راهنمای نصب سمت سرور در <code>docs/INSTALL_SERVER.md</code> و <code>docs/API.md</code> آمده است.
        پوشه <code>server/</code> را بارگذاری کنید، پایگاه داده را با <code>server/schema.sql</code> بسازید، <code>API_KEY</code> و <code>TOKEN_SECRET</code> را در <code>config.php</code> تنظیم کنید
        و سپس <code>server/check.php</code> را در مرورگر باز کنید تا سلامت پیکربندی را ببینید.</div>`, style: 'margin-bottom:14px' }),
      fb.root, logBox,
    ]), {
      actions: [
        btn('ذخیره پیکربندی', { icon: 'save', variant: 'primary', onClick: () => { const r = saveCfg(); notify.success(r.passwordChanged ? 'پیکربندی ذخیره شد — برای اعمال گذرواژه جدید «ورود به سرور» را بزنید' : 'پیکربندی ذخیره شد (گذرواژه ذخیره‌شده تغییر نکرد)'); render(); } }),
        btn('آزمون اتصال', { icon: 'shield', variant: 'soft', onClick: async () => { saveCfg(); await doTest(); } }),
        btn('ورود (دریافت توکن)', { icon: 'lock', variant: 'outline', onClick: doLogin }),
      ],
    }));

    // آمار سمت سرور
    const statsCard = card('آمار پایگاه داده سرور', h('div#srv-stats', { html: '<div class="empty-sm">برای مشاهده آمار، «دریافت آمار سرور» را بزنید.</div>' }), {
      actions: [btn('دریافت آمار سرور', { icon: 'refresh', size: 'sm', variant: 'soft', onClick: async () => {
        const box = wrap.querySelector('#srv-stats');
        box.innerHTML = '<div class="empty-sm">در حال دریافت…</div>';
        try {
          const r = await srv.serverStats();
          const c2 = r.counts || {};
          box.innerHTML = `<div class="kv-list">${[
            ['جمع رکوردها', L(r.records || 0)],
            ['تعداد پشتیبان‌ها', L(r.backups || 0)],
            ['کاربران فعال', L(r.users || 0)],
            ['حجم پایگاه داده', (r.dbSize || 0) + ' مگابایت'],
            ['آخرین همگام‌سازی', r.lastSync ? L(r.lastSync) : '—'],
          ].map(([k, v]) => `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`).join('')}</div>
          <div style="margin-top:12px"><table class="dt"><thead><tr><th class="l">موجودیت</th><th class="c">تعداد</th></tr></thead><tbody>
          ${Object.entries(c2).map(([k, v]) => `<tr><td class="l"><code>${E(k)}</code></td><td class="c num">${L(v)}</td></tr>`).join('')}
          </tbody></table></div>`;
        } catch (e) { box.innerHTML = `<div class="empty-sm" style="color:var(--danger)">${E(e.message)}</div>`; }
      } })],
    });
    wrap.appendChild(statsCard);

    wrap.appendChild(card('پشتیبان‌گیری ابری', h('div.doc-content', {
      html: '<p>می‌توانید یک نسخه کامل از داده‌ها را روی سرور ذخیره و در صورت نیاز بازیابی کنید. این کار مستقل از همگام‌سازی افزایشی است و <b>نیاز به ورود</b> دارد.</p>',
    }), {
      actions: [
        btn('ارسال پشتیبان به سرور', { icon: 'upload', variant: 'primary', onClick: async () => { try { push('در حال ارسال پشتیبان…'); const r = await srv.pushBackup('ارسال از رابط کاربری'); push('✓ پشتیبان روی سرور ذخیره شد (شناسه: ' + E(r.id || '—') + ')', 'success'); notify.success('پشتیبان ارسال شد'); } catch (e) { push('✗ ' + E(e.message), 'danger'); notify.error(e.message); } } }),
        btn('بازیابی از سرور', { icon: 'download', variant: 'danger', onClick: async () => { const ok = await confirmDialog({ title: 'بازیابی از سرور', message: 'داده‌های محلی با آخرین پشتیبان سرور <b>جایگزین</b> می‌شود. ادامه؟', danger: true, confirmText: 'بازیابی' }); if (!ok) return; try { push('در حال دریافت پشتیبان…'); const r = await srv.pullBackup(); push(r ? '✓ داده‌ها بازیابی شد' : '✗ پشتیبانی یافت نشد', r ? 'success' : 'danger'); if (r) { notify.success('بازیابی شد'); setTimeout(() => location.reload(), 900); } } catch (e) { push('✗ ' + E(e.message), 'danger'); notify.error(e.message); } } }),
      ],
    }));

    function showConflicts(conflicts) {
      setPrefs({ lastConflicts: conflicts });
      const rows = conflicts.map(cf => ({ ...cf, name: (query.find(cf.entity, cf.id) || {}).name || cf.id }));
      const m = modal({
        title: `تعارض همگام‌سازی (${L(conflicts.length)} مورد)`, size: 'lg',
        content: h('div', {}, [
          h('div.tip-box', { html: `${icon('alert', 17)}<div>این رکوردها هم‌زمان در این دستگاه و در سرور/دستگاه دیگری تغییر کرده‌اند و سرور نسخه جدیدتر خود را نگه داشته است.
            برای هر مورد انتخاب کنید کدام نسخه برنده شود.</div>`, style: 'margin-bottom:12px' }),
          h('div.dt-scroll', { style: 'max-height:46vh', html: `<table class="dt"><thead><tr>
            <th class="c">موجودیت</th><th class="l">نام/شناسه</th><th class="c">شناسه رکورد</th><th class="c">عملیات</th></tr></thead>
            <tbody>${rows.map((cf, i) => `<tr>
              <td class="c"><span class="badge b-muted">${E(cf.entity)}</span></td>
              <td class="l">${E(cf.name)}</td>
              <td class="c mono small" dir="ltr">${E(String(cf.id).slice(0, 18))}</td>
              <td class="c"><button class="btn btn-soft btn-sm" data-cf="${i}" data-mode="server">نسخه سرور</button>
              <button class="btn btn-outline btn-sm" data-cf="${i}" data-mode="local">نسخه محلی</button></td></tr>`).join('')}</tbody></table>` }),
        ]),
        footer: [
          btn('بستن', { variant: 'ghost', onClick: () => m.close() }),
          btn('همه از سرور', { icon: 'cloud', variant: 'soft', onClick: async () => { for (const cf of conflicts) await srv.resolveConflict(cf, 'server'); m.close(); notify.success('تعارض‌ها با نسخه سرور حل شد'); await doSync(false); } }),
          btn('همه از محلی', { icon: 'database', variant: 'outline', onClick: async () => { for (const cf of conflicts) await srv.resolveConflict(cf, 'local'); m.close(); notify.success('نسخه محلی برای ارسال بعدی علامت‌گذاری شد'); await doSync(false); } }),
        ],
      });
      m.body.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-cf]');
        if (!b) return;
        const cf = conflicts[+b.dataset.cf];
        try {
          await srv.resolveConflict(cf, b.dataset.mode);
          b.closest('tr').remove();
          notify.success('تعارض حل شد');
        } catch (err) { notify.error(err.message); }
      });
    }

    return wrap;
  }

  /* ================= داده نمونه ================= */
  function samplePanel() {
    const wrap = h('div.stack');
    const has = hasAnyData();
    const stats = has ? seedStats() : null;

    wrap.appendChild(card('داده نمونه و تستی', h('div.doc-content', {
      html: `<p>«فاکتوریار» همراه با یک <b>کسب‌وکار نمونه (تولیدی مبلمان چوب‌نگار)</b> ارائه می‌شود که شامل ۶ ماه گردش واقعی است:</p>
      <ul>
        <li>۳ انبار، ۸ دسته‌بندی، ۲۷ کالا/خدمت با فرمول تولید (BOM)</li>
        <li>۱۳ طرف حساب (مشتری و تأمین‌کننده) با شناسه ملی معتبر و مانده ابتدای دوره</li>
        <li>ده‌ها فاکتور خرید و فروش، مرجوعی، پیش‌فاکتور و سند پیش‌نویس</li>
        <li>برگه‌های تولید با مصرف مواد، دستمزد و سربار</li>
        <li>دریافت، پرداخت، هزینه‌های دسته‌بندی‌شده و درآمد متفرقه</li>
        <li>رسید و حواله دستی، انتقال بین انبارها و موجودی ابتدای دوره</li>
      </ul>
      <p>این داده برای <b>آشنایی با سامانه، آموزش و آزمون گزارش‌ها</b> طراحی شده و کاملاً سازگار است (موجودی، بهای میانگین، مانده اشخاص و سود و زیان با هم تطبیق دارند).</p>
      ${has ? `<p class="mut">وضعیت فعلی پایگاه داده: ${Object.entries(stats).map(([k, v]) => `<code>${k}: ${L(v)}</code>`).join(' ، ')}</p>` : ''}`,
    }), {
      actions: [
        btn('بارگذاری داده نمونه', {
          icon: 'star', variant: 'primary',
          onClick: async () => {
            const ok = await confirmDialog({ title: 'بارگذاری داده نمونه', message: has ? '⚠ همه داده‌های فعلی <b>حذف</b> و داده نمونه جایگزین می‌شود. ادامه می‌دهید؟' : 'داده نمونه بارگذاری شود؟', confirmText: 'بارگذاری', danger: has });
            if (!ok) return;
            try {
              pushInternalBackup('پیش از بارگذاری داده نمونه');
              seed({ replace: true });
              applySettingsToUI();
              notify.success('داده نمونه بارگذاری شد');
              setTimeout(() => location.reload(), 900);
            } catch (e) { notify.error(e.message); }
          },
        }),
        btn('افزودن به داده فعلی', {
          icon: 'plus', variant: 'soft',
          onClick: async () => {
            const ok = await confirmDialog({ title: 'افزودن داده نمونه', message: 'رکوردهای نمونه <b>به داده فعلی اضافه</b> می‌شوند (بدون حذف). ممکن است کدهای تکراری ایجاد شود.', confirmText: 'افزودن' });
            if (!ok) return;
            try { seed({ replace: false }); notify.success('انجام شد'); setTimeout(() => location.reload(), 900); } catch (e) { notify.error(e.message); }
          },
        }),
        btn('حذف داده نمونه', {
          icon: 'trash', variant: 'ghost',
          onClick: async () => {
            const ok = await confirmDialog({ title: 'حذف داده‌ها', message: 'همه داده‌های کسب‌وکار حذف می‌شود (تنظیمات باقی می‌ماند). ادامه؟', danger: true, confirmText: 'حذف همه داده‌ها' });
            if (!ok) return;
            pushInternalBackup('پیش از پاک‌سازی');
            clearSeed();
            notify.success('داده‌ها پاک شد');
            setTimeout(() => location.reload(), 900);
          },
        }),
      ],
    }));

    wrap.appendChild(card('آزمون‌های خودکار سامانه', h('div.doc-content', {
      html: `<p>مجموعه‌ای از <b>${L(224 + 44)} آزمون</b> برای سنجش صحت محاسبات (تقویم شمسی، اعداد، بهایابی، فاکتور، انبار، تولید، مالی، گزارش‌ها و round-trip داده) فراهم شده است.</p>
      <ul><li><b>در مرورگر:</b> <code>tests/test.html</code> را باز کنید تا آزمون‌ها اجرا و نتیجه نمایش داده شود.</li>
      <li><b>در خط فرمان:</b> <code>node tests/run-tests.mjs</code> و <code>node tests/seed-tests.mjs</code></li></ul>`,
    }), {
      actions: [btn('اجرای آزمون‌ها در مرورگر', { icon: 'test', variant: 'soft', onClick: () => window.open('tests/test.html', '_blank') })],
    }));

    return wrap;
  }

  /* ================= منطقه خطر ================= */
  function dangerPanel() {
    const wrap = h('div.stack');
    const info = storageInfo();
    wrap.appendChild(card('بازنشانی و پاک‌سازی', h('div.doc-content', {
      html: `<div class="tip-box" style="border-color:var(--danger);background:var(--danger-soft)">${icon('alert', 17)}<div>
        عملیات این بخش <b>غیرقابل بازگشت</b> است. پیش از هر اقدام، پشتیبان بگیرید.</div></div>
        <ul style="margin-top:12px">
          <li><b>پاک‌سازی داده کسب‌وکار:</b> حذف همه کالاها، اسناد، گردش‌ها و تراکنش‌ها — تنظیمات باقی می‌ماند.</li>
          <li><b>بازنشانی کامل:</b> حذف همه‌چیز از جمله تنظیمات و بازگشت به حالت اولیه.</li>
          <li><b>پاک‌سازی گزارش عملیات:</b> حذف تاریخچه رویدادها (بخش «گزارش عملیات»).</li>
          <li><b>پاک‌سازی پشتیبان‌های داخلی:</b> حذف نسخه‌های چرخشی ذخیره‌شده در مرورگر.</li>
        </ul>
        <p class="mut">حجم فعلی داده: <b>${info.appSizeText}</b> — مصرف سهمیه: <b>${L(Math.round(info.percent))}٪</b></p>`,
    }), {
      actions: [
        btn('پاک‌سازی داده کسب‌وکار', { icon: 'trash', variant: 'ghost', onClick: async () => { if (!await doubleConfirm('پاک‌سازی داده کسب‌وکار', 'همه کالاها، اسناد، گردش‌های انبار و تراکنش‌های مالی حذف می‌شوند.')) return; pushInternalBackup('پیش از پاک‌سازی داده'); clearSeed(); notify.success('داده‌ها پاک شد'); setTimeout(() => location.reload(), 900); } }),
        btn('بازنشانی کامل سامانه', { icon: 'alert', variant: 'danger', onClick: async () => { if (!await doubleConfirm('بازنشانی کامل', 'همه داده‌ها <b>و تنظیمات</b> حذف و سامانه به حالت اولیه بازمی‌گردد.')) return; pushInternalBackup('پیش از بازنشانی کامل'); resetAll(); notify.success('سامانه بازنشانی شد'); setTimeout(() => location.reload(), 900); } }),
        btn('پاک‌سازی گزارش عملیات', { icon: 'history', variant: 'ghost', onClick: async () => { if (!await doubleConfirm('پاک‌سازی گزارش عملیات', 'تاریخچه رویدادها حذف می‌شود.')) return; const { clearLogs } = await import('../data/db.js'); clearLogs(); notify.success('گزارش عملیات پاک شد'); render(); } }),
      ],
    }));
    return wrap;
  }

  async function doubleConfirm(title, message) {
    const ok = await confirmDialog({ title, message: message + '<br>برای تأیید نهایی روی دکمه قرمز کلیک کنید.', danger: true, confirmText: 'بله، ادامه می‌دهم' });
    if (!ok) return false;
    const word = await new Promise(resolve => {
      const m = modal({
        title: 'تأیید نهایی', size: 'sm',
        content: h('div.field', {}, [h('label', { text: 'برای تأیید، عبارت «حذف» را تایپ کنید' }), h('input.inp', { id: 'confirmWord', placeholder: 'حذف' })]),
        footer: [btn('انصراف', { variant: 'ghost', onClick: () => { m.close(); resolve(false); } }), btn('تأیید و اجرا', { variant: 'danger', onClick: () => { const v = document.getElementById('confirmWord')?.value; m.close(); resolve(String(v).trim() === 'حذف'); } })],
      });
    });
    if (!word) notify.warn('عبارت تأیید مطابقت نکرد — عملیات لغو شد');
    return word;
  }

  render();
  return page;
}
