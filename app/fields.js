// Custom card fields: what the admin can add beyond the built-in ones (allergy, shirt size, a second phone…).
// Definitions live in dirs/{d}/public/fields = { defs:[…], region:'IL', parentIds:[…] }; a child's answers live in one map on the card: kid.x = { <fieldId>: value }.
// One map means a new field never needs a rules change. This file is pure (no DOM, no Firebase): the form, the table and the checks share it.
import { parsePhone, formatPhone, telHref, waDigits, regionOk } from './phone.js';

export const TYPES = [
  ['text', 'טקסט קצר'], ['longtext', 'טקסט ארוך'], ['number', 'מספר'], ['phone', 'טלפון'], ['email', 'מייל'],
  ['date', 'תאריך'], ['select', 'בחירה מרשימה'], ['bool', 'כן / לא'], ['link', 'קישור'],
];
export const TYPE_LABEL = Object.fromEntries(TYPES);
export const MAX_DEFS = 20, MAX_MULTI = 5, MAX_OPTIONS = 20;
const TEXT_MAX = { text: 80, longtext: 500 };

export const newFieldId = () => 'c' + Math.random().toString(36).slice(2, 7);
const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const numOrNull = v => { if (v === '' || v == null) return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

// A field that holds a list of answers: a multi-select, or any other type allowed more than one value.
export const isList = d => d.type === 'select' ? !!d.many : d.type !== 'bool' && d.max > 1;

// Makes a definition safe to store and to trust: unknown keys dropped, limits applied. Returns null for something unusable.
export function cleanDef(r) {
  if (!r || typeof r !== 'object' || !TYPE_LABEL[r.type]) return null;
  const id = /^c[a-z0-9]{2,8}$/.test(r.id || '') ? r.id : newFieldId();
  const label = str(r.label, 40);
  if (!label) return null;
  const d = { id, label, type: r.type, help: str(r.help, 120), parentEdit: r.parentEdit !== false, archived: r.archived === true };
  if (r.type !== 'bool' && r.type !== 'select') d.max = clampInt(r.max, 1, MAX_MULTI, 1);
  if (r.type === 'text' || r.type === 'longtext') {
    d.maxLen = clampInt(r.maxLen, 1, TEXT_MAX[r.type], TEXT_MAX[r.type]);
    d.minLen = clampInt(r.minLen, 0, d.maxLen, 0);
  }
  if (r.type === 'number') {
    d.int = r.int === true; d.min = numOrNull(r.min); d.max2 = numOrNull(r.max2); d.unit = str(r.unit, 12);
    if (d.min != null && d.max2 != null && d.min > d.max2) [d.min, d.max2] = [d.max2, d.min];
  }
  if (r.type === 'date') {
    d.dayMonth = r.dayMonth === true;
    if (!d.dayMonth) { d.dmin = /^\d{4}-\d{2}-\d{2}$/.test(r.dmin || '') ? r.dmin : ''; d.dmax = /^\d{4}-\d{2}-\d{2}$/.test(r.dmax || '') ? r.dmax : ''; }
  }
  if (r.type === 'select') {
    const opts = (Array.isArray(r.options) ? r.options : String(r.options || '').split('\n')).map(o => str(o, 40)).filter(Boolean);
    d.options = [...new Set(opts)].slice(0, MAX_OPTIONS);
    if (!d.options.length) return null;
    d.many = r.many === true; d.other = r.other === true;
  }
  return d;
}

// The stored document -> what the app uses. A missing or damaged document means "no custom fields", never an error.
export function cleanDoc(raw) {
  const out = { defs: [], region: 'IL', parentIds: [] };
  if (!raw || typeof raw !== 'object') return out;
  const seen = new Set();
  for (const r of Array.isArray(raw.defs) ? raw.defs : []) {
    const d = cleanDef(r);
    if (d && !seen.has(d.id) && out.defs.length < MAX_DEFS) { seen.add(d.id); out.defs.push(d); }
  }
  out.region = regionOk(raw.region) ? raw.region : 'IL';
  out.parentIds = out.defs.filter(d => d.parentEdit).map(d => d.id);   // always derived: the rules trust this list
  return out;
}
export const activeDefs = doc => (doc?.defs || []).filter(d => !d.archived);

// ---- checking a typed answer ----
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function validDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return false;
  const [y, mo, da] = [+m[1], +m[2], +m[3]], t = new Date(Date.UTC(y, mo - 1, da));
  return y >= 1900 && y <= 2100 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === da;
}
function validDayMonth(s) {
  const m = /^(\d{2})-(\d{2})$/.exec(s); if (!m) return false;
  const t = new Date(Date.UTC(2024, +m[1] - 1, +m[2]));   // 2024 is a leap year, so 29.2 is allowed
  return t.getUTCMonth() === +m[1] - 1 && t.getUTCDate() === +m[2];
}
// "5.3" / "05/03" / "5-3" -> "03-05" (month-day)
export function parseDayMonth(raw) {
  const m = /^\s*(\d{1,2})\s*[./\-]\s*(\d{1,2})\s*$/.exec(String(raw || '')); if (!m) return '';
  return `${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
}
export function parseLink(raw) {
  let s = String(raw || '').trim(); if (!s) return { ok: true, value: '' };
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:/i.test(s)) return { ok: false, error: 'רק קישורים שמתחילים ב-http או https' };
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u; try { u = new URL(s); } catch { return { ok: false, error: 'הקישור לא תקין' }; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || /\s/.test(s)) return { ok: false, error: 'הקישור לא תקין' };
  if (s.length > 300) return { ok: false, error: 'הקישור ארוך מדי (עד 300 תווים)' };
  return { ok: true, value: u.href };
}

// One typed answer -> { ok, value } (value '' = empty, not stored) or { ok:false, error }.
function one(d, raw, o) {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: true, value: '' };
  const clean = o.sanitize || (x => x);
  switch (d.type) {
    case 'text': case 'longtext': {
      const t = clean(s).trim();
      if (t.length > d.maxLen) return { ok: false, error: `עד ${d.maxLen} תווים` };
      if (t.length < d.minLen) return { ok: false, error: `לפחות ${d.minLen} תווים` };
      return { ok: true, value: t };
    }
    case 'number': {
      const n = Number(s.replace(',', '.'));
      if (!Number.isFinite(n) || !/^-?\d*[.,]?\d+$/.test(s)) return { ok: false, error: 'צריך להקליד מספר' };
      if (d.int && !Number.isInteger(n)) return { ok: false, error: 'מספר שלם בלבד' };
      if (d.min != null && n < d.min) return { ok: false, error: `לא פחות מ-${d.min}` };
      if (d.max2 != null && n > d.max2) return { ok: false, error: `לא יותר מ-${d.max2}` };
      return { ok: true, value: n };
    }
    case 'phone': { const p = parsePhone(s, o.region); return p.ok ? { ok: true, value: p.e164 } : p; }
    case 'email': {
      const e = s.toLowerCase();
      return EMAIL.test(e) && e.length <= 120 ? { ok: true, value: e } : { ok: false, error: 'כתובת המייל לא תקינה' };
    }
    case 'date': {
      if (d.dayMonth) { const v = /^\d{2}-\d{2}$/.test(s) ? s : parseDayMonth(s); return validDayMonth(v) ? { ok: true, value: v } : { ok: false, error: 'תאריך לא תקין. למשל 14.3' }; }
      if (!validDate(s)) return { ok: false, error: 'תאריך לא תקין' };
      if (d.dmin && s < d.dmin) return { ok: false, error: 'התאריך מוקדם מדי' };
      if (d.dmax && s > d.dmax) return { ok: false, error: 'התאריך מאוחר מדי' };
      return { ok: true, value: s };
    }
    case 'link': return parseLink(s);
    case 'bool': return s === 'y' ? { ok: true, value: true } : s === 'n' ? { ok: true, value: false } : { ok: true, value: '' };
    case 'select': return d.options.includes(s) || (d.other && s.length <= 40) ? { ok: true, value: s } : { ok: false, error: 'הבחירה לא ברשימה' };
  }
  return { ok: false, error: 'סוג לא מוכר' };
}

// A whole field. raw: array of what was typed or picked. Returns { ok, value } where value is undefined when empty (so it is not stored).
export function checkField(d, raw, o = {}) {
  const list = (Array.isArray(raw) ? raw : [raw]).map(x => x == null ? '' : x);
  if (!isList(d)) {
    const r = one(d, list[0] ?? '', o);
    return r.ok ? { ok: true, value: r.value === '' ? undefined : r.value } : r;
  }
  const max = d.type === 'select' ? MAX_OPTIONS + 1 : d.max, vals = [];
  for (const x of list) {
    const r = one(d, x, o);
    if (!r.ok) return r;
    if (r.value !== '' && !vals.includes(r.value)) vals.push(r.value);
  }
  if (vals.length > max) return { ok: false, error: `אפשר עד ${max} ערכים` };
  return { ok: true, value: vals.length ? vals : undefined };
}

// ---- showing a stored answer ----
const arr = v => Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v];
const fmtDate = (d, v) => {
  if (d.dayMonth) { const [m, da] = String(v).split('-'); return `${+da}.${+m}`; }
  const [y, m, da] = String(v).split('-'); return `${+da}.${+m}.${y}`;
};
export const linkLabel = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'קישור'; } };
export function showOne(d, v, o = {}) {
  switch (d.type) {
    case 'phone': return formatPhone(v);
    case 'date': return fmtDate(d, v);
    case 'bool': return v === true ? 'כן' : v === false ? 'לא' : '';
    case 'number': return String(v) + (d.unit ? ' ' + d.unit : '');
    case 'link': return linkLabel(v);
    default: return String(v);
  }
}
// Plain text for the table and for sorting/searching. Several values are joined with a comma.
export const showText = (d, v, o) => arr(v).map(x => showOne(d, x, o)).filter(Boolean).join(', ');
// HTML for a card: phone and mail are links, a link shows only its site name. esc comes from the caller (this file has no DOM).
export function showHtml(d, v, esc) {
  return arr(v).map(x => {
    const t = esc(showOne(d, x));
    if (d.type === 'phone') return `<a class="cxv" dir="ltr" href="${esc(telHref(x))}">${t}</a>${waDigits(x) ? ` <a class="cxv wa" href="https://wa.me/${esc(waDigits(x))}" target="_blank" rel="noopener">וואטסאפ</a>` : ''}`;
    if (d.type === 'email') return `<a class="cxv" dir="ltr" href="mailto:${esc(x)}">${t}</a>`;
    if (d.type === 'link') return `<a class="cxv" dir="ltr" href="${esc(x)}" target="_blank" rel="noopener noreferrer">${t}</a>`;
    return `<span class="cxv">${t}</span>`;
  }).join('<br>');
}

// ---- form inputs ----
// name = "cx_<id>". The inputs carry the typed text; checkField() decides what is stored.
export const inputName = d => 'cx_' + d.id;
const attrs = d => {
  switch (d.type) {
    case 'phone': return 'type="tel" inputmode="tel" dir="ltr" autocomplete="off"';
    case 'email': return 'type="email" inputmode="email" dir="ltr" autocomplete="off"';
    case 'number': return `type="text" inputmode="${d.int ? 'numeric' : 'decimal'}" dir="ltr"`;
    case 'link': return 'type="url" inputmode="url" dir="ltr" placeholder="https://" autocomplete="off"';
    case 'date': return d.dayMonth ? 'type="text" inputmode="numeric" placeholder="יום.חודש, למשל 14.3"' : `type="date" ${d.dmin ? `min="${d.dmin}"` : ''} ${d.dmax ? `max="${d.dmax}"` : ''}`;
    default: return `type="text" maxlength="${d.maxLen || 80}"`;
  }
};
const dmShow = v => { const m = /^(\d{2})-(\d{2})$/.exec(v || ''); return m ? `${+m[2]}.${+m[1]}` : v || ''; };
const inVal = (d, v) => d.type === 'phone' ? formatPhone(v) : d.type === 'date' && d.dayMonth ? dmShow(v) : d.type === 'link' ? v || '' : v ?? '';

export function inputHtml(d, value, esc) {
  const n = inputName(d), vals = arr(value);
  const hint = [d.help, d.type === 'number' && d.unit ? `ב${d.unit}` : ''].filter(Boolean).join(' · ');
  let body;
  if (d.type === 'bool') {
    body = `<select name="${n}"><option value="">לא ענו</option><option value="y" ${value === true ? 'selected' : ''}>כן</option><option value="n" ${value === false ? 'selected' : ''}>לא</option></select>`;
  } else if (d.type === 'select' && d.many) {
    const extra = vals.filter(v => !d.options.includes(v));
    body = `<div class="cx-checks">${d.options.map(o => `<label class="inline"><input type="checkbox" name="${n}" value="${esc(o)}" ${vals.includes(o) ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</div>`
      + (d.other ? `<input name="${n}__other" maxlength="40" placeholder="אחר" value="${esc(extra.join(', '))}">` : '');
  } else if (d.type === 'select') {
    const cur = vals[0], isOther = cur !== undefined && !d.options.includes(cur);
    body = `<select name="${n}"><option value="">—</option>${d.options.map(o => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}${d.other ? `<option value="__other" ${isOther ? 'selected' : ''}>אחר…</option>` : ''}</select>`
      + (d.other ? `<input name="${n}__other" maxlength="40" placeholder="אחר" value="${isOther ? esc(cur) : ''}" ${isOther ? '' : 'hidden'}>` : '');
  } else if (d.type === 'longtext') {
    body = `<textarea name="${n}" rows="3" maxlength="${d.maxLen}">${esc(vals[0] ?? '')}</textarea>`;
  } else if (isList(d)) {
    const rows = vals.length ? vals : [''];
    body = `<div class="cx-rows" data-max="${d.max}">${rows.map(v => `<div class="cx-row"><input name="${n}" ${attrs(d)} value="${esc(inVal(d, v))}"><button type="button" class="link danger" data-cx="del" aria-label="הסרה">✕</button></div>`).join('')}</div>`
      + `<button type="button" class="link" data-cx="add" ${rows.length >= d.max ? 'hidden' : ''}>+ עוד ערך</button>`;
  } else {
    body = `<input name="${n}" ${attrs(d)} value="${esc(inVal(d, vals[0]))}">`;
  }
  return `<label class="cx ${isList(d) || d.type === 'longtext' || d.type === 'select' && d.many ? 'span2' : ''}" data-cxf="${d.id}"><span>${esc(d.label)}</span>${body}${hint ? `<small class="hint">${esc(hint)}</small>` : ''}<small class="cx-err" role="alert" hidden></small></label>`;
}

// Reads one field's typed values out of a form (or any container).
export function readInput(d, root) {
  const n = inputName(d), els = [...root.querySelectorAll(`[name="${n}"]`)];
  const other = root.querySelector(`[name="${n}__other"]`)?.value.trim();
  if (d.type === 'select' && d.many) { const v = els.filter(e => e.checked).map(e => e.value); if (other) v.push(...other.split(/[,،]/).map(x => x.trim()).filter(Boolean)); return v; }
  if (d.type === 'select') return [els[0]?.value === '__other' ? other || '' : els[0]?.value || ''];
  return els.map(e => e.value);
}

// Checks every field in a form. Returns { values, errors } where values is the whole map to store (only filled fields) and errors maps id -> message.
export function readForm(defs, root, o = {}) {
  const values = {}, errors = {};
  for (const d of defs) {
    const r = checkField(d, readInput(d, root), o);
    if (!r.ok) errors[d.id] = r.error; else if (r.value !== undefined) values[d.id] = r.value;
  }
  return { values, errors };
}
export function showErrors(root, errors) {
  root.querySelectorAll('[data-cxf]').forEach(l => {
    const e = l.querySelector('.cx-err'), m = errors[l.dataset.cxf];
    e.hidden = !m; e.textContent = m || '';
  });
  const first = Object.keys(errors)[0];
  if (first) root.querySelector(`[data-cxf="${first}"] input, [data-cxf="${first}"] select, [data-cxf="${first}"] textarea`)?.focus();
}
// "אחר…" reveals its text box; "+ עוד ערך" / "✕" manage the rows of a multi-value field. Call once per dialog.
export function wireInputs(root) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-cx]'); if (!b) return;
    const f = b.closest('[data-cxf]'), rows = f.querySelector('.cx-rows'); if (!rows) return;
    if (b.dataset.cx === 'add') {
      if (rows.children.length >= +rows.dataset.max) return;
      const c = rows.lastElementChild.cloneNode(true); c.querySelector('input').value = ''; rows.append(c); c.querySelector('input').focus();
    } else if (b.dataset.cx === 'del') {
      if (rows.children.length > 1) b.closest('.cx-row').remove(); else rows.querySelector('input').value = '';
    }
    f.querySelector('[data-cx=add]').hidden = rows.children.length >= +rows.dataset.max;
  });
  root.addEventListener('change', e => {
    const s = e.target; if (s.tagName !== 'SELECT') return;
    const o = s.closest('[data-cxf]')?.querySelector(`[name="${s.name}__other"]`);
    if (o) o.hidden = s.value !== '__other';
  });
}
