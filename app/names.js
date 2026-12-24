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
  return map;
}
