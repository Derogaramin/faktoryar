/**
 * فاکتوریار — نمای دارایی ثابت و استهلاک
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, settings } from '../data/db.js';
import { money, toNumber, round, percent } from '../utils/numbers.js';
import { jFormat, monthRange } from '../utils/jalaali.js';
import { pageHeader, card, toolbar, dataTable, btn, badge, modal, formBuilder, confirmDialog, notify, emptyState, statGrid, kpi, datePicker, tabs, L } from '../ui/components.js';
import { listAssets, addAsset, removeAsset, schedule, depForPeriod, postDepreciation, monthlyDep, accumulated, bookValue } from '../domain/assets.js';
import { crudManager } from '../ui/crud.js';
import { navigate } from '../router.js';

const E = escapeHtml;

export default async function assetsView(params = {}) {
  const page = h('div.page');
  let active = params.tab || 'list';

  page.appendChild(pageHeader('دارایی ثابت و استهلاک', {
    icon: 'building',
    subtitle: 'ثبت دارایی‌ها، محاسبه استهلاک خط مستقیم و ثبت سند دوره‌ای در دفتر کل',
    breadcrumb: ['مالی', 'دارایی ثابت'],
    actions: [btn('ثبت استهلاک دوره', { icon: 'percent', variant: 'primary', onClick: () => openDepModal() })],
  }));

  page.appendChild(tabs([
    { key: 'list', label: 'فهرست دارایی‌ها', icon: 'list' },
    { key: 'dep', label: 'استهلاک دوره', icon: 'percent' },
  ], active, k => { active = k; render(); }));

  const holder = h('div');
  page.appendChild(holder);

  function kpis() {
    const list = listAssets();
    const cost = list.reduce((a, r) => a + toNumber(r.cost), 0);
    const acc = list.reduce((a, r) => a + r.accumulated, 0);
    const book = list.reduce((a, r) => a + r.book, 0);
    const monthly = list.filter(r => !r.fully && r.active !== false).reduce((a, r) => a + r.monthly, 0);
    return statGrid([
      kpi({ title: 'بهای تمام‌شده دارایی‌ها', value: money(cost), sub: `${L(list.length)} قلم`, icon: 'building', color: 'primary' }),
      kpi({ title: 'استهلاک انباشته', value: money(acc), sub: cost ? percent((acc / cost) * 100, 0) + ' از بها' : '', icon: 'percent', color: 'warning' }),
      kpi({ title: 'ارزش دفتری', value: money(book), sub: 'بها − استهلاک انباشته', icon: 'wallet', color: 'success' }),
      kpi({ title: 'استهلاک ماهانه جاری', value: money(monthly), sub: 'دارایی‌های در حال استهلاک', icon: 'clock', color: 'info' }),
    ], 4);
  }

  function listView() {
    const wrap = h('div.stack');
    wrap.appendChild(kpis());
    const mgr = crudManager({
      entity: 'assets', label: 'دارایی', labelPlural: 'دارایی‌های ثابت', icon: 'building',
      subtitle: '',
      columns: [
        { key: 'code', label: 'کد', align: 'center', width: '90px', value: r => `<span class="num">${L(E(r.code || '—'))}</span>` },
        { key: 'name', label: 'نام دارایی', align: 'left', value: r => `<b>${E(r.name)}</b><div class="small mut">${E(r.location || '')}</div>` },
        { key: 'purchaseDate', label: 'تاریخ خرید', align: 'center', width: '100px', value: r => `<span class="num">${L(r.purchaseDate)}</span>` },
        { key: 'cost', label: 'بهای تمام‌شده', align: 'right', width: '130px', value: r => money(r.cost, { noSymbol: true }) },
        { key: 'monthly', label: 'استهلاک ماهانه', align: 'right', width: '120px', value: r => money(r.monthly, { noSymbol: true }) },
        { key: 'accumulated', label: 'استهلاک انباشته', align: 'right', width: '130px', value: r => money(r.accumulated, { noSymbol: true }) },
        { key: 'book', label: 'ارزش دفتری', align: 'right', width: '130px', value: r => `<b>${money(r.book, { noSymbol: true })}</b>` },
        { key: 'progress', label: 'پیشرفت', align: 'center', width: '120px', value: r => `<div class="progress${r.progress > 85 ? ' warning' : ''}"><i style="width:${r.progress}%"></i></div><small class="mut">${L(r.progress)}٪</small>` },
        { key: 'status', label: 'وضعیت', align: 'center', width: '110px', value: r => r.active === false ? badge('غیرفعال', 'muted') : r.fully ? badge('مستهلک کامل', 'warning') : badge('در حال استهلاک', 'success') },
      ],
      pageSize: 20, defaultSort: 'book', sortDir: -1,
      searchFields: ['name', 'code', 'location'],
      transform: r => {
        const list = listAssets();
        return list.find(x => x.id === r.id) || r;
      },
      fields: () => [
        { name: 'code', label: 'کد دارایی', required: true },
        { name: 'name', label: 'نام دارایی', required: true, full: true },
        { name: 'purchaseDate', label: 'تاریخ خرید/راه‌اندازی', type: 'date', required: true },
        { name: 'cost', label: 'بهای تمام‌شده', type: 'number', money: true, required: true },
        { name: 'salvage', label: 'ارزش اسقاط', type: 'number', money: true },
        { name: 'lifeMonths', label: 'عمر مفید (ماه)', type: 'number', localized: false, required: true, hint: 'مثلاً ۶۰ برای ۵ سال' },
        { name: 'category', label: 'دسته', type: 'select', options: [{ id: 'vehicle', label: 'وسایل نقلیه' }, { id: 'machine', label: 'ماشین‌آلات' }, { id: 'furniture', label: 'اثاثیه' }, { id: 'building', label: 'ساختمان' }, { id: 'it', label: 'تجهیزات رایانه‌ای' }], valueKey: 'id', labelKey: 'label', placeholder: '—' },
        { name: 'location', label: 'محل نگهداری' },
        { name: 'active', label: 'وضعیت', type: 'switch', onLabel: 'فعال' },
        { name: 'note', label: 'توضیحات', type: 'textarea', full: true, rows: 2 },
      ],
      defaults: () => ({ purchaseDate: jFormat(new Date()), salvage: 0, lifeMonths: 60, active: true }),
      beforeSave: (data) => {
        if (toNumber(data.salvage) >= toNumber(data.cost) && toNumber(data.cost) > 0) return 'ارزش اسقاط باید کمتر از بهای تمام‌شده باشد';
        return '';
      },
      beforeDelete: () => '',
      rowActions: [
        { icon: 'calendar', title: 'برنامه استهلاک', variant: 'soft', onClick: r => showSchedule(r) },
      ],
      emptyText: 'دارایی ثابتی ثبت نشده است',
    });
    wrap.appendChild(mgr.render());
    return wrap;
  }

  function showSchedule(a) {
    const rows = schedule(a);
    modal({
      title: `برنامه استهلاک — ${E(a.name)}`, size: 'lg',
      content: h('div.dt-scroll', {
        style: 'max-height:60vh',
        html: `<table class="dt"><thead><tr><th class="c">دوره</th><th class="n">استهلاک ماهانه</th><th class="n">استهلاک انباشته</th><th class="n">ارزش دفتری پایان دوره</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td class="c num">${L(r.period)}</td><td class="n num">${money(r.amount, { noSymbol: true })}</td><td class="n num">${money(r.accumulated, { noSymbol: true })}</td><td class="n num">${money(r.book, { noSymbol: true })}</td></tr>`).join('')}</tbody></table>`,
      }),
      footer: [btn('بستن', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() })],
    });
  }

  function depView() {
    const mr = monthRange(new Date());
    const wrap = h('div.stack');
    const fromDp = datePicker({ value: mr.from });
    const toDp = datePicker({ value: mr.to });
    const box = h('div');

    function draw() {
      const from = fromDp.dataset.dateValue, to = toDp.dataset.dateValue;
      const { rows, total } = depForPeriod(from, to);
      box.innerHTML = '';
      box.appendChild(h('div.status-tiles', {}, [
        h('div.status-tile', { html: `<span>دارایی‌های مشمول</span><b>${L(rows.length)}</b>` }),
        h('div.status-tile', { html: `<span>ماه‌های دوره</span><b>${L(rows[0]?.months || 0)}</b>` }),
        h('div.status-tile', { html: `<span>جمع استهلاک دوره</span><b style="color:var(--primary)">${money(total)}</b>` }),
      ]));
      if (rows.length) {
        box.appendChild(h('div.dt-scroll', {
          style: 'margin-top:12px',
          html: `<table class="dt"><thead><tr><th class="l">دارایی</th><th class="c">ماه</th><th class="n">استهلاک ماهانه</th><th class="n">مبلغ دوره</th><th class="n">استهلاک انباشته تاکنون</th></tr></thead>
          <tbody>${rows.map(r => `<tr><td class="l"><b>${E(r.asset.name)}</b></td><td class="c num">${L(r.months)}</td><td class="n num">${money(monthlyDep(r.asset), { noSymbol: true })}</td><td class="n num b">${money(r.amount, { noSymbol: true })}</td><td class="n num">${money(accumulated(r.asset), { noSymbol: true })}</td></tr>`).join('')}</tbody></table>`,
        }));
      } else {
        box.appendChild(emptyState('در این بازه دارایی مشمول استهلاک نیست'));
      }
      box.appendChild(h('div.row-flex', { style: 'margin-top:14px' }, [
        btn('ثبت سند استهلاک این دوره', {
          icon: 'percent', variant: 'primary',
          onClick: async () => {
            const ok = await confirmDialog({ title: 'ثبت استهلاک دوره', message: `سند استهلاک به مبلغ <b>${money(total)}</b> در دفتر کل ثبت می‌شود (بدهکار ۶۱۵۰ / بستانکار ۱۵۰۰).`, confirmText: 'ثبت سند' });
            if (!ok) return;
            try { postDepreciation(from, to); notify.success('سند استهلاک ثبت شد'); draw(); }
            catch (e) { notify.error(e.message); }
          },
        }),
        btn('مشاهده در دفتر کل', { icon: 'book', variant: 'ghost', onClick: () => navigate('ledger', { tab: 'ledger', account: '6150' }) }),
      ]));
    }

    fromDp.querySelector('input').addEventListener('change', draw);
    toDp.querySelector('input').addEventListener('change', draw);

    wrap.appendChild(card('محاسبه استهلاک دوره', h('div', {}, [
      h('div.row-flex', { style: 'margin-bottom:14px' }, [
        h('div.field', { style: 'flex:0 0 170px' }, [h('label', { text: 'از تاریخ' }), fromDp]),
        h('div.field', { style: 'flex:0 0 170px' }, [h('label', { text: 'تا تاریخ' }), toDp]),
      ]),
      box,
    ])));
    draw();
    return wrap;
  }

  function openDepModal() { active = 'dep'; render(); }

  function render() {
    holder.innerHTML = '';
    holder.appendChild(active === 'list' ? listView() : depView());
  }

  render();
  return page;
}
