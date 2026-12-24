// Background doodles. A "set" is a list of images with default places; the admin picks a set and may move, fade or lift
// single doodles above the cards. What is saved on the class document (dir.bg):
//   { set: 'school', opacity: 0.8, items: { '<id>': { x, y, z, o } } }   x,y = % of the window, z = 1 above the cards, o = own opacity
// Only what differs from the defaults is stored. More sets: add an entry to DOODLE_SETS and nothing else changes.

const WIX = 'https://static.wixstatic.com/media/';
const REF_W = 1440;   // window width the original positions were drawn for (right-anchored ones are converted with it)

// [file, 'css position of the original page'] -> { id, src, x, y, w, r }
const fromCss = (set, list) => list.map(([f, css], i) => {
  const g = k => (css.match(new RegExp(`(?:^|;)${k}:(-?[\\d.]+)(%|px|deg)?`)) || []);
  const w = +g('width')[1] || 100, r = +g('--r')[1] || 0, top = +g('top')[1] || 0;
  const l = css.match(/(?:^|;)left:/), left = +g('left')[1] || 0, right = +g('right')[1] || 0;
  const x = l ? left : 100 - right - (w / REF_W) * 100;
  return { id: `${set}:${i}`, src: `${WIX}${f}`, x: Math.round(x * 10) / 10, y: top, w, r };
});

export const DOODLE_SETS = {
  school: {
    label: 'School doodles',
    items: fromCss('school', [
      ['e9f644_0b5a366d6e6f44a0a369aa5efb92fedf~mv2.png', 'left:0;top:4%;width:150px;--r:-8deg'],
      ['e9f644_c50eabc9ad394f1cac7bc3b51e7f8f7e~mv2.png', 'left:14%;top:2%;width:140px;--r:-12deg'],
      ['e9f644_7d76e79249304d8cb5ebb35ae61bbd0e~mv2.png', 'left:10%;top:18%;width:56px'],
      ['e9f644_1f8f9a75f1904d6e82571279a22d4fc3~mv2.png', 'right:1%;top:6%;width:110px'],
      ['e9f644_374dafe748c644fb9046269908f60053~mv2.png', 'right:13%;top:16%;width:80px'],
      ['e9f644_3385851639fa491e9481047c0ef10179~mv2.png', 'left:1%;top:44%;width:96px'],
      ['e9f644_fcd6e348d35a4edcb521c188c9eac744~mv2.png', 'right:2%;top:40%;width:70px'],
      ['e9f644_32c7ff9891b14c7da8e9db129a10cfaa~mv2.png', 'left:0;top:70%;width:130px'],
      ['e9f644_732241fa16074f14a2fa542ebe3849d7~mv2.png', 'right:4%;top:66%;width:90px'],
      ['e9f644_ed9670ef7dbc4862a8c3de8d986e6fa8~mv2.png', 'right:0;top:84%;width:70px;--r:14deg'],
      ['e9f644_104e8c0c6547458ba90cdf3929bd5072~mv2.png', 'left:3%;top:90%;width:90px'],
    ]),
  },
};
export const DEFAULT_SET = 'school';
export const DEFAULT_OPACITY = 0.8;

const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);

// The saved config, cleaned: unknown sets fall back to the default, numbers are clamped, unknown ids are dropped.
export function cleanBg(raw) {
  const bg = raw && typeof raw === 'object' ? raw : {};
  const set = DOODLE_SETS[bg.set] ? bg.set : DEFAULT_SET;
  const items = {};
  for (const it of DOODLE_SETS[set].items) {
    const o = bg.items?.[it.id]; if (!o || typeof o !== 'object') continue;
    const c = {};
    if (num(o.x, -10, 100) !== undefined && num(o.y, -5, 100) !== undefined) { c.x = num(o.x, -10, 100); c.y = num(o.y, -5, 100); }
    if (o.z === 1) c.z = 1;
    if (num(o.o, 0, 1) !== undefined) c.o = num(o.o, 0, 1);
    if (Object.keys(c).length) items[it.id] = c;
  }
  return { set, opacity: num(bg.opacity, 0, 1) ?? DEFAULT_OPACITY, items };
}

// Every doodle of the chosen set with its final place, opacity and layer.
export const resolveDoodles = bg => {
  const c = cleanBg(bg);
  return DOODLE_SETS[c.set].items.map(it => {
    const o = c.items[it.id] || {};
    return { ...it, x: o.x ?? it.x, y: o.y ?? it.y, z: o.z === 1 ? 1 : 0, o: o.o ?? c.opacity, own: o.o !== undefined, moved: o.x !== undefined };
  });
};

// Two fixed layers: below the cards (default) and above them. Pointer events are off, so the page stays usable;
// the editor switches them on.
export function doodlesHtml(bg, editing = false, sel = '') {
  const items = resolveDoodles(bg);
  const layer = z => `<div class="doodles ${z ? 'above' : ''}" aria-hidden="true">${items.filter(i => i.z === z).map(i =>
    `<img src="${i.src}" data-doodle="${i.id}" class="${i.id === sel ? 'sel' : ''}" style="left:${i.x}%;top:${i.y}%;width:${i.w}px;--r:${i.r}deg;--o:${i.o}" alt="" ${editing ? 'draggable="false"' : 'loading="lazy"'}>`).join('')}</div>`;
  return layer(0) + layer(1);
}
