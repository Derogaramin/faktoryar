/**
 * فاکتوریار — انبارگردانی (شمارش، مقایسه با موجودی سیستمی، ثبت کسری/اضافه)
 */
import { h, icon, escapeHtml } from '../utils/dom.js';
import { repo, query, cmd, settings, log, touch, emit } from '../data/db.js';
import { money, qty as qtyFmt, toNumber, round } from '../utils/numbers.js';
import { jFormat, jFormatLong } from '../utils/jalaali.js';
import { uid } from '../utils/helpers.js';
import { pageHeader, card, btn, notify, dataTable, badge, confirmDialog, emptyState, L, statusBadge, tabs } from '../ui/components.js';
import { getStock, applyStocktake, inventoryList } from '../domain/inventory.js';
import { navigate } from '../router.js';

const E = escapeHtml;

export default async function stocktakeView(params = {}) {
  const page = h('div.page');
  let active = params.tab || 'new';

  page.appendChild(pageHeader('انبارگردانی', {
    icon: 'check',
    subtitle: 'شمارش فیزیکی موجودی، مقایسه با موجودی سیستمی و ثبت کسری/اضافه',
    breadcrumb: ['انبار و موجودی', 'انبارگردانی'],
    actions: [btn('موجودی انبار', { icon: 'box', variant: 'outline', onClick: () => navigate('inventory') })],
  }));

  page.appendChild(tabs([
    { key: 'new', label: 'انبارگردانی جدید', icon: 'plus' },
    { key: 'history', label: 'سوابق انبارگردانی', icon: 'history', badge: query.count('stocktakes') },
  ], active, k => { active = k; render(); }));

  const holder = h('div');
  page.appendChild(holder);

  function render() {
    holder.innerHTML = '';
    holder.appendChild(active === 'new' ? newStocktake() : history());
  }

  /* ---------- انبارگردانی جدید ---------- */
  function newStocktake() {
    const warehouses = repo.warehouses();
    let warehouseId = warehouses[0]?.id || '';
    let lines = [];
    const date = jFormat(new Date());

    const wrap = h('div.stack');

    // انتخاب انبار
    const whSelect = h('select.inp', { style: 'max-width:280px' });
    warehouses.forEach(w => whSelect.appendChild(h('option', { value: w.id, text: w.name, selected: w.id === warehouseId })));
    whSelect.addEventListener('change', () => { warehouseId = whSelect.value; loadLines(); });

    const searchInp = h('input.inp', { type: 'text', placeholder: 'جست‌وجوی کالا برای افزودن به برگه شمارش…', style: 'max-width:340px' });
    searchInp.addEventListener('input', () => filterTable());

    const controls = card('۱) انتخاب انبار و اقلام', h('div', {}, [
      h('div.row-flex', {}, [
        h('div.field', { style: 'flex:1 1 240px' }, [h('label', { text: 'انبار مورد شمارش' }), whSelect]),
        h('div.field', { style: 'flex:1 1 240px' }, [h('label', { text: 'تاریخ شمارش' }), h('input.inp', { value: L(date), readonly: true })]),
      ]),
      h('div.row-flex', { style: 'margin-top:10px' }, [
        btn('بارگذاری همه اقلام انبار', { icon: 'download', variant: 'primary', size: 'sm', onClick: () => { loadLines('all'); } }),
        btn('فقط اقلام دارای موجودی', { icon: 'box', variant: 'soft', size: 'sm', onClick: () => { loadLines('stock'); } }),
        btn('فقط اقلام رو به اتمام', { icon: 'alert', variant: 'soft', size: 'sm', onClick: () => { loadLines('low'); } }),
        btn('خالی‌کردن برگه', { icon: 'trash', variant: 'ghost', size: 'sm', onClick: () => { lines = []; drawTable(); } }),
        h('div.spacer'),
        searchInp,
      ]),
    ]));
    wrap.appendChild(controls);

    // جدول شمارش
    const tableCard = card('۲) ثبت مقدار شمارش‌شده', h('div#st-table'));
    wrap.appendChild(tableCard);

    // جمع‌بندی و ثبت
    const summaryCard = card('۳) نتیجه و ثبت نهایی', h('div#st-summary'));
    wrap.appendChild(summaryCard);

    function loadLines(mode = 'all') {
      const items = inventoryList({ warehouseId });
      lines = items
        .filter(p => mode === 'all' ? true : mode === 'stock' ? p.qty > 0 : ['low', 'critical', 'out'].includes(p.status))
        .map(p => ({ productId: p.id, name: p.name, code: p.code, unit: p.unit, systemQty: getStock(p.id, warehouseId).qty, countedQty: getStock(p.id, warehouseId).qty, cost: getStock(p.id, warehouseId).cost }));
      drawTable();
      notify.info(`${L(lines.length)} قلم به برگه شمارش اضافه شد`);
    }

    function filterTable() {
      const q = searchInp.value.toLowerCase();
      tableCard.el.querySelectorAll('tbody tr').forEach(tr => {
        tr.style.display = !q || tr.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    }

    function drawTable() {
      const holderEl = tableCard.querySelector('#st-table');
      holderEl.innerHTML = '';
      if (!lines.length) {
        holderEl.appendChild(emptyState('برگه شمارش خالی است — ابتدا اقلام را بارگذاری کنید.', { icon: 'check' }));
        drawSummary();
        return;
      }
      const body = h('div.dt-scroll', { style: 'max-height:52vh' });
      const table = h('table.dt');
      table.innerHTML = `<thead><tr>
        <th class="c" style="width:44px">#</th><th class="c" style="width:96px">کد</th><th class="l">نام کالا</th>
        <th class="c" style="width:74px">واحد</th><th class="n" style="width:110px">موجودی سیستمی</th>
        <th class="n" style="width:120px">شمارش فیزیکی</th><th class="n" style="width:110px">اختلاف</th>
        <th class="n" style="width:140px">ارزش اختلاف</th><th class="c" style="width:44px"></th>
      </tr></thead>`;
      const tbody = h('tbody');
      lines.forEach((l, i) => {
        const tr = h('tr');
        const inp = h('input.inp', { type: 'text', inputmode: 'decimal', value: String(l.countedQty ?? ''), style: 'text-align:center' });
        inp.addEventListener('input', () => { l.countedQty = toNumber(inp.value); updateRow(); });
        inp.addEventListener('focus', () => inp.select());
        tr.innerHTML = `<td class="c num">${L(i + 1)}</td><td class="c num">${L(E(l.code || ''))}</td>
          <td class="l"><b>${E(l.name)}</b></td><td class="c">${E(l.unit || '')}</td>
          <td class="n num b">${qtyFmt(l.systemQty)}</td>`;
        const tdInp = h('td.n'); tdInp.appendChild(inp); tr.appendChild(tdInp);
        tr.appendChild(h('td.n.num.diff'));
        tr.appendChild(h('td.n.num.val'));
        const tdDel = h('td.c');
        tdDel.appendChild(iconBtnDel(() => { lines.splice(i, 1); drawTable(); }));
        tr.appendChild(tdDel);
        tbody.appendChild(tr);
        setTimeout(() => updateRow(tr, l), 0);
        function updateRow(row = tr, line = l) {
          const diff = toNumber(line.countedQty) - toNumber(line.systemQty);
          const dCell = row.querySelector('.diff');
          const vCell = row.querySelector('.val');
          if (dCell) {
            dCell.textContent = diff === 0 ? '—' : (diff > 0 ? '+' : '') + qtyFmt(diff);
            dCell.className = 'n num diff ' + (diff > 0 ? 'diff-pos' : diff < 0 ? 'diff-neg' : 'mut');
          }
          if (vCell) vCell.textContent = money(round(diff * toNumber(line.cost)), { noSymbol: true });
          row.classList.toggle('danger-row', diff < 0);
        }
      });
      table.appendChild(tbody);
      body.appendChild(table);
      holderEl.appendChild(body);
      drawSummary();
    }

    function drawSummary() {
      const s = tableCard.querySelector ? null : null;
      const holderEl = summaryCard.querySelector('#st-summary');
      holderEl.innerHTML = '';
      if (!lines.length) { holderEl.appendChild(emptyState('پس از بارگذاری اقلام، نتیجه اینجا نمایش داده می‌شود.')); return; }
      let plus = 0, minus = 0, plusVal = 0, minusVal = 0, equal = 0;
      lines.forEach(l => {
        const d = toNumber(l.countedQty) - toNumber(l.systemQty);
        if (d > 0) { plus += d; plusVal += d * toNumber(l.cost); }
        else if (d < 0) { minus += -d; minusVal += -d * toNumber(l.cost); }
        else equal++;
      });
      holderEl.appendChild(h('div.status-tiles', {}, [
        tile('اقلام بدون اختلاف', L(equal), ''),
        tile('اضافه موجودی', qtyFmt(plus), 'var(--success)'),
        tile('کسری موجودی', qtyFmt(minus), 'var(--danger)'),
        tile('ارزش اضافه', money(round(plusVal), { noSymbol: true }), 'var(--success)'),
        tile('ارزش کسری', money(round(minusVal), { noSymbol: true }), 'var(--danger)'),
        tile('اثر خالص بر سود', money(round(plusVal - minusVal), { noSymbol: true }), plusVal - minusVal >= 0 ? 'var(--success)' : 'var(--danger)'),
      ]));
      holderEl.appendChild(h('div.row-flex', { style: 'margin-top:14px' }, [
        btn('ثبت نتیجه انبارگردانی', {
          icon: 'check', variant: 'primary',
          onClick: async () => {
            const diffs = lines.filter(l => Math.abs(toNumber(l.countedQty) - toNumber(l.systemQty)) > 1e-6);
            if (!diffs.length) { notify.info('هیچ اختلافی برای ثبت وجود ندارد'); return; }
            const ok = await confirmDialog({
              title: 'ثبت انبارگردانی',
              message: `${L(diffs.length)} قلم دارای اختلاف است و موجودی سیستمی بر اساس شمارش اصلاح می‌شود.`,
              details: `اضافه: <b>${qtyFmt(plus)}</b> — کسری: <b>${qtyFmt(minus)}</b> — اثر خالص: <b>${money(round(plusVal - minusVal))}</b>`,
              confirmText: 'ثبت و اصلاح موجودی',
            });
            if (!ok) return;
            const ref = 'ST-' + jFormat(new Date()).replace(/\//g, '');
            applyStocktake({ date, warehouseId, lines: diffs.map(l => ({ productId: l.productId, countedQty: toNumber(l.countedQty) })), note: 'انبارگردانی', refNumber: ref });
            const rec = cmd.add('stocktakes', {
              date, warehouseId, refNumber: ref,
              lines: lines.map(l => ({ productId: l.productId, systemQty: l.systemQty, countedQty: toNumber(l.countedQty), diff: toNumber(l.countedQty) - toNumber(l.systemQty), cost: l.cost })),
              plusQty: plus, minusQty: minus, plusValue: round(plusVal), minusValue: round(minusVal),
              status: 'applied',
            });
            log('انبارگردانی', 'stocktakes', rec.id, `${repo.warehouseName(warehouseId)} — ${diffs.length} قلم`);
            notify.success('انبارگردانی ثبت و موجودی اصلاح شد');
            lines = [];
            drawTable();
            render();
          },
        }),
        btn('ذخیره به‌عنوان پیش‌نویس', {
          icon: 'save', variant: 'soft',
          onClick: () => {
            const rec = cmd.add('stocktakes', {
              date, warehouseId, refNumber: 'DRAFT-' + Date.now().toString(36).slice(-5).toUpperCase(),
              lines: lines.map(l => ({ productId: l.productId, systemQty: l.systemQty, countedQty: toNumber(l.countedQty), diff: toNumber(l.countedQty) - toNumber(l.systemQty), cost: l.cost })),
              status: 'draft',
            });
            log('پیش‌نویس انبارگردانی', 'stocktakes', rec.id, repo.warehouseName(warehouseId));
            notify.success('پیش‌نویس ذخیره شد — موجودی تغییر نکرد');
            render();
          },
        }),
        btn('خروجی CSV', {
          icon: 'download', variant: 'outline',
          onClick: async () => {
            const { exportRowsCSV } = await import('../services/io.js');
            exportRowsCSV(lines.map(l => ({
              'کد': l.code, 'نام کالا': l.name, 'واحد': l.unit,
              'موجودی سیستمی': l.systemQty, 'شمارش': toNumber(l.countedQty),
              'اختلاف': toNumber(l.countedQty) - toNumber(l.systemQty),
              'ارزش اختلاف': round((toNumber(l.countedQty) - toNumber(l.systemQty)) * toNumber(l.cost)),
            })), Object.keys({ 'کد': 1, 'نام کالا': 1, 'واحد': 1, 'موجودی سیستمی': 1, 'شمارش': 1, 'اختلاف': 1, 'ارزش اختلاف': 1 }).map(k => ({ key: k, label: k })), 'stocktake.csv');
            notify.success('فایل CSV دانلود شد');
          },
        }),
      ]));
    }

    function tile(label, value, color) {
      return h('div.status-tile', { html: `<span>${E(label)}</span><b${color ? ` style="color:${color}"` : ''}>${value}</b>` });
    }

    setTimeout(() => loadLines('all'), 80);
    return wrap;
  }

  function iconBtnDel(fn) {
    const b = h('button.act-btn.danger', { type: 'button', title: 'حذف از برگه', html: icon('trash', 16) });
    b.addEventListener('click', fn);
    return b;
  }

  /* ---------- سوابق ---------- */
  function history() {
    const rows = query.all('stocktakes').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (!rows.length) return card('سوابق انبارگردانی', emptyState('هنوز انبارگردانی ثبت نشده است.', { icon: 'history' }));
    const t = dataTable({
      columns: [
        { key: 'refNumber', label: 'شماره برگه', align: 'center', width: '140px', value: r => `<span class="num">${L(E(r.refNumber || '—'))}</span>` },
        { key: 'date', label: 'تاریخ', align: 'center', width: '100px', value: r => `<span class="num">${L(r.date)}</span>` },
        { key: 'warehouse', label: 'انبار', align: 'left', width: '150px', value: r => E(repo.warehouseName(r.warehouseId)) },
        { key: 'count', label: 'اقلام', align: 'center', width: '76px', value: r => L((r.lines || []).length) },
        { key: 'diffs', label: 'دارای اختلاف', align: 'center', width: '104px', value: r => L((r.lines || []).filter(l => Math.abs(toNumber(l.diff)) > 0).length) },
        { key: 'plus', label: 'اضافه', align: 'right', width: '124px', value: r => money(r.plusValue || 0, { noSymbol: true }) },
        { key: 'minus', label: 'کسری', align: 'right', width: '124px', value: r => money(r.minusValue || 0, { noSymbol: true }) },
        { key: 'status', label: 'وضعیت', align: 'center', width: '104px', value: r => r.status === 'applied' ? badge('اعمال‌شده', 'success') : badge('پیش‌نویس', 'warning') },
      ],
      rows, pageSize: 15, dense: true,
      onRowClick: r => showDetail(r),
      actions: [
        { icon: 'eye', title: 'مشاهده', variant: 'soft', onClick: r => showDetail(r) },
        {
          icon: 'trash', title: 'حذف برگه', variant: 'danger',
          onClick: async r => {
            const ok = await confirmDialog({ title: 'حذف برگه', message: 'برگه انبارگردانی حذف شود؟ (موجودی اصلاح‌شده تغییر نمی‌کند)', danger: true, confirmText: 'حذف' });
            if (!ok) return;
            cmd.remove('stocktakes', r.id); notify.success('حذف شد'); render();
          },
        },
      ],
    });
    return card('سوابق انبارگردانی', t.el);
  }

  function showDetail(rec) {
    const rows = (rec.lines || []).map(l => {
      const p = repo.product(l.productId) || {};
      return { ...l, name: p.name || '—', code: p.code || '', unit: p.unit || '' };
    });
    modal({
      title: `برگه انبارگردانی ${E(rec.refNumber || '')}`, size: 'lg',
      content: h('div', {}, [
        h('div.kv-list', {
          html: [
            ['تاریخ', L(rec.date)], ['انبار', E(repo.warehouseName(rec.warehouseId))],
            ['تعداد اقلام', L(rows.length)], ['وضعیت', rec.status === 'applied' ? 'اعمال‌شده' : 'پیش‌نویس'],
          ].map(([k, v]) => `<div class="kv-item"><span>${k}</span><b>${v}</b></div>`).join(''),
        }),
        h('div.dt-scroll', {
          style: 'max-height:46vh;margin-top:14px',
          html: `<table class="dt"><thead><tr><th class="c">کد</th><th class="l">نام کالا</th><th class="c">واحد</th>
            <th class="n">سیستمی</th><th class="n">شمارش</th><th class="n">اختلاف</th><th class="n">ارزش اختلاف</th></tr></thead>
            <tbody>${rows.map(l => `<tr>
              <td class="c num">${L(E(l.code))}</td><td class="l">${E(l.name)}</td><td class="c">${E(l.unit)}</td>
              <td class="n num">${qtyFmt(l.systemQty)}</td><td class="n num b">${qtyFmt(l.countedQty)}</td>
              <td class="n num ${toNumber(l.diff) > 0 ? 'diff-pos' : toNumber(l.diff) < 0 ? 'diff-neg' : 'mut'}">${toNumber(l.diff) === 0 ? '—' : (toNumber(l.diff) > 0 ? '+' : '') + qtyFmt(l.diff)}</td>
              <td class="n num">${money(round(toNumber(l.diff) * toNumber(l.cost)), { noSymbol: true })}</td></tr>`).join('')}</tbody></table>`,
        }),
      ]),
      footer: [btn('بستن', { variant: 'ghost', onClick: () => document.querySelector('.modal-backdrop')?.remove() })],
    });
  }

  render();
  return page;
}
