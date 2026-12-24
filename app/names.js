// Name lookup keys for the "which child is yours?" step.
//
// The class list is NOT readable before a parent is linked to a child. Instead every child has an
// entry in dirs/{d}/lookup/{key}, where key = SHA-256(dirId + normalised full name). A parent who types
// the name gets an exact hit and learns nothing else; a stranger cannot list the class.
// The key is derived on the device, so the typed name never travels anywhere as plain text.

// Strips niqqud, quotes, hyphens, spaces and punctuation, so "בן-דוד", "בן דוד" and "בןדוד" are the same name.
export const normName = s => String(s || '')
  .normalize('NFC')
  .replace(/[\u0591-\u05C7]/g, '')
  .replace(/[\s'"`´׳״\-–—_.,()]/g, '')
  .toLowerCase();

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export async function nameKey(dirId, first, last) {
  const text = `${dirId}|${normName(first)}${normName(last)}`;
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return hex(h).slice(0, 32);
}

// A child's own entry: first + last as stored on the card.
export const kidKey = (dirId, k) => nameKey(dirId, k.first, k.last);

// What a parent typed: try the order as typed, and the order swapped (people mix them up).
export async function typedKeys(dirId, first, last) {
  const keys = [await nameKey(dirId, first, last)];
  if (last) keys.push(await nameKey(dirId, last, first));
  return [...new Set(keys)];
}

// Groups the live cards into lookup entries: key -> [{ id, label }]. Two children with the same name share one entry.
export async function buildLookup(dirId, kids) {
  const map = new Map();
  for (const k of kids) {
    if (!k.first && !k.last) continue;
    const key = await kidKey(dirId, k);
    if (!map.has(key)) map.set(key, []);
    // Parent names are shown on the confirm screen (nothing else from the card is): they help a real parent tell
    // two same-named children apart, and mean little to someone only guessing names.
    const parents = (k.parents || []).map(p => (p.name || '').trim()).filter(Boolean).slice(0, 3);
    map.get(key).push({ id: k.id, label: `${k.first || ''} ${k.last || ''}`.trim(), parents });
  }
  for (const list of map.values()) list.sort((a, b) => a.id.localeCompare(b.id));
  // Type-ahead index: names only (no parents, no contact details) and the card id. Stored under a key no name can hash to
  // ("_names"), readable one document at a time by any signed-in, unblocked person, exactly like the other entries.
  map.set(NAMES_KEY, kids.filter(k => k.first || k.last).map(k => ({ id: k.id, first: k.first || '', last: k.last || '' })).sort((a, b) => a.id.localeCompare(b.id)));
  return map;
}

export const NAMES_KEY = '_names';

// For searching only (not for the hash keys): final letters folded to their regular forms, so "אבגיל" typed mid-word still matches.
const fold = s => normName(s).replace(/ך/g, 'כ').replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ף/g, 'פ').replace(/ץ/g, 'צ');

// Children whose name contains what was typed, in either order ("גור אבגיל" and "אבגיל גור" both work). Needs two letters.
export function searchNames(list, text, max = 8) {
  const q = fold(text);
  if (q.length < 2) return [];
  const hits = [];
  for (const k of list || []) {
    const a = fold(k.first) + fold(k.last), b = fold(k.last) + fold(k.first);
    const ia = a.indexOf(q), ib = b.indexOf(q);
    if (ia < 0 && ib < 0) continue;
    hits.push({ k, rank: Math.min(ia < 0 ? 99 : ia, ib < 0 ? 99 : ib) });
  }
  return hits.sort((x, y) => x.rank - y.rank || (x.k.first + x.k.last).localeCompare(y.k.first + y.k.last, 'he')).slice(0, max).map(h => h.k);
}
