/**
 * فاکتوریار — مدیر عمومی موجودیت‌ها (CRUD پیکربندی‌محور)
 * یک تعریف پیکربندی → فهرست + جست‌وجو + فرم مودال + عملیات + خروجی
 */
import { query, cmd, touch, emit, log } from '../data/db.js';
import { h, icon, escapeHtml } from '../utils/dom.js';
import { uid } from '../utils/helpers.js';
import { pageHeader, card, toolbar, dataTable, modal, formBuilder, btn, confirmDialog, notify, L } from './components.js';
import { exportRowsCSV, exportRowsXML, exportRowsToXLSX } from '../services/io.js';
import { TABLES } from '../services/io.js';

export function crudManager(config) {
  const {
    entity, label, labelPlural, icon: ic = 'list', columns = [], fields = [],
    searchFields = ['name', 'code'], defaultSort = 'name', sortDir = 1,
    pageSize = 15, canAdd = true, canEdit = true, canDelete = true,
    beforeSave, beforeDelete, afterSave, afterDelete,
    onRowClick, rowActions = [], toolbarExtra = [], filterOptions = null,
    exportKey = null, formSize = 'md', formColumns = 2, emptyText,
  } = config;

  const state = { search: '', filter: '', page: 1, sortKey: defaultSort, sortDir };

  function rows() {
    let items = query.all(entity);
    if (config.transform) items = items.map(config.transform);
    if (state.filter && config.filterFn) items = items.filter(r => config.filterFn(r, state.filter));
    if (state.search) {
      const q = String(state.search).toLowerCase();
      items = items.filter(r => searchFields.some(f => String(r[f] ?? '').toLowerCase().includes(q)));
    }
    return items;
  }

  function exportColumns() {
    const t = exportKey && TABLES[exportKey] ? TABLES[exportKey] : null;
    return t ? t.columns : columns.filter(c => c.key).map(c => ({ key: c.key, label: c.label }));
  }

  function buildTable() {
    return dataTable({
      columns,
      rows: rows(),
      rowKey: 'id',
      pageSize,
      sortKey: state.sortKey,
      sortDir: state.sortDir,
      empty: emptyText || `هیچ ${label}ی ثبت نشده است`,
      selectable: canDelete,
      onRowClick: onRowClick || (canEdit ? (r) => openForm(r) : null),
      actions: [
        ...(canEdit ? [{ icon: 'edit', title: 'ویرایش', variant: 'soft', onClick: (r) => openForm(r) }] : []),
        ...rowActions,
        ...(canDelete ? [{
          icon: 'trash', title: 'حذف', variant: 'danger',
          onClick: async (r) => {
            if (beforeDelete) {
              const err = beforeDelete(r);
              if (err) { notify.error(err); return; }
            }
            const ok = await confirmDialog({ title: 'حذف ' + label, message: `آیا از حذف «${r.name || r.code || r.id}» مطمئن هستید؟`, confirmText: 'حذف', danger: true });
            if (!ok) return;
            cmd.remove(entity, r.id);
            log('حذف', entity, r.id, r.name || '');
            afterDelete && afterDelete(r);
            notify.success('حذف شد');
            refresh();
          },
        }] : []),
      ],
      bulkActions: canDelete ? [{
        label: 'حذف انتخاب‌شده‌ها', icon: 'trash', variant: 'danger',
        onClick: async (ids, done) => {
          const ok = await confirmDialog({ title: 'حذف گروهی', message: `${L(ids.length)} رکورد حذف شود؟`, confirmText: 'حذف', danger: true });
          if (!ok) return;
          let n = 0, blocked = 0;
          for (const id of ids) {
            const r = query.find(entity, id);
            if (beforeDelete && r && beforeDelete(r)) { blocked++; continue; }
            cmd.remove(entity, id); n++;
          }
          touch(true);
          emit('change:' + entity, { action: 'bulk-delete', count: n });
          log('حذف گروهی', entity, '', `${n} رکورد`);
          notify.success(`${n} رکورد حذف شد` + (blocked ? ` — ${blocked} رکورد به دلیل وابستگی حذف نشد` : ''));
          done && done();
          refresh();
        },
      }] : [],
      summary: config.summary ? config.summary(rows()) : null,
    });
  }

  let tableRef = null;
  let rootEl = null;

  function render() {
    const count = query.count(entity);
    const actions = [];
    if (canAdd) actions.push(btn('افزودن ' + label, { icon: 'plus', variant: 'primary', onClick: () => openForm(null) }));

    const tb = toolbar([
      { type: 'search', placeholder: `جست‌وجو در ${labelPlural || label}…`, value: state.search, onInput: v => { state.search = v; state.page = 1; refreshTable(); } },
      ...(filterOptions ? [{
        type: 'select', label: filterOptions.label || 'فیلتر', options: filterOptions.options, valueKey: filterOptions.valueKey || 'id',
        labelKey: filterOptions.labelKey || 'label', value: state.filter, placeholder: 'همه',
        onChange: v => { state.filter = v; refreshTable(); },
      }] : []),
      { type: 'spacer' },
      { type: 'label', html: `<span class="tb-count">${L(count)} رکورد</span>` },
      { type: 'group', items: [
        { label: 'خروجی CSV', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => { exportRowsCSV(exportRows(), exportColumns(), `${entity}.csv`); notify.success('فایل CSV دانلود شد'); } },
        { label: 'خروجی اکسل', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => { try { exportRowsToXLSX(exportRows(), exportColumns(), labelPlural || label); notify.success('فایل اکسل دانلود شد'); } catch (e) { notify.error(e.message); } } },
        { label: 'خروجی XML', icon: 'download', variant: 'ghost', size: 'sm', onClick: () => { exportRowsXML(exportRows(), labelPlural || label); notify.success('فایل XML دانلود شد'); } },
      ] },
      ...toolbarExtra,
    ]);

    rootEl = h('div.page');
    rootEl.appendChild(pageHeader(labelPlural || label + '‌ها', {
      subtitle: config.subtitle || '', icon: ic, actions, breadcrumb: ['تعاریف پایه', labelPlural || label],
    }));
    rootEl.appendChild(tb);
    const cardWrap = card(null, h('div#crud-table'));
    rootEl.appendChild(cardWrap);
    tableRef = buildTable();
    cardWrap.querySelector('#crud-table').appendChild(tableRef.el);
    return rootEl;
  }

  function exportRows() {
    const list = rows();
    const cols = exportColumns();
    return list.map(r => {
      const o = {};
      for (const c of cols) o[c.key] = c.plainValue ? c.plainValue(r) : (r[c.key] ?? '');
      return o;
    });
  }

  function refreshTable() {
    if (!rootEl) return;
    const holder = rootEl.querySelector('#crud-table');
    if (!holder) return;
    tableRef = buildTable();
    holder.innerHTML = '';
    holder.appendChild(tableRef.el);
    const counter = rootEl.querySelector('.tb-count');
    if (counter) counter.textContent = L(query.count(entity)) + ' رکورد';
  }

  function refresh() { refreshTable(); }

  /* ---------- فرم ---------- */
  function openForm(record) {
    const isNew = !record;
    const values = record ? JSON.parse(JSON.stringify(record)) : {};
    if (isNew && config.defaults) Object.assign(values, typeof config.defaults === 'function' ? config.defaults() : config.defaults);

    /*/ پیکربندی fields می‌تواند «آرایه» یا «تابع (values, isNew) => آرایه» باشد*/
    const fieldsDef = typeof fields === 'function' ? (fields(values, isNew) || []) : (fields || []);
    const fieldsList = fieldsDef.map(f => (typeof f === 'function' ? f(values, isNew) : f)).filter(Boolean);
    if (!Array.isArray(fieldsList)) throw new Error('تعریف fields نامعتبر است (باید آرایه یا تابع بازگرداننده آرایه باشد)');
    const fb = formBuilder(fieldsList, values, { columns: formColumns });

    const m = modal({
      title: `${isNew ? 'افزودن' : 'ویرایش'} ${label}${record && record.name ? ' — ' + escapeHtml(record.name) : ''}`,
      content: fb.root,
      size: formSize,
      footer: [
        btn('انصراف', { variant: 'ghost', onClick: () => m.close() }),
        ...(config.formActions ? config.formActions(record, () => m.close(), refresh) : []),
        btn(isNew ? 'افزودن' : 'ذخیره تغییرات', {
          icon: 'save', variant: 'primary',
          onClick: async () => {
            const errs = fb.validate();
            if (errs) { notify.error(errs[0].msg); return; }
            let data = fb.getValues();
            if (config.prepare) data = config.prepare(data, values, isNew) || data;
            if (beforeSave) {
              const err = await beforeSave(data, record);
              if (err) { notify.error(err); return; }
            }
            // کنترل تکراری نبودن کد
            if (data.code) {
              const dup = query.first(entity, r => String(r.code).toLowerCase() === String(data.code).toLowerCase() && r.id !== (record ? record.id : ''));
              if (dup) { notify.error('کد تکراری است — رکورد دیگری با این کد وجود دارد'); return; }
            }
            let saved;
            if (isNew) {
              if (!data.id) data.id = uid(entity.slice(0, 2) + '_');
              saved = cmd.add(entity, data);
              log('افزودن', entity, saved.id, saved.name || saved.code || '');
            } else {
              saved = cmd.update(entity, record.id, data);
              log('ویرایش', entity, record.id, saved.name || '');
            }
            afterSave && afterSave(saved, isNew);
            notify.success(isNew ? `${label} جدید افزوده شد` : 'تغییرات ذخیره شد');
            m.close();
            refresh();
          },
        }),
      ],
    });
    return m;
  }

  return { render, refresh, openForm, config, state };
}
