// Admin tab "שדות מותאמים": add, edit, order and archive the extra fields of a card, and pick the default phone region.
// Owns its own events (data-fd). app.js only calls init() and paint(body).
import * as F from './fields.js';
import { REGIONS } from './phone.js';
let C = null, ed = null;   // ed: the definition being edited (a draft), or null

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const doc = () => C.st.fdoc || F.cleanDoc(null);
const body = () => document.querySelector('dialog.admin-dlg .tabbody');
const lines = (...t) => `<p class="lines hint">${t.filter(Boolean).join('<br>')}</p>`;

export function init(ctx) {
  C = ctx;
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('submit', onSubmit);
}

const summary = d => [
  F.TYPE_LABEL[d.type],
  d.type === 'select' ? `${d.options.length} אפשרויות${d.many ? ', כמה בחירות' : ''}` : '',
  F.isList(d) && d.type !== 'select' ? `עד ${d.max} ערכים` : '',
  d.type === 'number' && (d.min != null || d.max2 != null) ? `${d.min ?? ''}–${d.max2 ?? ''}` : '',
  d.parentEdit ? 'הורים ממלאים' : 'רק מנהלות ממלאות',
].filter(Boolean).join(' · ');

export function paint() {
  const b = body(); if (!b || C.st.adminTab !== 'fields') return;
  const dc = doc(), act = dc.defs.filter(d => !d.archived), arch = dc.defs.filter(d => d.archived);
  if (ed) { b.innerHTML = editorHtml(); return; }
  b.innerHTML = `<div class="fdwrap">
    ${lines('שדות נוספים בכרטיס של כל ילד/ה, מעבר לשדות הרגילים.', 'ההורים ממלאים אותם בעריכת הכרטיס, והמנהלת רואה ועורכת אותם גם בטבלה.')}
    <label class="fdregion">מדינה לטלפונים (ברירת מחדל)<select data-fd="region">${REGIONS.map(([c, n, dial]) => `<option value="${c}" ${dc.region === c ? 'selected' : ''}>${esc(n)} (+${dial})</option>`).join('')}</select>
      <small class="hint">מספר בלי קידומת נקרא לפי המדינה הזו. מספר שמתחיל ב-+ נשמר כמו שהוא.</small></label>
    <ul class="fdlist">${act.map((d, i) => `<li><div class="who"><b>${esc(d.label)}</b><small>${esc(summary(d))}</small>${d.help ? `<small>${esc(d.help)}</small>` : ''}</div>
      <div class="fdacts"><button type="button" class="link" data-fd="up" data-id="${d.id}" ${i ? '' : 'disabled'} aria-label="הזזה למעלה">▲</button><button type="button" class="link" data-fd="down" data-id="${d.id}" ${i < act.length - 1 ? '' : 'disabled'} aria-label="הזזה למטה">▼</button>
      <button type="button" class="link" data-fd="edit" data-id="${d.id}">עריכה</button><button type="button" class="link danger" data-fd="archive" data-id="${d.id}">הסרה</button></div></li>`).join('')
      || '<li class="empty"><b>עדיין אין שדות נוספים</b><span>למשל: אלרגיות, מידת חולצה, טלפון נוסף.</span></li>'}</ul>
    <div><button type="button" class="btn" data-fd="new" ${act.length >= F.MAX_DEFS ? 'disabled' : ''}>+ שדה חדש</button></div>
    ${arch.length ? `<details class="fdarch"><summary>שדות שהוסרו (${arch.length})</summary>
      ${lines('הערכים שמולאו נשארים שמורים בכרטיסים ולא מוצגים. שחזור מחזיר אותם.')}
      <ul class="fdlist">${arch.map(d => `<li><div class="who"><b>${esc(d.label)}</b><small>${esc(F.TYPE_LABEL[d.type])}</small></div><button type="button" class="link" data-fd="restore" data-id="${d.id}">שחזור</button></li>`).join('')}</ul></details>` : ''}
  </div>`;
}

// ---- the editor form ----
const num = (n, v, ph = '') => `<input name="${n}" type="text" inputmode="decimal" dir="ltr" value="${esc(v ?? '')}" placeholder="${esc(ph)}">`;
function editorHtml() {
  const d = ed, t = d.type;
  const typeOpts = F.TYPES.map(([k, l]) => `<option value="${k}" ${t === k ? 'selected' : ''}>${l}</option>`).join('');
  let more = '';
  if (t === 'text' || t === 'longtext') more = `<div class="grid2"><label>אורך מקסימלי<input name="maxLen" type="number" min="1" max="${t === 'text' ? 80 : 500}" value="${d.maxLen ?? (t === 'text' ? 80 : 500)}"></label><label>אורך מינימלי (לא חובה)<input name="minLen" type="number" min="0" value="${d.minLen ?? 0}"></label></div>`;
  if (t === 'number') more = `<div class="grid2"><label>מינימום${num('min', d.min)}</label><label>מקסימום${num('max2', d.max2)}</label><label>יחידה (למשל ס״מ)<input name="unit" maxlength="12" value="${esc(d.unit || '')}"></label><label class="chk"><input type="checkbox" name="int" ${d.int ? 'checked' : ''}> מספר שלם בלבד</label></div>`;
  if (t === 'date') more = `<label class="chk"><input type="checkbox" name="dayMonth" ${d.dayMonth ? 'checked' : ''} data-fd="rerender"> יום וחודש בלבד (בלי שנה)</label>
    ${d.dayMonth ? '' : `<div class="grid2"><label>מתאריך (לא חובה)<input type="date" name="dmin" value="${esc(d.dmin || '')}"></label><label>עד תאריך (לא חובה)<input type="date" name="dmax" value="${esc(d.dmax || '')}"></label></div>`}`;
  if (t === 'select') more = `<label>האפשרויות, אחת בכל שורה (עד ${F.MAX_OPTIONS})<textarea name="options" rows="5">${esc(Array.isArray(d.options) ? d.options.join('\n') : d.options || '')}</textarea></label>
    <label class="chk"><input type="checkbox" name="many" ${d.many ? 'checked' : ''}> אפשר לבחור כמה</label><label class="chk"><input type="checkbox" name="other" ${d.other ? 'checked' : ''}> להוסיף ״אחר״ שאפשר להקליד בו</label>`;
  const multi = t !== 'bool' && t !== 'select' ? `<label>כמה ערכים אפשר לשים בשדה
    <select name="max">${Array.from({ length: F.MAX_MULTI }, (_, i) => `<option value="${i + 1}" ${(d.max || 1) === i + 1 ? 'selected' : ''}>${i ? `עד ${i + 1}` : 'ערך אחד'}</option>`).join('')}</select></label>` : '';
  return `<form data-fd-form class="fdform">
    <h3>${d.id && doc().defs.some(x => x.id === d.id) ? 'עריכת שדה' : 'שדה חדש'}</h3>
    <label>שם השדה<input name="label" required maxlength="40" value="${esc(d.label || '')}" placeholder="למשל: אלרגיות"></label>
    <label>סוג<select name="type" data-fd="type">${typeOpts}</select></label>
    ${more}${multi}
    <label>טקסט עזרה מתחת לשדה (לא חובה)<input name="help" maxlength="120" value="${esc(d.help || '')}"></label>
    <label class="chk"><input type="checkbox" name="parentEdit" ${d.parentEdit !== false ? 'checked' : ''}> הורים יכולים למלא ולעדכן<small class="hint">כבוי: ההורים רואים את הערך, ורק מנהלות משנות אותו.</small></label>
    <p class="fdtypehelp hint">${esc(typeHelp(t))}</p>
    <div class="dlg-actions"><button class="btn">שמירה</button><button type="button" class="btn ghost" data-fd="cancel">ביטול</button></div>
  </form>`;
}
const typeHelp = t => ({
  text: 'עד 80 תווים. אפשר להגביל אורך.', longtext: 'עד 500 תווים, כמה שורות.',
  number: 'מקלדת ספרות. אפשר להגביל טווח ולדרוש מספר שלם.', phone: 'מקלדת טלפון. נשמר בפורמט בינלאומי, מוצג בצורה מקומית, עם חיוג ווטסאפ.',
  email: 'כתובת מייל תקינה, נשמרת באותיות קטנות.', date: 'בורר תאריך, או יום וחודש בלבד כמו יום הולדת.',
  select: 'בוחרים מרשימה שאת מגדירה.', bool: 'כן, לא, או לא ענו.', link: 'רק http או https. בכרטיס מוצג שם האתר בלבד.',
}[t] || '');

function readDraft(form) {
  const f = form.elements, g = n => f[n]?.value ?? '';
  const d = { id: ed.id, archived: false, type: g('type'), label: g('label'), help: g('help'), parentEdit: !!f.parentEdit?.checked };
  if (f.max) d.max = +f.max.value;
  for (const n of ['maxLen', 'minLen', 'min', 'max2', 'unit', 'dmin', 'dmax', 'options']) if (f[n]) d[n] = g(n);
  for (const n of ['int', 'dayMonth', 'many', 'other']) if (f[n]) d[n] = f[n].checked;
  return d;
}

async function save(defs, region = doc().region) {
  const nd = F.cleanDoc({ defs, region });
  await C.api.saveFieldDefs(C.st.dirId, nd, C.st.user);
  C.st.fdoc = nd; C.rerender(); paint();
}

function onClick(e) {
  const b = e.target.closest('[data-fd]'); if (!b || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
  const a = b.dataset.fd, id = b.dataset.id, defs = doc().defs.map(d => ({ ...d }));
  C.guard(async () => {
    if (a === 'new') { ed = { id: F.newFieldId(), type: 'text', label: '', parentEdit: true, max: 1 }; paint(); }
    else if (a === 'edit') { ed = { ...defs.find(d => d.id === id) }; paint(); }
    else if (a === 'cancel') { ed = null; paint(); }
    else if (a === 'up' || a === 'down') {
      const act = defs.filter(d => !d.archived), i = act.findIndex(d => d.id === id), j = a === 'up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= act.length) return;
      [act[i], act[j]] = [act[j], act[i]];
      await save([...act, ...defs.filter(d => d.archived)]);
    } else if (a === 'archive') {
      const d = defs.find(x => x.id === id);
      const used = C.st.kids.filter(k => !k.deleted && k.x && k.x[id] !== undefined).length;
      const ok = await C.ask({ title: `הסרת השדה ״${d.label}״`, danger: true, confirm: 'הסרת השדה',
        sections: [{ h: 'מה יקרה', items: [
          { t: 'השדה נעלם מהכרטיס, מהטבלה ומטופס העריכה.' },
          { t: used ? `${used} ילדים כבר מילאו אותו. הערכים נשארים שמורים ולא מוצגים.` : 'אף אחד עוד לא מילא אותו.', tone: 'ok' },
          { t: 'אפשר לשחזר את השדה מתחת ל״שדות שהוסרו״, והערכים חוזרים.', tone: 'ok' }] }] });
      if (ok) await save(defs.map(x => x.id === id ? { ...x, archived: true } : x));
    } else if (a === 'restore') await save(defs.map(x => x.id === id ? { ...x, archived: false } : x));
  })();
}

function onChange(e) {
  const t = e.target; if (!t.dataset?.fd) return;
  if (t.dataset.fd === 'type' || t.dataset.fd === 'rerender') { ed = { ...readDraft(t.form), label: t.form.elements.label.value }; paint(); }
  else if (t.dataset.fd === 'region') C.guard(() => save(doc().defs, t.value).then(() => C.toast('נשמר ✓')))();
}

function onSubmit(e) {
  const f = e.target; if (!f.matches?.('[data-fd-form]')) return;
  e.preventDefault(); e.stopPropagation();
  C.guard(async () => {
    const d = F.cleanDef(readDraft(f));
    if (!d) { C.toast(f.elements.type.value === 'select' ? 'צריך שם ולפחות אפשרות אחת' : 'צריך שם לשדה'); return; }
    const defs = doc().defs.map(x => ({ ...x })), i = defs.findIndex(x => x.id === d.id);
    if (i >= 0) defs[i] = d; else { if (defs.filter(x => !x.archived).length >= F.MAX_DEFS) { C.toast(`אפשר עד ${F.MAX_DEFS} שדות`); return; } defs.push(d); }
    ed = null; await save(defs); C.toast('השדה נשמר ✓');
  })();
}
