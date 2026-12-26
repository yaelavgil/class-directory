// Change history of a card. Pure helpers (no DOM, no Firebase): what changed, how to undo it, how to describe it in Hebrew.
// An entry (dirs/{d}/history/{id}) = { kid, kidName, action, before:{key:value}, after:{key:value}, by, ms, meta? }.
// Keys are the card's top-level fields, and "x:<fieldId>" for one custom field inside the card's map `x`.
// Photos are never copied here (too large for a document): a photo change is recorded as the note "photo".

// Fields a history entry never carries: pictures, and bookkeeping the app writes itself.
const SKIP = new Set(['photo', 'babyPhoto', 'grade1Photo', 'updatedAt', 'updatedBy', 'createdAt', 'createdBy', 'verifiedAt', 'verifiedBy', 'deletedAt', 'deletedBy', 'id']);
const PHOTO_KEYS = ['photo', 'babyPhoto', 'grade1Photo'];
const norm = v => v === undefined ? null : v;
const same = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));

// What a patch would change on a card. -> { before, after, keys, photo } ; keys empty = nothing to record.
export function diffPatch(kid, patch) {
  const before = {}, after = {}, keys = [];
  for (const [k, v] of Object.entries(patch || {})) {
    if (SKIP.has(k)) continue;
    if (k === 'x') {   // the custom-fields map: one entry key per field that changed
      const oldX = kid?.x || {}, newX = v || {};
      for (const id of new Set([...Object.keys(oldX), ...Object.keys(newX)])) {
        if (!same(oldX[id], newX[id])) { const kk = 'x:' + id; before[kk] = norm(oldX[id]); after[kk] = norm(newX[id]); keys.push(kk); }
      }
    } else if (!same(kid?.[k], v)) { before[k] = norm(kid?.[k]); after[k] = norm(v); keys.push(k); }
  }
  return { before, after, keys, photo: PHOTO_KEYS.some(k => k in (patch || {}) && !same(kid?.[k], patch[k])) };
}

// Turns recorded values back into a card patch (the map x is merged, not replaced, so other fields keep their answers).
export function patchFrom(kid, values) {
  const patch = {}; let x = null;
  for (const [k, v] of Object.entries(values || {})) {
    if (k.startsWith('x:')) { x ||= { ...(kid?.x || {}) }; if (v === null || v === undefined) delete x[k.slice(2)]; else x[k.slice(2)] = v; }
    else patch[k] = v === undefined ? null : v;
  }
  if (x) patch.x = x;
  return patch;
}

// True when the card still holds what the entry wrote, so undoing it overwrites nothing newer.
export function stillAsWritten(kid, entry) {
  return Object.entries(entry.after || {}).every(([k, v]) => same(k.startsWith('x:') ? kid?.x?.[k.slice(2)] : kid?.[k], v));
}

// ---- Hebrew descriptions ----
const LABELS = {
  first: 'שם פרטי', last: 'שם משפחה', bookName: 'השם לספר', birth: 'תאריך לידה', address: 'כתובת', kidPhone: 'הנייד של הילד/ה',
  gender: 'מגדר', parents: 'הורים', parentEmails: 'הורים מקושרים', deleted: 'הסרה מהכיתה', deletedParents: 'הורים שהיו מקושרים', verified: 'אישור הורים',
  noSelfClaim: 'חסימת התחברות עצמית', poem: 'שיר', openQ: 'שאלה פתוחה', future: 'עתיד', school: 'בית ספר', portrait: 'דיוקן', yearly: 'שנתי',
};
const ACTIONS = { edit: 'עריכה', create: 'ילד/ה נוסף/ה', delete: 'הסרה מהכיתה', restore: 'שחזור לכיתה', undo: 'ביטול שינוי', revert: 'שחזור גרסה', purge: 'מחיקה לצמיתות' };
export const actionLabel = a => ACTIONS[a] || a;
export const keyLabel = (k, defs = []) => k.startsWith('x:') ? (defs.find(d => d.id === k.slice(2))?.label || 'שדה שנמחק') : LABELS[k] || k;

const GENDER = { f: 'בת', m: 'בן', x: 'they' };
export function valueText(k, v, showX) {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return 'ריק';
  if (k.startsWith('x:')) return showX ? showX(k.slice(2), v) : String(v);
  if (k === 'gender') return GENDER[v] || String(v);
  if (k === 'deleted') return v ? 'בסל המחזור' : 'בכיתה';
  if (k === 'verified' || k === 'noSelfClaim') return v ? 'כן' : 'לא';
  if (k === 'parents') return v.map(p => [p.role, p.name, p.phone].filter(Boolean).join(' ')).filter(Boolean).join(' · ') || 'ריק';
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
}
