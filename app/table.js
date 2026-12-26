// Students table (admins only): every child and every field in one table, edited in place, with undo and a change history.
// Owns its own events (data-t). app.js calls init(), open(), view(), paint().
import * as F from './fields.js';
import * as H from './history.js';
let C = null;
const t = {
  q: '', sort: { k: 'name', dir: 1 }, cols: null, colsOpen: false,
  edit: null,      // { id, key, val, err } the cell being edited in place
  unH: null,       // history subscription while the history dialog is open
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dirId = () => C.st.dirId;
const defs = () => F.activeDefs(C.st.fdoc);
const region = () => C.st.fdoc?.region || 'IL';
const kids = () => C.st.kids.filter(k => !k.deleted);
const colKey = () => 'cd.table.cols.' + dirId();

// ---- columns ----
// text(k) is what the cell shows and what sorting/searching use. inline: how the cell is edited in place (null = opens the full card form).
const BASE = [
  { k: 'name', label: 'שם', on: true, inline: null, text: k => C.fullName(k) },
  { k: 'bookName', label: 'השם לספר', on: false, inline: 'text', text: k => k.bookName || '' },
  { k: 'birth', label: 'לידה', on: true, inline: 'date', text: k => k.birth ? C.fmtBirth(k.birth) : '', sort: k => k.birth || '' },
  { k: 'gender', label: 'מגדר', on: false, inline: 'gender', text: k => (C.GENDERS.find(g => g[0] === k.gender) || [])[1] || '' },
  { k: 'kidPhone', label: 'נייד הילד/ה', on: true, inline: 'tel', text: k => k.kidPhone ? C.fmtPhone(k.kidPhone) : '' },
  { k: 'address', label: 'כתובת', on: true, inline: 'text', text: k => k.address || (k.parents || []).map(p => p.address).filter(Boolean).join(' / ') },
  { k: 'parents', label: 'הורים', on: true, inline: null, text: k => (k.parents || []).filter(p => p.name || p.phone).map(p => [p.name, p.phone ? C.fmtPhone(p.phone) : ''].filter(Boolean).join(' ')).join(' · ') },
  { k: 'emails', label: 'חשבונות מקושרים', on: false, inline: null, text: k => (k.parentEmails || []).join(', ') },
  { k: 'verified', label: 'אושר ע״י הורה', on: false, inline: null, text: k => k.verified ? '✓' : '' },
];
const allCols = () => [...BASE, ...defs().map(d => ({ k: 'x:' + d.id, label: d.label, on: true, inline: 'x', def: d, text: k => F.showText(d, k.x?.[d.id], { region: region() }), sort: k => { const v = k.x?.[d.id]; return Array.isArray(v) ? String(v[0] ?? '') : v === undefined ? '' : String(v); } }))];
function visibleCols() {
  if (!t.cols) { try { t.cols = JSON.parse(localStorage.getItem(colKey()) || 'null'); } catch { t.cols = null; } }
  return allCols().filter(c => c.k === 'name' || (t.cols ? t.cols[c.k] ?? c.on : c.on));
}
const saveCols = () => { try { localStorage.setItem(colKey(), JSON.stringify(t.cols)); } catch { /* private mode: the choice just lasts for this visit */ } };

// ---- the page ----
export function init(ctx) {
  C = ctx;
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./table.css', import.meta.url).href + new URL(import.meta.url).search;
  document.head.append(css);
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKey);
  document.addEventListener('focusout', onBlur);
}
export function open() { C.st.view = 'table'; t.edit = null; C.rerender(); window.scrollTo(0, 0); }
export function close() { C.st.view = 'dir'; t.edit = null; C.rerender(); }

function rows() {
  const cols = visibleCols(), q = t.q.trim().toLowerCase();
  const col = allCols().find(c => c.k === t.sort.k) || BASE[0];
  const key = k => String(col.sort ? col.sort(k) : col.text(k));
  let list = kids();
  if (q) list = list.filter(k => allCols().some(c => c.text(k).toLowerCase().includes(q)) || (k.parentEmails || []).some(e => e.includes(q)));
  list.sort((a, b) => {
    const x = key(a), y = key(b);
    if (!x !== !y) return !x ? 1 : -1;   // empty cells always last
    return t.sort.dir * x.localeCompare(y, 'he', { numeric: true }) || C.byName(a, b);
  });
  return { list, cols };
}

export function view() {
  const { list, cols } = rows(), all = allCols(), u = C.st.undo || [], last = u[u.length - 1];
  const trash = C.st.kids.filter(k => k.deleted).length;
  return `<div class="tblpage">
    <header class="tblbar">
      <button class="chip-btn" data-t="back">→ חזרה לכיתה</button>
      <h2>טבלת תלמידים</h2>
      <span class="muted">${list.length === kids().length ? `${list.length} ילדים` : `${list.length} מתוך ${kids().length}`}</span>
    </header>
    <div class="tbltools">
      <input type="search" class="search" placeholder="חיפוש בכל העמודות" value="${esc(t.q)}" data-t="q" aria-label="חיפוש בטבלה">
      <button class="chip-btn ${t.colsOpen ? 'on' : ''}" data-t="cols" aria-expanded="${t.colsOpen}">עמודות</button>
      <button class="chip-btn" data-t="undo" ${last ? '' : 'disabled'} title="ביטול השינוי האחרון (Ctrl+Z)">↶ ביטול${last ? `: ${esc(last.label)}` : ''}</button>
      <button class="chip-btn" data-t="hist">🕘 היסטוריית הכיתה</button>
      <button class="chip-btn" data-t="add">+ ילד/ה</button>
      ${trash ? `<button class="chip-btn" data-t="trash">סל המחזור <b>${trash}</b></button>` : ''}
    </div>
    ${t.colsOpen ? `<div class="tblcols" role="group" aria-label="בחירת עמודות">${all.filter(c => c.k !== 'name').map(c => `<label class="inline"><input type="checkbox" data-t="col" data-k="${esc(c.k)}" ${visibleCols().some(v => v.k === c.k) ? 'checked' : ''}> ${esc(c.label)}</label>`).join('')}</div>` : ''}
    <p class="lines hint tblhint">לוחצים על תא כדי לערוך אותו. Enter שומר, Esc מבטל. כל שינוי נשמר בהיסטוריה ואפשר לבטל אותו.</p>
    <div class="tbl-scroll"><table class="tbl">
      <thead><tr>${cols.map(c => `<th class="${c.k === 'name' ? 'stick' : ''}" scope="col" aria-sort="${t.sort.k === c.k ? (t.sort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button data-t="sort" data-k="${esc(c.k)}">${esc(c.label)}${t.sort.k === c.k ? (t.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}<th class="acts" scope="col"><span class="sr">פעולות</span></th></tr></thead>
      <tbody>${list.map(k => `<tr data-id="${esc(k.id)}">${cols.map(c => cell(k, c)).join('')}
        <td class="acts"><button class="ib" data-t="card" data-id="${esc(k.id)}" title="עריכת הכרטיס המלא" aria-label="עריכת הכרטיס של ${esc(C.fullName(k))}">✎</button>
          <button class="ib" data-t="khist" data-id="${esc(k.id)}" title="היסטוריית שינויים" aria-label="היסטוריה של ${esc(C.fullName(k))}">🕘</button>
          <button class="ib del" data-t="remove" data-id="${esc(k.id)}" title="הסרה מהכיתה" aria-label="הסרת ${esc(C.fullName(k))} מהכיתה">🗑</button></td></tr>`).join('')
        || `<tr><td colspan="${cols.length + 1}" class="tblempty">${t.q ? 'לא נמצא' : 'אין ילדים בכיתה'}</td></tr>`}</tbody>
    </table></div>
  </div>`;
}

function cell(k, c) {
  const sticky = c.k === 'name' ? ' stick' : '', ed = t.edit && t.edit.id === k.id && t.edit.key === c.k;
  if (ed) return `<td class="editing${sticky}" data-k="${esc(c.k)}">${editor(k, c)}${t.edit.err ? `<small class="cell-err" role="alert">${esc(t.edit.err)}</small>` : ''}</td>`;
  const txt = c.text(k);
  const body = c.k === 'name' ? `<b>${esc(txt)}</b>${!k.verified ? '<small class="flagpill">ממתין</small>' : ''}` : txt ? esc(txt) : '<span class="nil">—</span>';
  return `<td class="${c.inline ? 'edit' : 'ro'}${sticky}" data-k="${esc(c.k)}" tabindex="0" role="button" aria-label="${esc(c.label)}: ${esc(txt || 'ריק')}. ${c.inline ? 'לחיצה לעריכה' : 'לחיצה פותחת את הכרטיס'}">${body}</td>`;
}

// ---- editing a cell ----
const SINGLE = d => !F.isList(d) && d.type !== 'longtext';
function editor(k, c) {
  const v = t.edit.val;
  if (c.inline === 'x') {
    const d = c.def, cur = t.edit.raw ? v : k.x?.[d.id];
    return `<div class="cellx">${F.inputHtml(d, cur, esc)}</div>`;
  }
  const val = v ?? (c.k === 'kidPhone' ? k.kidPhone : k[c.k]) ?? '';
  if (c.inline === 'gender') return `<select data-t="in" aria-label="${esc(c.label)}"><option value="">לא מציינים</option>${C.GENDERS.map(([g, l, p]) => `<option value="${g}" ${val === g ? 'selected' : ''}>${l} (${p})</option>`).join('')}</select>`;
  return `<input data-t="in" aria-label="${esc(c.label)}" type="${c.inline === 'date' ? 'date' : c.inline === 'tel' ? 'tel' : 'text'}" ${c.inline === 'tel' ? 'inputmode="tel" dir="ltr"' : ''} value="${esc(val)}" ${c.k === 'address' ? 'maxlength="60"' : 'maxlength="40"'}>`;
}

function startEdit(td) {
  const id = td.closest('tr').dataset.id, key = td.dataset.k, c = allCols().find(x => x.k === key), k = C.st.kids.find(x => x.id === id);
  if (!k || !c) return;
  if (!c.inline) { C.openKid(k); return; }
  const d = c.def;
  if (d && (F.isList(d) || d.type === 'longtext')) { openCellDialog(k, c); return; }
  t.edit = { id, key, val: undefined };
  C.rerender(); focusEdit();
}
function focusEdit() {
  requestAnimationFrame(() => {
    const el = document.querySelector('td.editing input, td.editing select, td.editing textarea');
    if (el) { el.focus(); if (el.select && el.type !== 'date') el.select(); }
  });
}
const endEdit = () => { t.edit = null; C.rerender(); };

function readCell(k, c, td) {
  if (c.inline === 'x') {
    const r = F.checkField(c.def, F.readInput(c.def, td), { region: region(), sanitize: C.sanitizeText });
    if (!r.ok) return { err: r.error };
    const x = { ...(k.x || {}) };
    if (r.value === undefined) delete x[c.def.id]; else x[c.def.id] = r.value;
    return { patch: { x } };
  }
  const el = td.querySelector('input,select'), v = (el?.value || '').trim();
  if (c.k === 'birth' && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { err: 'תאריך לא תקין' };
  if (c.k === 'kidPhone' && v && !C.phoneOk(v) && !t.edit.warned) { t.edit.warned = true; return { err: 'המספר לא נראה תקין. Enter נוסף שומר בכל זאת' }; }
  const clean = c.inline === 'text' ? C.sanitizeText(v).trim() : v;
  return { patch: { [c.k]: clean } };
}

async function commit(td) {
  if (!t.edit || t.busy) return;
  const k = C.st.kids.find(x => x.id === t.edit.id), c = allCols().find(x => x.k === t.edit.key);
  if (!k || !c) { endEdit(); return; }
  const r = readCell(k, c, td);
  if (r.err) { t.edit.err = r.err; t.edit.val = td.querySelector('input,select')?.value; if (c.inline === 'x') t.edit.raw = true; t.edit.val = c.inline === 'x' ? F.readInput(c.def, td) : t.edit.val; C.rerender(); focusEdit(); return; }
  t.busy = true;
  try { await C.save(k.id, r.patch, 'edit'); } catch (err) { console.error(err); C.toast('השמירה נכשלה: ' + (err.code || err.message || err)); t.busy = false; return; }
  t.busy = false;
  endEdit();
}

// A small dialog for fields that do not fit in a cell: several values, a multi-select, long text.
function openCellDialog(k, c) {
  const d = c.def, dlg = document.createElement('dialog'); dlg.className = 'celldlg';
  dlg.innerHTML = `<h2>${esc(d.label)}</h2><p class="hint">${esc(C.fullName(k))}</p><form class="grid2">${F.inputHtml(d, k.x?.[d.id], esc)}<div class="dlg-actions span2"><button class="btn">שמירה</button><button type="button" class="btn ghost" data-t="dclose">ביטול</button></div></form>`;
  F.wireInputs(dlg);
  dlg.addEventListener('click', e => { if (e.target.closest('[data-t=dclose]') || e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    const r = F.readForm([d], dlg, { region: region(), sanitize: C.sanitizeText });
    F.showErrors(dlg, r.errors);
    if (Object.keys(r.errors).length) return;
    const x = { ...(C.st.kids.find(z => z.id === k.id)?.x || {}) };
    if (r.values[d.id] === undefined) delete x[d.id]; else x[d.id] = r.values[d.id];
    C.guard(async () => { await C.save(k.id, { x }, 'edit'); dlg.close(); })();
  });
  document.body.append(dlg); dlg.showModal();
}

// ---- events ----
function onClick(e) {
  const b = e.target.closest('[data-t]');
  if (C.st.view !== 'table' && !b?.closest('dialog')) return;
  const td = e.target.closest('td.edit, td.ro');
  if (td && !b && C.st.view === 'table') { startEdit(td); return; }
  if (!b) return;
  const a = b.dataset.t, id = b.dataset.id, k = id && C.st.kids.find(x => x.id === id);
  if (a === 'back') close();
  else if (a === 'sort') { const key = b.dataset.k; t.sort = { k: key, dir: t.sort.k === key ? -t.sort.dir : 1 }; C.rerender(); }
  else if (a === 'cols') { t.colsOpen = !t.colsOpen; C.rerender(); }
  else if (a === 'undo') C.undo();
  else if (a === 'hist') openHistory(null);
  else if (a === 'khist' && k) openHistory(k);
  else if (a === 'card' && k) C.openKid(k);
  else if (a === 'remove' && k) C.remove(k);
  else if (a === 'add') C.addKid();
  else if (a === 'trash') C.openTrash();
}
function onInput(e) {
  const el = e.target;
  if (el.dataset?.t === 'q') { t.q = el.value; const pos = el.selectionStart; C.rerender(); const n = document.querySelector('[data-t=q]'); n?.focus(); n?.setSelectionRange(pos, pos); }
  else if (t.edit && el.closest('td.editing') && !t.edit.raw) { t.edit.val = el.value; t.edit.err = ''; }
}
function onChange(e) {
  const el = e.target;
  if (el.dataset?.t === 'col') { t.cols = { ...(t.cols || {}), [el.dataset.k]: el.checked }; saveCols(); C.rerender(); return; }
  const td = el.closest?.('td.editing');
  if (td && el.tagName === 'SELECT' && !el.name?.endsWith('__other')) commit(td);   // a choice is final as soon as it is made
}
function onKey(e) {
  if (C.st.view !== 'table') return;
  const td = e.target.closest?.('td.editing');
  if (td) {
    if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); commit(td); }
    else if (e.key === 'Escape') { e.preventDefault(); endEdit(); }
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('td.edit, td.ro')) { e.preventDefault(); startEdit(e.target); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); C.undo(); }
}
function onBlur(e) {
  const td = e.target.closest?.('td.editing');
  if (!td || !t.edit || e.relatedTarget && td.contains(e.relatedTarget)) return;
  // Leaving the cell saves a changed value and quietly closes an unchanged one.
  setTimeout(() => {
    if (!t.edit || document.activeElement?.closest?.('td.editing')) return;
    const cur = document.querySelector('td.editing');
    if (!cur) return;
    const k = C.st.kids.find(x => x.id === t.edit.id), c = allCols().find(x => x.k === t.edit.key);
    if (!k || !c) return endEdit();
    const r = readCell(k, c, cur);
    if (r.patch && !H.diffPatch(k, r.patch).keys.length) endEdit(); else commit(cur);
  }, 120);
}

// ---- history ----
const when = ms => new Date(ms).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const showX = (id, v) => { const d = (C.st.fdoc?.defs || []).find(x => x.id === id); return d ? F.showText(d, v, { region: region() }) : String(v); };
const val = (k, v) => H.valueText(k, v, showX);

export function openHistory(kid) {
  const dlg = document.createElement('dialog'); dlg.className = 'histdlg';
  dlg.innerHTML = `<button class="x" data-t="dclose" aria-label="סגירה">×</button><h2>${kid ? `היסטוריית שינויים · ${esc(C.fullName(kid))}` : 'היסטוריית הכיתה'}</h2>
    <p class="lines hint">כל שינוי שמנהלת עושה נשמר כאן.<br>״שחזור״ מחזיר את הערכים שהיו לפני אותו שינוי, וגם השחזור נשמר ואפשר לבטל אותו.<br>עריכות של הורים לא נשמרות בהיסטוריה, ותמונות לא נשמרות בה.</p>
    <div class="histlist"><p class="muted">טוען…</p></div>`;
  const list = dlg.querySelector('.histlist');
  const un = C.api.watchHistory(dirId(), kid?.id || null, entries => paintHist(list, entries, !kid));
  dlg.addEventListener('close', () => { un(); dlg.remove(); });
  dlg.addEventListener('click', e => {
    if (e.target === dlg || e.target.closest('[data-t=dclose]')) { dlg.close(); return; }
    const b = e.target.closest('[data-t=revert]');
    if (b) C.guard(() => revert(b.dataset.id, dlg))();
  });
  document.body.append(dlg); dlg.showModal();
  dlg._entries = () => list._entries;
}
let lastEntries = new Map();
function paintHist(list, entries, showKid) {
  list._entries = entries; entries.forEach(e => lastEntries.set(e.id, e));
  const d = C.st.fdoc?.defs || [];
  list.innerHTML = entries.length ? entries.map(e => {
    const keys = Object.keys(e.after || {});
    const kid = C.st.kids.find(x => x.id === e.kid);
    return `<article class="hent"><header><b>${esc(H.actionLabel(e.action))}</b>${showKid ? ` · <span>${esc(e.kidName || (kid ? C.fullName(kid) : ''))}</span>` : ''}<time>${esc(when(e.ms))}</time></header>
      <ul>${keys.slice(0, 12).map(k => `<li><span class="hk">${esc(H.keyLabel(k, d))}</span> <del>${esc(val(k, e.before?.[k]))}</del> ← <ins>${esc(val(k, e.after?.[k]))}</ins></li>`).join('')}${keys.length > 12 ? `<li class="muted">ועוד ${keys.length - 12} שינויים</li>` : ''}${e.photo ? '<li class="muted">התמונה הוחלפה (התמונה עצמה לא נשמרת בהיסטוריה)</li>' : ''}</ul>
      <footer><small>${esc(e.by || '')}</small>${keys.length && kid ? `<button class="link" data-t="revert" data-id="${esc(e.id)}">שחזור לערכים שלפני</button>` : ''}</footer></article>`;
  }).join('') : '<div class="empty"><b>עוד אין שינויים</b><span>שינוי שמנהלת תעשה בכרטיס או בטבלה יופיע כאן.</span></div>';
}
async function revert(id) {
  const e = lastEntries.get(id), k = e && C.st.kids.find(x => x.id === e.kid);
  if (!k) return;
  const d = C.st.fdoc?.defs || [], keys = Object.keys(e.before || {});
  const cur = k2 => k2.startsWith('x:') ? k.x?.[k2.slice(2)] : k[k2];
  const ok = await C.ask({ title: `שחזור הערכים של ${C.fullName(k)}`, lead: `הערכים יחזרו לכפי שהיו לפני השינוי מ-${when(e.ms)}.`, confirm: 'שחזור',
    sections: [{ h: 'מה ישתנה', items: keys.slice(0, 12).map(x => ({ t: `${H.keyLabel(x, d)}: ${val(x, cur(x))} ← ${val(x, e.before[x])}`, tone: JSON.stringify(cur(x) ?? null) === JSON.stringify(e.after[x] ?? null) ? '' : 'warn', d: JSON.stringify(cur(x) ?? null) === JSON.stringify(e.after[x] ?? null) ? '' : 'הערך הנוכחי שונה ממה שהשינוי כתב. כנראה שונה מאז.' })) },
      { h: 'ואחרי השחזור', items: [{ t: 'השחזור נשמר בהיסטוריה, ואפשר לבטל אותו.', tone: 'ok' }] }] });
  if (!ok) return;
  await C.save(k.id, H.patchFrom(k, e.before), 'revert', { of: e.id }, e.before.deleted === false ? { restore: true } : {});
  C.toast('שוחזר ✓');
}
