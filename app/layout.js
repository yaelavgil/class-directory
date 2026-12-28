// Card layout ("עורך"). One layout per directory, applied to every card (a repeater): dir.layout on the directory document.
//   { v:2, icons:{ u1:'data:image/png;base64,…' }, deleted:[fieldId…], card:{ root }, detail:{ root } }
// "card" is the card in the grid, "detail" is the open card (contact sheet). Each view is a tree of flex boxes (see "the layout tree" below),
// modelled on the Wix mobile widget builder: boxes are rows or columns, every element is Fill / Hug / Fixed / Percent, with align-self,
// align-items, justify-content and gap. A field that has no node in a view is not shown there; layout.deleted = fields removed for good.
// Nothing personal is stored here: the directory document is readable by anyone who has the link.
// Everything read from the document goes through cleanLayout() — whitelists and ranges — before it is rendered. Version 1 (a flat list of blocks) is converted.

// ---------------- fields ----------------
// set = the key in dir.settings.fields that can switch the field off (null: always available).
export const FIELDS = {
  photo: { label: 'תמונה', set: 'photo', kind: 'photo' },
  name: { label: 'שם', set: null },
  bookName: { label: 'השם המלא לכתיבה מדויקת', set: 'bookName' },
  birth: { label: 'יום הולדת', set: 'birth' },
  address: { label: 'כתובת', set: 'address' },
  kidPhone: { label: 'הנייד של הילד/ה', set: 'kidPhone' },
  parent1: { label: 'הורה ראשון', set: null, parent: 0 },
  parent2: { label: 'הורה שני', set: null, parent: 1 },
  parent3: { label: 'הורה שלישי', set: null, parent: 2 },
  gender: { label: 'מגדר', set: 'gender' },
  memories: { label: 'תמונות משנים קודמות', set: 'memories', kind: 'photo' },
};
export const FIELD_ORDER = Object.keys(FIELDS);
export const PHONE_FIELDS = ['kidPhone', 'parent1', 'parent2', 'parent3'];

// ---------------- custom fields (added by an admin in the settings: app/fields.js) ----------------
// A custom field is a leaf with f:'x:<fieldId>'. The layout only ever stores that id (nothing personal): the definition and the answers come
// from the app at render time (H.cx and the kid's x map). registerCustom() is called by the app with the active definitions, and puts them
// into FIELDS / FIELD_ORDER so the editor lists them like any other field. A node whose definition is gone (archived, or the feature is off) draws nothing.
export const isCustomId = f => typeof f === 'string' && /^x:c[a-z0-9]{2,8}$/.test(f);
const ensureCustom = f => { if (isCustomId(f) && !FIELDS[f]) FIELDS[f] = { label: 'שדה שהוסר', set: null, custom: true, def: null }; };
export function registerCustom(defs) {
  const live = new Map((defs || []).map(d => ['x:' + d.id, d]));
  for (const [f, e] of Object.entries(FIELDS)) if (e.custom && !live.has(f)) { e.def = null; e.label = 'שדה שהוסר'; }
  for (const [f, d] of live) FIELDS[f] = { label: d.label, set: null, custom: true, def: d };
  FIELD_ORDER.length = 0;
  FIELD_ORDER.push(...Object.keys(FIELDS).filter(f => !FIELDS[f].custom || FIELDS[f].def));
}
export const isPhoneField = f => PHONE_FIELDS.includes(f) || FIELDS[f]?.def?.type === 'phone';
export const ICON_EL = 'icon';   // free icon element: f:'icon', id:'i<number>'
export const ICON_EL_MAX = 12;
export const isIconEl = b => b.f === ICON_EL;
export const bid = b => b.id || b.f;

// ---------------- fonts ----------------
// Lazy: a font's stylesheet is added to the page only when a layout (or the editor's font list) uses it.
const q = (n, ...w) => w.length ? `${n.replace(/ /g, '+')}:wght@${w.join(';')}` : n.replace(/ /g, '+');
export const FONTS = [
  { id: 'ui', label: 'Assistant', css: 'var(--ui)', he: true, g: null },
  { id: 'hand', label: 'Amatic SC', css: 'var(--hand)', he: true, g: q('Amatic SC', 400, 700) },
  { id: 'rubik', label: 'Rubik', css: "'Rubik',var(--ui)", he: true, g: q('Rubik', 400, 700) },
  { id: 'heebo', label: 'Heebo', css: "'Heebo',var(--ui)", he: true, g: q('Heebo', 400, 700) },
  { id: 'varela', label: 'Varela Round', css: "'Varela Round',var(--ui)", he: true, g: q('Varela Round') },
  { id: 'secular', label: 'Secular One', css: "'Secular One',var(--ui)", he: true, g: q('Secular One') },
  { id: 'suez', label: 'Suez One', css: "'Suez One',var(--ui)", he: true, g: q('Suez One') },
  { id: 'frank', label: 'Frank Ruhl Libre', css: "'Frank Ruhl Libre',serif", he: true, g: q('Frank Ruhl Libre', 400, 700) },
  { id: 'karantina', label: 'Karantina', css: "'Karantina',var(--hand)", he: true, g: q('Karantina', 400, 700) },
  { id: 'poppins', label: 'Poppins', css: "'Poppins',var(--ui)", he: false, g: q('Poppins', 400, 700) },
  { id: 'playfair', label: 'Playfair Display', css: "'Playfair Display',serif", he: false, g: q('Playfair Display', 400, 700) },
  { id: 'caveat', label: 'Caveat', css: "'Caveat',cursive", he: false, g: q('Caveat', 400, 700) },
];
const FONT = Object.fromEntries(FONTS.map(f => [f.id, f]));
const fontLoaded = new Set();
export function ensureFonts(ids) {
  for (const id of ids) {
    const f = FONT[id];
    if (!f?.g || fontLoaded.has(id)) continue;
    fontLoaded.add(id);
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = `https://fonts.googleapis.com/css2?family=${f.g}&display=swap`;
    document.head.append(l);
  }
}
export const fontsOf = L => [...new Set(allLeaves(L).map(b => b.font).filter(Boolean))];

// ---------------- icons (24px grid, drawn with the text colour) ----------------
export const ICONS = {
  balloon: ['בלון', '<ellipse cx="12" cy="9.5" rx="6" ry="7.5"/><path d="M12 17l-1.3 2h2.6z"/><path d="M12 19.2c-1.6 1.6 1.6 2.4 0 4"/>'],
  cake: ['עוגה', '<path d="M4 20h16v-6H4z"/><path d="M4 16.5c2.7 2 5.3-2 8 0s5.3 2 8 0"/><path d="M12 14V9.5M12 9.5c-1-1 0-2.3 0-3 1 .7 1 2 0 3z"/>'],
  gift: ['מתנה', '<rect x="3.5" y="9" width="17" height="11" rx="1.5"/><path d="M3.5 13h17M12 9v11M12 9C9.5 9 7.5 8 7.5 6.2S9.5 3.6 12 9zM12 9c2.5 0 4.5-1 4.5-2.8S14.5 3.6 12 9z"/>'],
  star: ['כוכב', '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>'],
  heart: ['לב', '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.6 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>'],
  house: ['בית', '<path d="M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5M10 20v-5h4v5"/>'],
  pin: ['מיקום', '<path d="M12 21s6-5.6 6-10.5a6 6 0 0 0-12 0C6 15.4 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.2"/>'],
  phone: ['טלפון', '<path d="M6.6 3.5h2.6l1.4 4-1.9 1.3a11 11 0 0 0 6.5 6.5l1.3-1.9 4 1.4v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/>'],
  mobile: ['נייד', '<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M10.5 18.5h3"/>'],
  users: ['הורים', '<circle cx="9" cy="8" r="3"/><path d="M3.5 19c0-3.2 2.5-5 5.5-5s5.5 1.8 5.5 5"/><circle cx="17" cy="9" r="2.3"/><path d="M16.5 14.2c2.6-.2 4.5 1.4 4.5 4.3"/>'],
  smile: ['חיוך', '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14c1.8 2.2 5.2 2.2 7 0M9 9.5v.5M15 9.5v.5"/>'],
  book: ['ספר', '<path d="M4 5.5C7 4.5 10 5 12 7c2-2 5-2.5 8-1.5V19c-3-1-6-.5-8 1.5C10 18.5 7 18 4 19z"/><path d="M12 7v13.5"/>'],
  pencil: ['עיפרון', '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>'],
  camera: ['מצלמה', '<path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'],
  mail: ['מייל', '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>'],
  calendar: ['יומן', '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>'],
  sun: ['שמש', '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>'],
  flower: ['פרח', '<circle cx="12" cy="12" r="2.4"/><path d="M12 9.6c-2-2.6-1-5.6 0-6.1 1 .5 2 3.5 0 6.1zM12 14.4c2 2.6 1 5.6 0 6.1-1-.5-2-3.5 0-6.1zM9.6 12c-2.6 2-5.6 1-6.1 0 .5-1 3.5-2 6.1 0zM14.4 12c2.6-2 5.6-1 6.1 0-.5 1-3.5 2-6.1 0z"/>'],
  paw: ['כפה', '<circle cx="7" cy="10" r="1.8"/><circle cx="11" cy="6.5" r="1.8"/><circle cx="15.5" cy="7" r="1.8"/><circle cx="18" cy="11.5" r="1.8"/><path d="M12 12.5c-3 0-5 2.6-5 5 0 1.8 1.6 2.5 3 2s3-.5 4 0 3 .3 3-2c0-2.4-2-5-5-5z"/>'],
};
export const ICON_KEYS = Object.keys(ICONS);
export const ICON_POS = [['start', 'לפני'], ['top', 'מעל'], ['both', 'משני הצדדים'], ['end', 'אחרי']];

// ---------------- photo masks (100x100 viewBox; white = visible) ----------------
const petals = Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return `<circle cx="${(50 + 30 * Math.cos(a)).toFixed(1)}" cy="${(50 + 30 * Math.sin(a)).toFixed(1)}" r="21"/>`; }).join('') + '<circle cx="50" cy="50" r="30"/>';
export const MASKS = {
  soft: ['ריבוע רך', '<rect width="100" height="100" rx="8"/>'],
  none: ['ריבוע', '<rect width="100" height="100"/>'],
  rounded: ['מרובע מעוגל', '<rect width="100" height="100" rx="28"/>'],
  circle: ['עיגול', '<circle cx="50" cy="50" r="50"/>'],
  arch: ['קשת', '<path d="M0 100V50a50 50 0 0 1 100 0v50z"/>'],
  blob: ['בלוב', '<path d="M50 3C72 1 95 15 97 42S89 89 60 96 7 85 3 57 28 5 50 3z"/>'],
  heart: ['לב', '<path d="M50 94C14 68 2 44 8 27 14 10 38 6 50 26 62 6 86 10 92 27c6 17-6 41-42 67z"/>'],
  star: ['כוכב', '<polygon points="50,3 62,36 97,38 69,60 79,95 50,75 21,95 31,60 3,38 38,36"/>'],
  hexagon: ['משושה', '<polygon points="50,3 93,27 93,73 50,97 7,73 7,27"/>'],
  diamond: ['מעוין', '<polygon points="50,3 97,50 50,97 3,50"/>'],
  flower: ['פרח', petals],
};
export const MASK_KEYS = Object.keys(MASKS);
const maskUrl = k => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="#000">${MASKS[k][1]}</svg>`;
  return 'url(data:image/svg+xml,' + encodeURIComponent(svg).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29') + ')';
};
export const maskPreview = k => `<svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">${MASKS[k][1]}</svg>`;

// ---------------- the layout tree ----------------
// A view is a tree of boxes (flex containers, like the Wix mobile widget builder): { f:'box', id, dir:'row'|'col', wrap, gap, pad, ai, jc, radius, bg, w, h, self, kids }.
// Leaves are fields, free icons ({ f:'icon', id:'i1' }) or spacers ({ f:'space', id:'s1' }, they soak up the free room).
// Every node has a width and a height: { m:'fill'|'hug'|'px'|'pct', v }. Fill = take the free room, Hug = fit the content, Fixed = px, Percent = of the parent.
export const SIZE_MODES = [['fill', 'מילוי'], ['hug', 'לפי התוכן'], ['px', 'קבוע'], ['pct', '%']];
export const FLEX_JUSTIFY = [['start', 'להתחלה'], ['center', 'למרכז'], ['end', 'לסוף'], ['between', 'פיזור'], ['around', 'רווחים']];
export const FLEX_ITEMS = [['start', 'להתחלה'], ['center', 'למרכז'], ['end', 'לסוף'], ['stretch', 'מתיחה']];
export const SPACE_EL = 'space', BOX_EL = 'box';
export const isBox = n => n.f === BOX_EL;
export const isSpace = n => n.f === SPACE_EL;
const FILL = { m: 'fill' }, HUG = { m: 'hug' };
const sizes = (o = {}) => ({ w: FILL, h: HUG, ...o });

export function walk(n, fn, parent = null, depth = 0) { fn(n, parent, depth); for (const c of n.kids || []) walk(c, fn, n, depth + 1); }
export const nodesOf = root => { const a = []; walk(root, n => a.push(n)); return a; };
export const leavesOf = root => nodesOf(root).filter(n => !isBox(n));
export const findNode = (root, id) => nodesOf(root).find(n => bid(n) === id) || null;
export const parentOf = (root, id) => { let p = null; walk(root, (n, par) => { if (bid(n) === id) p = par; }); return p; };
export const hasNode = (n, id) => nodesOf(n).some(x => bid(x) === id);
export function removeNode(root, id) {
  const p = parentOf(root, id); if (!p) return null;
  const i = p.kids.findIndex(c => bid(c) === id); return i < 0 ? null : p.kids.splice(i, 1)[0];
}
export function insertNode(root, parentId, index, node) {
  const p = findNode(root, parentId); if (!p || !isBox(p)) return false;
  p.kids.splice(index < 0 || index > p.kids.length ? p.kids.length : index, 0, node); return true;
}
export const allLeaves = L => [...leavesOf(L.card.root), ...leavesOf(L.detail.root)];

// ---------------- defaults ----------------
const blk = (f, o = {}) => ({ f, ...sizes(), align: 'center', font: 'ui', fs: 16, sz: 100, bold: false, italic: false, ...o });
export const newBox = (id, dir = 'row', kids = [], o = {}) => ({ f: BOX_EL, id, dir, wrap: false, gap: 8, pad: 0, ai: 'stretch', jc: 'start', radius: 0, ...sizes(), kids, ...o });
export const newSpacer = id => ({ f: SPACE_EL, id, w: FILL, h: FILL });
export const newIconBlock = (view, id, k = 'star') => ({ f: ICON_EL, id, w: HUG, h: HUG, align: 'center', font: 'ui', fs: 16, sz: 100, bold: false, italic: false, icon: { k, pos: 'start', size: 28 } });
// The default draft the editor starts from. It approximates the original card; "חזרה לעיצוב המקורי" restores the exact original (no dir.layout).
export const defaultRoot = view => view === 'card'
  ? newBox('root', 'col', [
    blk('photo', { mask: 'soft', sz: 100 }),
    blk('name', { font: 'hand', fs: 32, bold: true }),
    blk('birth', { font: 'hand', fs: 26, bold: true, icon: { k: 'balloon', pos: 'both', size: 22 } }),
    blk('address', { font: 'hand', fs: 21, bold: true, icon: { k: 'house', pos: 'top', size: 18, color: '#b48ad6' } }),
    blk('kidPhone', { font: 'hand', fs: 20, bold: true, icon: { k: 'mobile', pos: 'top', size: 18, color: '#5fc0c0' } }),
    newSpacer('s1'),
    newBox('b1', 'row', [blk('parent1', { font: 'hand', fs: 20, bold: true }), blk('parent2', { font: 'hand', fs: 20, bold: true })], { ai: 'start' }),
  ])
  : newBox('root', 'col', [
    blk('photo', { mask: 'circle', sz: 36 }),
    blk('name', { font: 'hand', fs: 44, bold: true }),
    blk('birth', { fs: 15, color: '#5d6273', icon: { k: 'balloon', pos: 'start', size: 16 } }),
    blk('kidPhone', { align: 'start', label: 'הנייד' }),
    blk('parent1', { align: 'start', label: 'הורים' }),
    blk('parent2', { align: 'start' }),
    blk('address', { align: 'start', label: 'כתובת', icon: { k: 'house', pos: 'start', size: 20, color: '#b48ad6' } }),
    blk('memories', { align: 'start', label: 'תמונות משנים קודמות' }),
  ]);
export const defaultLayout = () => ({ v: 2, icons: {}, deleted: [], card: { root: defaultRoot('card') }, detail: { root: defaultRoot('detail') } });
// What a field looks like when it is switched on in a view where it had no block yet.
export const newBlock = (f, view) => {
  const own = leavesOf(defaultRoot(view)).find(b => b.f === f);
  if (own) return own;
  if (isCustomId(f)) {   // a custom field starts with its own name as the small title, so a bare "33" is never shown alone
    const lab = FIELDS[f]?.def?.label;
    return blk(f, { ...(view === 'card' ? { font: 'hand', fs: 20, bold: true } : { align: 'start' }), ...(lab ? { label: lab.slice(0, 30) } : {}) });
  }
  return blk(f, view === 'card' ? { font: 'hand', fs: 20, bold: true } : { align: 'start' });
};

// ---------------- sanitize (everything that comes from the document passes through here) ----------------
const ALIGN = ['start', 'center', 'end'];
const HEX = /^#[0-9a-f]{6}$/i;
const ICON_URL = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/;
export const ICON_MAX_CHARS = 11000;   // ~8KB of image
export const ICON_MAX_COUNT = 8;
const MAX_NODES = 80, MAX_DEPTH = 5;
const clampN = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v))) : d);
const textOf = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069<>]/g, '').trim().slice(0, n) : '';
const inList = (v, list, d) => list.some(([k]) => k === v) ? v : d;
const cleanSize = (r, d) => {
  if (!r || typeof r !== 'object') return d;
  if (r.m === 'fill' || r.m === 'hug') return { m: r.m };
  if (r.m === 'px') return { m: 'px', v: clampN(r.v, 8, 900, 100) };
  if (r.m === 'pct') return { m: 'pct', v: clampN(r.v, 5, 100, 50) };
  return d;
};

function cleanNode(r, ctx, depth) {
  if (!r || typeof r !== 'object' || depth > MAX_DEPTH || ctx.count >= MAX_NODES) return null;
  const self = ['start', 'center', 'end', 'stretch'].includes(r.self) ? { self: r.self } : {};
  if (r.f === BOX_EL) {
    const id = depth === 0 ? 'root' : (typeof r.id === 'string' && /^b[0-9]{1,3}$/.test(r.id) ? r.id : null);
    if (!id || ctx.seen.has(id)) return null;
    ctx.seen.add(id); ctx.count++;
    const kids = (Array.isArray(r.kids) ? r.kids : []).slice(0, 40).map(c => cleanNode(c, ctx, depth + 1)).filter(Boolean);
    const b = {
      f: BOX_EL, id, dir: r.dir === 'row' ? 'row' : 'col', wrap: r.wrap === true,
      gap: clampN(r.gap, 0, 40, 8), pad: clampN(r.pad, 0, 32, 0), radius: clampN(r.radius, 0, 40, 0),
      ai: inList(r.ai, FLEX_ITEMS, 'stretch'), jc: inList(r.jc, FLEX_JUSTIFY, 'start'),
      w: cleanSize(r.w, FILL), h: cleanSize(r.h, HUG), ...self, kids,
    };
    if (typeof r.bg === 'string' && HEX.test(r.bg)) b.bg = r.bg.toLowerCase();
    return b;
  }
  if (depth === 0) return null;   // the top of a view is always a box
  if (r.f === SPACE_EL) {
    const id = typeof r.id === 'string' && /^s[0-9]{1,3}$/.test(r.id) ? r.id : null;
    if (!id || ctx.seen.has(id)) return null;
    ctx.seen.add(id); ctx.count++;
    return { f: SPACE_EL, id, w: cleanSize(r.w, FILL), h: cleanSize(r.h, FILL) };
  }
  const el = r.f === ICON_EL, custom = isCustomId(r.f);
  if (!el && !custom && !FIELDS[r.f]) return null;
  if (custom) ensureCustom(r.f);
  const id = el ? (typeof r.id === 'string' && /^i[0-9]{1,3}$/.test(r.id) ? r.id : null) : r.f;
  if (!id || ctx.seen.has(id) || (!el && ctx.deleted.has(r.f))) return null;
  const icons = ctx.icons;
  const b = {
    f: r.f, ...(el ? { id } : {}),
    w: cleanSize(r.w, FILL), h: cleanSize(r.h, HUG), ...self,
    fs: clampN(r.fs, 10, 64, 16),
    sz: clampN(r.sz, 20, 100, 100),
    font: FONT[r.font] ? r.font : 'ui',
    bold: r.bold === true, italic: r.italic === true,
    align: ALIGN.includes(r.align) ? r.align : 'center',
  };
  if (typeof r.color === 'string' && HEX.test(r.color)) b.color = r.color.toLowerCase();
  const label = textOf(r.label, 30); if (label) b.label = label;
  const i = r.icon;
  if (i && typeof i === 'object' && (ICONS[i.k] || (typeof i.k === 'string' && icons[i.k]))) {
    b.icon = { k: i.k, pos: ICON_POS.some(([p]) => p === i.pos) ? i.pos : 'start', size: clampN(i.size, 10, 64, 20) };
    if (typeof i.color === 'string' && HEX.test(i.color)) b.icon.color = i.color.toLowerCase();
  }
  if (el && !b.icon) return null;   // an icon element is nothing without its icon
  if (r.f === 'photo') b.mask = MASKS[r.mask] ? r.mask : 'soft';
  if (r.nobtn === true && (PHONE_FIELDS.includes(r.f) || custom)) b.nobtn = true;   // phone fields: hide the call / WhatsApp buttons, keep the number
  ctx.seen.add(id); ctx.count++;
  return b;
}

// Layouts saved by the first version of the editor (a wrapping row of blocks with % widths) become the same look as boxes.
function legacyRoot(r, view) {
  const bl = (Array.isArray(r?.blocks) ? r.blocks : []).filter(b => b && typeof b === 'object')
    .flatMap(b => b.f === 'parents' ? [1, 2, 3].map(n => ({ ...b, f: `parent${n}`, ...(view === 'card' && b.w === 100 ? { w: 50 } : {}) })) : [b]);
  const gap = clampN(r?.gap, 0, 40, 8), jc = inList(r?.justify, FLEX_JUSTIFY, 'start'), ai = inList(r?.items, FLEX_ITEMS, 'start');
  let n = 0;
  const leaf = (b, inRow) => { const { w, grow, nl, bottom, ...rest } = b; return { ...rest, w: !inRow ? FILL : grow ? FILL : { m: 'pct', v: typeof w === 'number' ? w : 100 }, h: HUG }; };
  const rows = list => {
    const out = []; let cur = [], sum = 0;
    const flush = () => { if (!cur.length) return; out.push(cur.length === 1 ? leaf(cur[0], false) : newBox('b' + (++n), 'row', cur.map(b => leaf(b, true)), { gap, jc, ai })); cur = []; sum = 0; };
    for (const b of list) { const w = typeof b.w === 'number' ? b.w : 100; if (b.nl || sum + w > 100.5) flush(); cur.push(b); sum += w; }
    flush(); return out;
  };
  const main = rows(bl.filter(b => !(view === 'card' && b.bottom))), foot = rows(bl.filter(b => view === 'card' && b.bottom));
  return newBox('root', 'col', [...main, ...(foot.length ? [newSpacer('s1')] : []), ...foot], { gap, ai: 'stretch' });
}
// Returns a clean layout, or null when there is none (the original card is drawn).
export function cleanLayout(raw) {
  if (!raw || typeof raw !== 'object' || (raw.v !== 1 && raw.v !== 2)) return null;
  const icons = {};
  if (raw.icons && typeof raw.icons === 'object') {
    for (const [id, url] of Object.entries(raw.icons)) {
      if (Object.keys(icons).length >= ICON_MAX_COUNT) break;
      if (/^[a-z0-9]{1,12}$/.test(id) && typeof url === 'string' && url.length <= ICON_MAX_CHARS && ICON_URL.test(url)) icons[id] = url;
    }
  }
  const deleted = new Set(Array.isArray(raw.deleted) ? raw.deleted.filter(f => FIELDS[f] || isCustomId(f)) : []);
  deleted.forEach(ensureCustom);
  const view = v => {
    const r = raw[v];
    const src = raw.v === 1 ? legacyRoot(r, v) : r?.root;
    const ctx = { icons, deleted, seen: new Set(), count: 0 };
    let root = cleanNode(src, ctx, 0);
    if (!root) { root = defaultRoot(v); root.kids = root.kids.filter(function keep(c) { if (isBox(c)) { c.kids = c.kids.filter(keep); return true; } return !deleted.has(c.f); }); }
    return { root };
  };
  return { v: 2, icons, deleted: [...deleted], card: view('card'), detail: view('detail') };
}
// Only the uploaded icons that a block still uses are saved.
export function pruneIcons(L) {
  const used = new Set(allLeaves(L).map(b => b.icon?.k));
  return { ...L, icons: Object.fromEntries(Object.entries(L.icons).filter(([id]) => used.has(id))) };
}

// ---------------- render ----------------
const JC = { start: 'flex-start', center: 'center', end: 'flex-end' };
const FX = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', between: 'space-between', around: 'space-around' };
// Size of a node inside its parent. par = { dir, ai, gap, n } (null for the top box, which fills the card).
function sizeCss(n, par) {
  if (!par) return [];
  const s = [], row = par.dir === 'row', main = row ? n.w : n.h, cross = row ? n.h : n.w;
  const gap = par.gap;
  if (main.m === 'fill') s.push('flex:1 1 0', row ? 'min-width:0' : 'min-height:0');
  else if (main.m === 'px') s.push(`flex:0 0 ${main.v}px`);
  else if (main.m === 'pct') s.push(`flex:0 1 calc(${main.v}% - ${(gap * (1 - main.v / 100)).toFixed(1)}px)`, row ? 'min-width:0' : 'min-height:0');
  else s.push('flex:0 0 auto');
  const self = n.self ? FX[n.self] : null;
  if (cross.m === 'fill') s.push(`align-self:${self || 'stretch'}`);
  else {
    if (cross.m === 'px') s.push(`${row ? 'height' : 'width'}:${cross.v}px`);
    else if (cross.m === 'pct') s.push(`${row ? 'height' : 'width'}:${cross.v}%`);
    if (self) s.push(`align-self:${self}`); else if (par.ai === 'stretch') s.push('align-self:flex-start');
  }
  return s;
}
export function blockStyle(b, par) {
  const f = FONT[b.font] || FONT.ui;
  const s = [`font-family:${f.css}`, `font-size:${b.fs}px`, `font-weight:${b.bold ? 700 : 400}`,
    `text-align:${b.align}`, `--ta:${b.align}`, `--jc:${JC[b.align]}`, `--sz:${b.sz}%`, ...sizeCss(b, par)];
  if (b.italic) s.push('font-style:italic');
  if (b.color) s.push(`color:${b.color}`);
  if (b.mask) s.push(`--m:${maskUrl(b.mask)}`);
  return s.join(';');
}
export function boxStyle(b, par) {
  const s = [`display:flex`, `flex-direction:${b.dir === 'row' ? 'row' : 'column'}`, `flex-wrap:${b.wrap && b.dir === 'row' ? 'wrap' : 'nowrap'}`,
    `gap:${b.gap}px`, `align-items:${FX[b.ai]}`, `justify-content:${FX[b.jc]}`, ...sizeCss(b, par)];
  if (b.pad) s.push(`padding:${b.pad}px`);
  if (b.radius) s.push(`border-radius:${b.radius}px`);
  if (b.bg) s.push(`background:${b.bg}`);
  return s.join(';');
}
const iconHtml = (b, icons) => {
  const i = b.icon; if (!i) return '';
  const st = `width:${i.size}px;height:${i.size}px;${i.color ? `color:${i.color}` : ''}`;
  if (icons[i.k]) return `<img class="lic" src="${icons[i.k]}" alt="" style="width:${i.size}px;height:${i.size}px">`;
  return `<svg class="lic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="${st}" aria-hidden="true">${ICONS[i.k][1]}</svg>`;
};

// Shown in the editor when the sample kid has no value for a field, so every field can be seen and styled.
const SAMPLE = { first: 'נועה', last: 'כהן', bookName: 'נועה כהן', birth: '2017-03-09', address: 'הדקל 4, בת חפר', kidPhone: '0521234567', gender: 'f',
  parents: [{ role: 'אמא', name: 'שירה', phone: '0521111111' }, { role: 'אבא', name: 'דני', phone: '0522222222' }] };
const withSample = k => {
  const o = { ...k };
  for (const [key, v] of Object.entries(SAMPLE)) if (!o[key] || (Array.isArray(o[key]) && !o[key].some(x => x.name || x.phone))) o[key] = v;
  return o;
};

// A phone field without its call / WhatsApp buttons (the number stays a link).
const noButtons = html => html.replace(/<span class="acts">[\s\S]*?<\/span>/g, '').replace(/<a class="cbtn[\s\S]*?<\/a>/g, '');
function fieldHtml(k, b, view, H, o) {
  const h = fieldHtml0(k, b, view, H, o);
  return b.nobtn ? noButtons(h) : h;
}
// What a custom field shows: its stored answer, or (in the editor, where the sample kid has none) a made-up one so it can be seen and styled.
const SAMPLE_X = { text: 'טקסט לדוגמה', longtext: 'טקסט ארוך לדוגמה', number: 12, phone: '+972521234567', email: 'name@example.com', date: '2017-03-09', bool: true, link: 'https://example.com' };
function customHtml(k, b, view, H, o) {
  const d = FIELDS[b.f]?.def, cx = H.cx; if (!d || !cx) return '';
  let v = k.x?.[d.id];
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) {
    if (!o.sample) return '';
    v = d.type === 'select' ? [d.options?.[0] || 'אפשרות'] : d.type === 'date' && d.dayMonth ? '03-09' : SAMPLE_X[d.type] ?? 'דוגמה';
  }
  const { esc } = H, card = view === 'card';
  return (Array.isArray(v) ? v : [v]).map(x => {
    const t = esc(cx.show(d, x));
    if (d.type === 'phone') {
      const tel = esc(cx.tel(x)), wa = cx.wa(x);
      if (card) return `<a class="lt cxv" dir="ltr" href="${tel}">${t}</a>`;
      return `<div class="crow"><div class="cinfo"><a class="cnum" dir="ltr" href="${tel}">${t}</a></div>
        <a class="cbtn call" href="${tel}">${H.I.call}<span>חיוג</span></a>${wa ? `<a class="cbtn wa" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">${H.I.wa}<span>וואטסאפ</span></a>` : ''}</div>`;
    }
    if (d.type === 'email') return `<a class="lt cxv" dir="ltr" href="mailto:${esc(x)}">${t}</a>`;
    if (d.type === 'link') return `<a class="lt cxv" dir="ltr" href="${esc(x)}" target="_blank" rel="noopener noreferrer">${t}</a>`;
    return `<span class="lt">${t}</span>`;
  }).join(card ? '<br>' : '');
}
function fieldHtml0(k, b, view, H, o) {
  const { esc } = H, card = view === 'card';
  if (isCustomId(b.f)) return customHtml(k, b, view, H, o);
  const days = H.daysToBirthday(k.birth);
  switch (b.f) {
    case 'photo': {
      const inner = k.photo ? `<img src="${esc(k.photo)}" alt="" ${o.editor ? '' : 'loading="lazy"'}>` : `<span class="lph"><svg viewBox="0 0 100 100" aria-hidden="true"><text x="50" y="72" text-anchor="middle" font-size="64" font-weight="700">${esc((k.first || '?')[0])}</text></svg></span>`;
      const tag = o.editor ? 'div' : 'button';
      return `<${tag} class="mk" ${o.editor ? '' : `type="button" data-act="photo" data-id="${k.id}" aria-label="התמונה של ${esc(H.fullName(k))}"`}><span class="mi">${inner}</span></${tag}>`;
    }
    case 'name': return `<span class="lt">${esc(H.fullName(k))}</span>`;
    case 'bookName': return k.bookName || o.editor ? `<span class="lt">${esc(k.bookName || H.fullName(k))}</span>` : '';
    case 'birth': {
      if (!k.birth) return '';
      const bd = days === 0 ? `<span class="bday">🎉 יום הולדת היום!</span>` : days !== null && days <= 14 ? `<span class="bday">🎈 בעוד ${days} ימים</span>` : '';
      const age = H.ageOf(k.birth);
      return `<span class="lt">${H.fmtBirth(k.birth)}${!card && age !== null ? ` · גיל ${age}` : ''}</span>${bd}`;
    }
    case 'address': {
      // One shared address, or one per parent (the app decides; the editor's sample shows the single one).
      const as = H.addresses && !o.sample ? H.addresses(k) : (k.address ? [{ label: '', addr: k.address }] : []);
      const one = a => `<a class="lt" ${o.editor ? '' : `href="${H.mapsUrl(a.addr, H.city)}" target="_blank" rel="noopener"`}>${a.label ? `<b>${esc(a.label)}:</b> ` : ''}${esc(a.addr)}</a>`;
      return as.length > 1 ? `<div class="laddrs">${as.map(one).join('')}</div>` : as.length ? one(as[0]) : '';
    }
    case 'gender': { const g = H.genders.find(([v]) => v === k.gender); return g ? `<span class="lt">${esc(g[1])}</span>` : ''; }
    case 'kidPhone': return k.kidPhone ? (card ? H.phoneLine('', k.kidPhone) : phoneRow(H, k.first, k.kidPhone)) : '';
    case 'parent1': case 'parent2': case 'parent3': {
      const p = (k.parents || []).filter(x => x.name || x.phone)[FIELDS[b.f].parent];
      if (!p) return '';
      const nm = [p.role, p.name].filter(Boolean).join(' ');
      return card ? H.phoneLine(nm, p.phone) : phoneRow(H, nm, p.phone) || `<div class="crow"><div class="cinfo"><span class="clabel">${esc(nm)}</span></div></div>`;
    }
    case 'memories': {
      const shots = H.PHOTO_SLOTS.filter(s => k[s.field]);
      if (!shots.length) return o.sample ? `<div class="lshots">${H.PHOTO_SLOTS.map(s => `<div class="shot"><span class="lph sm"><i>＋</i></span><span>${esc(s.short)}</span></div>`).join('')}</div>` : '';
      return `<div class="lshots">${shots.map(s => `<div class="shot">${o.editor ? `<span class="sbox"><img src="${esc(k[s.field])}" alt=""></span>` : `<button type="button" data-act="slotview" data-id="${k.id}" data-slot="${s.slot}" aria-label="${esc(s.label)}"><img src="${esc(k[s.field])}" alt=""></button>`}<span>${esc(s.short)}</span></div>`).join('')}</div>`;
    }
  }
  return '';
}
// A phone line in the open card: label, number, call and WhatsApp buttons.
function phoneRow(H, label, phone) {
  if (!phone) return '';
  const { esc, I } = H;
  return `<div class="crow"><div class="cinfo"><span class="clabel">${esc(label)}</span><a class="cnum" href="tel:${H.digits(phone)}">${esc(H.fmtPhone(phone))}${H.phoneOk(phone) ? '' : ' ⚠️'}</a></div>
    <a class="cbtn call" href="tel:${H.digits(phone)}">${I.call}<span>חיוג</span></a>
    <a class="cbtn wa" href="https://wa.me/${H.intl(phone)}" target="_blank" rel="noopener">${I.wa}<span>וואטסאפ</span></a></div>`;
}

// o: { editor, sample, sel }. In the editor links and buttons are inert so a click selects the block.
export function blockHtml(L, view, b, kid, H, o = {}, par = null) {
  const k = o.sample ? withSample(kid) : kid;
  const on = H.fieldsOn();
  const id = bid(b), el = isIconEl(b);
  const fd = FIELDS[b.f];
  if (fd?.set && on[fd.set] === false) return '';
  const rz = o.editor && o.sel === id && par ? '<i class="rz" data-rz title="גרירה לשינוי הרוחב"></i>' : '';
  if (el) {   // a free icon: just the picture, placed and sized like any other block
    return `<div class="lb lbicon ${o.sel === id ? 'sel' : ''}" data-b="${id}" style="${blockStyle(b, par)}">${iconHtml(b, L.icons)}${rz}</div>`;
  }
  const body = fieldHtml(k, b, view, H, o);
  if (!body) return '';
  const ic = iconHtml(b, L.icons), pos = b.icon?.pos || 'start';
  const lab = b.label ? `<span class="llab">${H.esc(b.label)}</span>` : '';
  const inner = `<div class="lbody">${lab}<div class="lval">${body}</div></div>`;
  const parts = !ic ? inner : pos === 'both' ? ic + inner + ic : pos === 'end' ? inner + ic : ic + inner;
  const narrow = par && par.dir === 'row' && (par.n > 1 || (b.w.m === 'pct' && b.w.v <= 60) || (b.w.m === 'px' && b.w.v < 240));
  return `<div class="lb ${b.icon ? `ic-${pos}` : ''} ${narrow ? 'narrow' : ''} ${o.sel === id ? 'sel' : ''}" data-b="${id}" style="${blockStyle(b, par)}">${parts}${rz}</div>`;
}
const SPACER = /<i class="lsp[^>]*><\/i>/g;
function nodeHtml(L, view, n, kid, H, o, par) {
  const id = bid(n);
  if (isSpace(n)) return `<i class="lsp ${o.sel === id ? 'sel' : ''}" data-b="${id}" style="${sizeCss(n, par).join(';')}"></i>`;
  if (!isBox(n)) return blockHtml(L, view, n, kid, H, o, par);
  const me = { dir: n.dir, ai: n.ai, gap: n.gap, n: n.kids.length };
  const inner = n.kids.map(c => nodeHtml(L, view, c, kid, H, o, me)).join('');
  const root = !par;
  if (!o.editor && !inner.replace(SPACER, '')) return '';   // a box with nothing to show does not take room
  const empty = !n.kids.length ? ' empty' : '';
  const rz = o.editor && o.sel === id && par ? '<i class="rz" data-rz title="גרירה לשינוי הרוחב"></i>' : '';
  return `<div class="lbx ${root ? 'root' : ''}${empty} ${o.sel === id ? 'sel' : ''}" data-b="${id}" style="${boxStyle(n, par)}">${inner}${rz}</div>`;
}
const gridHtml = (L, view, k, H, o) => nodeHtml(L, view, L[view].root, k, H, o, null);

// The card in the grid. extras = the edit button and the "waiting for parents" flag the app adds around the blocks.
export function cardHtml(L, k, H, o = {}) {
  ensureFonts(fontsOf(L));
  return `<article class="card lc" data-id="${k.id}" ${o.editor ? '' : `data-open="${k.id}"`}>${o.extras || ''}${gridHtml(L, 'card', k, H, o)}</article>`;
}
// The open card's content (above the app's own buttons).
export function sheetHtml(L, k, H, o = {}) {
  ensureFonts(fontsOf(L));
  return `<div class="lsheet">${gridHtml(L, 'detail', k, H, o)}</div>`;
}
