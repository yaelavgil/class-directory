// Class Directory — one app, many directories. Each directory page sets window.CD = { dir, base }.
const CD = window.CD || { dir: null, base: './' };
const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');
// Modules app.js owns are loaded with the same ?v= that the page gave app.js, so a deploy swaps
// the whole app at once instead of pairing a new app.js with a cached photo.js.
// config.js and slots.js stay unversioned, because the backends import them statically too and
// one shared copy is what we want.
const V = new URL(import.meta.url).search;
const mod = p => import(p + V);

const cfg = await import('./config.js').catch(() => ({}));
const useMock = DEMO || !cfg.FIREBASE_CONFIG;
const { api } = await mod(useMock ? './api-mock.js' : './api-firebase.js');
let mock = null;
const DEMO_DIR = CD.dir || params.get('d') || 'd3-2026';
if (useMock) { mock = await mod('./api-mock.js'); await mock.seedMock(DEMO_DIR); }

const { openViewer, openCropper, pickImage, shrinkDataUrl, toOriginal } = await mod('./photo.js');
const G = await mod('./gallery.js');
const F = await mod('./fields.js');
const H = await mod('./history.js');
const FU = await mod('./fields-ui.js');
const T = await mod('./table.js');
const { askPanel } = await mod('./panel.js');
const { wireTextFields, cleanTextFields, sanitizeText } = await mod('./text.js');
const { buildLookup, searchNames } = await mod('./names.js');
const { DOODLE_SETS, cleanBg, resolveDoodles, doodlesHtml } = await mod('./doodles.js');
const L = await mod('./layout.js');
const PH = await mod('./phone.js');
const BD = await mod('./birthdays.js');
import { PHOTO_SLOTS, THUMB } from './slots.js';

// ---------------- helpers ----------------
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const root = $('#app');
const digits = p => String(p || '').replace(/\D/g, '');
const intl = p => { const d = digits(p); return d.startsWith('972') ? d : d.startsWith('0') ? '972' + d.slice(1) : d; };
const fmtPhone = p => {
  const d = digits(p);
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 9 && /^0[2-9]/.test(d)) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`;
  return d;
};
const phoneOk = p => { const d = digits(p); return d.length === 10 || (d.length === 9 && /^0[23489]/.test(d)); };
const fmtBirth = b => { if (!b) return ''; const [y, m, d] = b.split('-'); return `${+d}.${+m}.${y.slice(2)}`; };
const daysToBirthday = b => {
  if (!b) return null;
  const [, m, d] = b.split('-').map(Number);
  const now = new Date(); now.setHours(0, 0, 0, 0);
  let next = new Date(now.getFullYear(), m - 1, d);
  if (next < now) next = new Date(now.getFullYear() + 1, m - 1, d);
  return Math.round((next - now) / 864e5);
};
const mapsUrl = (addr, city) => {
  const q = city && !addr.includes(city) ? `${addr}, ${city}` : addr;
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
};
const classLabel = t => (t || '').startsWith('כיתה') ? t : `כיתה ${t || ''}`;
const fullName = k => `${k.first || ''} ${k.last || ''}`.trim();
const byName = (a, b) => (a.last || '').localeCompare(b.last || '', 'he') || (a.first || '').localeCompare(b.first || '', 'he');
// Copy is written one sentence per line: each argument is a sentence and starts a new line.
const lines = (...t) => `<p class="lines">${t.filter(Boolean).join('<br>')}</p>`;
const ROLE_HE = { admin: 'מנהל/ת', parent: 'הורה', viewer: 'צפייה' };
const COLORS = { sky: 'תכלת', pink: 'ורוד', mint: 'מנטה', sand: 'חול', lilac: 'לילך' };
// Card fields a directory can switch off. Every one defaults to on, including for directories
// that were saved before the field existed.
const FIELD_DEFS = [
  ['photo', 'תמונה'],
  ['birth', 'יום הולדת'],
  ['address', 'כתובת'],
  ['kidPhone', 'הנייד של הילד/ה'],
  ['bookName', 'השם המלא לכתיבה מדויקת'],
  ['gender', 'מגדר (רשות)'],
  ['memories', 'תמונת תינוקות ותמונה מכיתה א׳'],
];
const FIELD_DEFAULTS = { ...Object.fromEntries(FIELD_DEFS.map(([k]) => [k, true])), gender: false };   // gender is opt-in
// [value, label on the card, pronouns shown in the form]. 'x' is the neutral option (they/them); an empty value means "not stated".
const GENDERS = [['f', 'בת', 'היא'], ['m', 'בן', 'הוא'], ['x', 'they', 'they/them']];
const BOOKNAME_MAX = 40;
const toast = msg => {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  (document.querySelector('dialog[open]') || document.body).append(t); setTimeout(() => t.remove(), 2600);
};
const dirUrl = id => new URL(`${CD.base}${id}/`, location.href).href;

const HE2EN = { א: 'a', ב: 'b', ג: 'g', ד: 'd', ה: 'h', ו: 'v', ז: 'z', ח: 'h', ט: 't', י: 'y', כ: 'k', ך: 'k', ל: 'l', מ: 'm', ם: 'm', נ: 'n', ן: 'n', ס: 's', ע: 'a', פ: 'p', ף: 'f', צ: 'tz', ץ: 'tz', ק: 'k', ר: 'r', ש: 'sh', ת: 't' };
const slugify = (title, year) => {
  const t = title.replace(/^כיתה\s*/, '').split('').map(c => HE2EN[c] ?? c).join('').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const y = (year.match(/\d{4}/) || [''])[0];
  return [t || 'class', y].filter(Boolean).join('-');
};

// Shrinks a picked photo to a 480px centred square JPEG data URL (~40KB) so it fits in a Firestore doc.
async function photoToDataUrl(src) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = typeof src === 'string' ? src : URL.createObjectURL(src);
  await img.decode();
  const s = Math.min(img.naturalWidth, img.naturalHeight), out = 480;
  const c = document.createElement('canvas'); c.width = c.height = out;
  c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, out, out);
  return c.toDataURL('image/jpeg', 0.8);
}

// ---------------- icons ----------------
const I = {
  balloon: `<svg viewBox="0 0 24 36" class="ic-balloon" aria-hidden="true"><ellipse cx="12" cy="11" rx="8" ry="10" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 6.5c1-2 2.6-3 4.5-3.2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path d="M10.6 21h2.8l-1.4 2z" fill="currentColor"/><path d="M12 23c-2 3 2 5 0 8s1 4 0 5" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>`,
  house: `<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5M10 20v-5h4v5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  mobile: `<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 18.5h3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  call: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 3.5h2.6l1.4 4-1.9 1.3a11 11 0 0 0 6.5 6.5l1.3-1.9 4 1.4v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z" fill="currentColor"/></svg>`,
  wa: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8a9.2 9.2 0 0 0-7.9 13.9L3 21l4.4-1.1A9.2 9.2 0 1 0 12 2.8z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.7 7.6c.3-.6.6-.6.9-.6h.6c.2 0 .4 0 .6.5l.8 1.9c.1.2.1.4 0 .6l-.5.7c-.1.2-.2.3 0 .6a6.6 6.6 0 0 0 3 2.6c.3.1.4.1.6-.1l.7-.9c.2-.2.4-.2.6-.1l1.8.9c.3.1.4.2.4.4 0 .5-.2 1.3-.9 1.8-.6.5-1.7.6-2.7.2a10.7 10.7 0 0 1-5.6-4.9c-.7-1.3-.6-2.5-.3-3.6z" fill="currentColor"/></svg>`,
  edit: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`,
};

// ---------------- state ----------------
const st = {
  user: undefined, creator: false, dirId: CD.dir || params.get('d'), dir: null, member: null, kids: [],
  requests: [], members: [], myReq: null, q: '', unsub: [], adminTab: 'requests', busy: false,
  authMode: 'in',      // gate form: 'in' (sign in) or 'up' (create account)
  claim: null,         // the "which child is yours" flow: { step, role, first, last, yourname, matches, kid, already }
  approved: [],        // requests approved in this session, kept on screen so the admin can send the invitation
  onlyUnverified: false,   // admin filter: cards no parent has confirmed yet
  blocked: false,      // this account's email is on the directory's block list
  blockedList: [],
  view: 'dir',         // 'dir', 'gallery', 'bday' (birthday calendar) or 'table' (admins)
  fdoc: { defs: [], region: 'IL', parentIds: [] },   // the custom card fields (dirs/{d}/public/fields), see fields.js
  undo: [],            // this admin's recent card changes, newest last
  openEditFor: null,   // a card to open for editing as soon as it arrives (right after a parent links themself)
};
const isAdmin = () => st.member?.role === 'admin';
// A member sees the class only once tied to a child (admins always). Mirrors isLinked() in firestore.rules.
const isLinked = () => isAdmin() || (st.member?.kids || []).length > 0;
const claimOpen = () => (st.dir?.settings?.claimMode || 'self') === 'self';
// Settings the admin chooses: may a parent add a child who is not on the list without approval, and may a child's own account edit.
// Who may add a child who is not on the list. Managers always may. Unset: parents yes (unless the old joinMode said managers only), students no.
// The photo gallery is off until the manager switches it on (after the new rules are published).
const galleryOn = () => st.dir?.settings?.galleryOn === true;
// Custom fields and the students table are off until the manager switches them on (after the matching rules are published).
const advOn = () => st.dir?.settings?.advOn === true;
const addParentsOn = () => { const s = st.dir?.settings || {}; return s.addParents !== undefined ? s.addParents !== false : s.joinMode !== 'admin'; };
const addStudentsOn = () => st.dir?.settings?.addStudents === true;
const canAddKid = () => isAdmin() || (st.member?.role === 'parent' && addParentsOn()) || (st.member?.role === 'viewer' && addStudentsOn());
const newKidSelf = () => claimOpen() && addParentsOn() && st.dir?.settings?.newKidMode === 'self';
const myEditOk = () => st.member?.role !== 'viewer' || st.dir?.settings?.kidsEdit === true;
// A card is "verified" once a linked parent confirmed it ("this is my child") or saved a change. An admin's own edits do not count.
const isParentOf = k => !!st.user && (k.parentEmails || []).includes(st.user.email) && myEditOk();
const tsMs = v => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : v ? Date.parse(v) || 0 : 0);
const canEdit = k => isAdmin() || isParentOf(k);
const fields = () => ({ ...FIELD_DEFAULTS, ...(st.dir?.settings?.fields || {}) });
const liveKids = () => st.kids.filter(k => !k.deleted).sort(byName);
const clearSubs = () => { st.unsub.forEach(u => u()); st.unsub = []; };

// Colour preview while the settings form is open: the page behind changes at once, and applyTheme() puts the saved colour back.
document.addEventListener('change', e => {
  if (e.target.name === 'color' && e.target.closest('form[data-form=settings]')) document.documentElement.dataset.color = e.target.value;
});

// The card layout the admin designed in the editor (dir.layout). Without one, card() and contactSheet() draw the original.
let layoutRaw, layoutClean = null;
const layout = () => { const r = st.dir?.layout; if (r !== layoutRaw) { layoutRaw = r; layoutClean = L.cleanLayout(r); } return layoutClean; };
// What layout.js needs from this file to draw a field (it never imports app.js).
// Addresses of a card. One shared address (k.address), or one per parent when the parents carry an `address` key.
// Same address for every parent collapses to a single line without a label.
const separateAddr = k => (k?.parents || []).some(p => p && typeof p === 'object' && 'address' in p);
function kidAddresses(k) {
  if (!separateAddr(k)) return k.address ? [{ label: '', addr: k.address }] : [];
  const out = [];
  for (const p of k.parents) {
    const a = String(p.address || '').trim(); if (!a) continue;
    const who = p.role || (p.name || '').split(' ')[0] || 'הורה';
    const ex = out.find(o => o.addr === a);
    if (ex) ex.who.push(who); else out.push({ addr: a, who: [who] });
  }
  if (!out.length && k.address) return [{ label: '', addr: k.address }];
  return out.map(o => ({ label: out.length > 1 ? o.who.join(' ו') : '', addr: o.addr }));
}
// The custom fields the layout can place: handed to layout.js whenever the definitions (or the on/off switch) changed.
let cxSynced;
const syncCustom = () => { const key = advOn() ? st.fdoc : null; if (key !== cxSynced) { cxSynced = key; L.registerCustom(key ? F.activeDefs(key) : []); } };
const layoutHelpers = () => (syncCustom(), { addresses: kidAddresses, esc, I, fullName, fmtBirth, daysToBirthday, ageOf, mapsUrl, city: st.dir?.city, phoneLine, phoneOk, fmtPhone, digits, intl,
  PHOTO_SLOTS, genders: GENDERS, fieldsOn: fields, cx: { show: F.showOne, tel: PH.telHref, wa: PH.waDigits } });

function applyTheme() {
  document.documentElement.dataset.color = st.dir?.color || 'sky';
  if (st.dir) document.title = `דף קשר · ${classLabel(st.dir.title)}`;
}

// ---------------- boot ----------------
if (mock) {
  const bar = document.createElement('div');
  bar.className = 'demo-bar';
  bar.innerHTML = `<b>מצב הדגמה</b> ${mock.PERSONAS.map(p => `<button data-persona="${p.key}">${p.label}</button>`).join('')}`;
  document.body.prepend(bar);
  bar.addEventListener('click', e => {
    const k = e.target.dataset.persona; if (!k) return;
    bar.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target));
    mock.setPersona(k);
  });
  if (!st.dirId) st.dirId = DEMO_DIR;
}

await api.completeEmailLink(async () => prompt('כדי לסיים את הכניסה, הקלידו שוב את כתובת המייל:')).catch(err => toast('הקישור לא תקין או שפג תוקפו'));

if (st.dirId) {
  st.dir = await api.getDir(st.dirId);
  applyTheme();
}

api.onUser(async u => {
  st.user = u;
  clearSubs();
  st.member = null; st.myReq = null; st.kids = []; st.requests = []; st.members = []; st.claim = null; st.blocked = false; st.blockedList = [];
  st.creator = u?.verified ? await api.isCreator() : false;
  // A password account that has not confirmed its mailbox yet can read nothing: the rules require email_verified.
  if (u?.verified && st.dirId && st.dir) {
    st.unsub.push(api.watchDir(st.dirId, d => { st.dir = d; applyTheme(); render(); }));
    st.unsub.push(api.watchMembership(st.dirId, m => {
      const was = isLinked();
      st.member = m;
      if (isLinked() && !was) startMemberSubs();
      if (!isLinked() && was) { memberSubs.forEach(x => x()); memberSubs = []; st.kids = []; }
      render();
    }));
    st.unsub.push(api.watchMyRequest(st.dirId, u, r => { st.myReq = r; render(); }));
    st.blocked = await api.isBlocked(st.dirId, u.email);
  }
  render();
});

// Verification happens in the mailbox, often on the same phone: when the tab comes back, check again.
document.addEventListener('visibilitychange', () => { if (!document.hidden && st.user && !st.user.verified) api.refreshUser().catch(() => {}); });

let memberSubs = [];
function startMemberSubs() {
  memberSubs.forEach(u => u()); memberSubs = [];
  memberSubs.push(api.watchKids(st.dirId, ks => {
    st.kids = ks; adminSync(); render();
    // Right after a parent links themself: open their child's card so they can fill it in.
    const k = st.openEditFor && ks.find(x => x.id === st.openEditFor);
    if (k) { st.openEditFor = null; kidDialog(k); }
  }));
  memberSubs.push(api.watchFieldDefs(st.dirId, d => { st.fdoc = F.cleanDoc(d); render(); }));
  if (isAdmin()) {
    memberSubs.push(api.watchRequests(st.dirId, r => { st.requests = r; render(); }));
    memberSubs.push(api.watchMembers(st.dirId, m => { st.members = m; adminSync(); render(); }));
    memberSubs.push(api.watchBlocked(st.dirId, b => { st.blockedList = b; render(); }));
  }
  st.unsub.push(() => { memberSubs.forEach(u => u()); memberSubs = []; });
}

// Admin housekeeping, run from whichever admin has the page open:
//  1. dirs/{d}/lookup — the hashed name index the "which child is yours" step reads. The class list itself is never public.
//  2. members/{e}.kids — what opens the class page to a parent — must include every card that lists them.
let lookupKey = '', reconKey = '';
async function adminSync() {
  if (!isAdmin() || !st.kids.length) return;
  const lk = await buildLookup(st.dirId, liveKids());
  const key = JSON.stringify([...lk]);
  if (key !== lookupKey) { lookupKey = key; api.syncLookup(st.dirId, lk).catch(err => { lookupKey = ''; console.warn('lookup', err); }); }   // retried on the next change, e.g. once the rules are published
  if (st.members.length) {
    const rk = JSON.stringify([st.members.map(m => [m.email, [...(m.kids || [])].sort()]), st.kids.map(k => [k.id, k.parentEmails || []])]);
    if (rk !== reconKey) { reconKey = rk; api.reconcileMembers(st.dirId, st.members, st.kids).catch(err => console.warn('reconcile', err)); }
  }
}

// ---------------- render ----------------
function render() {
  if (st.user === undefined) { root.innerHTML = `<div class="center"><p class="muted">טוען…</p></div>`; return; }
  if (st.dirId && !st.dir) { root.innerHTML = shell(`<div class="panel"><h2>הדף לא נמצא</h2><p>ייתכן שהקישור שגוי.</p><a class="btn" href="${CD.base}">לדפים שלי</a></div>`); return; }
  if (!st.user) { root.innerHTML = shell(gateView()); return; }
  if (!st.user.verified) { root.innerHTML = shell(verifyView()); return; }
  if (!st.dirId) { homeView(); return; }
  if (!st.member || !isLinked()) { root.innerHTML = shell(claimView()); return; }
  const tbl = st.view === 'table' && isAdmin() && advOn();
  if (st.view === 'bday' && !fields().birth) st.view = 'dir';
  root.innerHTML = shell(tbl ? T.view() : st.view === 'gallery' && galleryOn() ? G.view() : st.view === 'bday' ? BD.view() : dirView(), true);
  if (st.view === 'gallery' && galleryOn()) G.paint();
}

const bgOff = () => st.bgDraft ? st.bgDraft.off : st.dir?.doodles === false;
const shell = (inner, wide = false) => `${st.dir && !bgOff() ? doodlesHtml(st.bgDraft || st.dir.bg, !!st.bgDraft, st.bgDraft?.sel) : (st.dir ? '' : doodlesHtml(null))}<main class="wrap ${wide ? 'wide' : ''}">${inner}</main>`;

const titleBlock = () => st.dir ? `
  <header class="hero">
    <p class="year">${esc(st.dir.year || '')}</p>
    <h1>${esc(classLabel(st.dir.title))}</h1>
    ${st.dir.school ? `<p class="school">${esc(st.dir.school)}</p>` : ''}
  </header>` : `<header class="hero"><p class="year">דף הקשר שלנו</p><h1>הדפים שלי</h1></header>`;

function gateView() {
  const up = st.authMode === 'up';
  return `${titleBlock()}
  <section class="panel gate">
    <h2>${up ? 'יצירת חשבון' : 'כניסה לדף הקשר'}</h2>
    ${lines('הדף פתוח רק להורים ולילדי הכיתה.', 'בכניסה הראשונה תבחרו את הילד/ה שלכם.')}
    <button class="btn google" data-act="google"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.4-1 7.2-2.7l-3.5-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.2v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7.1H2.2a11 11 0 0 0 0 9.9z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.1-3.1A11 11 0 0 0 2.2 7.1l3.6 2.8C6.7 7.3 9.1 5.4 12 5.4z"/></svg> כניסה עם Google</button>
    <div class="or"><span>או עם מייל וסיסמה</span></div>
    <form class="pwform" data-form="pwauth">
      <input type="email" name="email" required placeholder="כתובת מייל" autocomplete="email" dir="ltr">
      <input type="password" name="password" required minlength="6" placeholder="${up ? 'בחרו סיסמה (לפחות 6 תווים)' : 'סיסמה'}" autocomplete="${up ? 'new-password' : 'current-password'}" dir="ltr">
      <button class="btn">${up ? 'יצירת חשבון' : 'כניסה'}</button>
    </form>
    <p class="hint">${up
      ? `כבר יש חשבון? <button class="link" data-act="authmode" data-mode="in">כניסה</button>`
      : `פעם ראשונה? <button class="link" data-act="authmode" data-mode="up">יצירת חשבון</button> · <button class="link" data-act="resetpw">שכחתי סיסמה</button>`}</p>
    ${up ? `<p class="lines hint">נשלח אליכם מייל עם קישור לאימות הכתובת.<br>בלי האימות אי אפשר להיכנס.</p>` : ''}
    <details class="alt"><summary>אפשר גם בלי סיסמה: קישור כניסה במייל</summary>
      <form class="pwform" data-form="emaillink">
        <input type="email" name="email" required placeholder="כתובת מייל" autocomplete="email" dir="ltr">
        <button class="btn ghost">שליחת קישור כניסה</button>
      </form>
    </details>
  </section>`;
}

// A password account has to confirm its mailbox before the rules let it read anything (email_verified).
function verifyView() {
  return `${titleBlock()}${userBar()}
  <section class="panel">
    <h2>עוד צעד קטן: אימות המייל</h2>
    ${lines(`שלחנו מייל אל <b dir="ltr">${esc(st.user.email)}</b>.`, 'לוחצים על הקישור שבמייל, וחוזרים לכאן.')}
    <button class="btn" data-act="verified">אימתתי, להמשיך</button>
    <button class="btn ghost" data-act="resendverify">שלחו לי שוב</button>
    <p class="lines hint">לא רואים? כדאי לבדוק בספאם.<br>הכתובת לא נכונה? יוצאים ויוצרים חשבון מחדש.</p>
  </section>`;
}

async function homeView() {
  root.innerHTML = shell(`${titleBlock()}<section class="panel"><p class="muted">טוען את הדפים שלך…</p></section>`);
  const dirs = await api.myDirs().catch(() => []);
  root.innerHTML = shell(`${titleBlock()}
    ${userBar()}
    <section class="panel">
      <h2>הדפים שלי</h2>
      ${dirs.length ? `<ul class="dirlist">${dirs.map(d => `<li><a href="${dirUrl(d.id)}"><b>${esc(d.title)}</b> <span>${esc(d.year || '')}</span></a><em>${ROLE_HE[d.role]}</em></li>`).join('')}</ul>`
        : `<p class="muted">עוד אין לך דפים. קיבלת קישור מהכיתה? פתחי אותו כדי לבקש הצטרפות.</p>`}
    </section>
    ${st.creator ? `<section class="panel">
      <h2>פתיחת דף קשר חדש</h2>
      <form class="grid2" data-form="newdir">
        <label>שם הכיתה<input name="title" required placeholder="כיתה ד3"></label>
        <label>שנת לימודים<input name="year" required value="${new Date().getFullYear()}-${new Date().getFullYear() + 1}"></label>
        <label>בית ספר<input name="school"></label>
        <label>יישוב (לקישורי מפה)<input name="city" placeholder="בת חפר"></label>
        <label class="span2">כתובת הדף<span class="slug" dir="ltr">${esc(new URL(CD.base, location.href).href)}<input name="slug" required pattern="[a-z0-9-]+" placeholder="d3-2026"></span></label>
        <button class="btn span2">פתיחת הדף</button>
      </form>
    </section>` : ''}`);
}

const userBar = () => `<div class="userbar"><span>${esc(st.user.name || st.user.email)}</span>${st.member ? `<em>${ROLE_HE[st.member.role]}</em>` : ''}<a href="${CD.base}" class="link">הדפים שלי</a><button class="link" data-act="signout">יציאה</button></div>`;

// "Which child is yours?" — the first thing a signed-in, verified parent sees.
//   1. type the child's name  2. see the match and confirm  3. linked at once (first parent) or sent to the admins (second parent).
// The class list is never shown here: the name is looked up exactly, through a hashed index (app/names.js).
function claimView() {
  const dirName = classLabel(st.dir.title);
  if (st.myReq) {
    const r = st.myReq;
    const names = [...(r.kidLabels || []), r.newKid ? `${r.newKid.first} ${r.newKid.last}`.trim() : ''].filter(Boolean);
    return `${titleBlock()}${userBar()}
    <section class="panel">
      <h2><span class="ico ok">✓</span>הבקשה נשלחה</h2>
      ${lines('מנהלי הדף יאשרו אותך בקרוב.', 'אחרי האישור תקבלו קישור בוואטסאפ או במייל.', 'הדף ייפתח גם אם תחזרו אליו בעצמכם.')}
      <p class="chosen">${r.role === 'parent' ? `ביקשת להצטרף כהורה של ${esc(names.join(', ') || '…')}` : `ביקשת להצטרף כילד/ה: ${esc(names.join(', ') || '…')}`}</p>
      <button class="btn ghost" data-act="cancelreq">ביטול הבקשה</button>
    </section>`;
  }
  if (st.blocked) return `${titleBlock()}${userBar()}
    <section class="panel"><h2><span class="ico no">!</span>אין גישה לדף</h2>
      ${lines(`הכתובת <b dir="ltr">${esc(st.user.email)}</b> לא יכולה להצטרף לדף הזה.`, 'אם זו טעות, אפשר לפנות למנהלת הדף.')}</section>`;
  const c = st.claim || (st.claim = { step: 'name', role: 'parent', first: '', last: '', yourname: st.user.name || '' });
  const intro = st.member ? `<p class="ok lines">החשבון שלך אושר, אבל עוד לא מקושר לילד/ה.<br>בלי קישור אי אפשר לראות את הדף.</p>` : '';

  if (c.step === 'confirm') {
    if (!c.matches.length) return `${titleBlock()}${userBar()}
      <section class="panel">
        <h2><span class="ico q">?</span>${esc(`${c.first} ${c.last}`.trim())} לא מופיע/ה בדף</h2>
        ${c.role === 'parent' ? `${newKidSelf() ? lines('אפשר להוסיף את הילד/ה בעצמכם.', 'ממלאים את הפרטים, כולל תמונה, והילד/ה נכנס/ת לדף מיד.') : lines('אפשר להוסיף את הילד/ה בעצמכם.', 'ממלאים את הפרטים, כולל תמונה, והמנהלת מאשרת.')}
          <div class="actions"><button class="btn" data-act="claimaddkid">כן, להוסיף את הילד/ה</button>
          <button class="btn ghost" data-act="claimback">לא, לנסות שוב</button></div>`
        : `${lines('כדאי לבדוק את האיות.', 'אפשר גם לשלוח בקשה למנהלי הדף והם יטפלו.')}
          <div class="actions"><button class="btn" data-act="claimback">לנסות שוב</button>
          <button class="btn ghost" data-act="claimnotfound">בקשה למנהלי הדף</button></div>`}
      </section>`;
    return `${titleBlock()}${userBar()}
      <section class="panel">
        <h2>זה הילד/ה שלכם?</h2>
        <form data-form="claimconfirm" class="join">
          <div class="kidopts">${c.matches.map((m, i) => `<label class="kidopt"><input type="radio" name="kid" value="${esc(m.id)}" ${i === 0 ? 'checked' : ''}><span><b>${esc(m.label)}</b><small>${esc(dirName)}${st.dir.year ? ` · ${esc(st.dir.year)}` : ''}</small>${(m.parents || []).length ? `<small>הורים: ${esc(m.parents.join(', '))}</small>` : ''}</span></label>`).join('')}</div>
          <p class="lines hint">${c.role === 'parent' ? 'אחרי האישור תראו את כל הפרטים של הילד/ה.<br>תוכלו להשלים ולעדכן אותם.' : 'בקשה של ילד/ה עוברת לאישור מנהלי הדף.'}</p>
          <div class="actions"><button class="btn">${c.role === 'parent' ? 'כן, זה הילד/ה שלי' : 'כן, זה אני'}</button>
          <button type="button" class="btn ghost" data-act="claimback">לא, חזרה</button></div>
        </form>
      </section>`;
  }

  if (c.step === 'approval') {
    const why = !c.kid ? 'השם לא נמצא ברשימה.<br>מנהלי הדף יבדקו ויוסיפו.'
      : c.already ? 'לא הצלחנו לקשר אותך אוטומטית לילד/ה הזה.<br>מנהלי הדף יבדקו ויאשרו.'
      : c.role !== 'parent' || (st.member && st.member.role !== 'parent') ? 'הצטרפות של ילד/ה מאושרת על ידי מנהלי הדף.'
      : 'בדף הזה כל הצטרפות מאושרת על ידי מנהלי הדף.';
    const who = c.kid ? c.kid.label : `${c.first} ${c.last}`.trim();
    return `${titleBlock()}${userBar()}
      <section class="panel">
        <h2>בקשה לאישור מנהלי הדף</h2>
        <p class="lines">${why}</p>
        <p class="chosen">${c.role === 'parent' ? 'הורה של' : 'ילד/ה'}: <b>${esc(who)}</b></p>
        <form data-form="claimrequest" class="join">
          <label>טלפון נייד<input name="phone" type="tel" dir="ltr" placeholder="05X-XXXXXXX"><small class="hint">כדי שהמנהלת תשלח לכם את הקישור בוואטסאפ.</small></label>
          <label>משהו שיעזור לזהות אתכם<input name="note" placeholder="למשל: אבא של ${esc(c.first || 'הילד')}" data-maxlen="80"></label>
          <button class="btn">שליחת הבקשה</button>
          <button type="button" class="btn ghost" data-act="claimback">חזרה</button>
        </form>
      </section>`;
  }

  return `${titleBlock()}${userBar()}${intro}
  <section class="panel">
    <h2>מה שם הילד/ה שלכם?</h2>
    <p class="lines lead">מקלידים את השם ובוחרים מהרשימה.<br>אחרי הבחירה תאשרו שזה הילד/ה שלכם.</p>
    <form data-form="claimname" class="join">
      <label>שם הילד/ה
        <input name="q" required value="${esc(`${c.first} ${c.last}`.trim())}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="מתחילים להקליד, והילדים בכיתה מופיעים" data-act="claimq" enterkeyhint="search">
      </label>
      <div class="kidopts" id="claimres" aria-live="polite"></div>
      ${st.user.name ? '' : `<label>השם שלכם<input name="yourname" required value="${esc(c.yourname)}" autocomplete="name" placeholder="כדי שנדע מי אתם"></label>`}
      ${st.member ? '' : `<fieldset class="seg">
        <label><input type="radio" name="role" value="parent" ${c.role === 'parent' ? 'checked' : ''}> אני הורה או אפוטרופוס/ית</label>
        <label><input type="radio" name="role" value="viewer" ${c.role === 'viewer' ? 'checked' : ''}> אני ילד/ה בכיתה</label>
      </fieldset>`}
      <button class="btn">המשך</button>
    </form>
  </section>`;
}

// Type-ahead on the name step. The index (names only) is fetched once; typing never re-renders, so the keyboard stays open.
let nameIdxP = null;
const loadNameIdx = () => nameIdxP ||= api.nameIndex(st.dirId).catch(err => { nameIdxP = null; throw err; });
let claimQSeq = 0;
async function claimSearch(text) {
  const box = $('#claimres'); if (!box) return;
  const seq = ++claimQSeq;
  let list;
  try { list = await loadNameIdx(); }
  catch (err) { if (seq === claimQSeq && box.isConnected) box.innerHTML = `<p class="warn">החיפוש עוד לא פעיל בדף הזה (${esc(err.code || 'שגיאה')}). אפשר לכתוב את השם המלא ולהמשיך.</p>`; return; }
  if (seq !== claimQSeq || !box.isConnected) return;
  if (list === null) { box.innerHTML = `<p class="hint">רשימת הכיתה עוד לא הוכנה. אפשר לכתוב את השם המלא ולהמשיך.</p>`; return; }
  const hits = searchNames(list, text);
  const dirName = classLabel(st.dir.title);
  box.innerHTML = hits.map(k => `<button type="button" class="kidopt" data-act="claimpick" data-id="${esc(k.id)}"><span><b>${esc(`${k.first} ${k.last}`.trim())}</b><small>${esc(dirName)}${st.dir.year ? ` · ${esc(st.dir.year)}` : ''}</small></span></button>`).join('')
    || (normLen(text) >= 2 ? `<p class="hint">לא נמצא ילד/ה בשם הזה. אפשר להמשיך ולהוסיף אותו/ה.</p>` : '');
}
const normLen = t => String(t || '').replace(/[\s'"`´׳״\-–—_.,()]/g, '').length;
// Picking a result (or submitting the typed name): look the child up, then show the confirm screen.
async function claimGo(c, kidFromIndex) {
  const parts = c.q.trim().split(/\s+/);
  if (kidFromIndex) { c.first = kidFromIndex.first; c.last = kidFromIndex.last; }
  else { c.first = parts[0] || ''; c.last = parts.slice(1).join(' '); }
  let matches;
  try { matches = await api.findKids(st.dirId, c.first, c.last); }
  catch (err) { if (err.code === 'permission-denied') { toast('החיפוש עוד לא הופעל בדף הזה. נסו שוב מאוחר יותר, או פנו למנהלת הדף'); return; } throw err; }
  if (kidFromIndex) matches = matches.filter(m => m.id === kidFromIndex.id);
  if (kidFromIndex && !matches.length) matches = [{ id: kidFromIndex.id, label: `${kidFromIndex.first} ${kidFromIndex.last}`.trim(), parents: [] }];
  c.matches = matches; c.step = 'confirm'; render();
}

// ---------------- background editor ----------------
// Edits a DRAFT (st.bgDraft) that is painted live as the preview. Nothing is saved until "אישור והחלפה".
const pct = v => `${Math.round(v * 100)}%`;
function bgRepaint() {
  document.querySelectorAll('.doodles').forEach(n => n.remove());
  if (!bgOff()) root.insertAdjacentHTML('afterbegin', doodlesHtml(st.bgDraft, true, st.bgDraft.sel));
}
function bgBar() {
  const d = st.bgDraft; if (!d) return;
  let bar = $('#bgbar'); if (!bar) { bar = document.createElement('div'); bar.id = 'bgbar'; bar.className = 'bgbar'; document.body.append(bar); }
  const cur = cleanBg(d), it = d.sel && doodlesOf(d).find(x => x.id === d.sel);
  bar.innerHTML = `
    <div class="bgtitle"><div><b>עריכת רקע</b><span class="hint">תצוגה מקדימה: שום דבר לא נשמר לפני אישור</span></div>
      <div class="acts"><button type="button" class="btn" data-act="bgsave">אישור והחלפה</button><button type="button" class="btn ghost" data-act="bgcancel">ביטול</button></div></div>
    <div class="setpick">${Object.entries(DOODLE_SETS).map(([k, v]) => `<button type="button" data-act="bgset" data-set="${k}" class="${!d.off && cur.set === k ? 'on' : ''}"><span class="thumbs">${v.items.slice(0, 4).map(i => `<img src="${i.src}" alt="">`).join('')}</span>${esc(v.label)}</button>`).join('')}
      <button type="button" data-act="bgset" data-set="" class="${d.off ? 'on' : ''}">ללא איורים</button></div>
    ${d.off ? '' : `
    <label class="bgsl"><span>שקיפות לכל האיורים (מבטל ערכים נפרדים)</span><input type="range" min="0" max="100" value="${Math.round(d.opacity * 100)}" data-bg="all"><output>${pct(d.opacity)}</output></label>
    <div class="bgsel">${it ? `
      <div class="selhead"><img src="${it.src}" alt="">האיור שנבחר</div>
      <label class="bgsl"><span>שקיפות לאיור הזה</span><input type="range" min="0" max="100" value="${Math.round(it.o * 100)}" data-bg="one"><output>${pct(it.o)}</output></label>
      <label class="inline"><input type="checkbox" data-bg="above" ${it.z ? 'checked' : ''}> מעל הכרטיסים (ברירת המחדל: מאחוריהם)</label>
      <div class="acts">${it.moved ? `<button type="button" class="link" data-act="bgreset">החזרה למקום המקורי</button>` : ''}${it.own ? `<button type="button" class="link" data-act="bgown">שקיפות כמו כולם</button>` : ''}</div>`
    : `<p class="lines hint">גוררים איור כדי להזיז אותו.<br>לחיצה על איור בוחרת אותו, ואז אפשר לשנות לו שקיפות ושכבה.</p>`}</div>`}`;
}
const doodlesOf = d => resolveDoodles({ set: d.set, opacity: d.opacity, items: d.items });
function bgStart() {
  const c = cleanBg(st.dir.bg);
  st.bgDraft = { ...c, items: JSON.parse(JSON.stringify(c.items)), off: st.dir.doodles === false, sel: null };
  $('dialog.admin-dlg')?.close();
  document.body.classList.add('bg-editing');
  bgRepaint(); bgBar();
}
function bgEnd() { st.bgDraft = null; document.body.classList.remove('bg-editing'); $('#bgbar')?.remove(); render(); }
const bgItem = id => (st.bgDraft.items[id] ||= {});
const bgTidy = id => { if (!Object.keys(st.bgDraft.items[id] || {}).length) delete st.bgDraft.items[id]; };
const bgImg = id => document.querySelector(`.doodles img[data-doodle="${id}"]`);

// drag and drop, mouse and touch (pointer events)
let bgDrag = null;
document.addEventListener('pointerdown', e => {
  if (!st.bgDraft) return;
  const img = e.target.closest?.('.doodles img[data-doodle]'); if (!img) return;
  e.preventDefault();
  const r = img.getBoundingClientRect();
  bgDrag = { id: img.dataset.doodle, img, ox: e.clientX - r.left, oy: e.clientY - r.top, moved: false, pid: e.pointerId };
  img.setPointerCapture?.(e.pointerId);
  if (st.bgDraft.sel !== bgDrag.id) { st.bgDraft.sel = bgDrag.id; document.querySelectorAll('.doodles img.sel').forEach(n => n.classList.remove('sel')); img.classList.add('sel'); bgBar(); }
});
document.addEventListener('pointermove', e => {
  if (!bgDrag || e.pointerId !== bgDrag.pid) return;
  const x = Math.min(100, Math.max(-10, (e.clientX - bgDrag.ox) / innerWidth * 100)), y = Math.min(100, Math.max(-5, (e.clientY - bgDrag.oy) / innerHeight * 100));
  bgDrag.img.style.left = `${x}%`; bgDrag.img.style.top = `${y}%`; bgDrag.x = x; bgDrag.y = y; bgDrag.moved = true;
});
const bgDrop = e => {
  if (!bgDrag || e.pointerId !== bgDrag.pid) return;
  const g = bgDrag; bgDrag = null;
  if (g.moved) { Object.assign(bgItem(g.id), { x: Math.round(g.x * 10) / 10, y: Math.round(g.y * 10) / 10 }); bgBar(); }
};
document.addEventListener('pointerup', bgDrop);
document.addEventListener('pointercancel', bgDrop);

// A personal hello above the cards: time of day + the viewer's first name, and whose class this is for them.
// The class name, year and school are the admin's settings; the child's name comes from the viewer's own link.
const hello = h => h < 5 ? 'לילה טוב' : h < 11 ? 'בוקר טוב' : h < 16 ? 'צהריים טובים' : h < 18 ? 'אחר צהריים טובים' : h < 22 ? 'ערב טוב' : 'לילה טוב';
function greetBlock() {
  const first = String(st.user?.name || st.member?.name || '').trim().split(/\s+/)[0] || '';
  const mine = (st.member?.kids || []).map(id => st.kids.find(k => k.id === id)).filter(k => k && !k.deleted).map(k => k.first).filter(Boolean);
  const names = mine.length > 1 ? `${mine.slice(0, -1).join(', ')} ו${mine[mine.length - 1]}` : mine[0] || '';
  const whose = !names ? '' : st.member?.role === 'viewer' ? 'הכיתה שלך' : `הכיתה של ${names}`;
  const cls = String(st.dir?.title || '').trim();
  const sub = [whose, cls].filter(Boolean).join(' · ');
  return `<div class="greet"><b>${esc(hello(new Date().getHours()))}${first ? `, ${esc(first)}` : ''}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
}

function dirView() {
  const q = st.q.trim();
  const all = liveKids();
  const unver = all.filter(k => !k.verified).length;
  const base = isAdmin() && st.onlyUnverified ? all.filter(k => !k.verified) : all;
  const kids = q ? base.filter(k => [fullName(k), ...kidAddresses(k).map(a => a.addr), ...(k.parents || []).map(p => p.name)].join(' ').includes(q)) : base;
  const pend = st.requests.length;
  return `${titleBlock()}${userBar()}${greetBlock()}
  <div class="toolbar">
    <input type="search" class="search" placeholder="חיפוש ילד/ה, הורה או רחוב" value="${esc(st.q)}" data-act="search">
    ${isAdmin() ? `<button class="chip-btn ${pend ? 'alert' : ''}" data-act="admin" data-tab="requests">בקשות${pend ? ` <b>${pend}</b>` : ''}</button>
      <button class="chip-btn ${st.onlyUnverified ? 'on' : ''}" data-act="unverified" title="כרטיסים שאף הורה עוד לא אישר">ממתינים לאישור הורים <b>${unver}</b></button>
      <button class="chip-btn" data-act="admin" data-tab="members">משתמשים</button>
      <button class="chip-btn" data-act="admin" data-tab="roster">רשימת שמות</button>
      <button class="chip-btn" data-act="admin" data-tab="settings">הגדרות</button>
      ${advOn() ? `<button class="chip-btn" data-act="table">📋 טבלה</button>` : ''}
      <button class="chip-btn" data-act="layoutedit" title="עיצוב הכרטיס של כולם">✎ עורך</button>
      <button class="chip-btn" data-act="invite">🔗 קישור להזמנה</button>` : ''}
    ${galleryOn() ? `<button class="chip-btn" data-act="gallery">📷 גלריה</button>` : ''}
    ${fields().birth ? `<button class="chip-btn" data-act="bday" title="לוח שנה מאויר של ימי ההולדת">🎂 ימי הולדת</button>` : ''}
    <button class="chip-btn" data-act="print" title="דף קשר מאויר להדפסה או לשמירה כ-PDF">🖨 הדפסה</button>
    ${canAddKid() ? `<button class="chip-btn add" data-act="add" title="ילד/ה שלא מופיע/ה ברשימה">+ ילד/ה</button>` : ''}
  </div>
  <section class="grid">
    ${kids.map(card).join('') || `<p class="muted">לא נמצאו תוצאות.</p>`}
  </section>
  <section class="list" aria-label="רשימת הילדים">
    ${listSections(kids) || `<p class="muted">לא נמצאו תוצאות.</p>`}
  </section>`;
}

function phoneLine(name, phone, cls = '') {
  if (!phone) return '';
  const ok = phoneOk(phone);
  return `<div class="ph ${cls}">
    ${name ? `<span class="pname">${esc(name)}</span>` : ''}
    <a class="num" href="tel:${digits(phone)}" ${ok ? '' : 'title="נראה שחסרה ספרה במספר"'}>${esc(fmtPhone(phone))}${ok ? '' : ' ⚠️'}</a>
    <span class="acts"><a class="round call" href="tel:${digits(phone)}" aria-label="להתקשר ל${esc(name || 'מספר')}">${I.call}</a><a class="round wa" href="https://wa.me/${intl(phone)}" target="_blank" rel="noopener" aria-label="וואטסאפ ל${esc(name || 'מספר')}">${I.wa}</a></span>
  </div>`;
}

// Phone view: contact-list rows grouped by the first letter of the family name; a tap opens the contact sheet.
function listSections(kids) {
  const groups = [];
  for (const k of kids) {
    const L = (k.last || k.first || '#')[0];
    if (!groups.length || groups.at(-1).L !== L) groups.push({ L, kids: [] });
    groups.at(-1).kids.push(k);
  }
  return groups.map(g => `<div class="sec"><h4>${esc(g.L)}</h4>${g.kids.map(row).join('')}</div>`).join('');
}

function row(k) {
  const f = fields();
  const days = f.birth ? daysToBirthday(k.birth) : null;
  const parents = (k.parents || []).filter(p => p.name).map(p => p.name);
  const sub = [parents.join(' ו'), f.address ? kidAddresses(k).map(a => a.addr.split(',')[0]).join(' | ') : ''].filter(Boolean).join(' · ');
  return `<button class="row" data-act="open" data-id="${k.id}">
    ${f.photo ? `<span class="av">${k.photo ? `<img src="${esc(k.photo)}" alt="" loading="lazy">` : esc((k.first || '?')[0])}</span>` : ''}
    <span class="rtext"><b>${esc(fullName(k))}</b>${days !== null && days <= 14 ? `<i class="bd">${days === 0 ? '🎉 היום' : `🎈 ${days}`}</i>` : ''}<small>${esc(sub)}</small></span>
    ${!k.verified ? `<span class="dot" title="ממתין לאישור ההורים"></span>` : ''}
    <span class="chev" aria-hidden="true">‹</span>
  </button>`;
}

const ageOf = b => { if (!b) return null; const [y, m, d] = b.split('-').map(Number); const n = new Date(); let a = n.getFullYear() - y; if (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d)) a--; return a; };

function contactSheet(k) {
  const f = fields();
  const days = f.birth ? daysToBirthday(k.birth) : null;
  const age = f.birth ? ageOf(k.birth) : null;
  const pr = (label, phone) => phone ? `<div class="crow">
      <div class="cinfo"><span class="clabel">${esc(label)}</span><a class="cnum" href="tel:${digits(phone)}">${esc(fmtPhone(phone))}${phoneOk(phone) ? '' : ' ⚠️'}</a></div>
      <a class="cbtn call" href="tel:${digits(phone)}">${I.call}<span>חיוג</span></a>
      <a class="cbtn wa" href="https://wa.me/${intl(phone)}" target="_blank" rel="noopener">${I.wa}<span>וואטסאפ</span></a>
    </div>` : '';
  const parents = (k.parents || []).filter(p => p.phone || p.name);
  const shots = f.memories ? PHOTO_SLOTS.filter(s => k[s.field]) : [];
  const actions = `${!k.verified && isParentOf(k) ? `<button class="btn wide" data-act="verify" data-id="${k.id}">✓ הפרטים נכונים</button>` : ''}
    ${!k.verified && !isParentOf(k) ? `<p class="hint pad">הפרטים האלה עוד לא אושרו על ידי ההורים.</p>` : ''}
    ${canEdit(k) ? `<button class="btn ghost wide" data-act="edit" data-id="${k.id}">${I.edit} עריכת הפרטים</button>` : ''}`;
  // Custom fields that have an answer (advOn): a plain section under whatever layout the card has.
  // With a designed card, only the fields the designer did not place (and did not delete) are listed here, so nothing shows twice.
  const lay = layout(), placed = lay ? new Set([...L.leavesOf(lay.card.root), ...L.leavesOf(lay.detail.root)].map(b => b.f).concat(lay.deleted)) : null;
  const cxd = advOn() ? F.activeDefs(st.fdoc).filter(d => k.x?.[d.id] !== undefined && k.x[d.id] !== '' && !(placed && placed.has('x:' + d.id))) : [];
  const cx = cxd.length ? `<section class="cgroup cxgroup"><h3>פרטים נוספים</h3>${cxd.map(d => `<div class="cxrow"><span class="clabel">${esc(d.label)}</span><span class="cxval">${F.showHtml(d, k.x[d.id], esc)}</span></div>`).join('')}</section>` : '';
  if (layout()) return openDialog(`${L.sheetHtml(layout(), k, layoutHelpers())}${cx}${actions}`, 'sheet ly');
  const d = openDialog(`
    <div class="sh-head">
      ${f.photo ? `<button class="sh-photo" data-act="photo" data-id="${k.id}" aria-label="הגדלת התמונה">${k.photo ? `<img src="${esc(k.photo)}" alt="">` : `<span class="initials">${esc((k.first || '?')[0])}</span>`}</button>` : ''}
      <h2>${esc(fullName(k))}</h2>
      ${f.birth && k.birth ? `<p class="sh-birth">🎈 ${fmtBirth(k.birth)}${age !== null ? ` · גיל ${age}` : ''}${days !== null && days <= 14 ? ` · <b>${days === 0 ? 'יום הולדת היום!' : `יום הולדת בעוד ${days} ימים`}</b>` : ''}</p>` : ''}
    </div>
    ${f.kidPhone && k.kidPhone ? `<section class="cgroup"><h3>הנייד של ${esc(k.first)}</h3>${pr(k.first, k.kidPhone)}</section>` : ''}
    ${parents.length ? `<section class="cgroup"><h3>הורים</h3>${parents.map(p => pr([p.role, p.name].filter(Boolean).join(' '), p.phone) || `<div class="crow"><div class="cinfo"><span class="clabel">${esc([p.role, p.name].filter(Boolean).join(' '))}</span></div></div>`).join('')}</section>` : ''}
    ${f.address && kidAddresses(k).length ? `<section class="cgroup"><h3>${kidAddresses(k).length > 1 ? 'כתובות' : 'כתובת'}</h3>${kidAddresses(k).map(a => `<a class="caddr" href="${mapsUrl(a.addr, st.dir.city)}" target="_blank" rel="noopener">${I.house}<span>${a.label ? `<b>${esc(a.label)}:</b> ` : ''}${esc(a.addr)}</span><em>פתיחה במפות ›</em></a>`).join('')}</section>` : ''}
    ${shots.length ? `<section class="cgroup"><h3>תמונות משנים קודמות</h3><div class="shots">${shots.map(s => `
      <div class="shot"><button data-act="slotview" data-id="${k.id}" data-slot="${s.slot}" aria-label="${esc(s.label)} של ${esc(fullName(k))}"><img src="${esc(k[s.field])}" alt=""></button><span>${esc(s.short)}</span></div>`).join('')}</div></section>` : ''}
    ${cx}
    ${actions}
  `, 'sheet');
  return d;
}

function card(k) {
  const f = fields();
  const days = f.birth ? daysToBirthday(k.birth) : null;
  const bday = days === 0 ? `<span class="bday">🎉 יום הולדת היום!</span>` : days !== null && days <= 14 ? `<span class="bday">🎈 יום הולדת בעוד ${days} ימים</span>` : '';
  const parents = (k.parents || []).filter(p => p.name || p.phone);
  const ads = f.address ? kidAddresses(k) : [];
  if (layout()) return L.cardHtml(layout(), k, layoutHelpers(), { extras: `${canEdit(k) ? `<button class="editbtn" data-act="edit" data-id="${k.id}" aria-label="עריכת ${esc(fullName(k))}">${I.edit}</button>` : ''}${!k.verified ? `<span class="flag">ממתין לאישור ההורים</span>` : ''}` });
  return `<article class="card">
    ${canEdit(k) ? `<button class="editbtn" data-act="edit" data-id="${k.id}" aria-label="עריכת ${esc(fullName(k))}">${I.edit}</button>` : ''}
    ${!k.verified ? `<span class="flag">ממתין לאישור ההורים</span>` : ''}
    ${f.photo ? `<button class="photo" data-act="photo" data-id="${k.id}" aria-label="התמונה של ${esc(fullName(k))}">${k.photo ? `<img src="${esc(k.photo)}" alt="" loading="lazy">` : `<span class="initials">${esc((k.first || '?')[0])}</span>`}</button>` : ''}
    <h3>${esc(fullName(k))}</h3>
    <div class="bdslot">${bday}</div>
    ${f.birth && k.birth ? `<div class="birth">${I.balloon}<span>${fmtBirth(k.birth)}</span>${I.balloon}</div>` : ''}
    ${f.address ? (ads.length ? `<div class="addrs ${ads.length > 1 ? 'multi' : ''}">${ads.map(a => `<a class="addr" href="${mapsUrl(a.addr, st.dir.city)}" target="_blank" rel="noopener">${I.house}<span>${a.label ? `<b>${esc(a.label)}:</b> ` : ''}${esc(a.addr)}</span></a>`).join('')}</div>` : `<div class="addrs empty"></div>`) : ''}
    ${f.kidPhone ? (k.kidPhone ? `<div class="kidphone"><span class="mob">${I.mobile}</span>${phoneLine('', k.kidPhone)}</div>` : `<div class="kidphone empty"><span class="mob">${I.mobile}</span></div>`) : ''}
    ${parents.length ? `<div class="parents">${parents.map(p => phoneLine([p.role, p.name].filter(Boolean).join(' '), p.phone)).join('')}</div>` : ''}
  </article>`;
}

// ---------------- dialogs ----------------
function openDialog(html, cls = '') {
  const d = document.createElement('dialog');
  d.className = cls;
  d.innerHTML = `<button class="x" data-act="close" aria-label="סגירה">×</button>${html}`;
  document.body.append(d);
  d.addEventListener('close', () => { d.remove(); if (st.dir) applyTheme(); });   // an unsaved colour preview goes back to the saved one
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  wireTextFields(d);   // every [data-maxlen] field gets its counter and print filtering
  d.showModal();
  return d;
}

// One optional photo slot in the edit form. The thumbnail on the kid document is what it shows.
const slotBox = (s, k) => `<div class="slot" data-slot="${s.slot}">
  <button type="button" class="photo" data-act="dlgslot" data-slot="${s.slot}" aria-label="${esc(s.label)}">
    ${k[s.field] ? `<img src="${esc(k[s.field])}" alt="">` : `<span class="initials">+</span>`}</button>
  <b>${esc(s.label)}</b>
  <button type="button" class="link danger" data-act="delslot" data-slot="${s.slot}" ${k[s.field] ? '' : 'hidden'}>הסרה</button>
</div>`;

// opts.request: a parent adding a child who is not on the list yet. The details go to the admins as a request (nothing is
// created until they approve), so the form is the same one, minus the extra photo slots, which need a saved card.
function kidDialog(k, opts = {}) {
  const f = fields();
  const isNew = !k;
  const asReq = !!opts.request;
  const direct = asReq && newKidSelf() && !opts.force;   // created at once, versus sent to the managers
  k = k || { first: opts.first || '', last: opts.last || '', bookName: '', gender: '', birth: '', address: '', kidPhone: '', parents: [{ role: 'אמא', name: '', phone: '' }, { role: 'אבא', name: '', phone: '' }], parentEmails: [] };
  // Offered pre-filled from the name, for the parent to confirm or correct.
  const bookName = k.bookName || fullName(k);
  // Who may edit is the admin's to set: an email typed here (or already linked) lets that account edit the card.
  // Everyone else sees an email that is already on the row, read-only.
  const admin = isAdmin();
  const sep = separateAddr(k);
  const rows = (k.parents || []).map(p => ({ ...p }));
  if (admin) {
    // Accounts on the card's editor list that match no row (e.g. a parent who linked themself) get a row of their own, so nothing is lost.
    const have = new Set(rows.map(p => (p.email || '').toLowerCase()).filter(Boolean));
    for (const e of k.parentEmails || []) if (!have.has(e)) { rows.push({ role: '', name: '', phone: '', email: e, _acct: true }); have.add(e); }
  }
  // Relation shown before the name: אמא, אבא, "אחר" (free text, e.g. סבתא, אבא שני), or nothing at all (just the name).
  const pRow = (p = {}) => { const other = !!p.role && !['אמא', 'אבא'].includes(p.role); return `<div class="prow ${p._acct ? 'acct' : ''}">
    <select name="prole" aria-label="קרבה">${[['אמא', 'אמא'], ['אבא', 'אבא'], ['__other', 'אחר…'], ['', 'בלי תואר']].map(([r, l]) => `<option value="${r}" ${(other ? '__other' : p.role || '') === r ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <input name="pname" placeholder="שם" value="${esc(p.name || '')}">
    <input name="pphone" type="tel" placeholder="נייד" value="${esc(p.phone || '')}" dir="ltr">
    ${!admin && p.email ? '' : `<button type="button" class="link danger" data-act="delprow" aria-label="הסרה">✕</button>`}
    ${admin || p.email ? `<input class="pmail" name="pemail" type="email" placeholder="${admin ? 'מייל (נותן הרשאת עריכה)' : ''}" value="${esc(p.email || '')}" dir="ltr" ${admin ? '' : 'readonly'} autocomplete="off">` : ''}
    <input class="prole2" name="prole2" placeholder="למשל סבתא" aria-label="קרבה, בחירה חופשית" value="${esc(other ? p.role : '')}" data-maxlen="14" ${other ? '' : 'hidden'}>
    ${f.address ? `<input class="paddr" name="paddr" placeholder="כתובת של ${esc(p.role || 'ההורה')}" value="${esc(p.address || '')}" data-maxlen="60">` : ''}</div>`; };
  const d = openDialog(`
    <h2>${asReq ? `הוספת ${esc(opts.first || 'הילד/ה')} לדף הקשר` : isNew ? 'הוספת ילד/ה' : `עריכת ${esc(fullName(k))}`}</h2>
    ${asReq ? `<p class="hint">${direct ? 'אחרי השמירה הילד/ה נכנס/ת לדף ואתם רואים את הכיתה.' : 'הפרטים נשלחים למנהלי הדף. אחרי האישור הילד/ה נכנס/ת לדף, ואתם רואים את הכיתה.'} אפשר למלא כמה שיש עכשיו ולהשלים אחר כך.</p>` : ''}
    <form data-form="kid" class="${sep ? 'sepaddr' : ''}" data-id="${isNew ? '' : k.id}" ${asReq ? `data-mode="request" ${direct ? 'data-direct="1"' : ''}` : ''}>
      ${f.photo ? `<div class="photoedit"><button type="button" class="photo" data-act="dlgphoto" aria-label="בחירת תמונה">${k.photo ? `<img src="${esc(k.photo)}" alt="">` : `<span class="initials">+</span>`}</button>
        <div><button type="button" class="btn ghost" data-act="dlgphoto">${k.photo ? 'החלפה / מיקום וזום' : 'בחירת תמונה'}</button>
        ${k.photo ? `<button type="button" class="link danger" data-act="delphoto">הסרת התמונה</button>` : ''}</div>
        <input type="hidden" name="photo" value="${esc(k.photo || '')}"></div>` : ''}
      <div class="grid2">
        <label>שם פרטי<input name="first" required value="${esc(k.first)}" data-maxlen="24"></label>
        <label>שם משפחה<input name="last" value="${esc(k.last)}" data-maxlen="24"></label>
        ${f.bookName ? `<label class="span2">השם המלא, בדיוק כפי שצריך להיכתב
          <input name="bookName" value="${esc(bookName)}" data-maxlen="${BOOKNAME_MAX}" ${k.bookName ? '' : 'data-mirror="1"'}>
          <small class="hint">כך הוא ייכתב בכל דף מודפס שיֵצא מהכיתה. ברירת המחדל היא השם הפרטי ושם המשפחה.</small></label>` : ''}
        ${f.birth ? `<label>תאריך לידה<input type="date" name="birth" value="${esc(k.birth)}"></label>` : ''}
        ${f.gender ? `<label>מגדר (לא חובה)<select name="gender"><option value="">לא מציינים</option>${GENDERS.map(([v, l, p]) => `<option value="${v}" ${k.gender === v ? 'selected' : ''}>${l} (${p})</option>`).join('')}</select></label>` : ''}
        ${f.kidPhone ? `<label>הנייד של הילד/ה<input type="tel" name="kidPhone" value="${esc(k.kidPhone)}" dir="ltr" placeholder="אם יש"></label>` : ''}
        ${f.address ? `<label class="span2 sharedaddr">כתובת<input name="address" value="${esc(k.address)}" placeholder="רחוב ומספר, יישוב" data-maxlen="60"></label>
        <label class="span2 chk"><input type="checkbox" name="sameaddr" ${sep ? '' : 'checked'}> כתובת אחת למשפחה<small class="hint">אם ההורים גרים בכתובות שונות, מכבים וממלאים כתובת לכל הורה.</small></label>` : ''}
      </div>
      ${asReq || !advOn() || !F.activeDefs(st.fdoc).length ? '' : `<fieldset class="cxset"><legend>פרטים נוספים</legend><div class="grid2">${F.activeDefs(st.fdoc).map(d => admin || d.parentEdit ? F.inputHtml(d, k.x?.[d.id], esc) : `<div class="cx ro"><span>${esc(d.label)}</span><b>${esc(F.showText(d, k.x?.[d.id], { region: st.fdoc.region })) || '—'}</b><small class="hint">רק מנהלות משנות</small></div>`).join('')}</div></fieldset>`}
      ${f.memories && !asReq ? `<fieldset class="memories">
        <legend>תמונות משנים קודמות</legend>
        <p class="hint">נשמור אותן לספר המחזור בכיתה ו׳.</p>
        <div class="slots">${PHOTO_SLOTS.map(s => slotBox(s, k)).join('')}</div>
      </fieldset>` : ''}
      <p class="lbl">הורים</p>
      <div class="prows">${rows.map(pRow).join('')}</div>
      <button type="button" class="link" data-act="addprow">+ הוספת הורה</button>
      ${admin ? `<p class="hint">מייל בשורת הורה נותן לו הרשאה לערוך את הכרטיס. מחיקת המייל מסירה את ההרשאה.</p>` : ''}
      ${asReq && !direct ? `<label>הנייד שלכם<input name="reqphone" type="tel" dir="ltr" placeholder="05X-XXXXXXX"><small class="hint">כדי שהמנהלת תשלח לכם את הקישור בוואטסאפ.</small></label>` : ''}
      <div class="dlg-actions">
        <button class="btn">${asReq ? (direct ? 'הוספה' : 'שליחה לאישור') : 'שמירה'}</button>
        ${isNew ? '' : `<button type="button" class="btn ghost danger" data-act="softdel" data-id="${k.id}">${isAdmin() ? 'הסרה מהכיתה (ילד/ה עזב/ה)' : 'מחיקת הכרטיס'}</button>`}
      </div>
    </form>`, 'kid-dlg');
  d._pRow = pRow;
  d.addEventListener('change', e => {   // "אחר…" opens the free text for the relation
    if (e.target.name !== 'prole') return;
    const t = e.target.closest('.prow').querySelector('.prole2'), on = e.target.value === '__other';
    t.hidden = !on; if (on) t.focus(); else t.value = '';
  });
  F.wireInputs(d);
}

function adminDialog(tab) {
  st.adminTab = tab;
  const d = openDialog(`<header class="dlg-head"><h2>ניהול הדף</h2><p class="hint">${esc(classLabel(st.dir.title))}${st.dir.year ? ` · ${esc(st.dir.year)}` : ''}</p></header><div class="tabs">${[['requests', 'בקשות'], ['recent', 'הצטרפו לאחרונה'], ['members', 'משתמשים'], ['roster', 'רשימת שמות'], ['settings', 'הגדרות'], ...(advOn() ? [['fields', 'שדות מותאמים']] : []), ['blocked', 'חסומים'], ['trash', 'סל מחזור']]
    .map(([k, l]) => `<button data-act="tab" data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div class="tabbody"></div>`, 'admin-dlg');
  fillAdmin(d);
}

// The invitation the admin sends by hand. Nothing is sent from here: these only build a WhatsApp link and a mailto,
// and she presses them herself. (No Blaze plan means no automatic sending, by design.)
// What a linked parent writes when they confirm or change their child's card.
const verifyPatch = () => ({ verified: true, verifiedAt: new Date().toISOString(), verifiedBy: st.user.email });
// Remove from the directory, unlink from every card, cancel pending requests and put the address on the block list.
const blockAddr = email => api.blockEmail(st.dirId, email, {
  kidIds: st.kids.filter(k => (k.parentEmails || []).includes(email)).map(k => k.id),
  requestIds: st.requests.filter(r => r.email === email).map(r => r.id),
}, st.user);
// A request's newKid comes from someone not yet approved: only known fields, plain strings, a real JPEG data URL, bounded sizes.
const cleanNewKid = nk => {
  const s = (v, n) => sanitizeText(String(v ?? '')).slice(0, n);
  return {
    first: s(nk.first, 24), last: s(nk.last, 24), bookName: s(nk.bookName, BOOKNAME_MAX), gender: ['f', 'm', 'x'].includes(nk.gender) ? nk.gender : '',
    birth: /^\d{4}-\d{2}-\d{2}$/.test(nk.birth || '') ? nk.birth : '', address: s(nk.address, 60), kidPhone: s(nk.kidPhone, 20),
    parents: (Array.isArray(nk.parents) ? nk.parents : []).slice(0, 4).map(p => ({ role: s(p?.role, 14), name: s(p?.name, 24), phone: s(p?.phone, 20), ...(p && 'address' in p ? { address: s(p.address, 60) } : {}) })),
    photo: typeof nk.photo === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(nk.photo) && nk.photo.length < 300000 ? nk.photo : '',
  };
};
const newKidPreview = k => `<div class="newkid">${k.photo ? `<img src="${k.photo}" alt="">` : ''}<div>
  ${[k.birth && `יום הולדת: ${fmtBirth(k.birth)}`, k.address && `כתובת: ${esc(k.address)}`, k.kidPhone && `נייד הילד/ה: ${esc(fmtPhone(k.kidPhone))}`,
    ...k.parents.filter(p => p.name || p.phone).map(p => `${esc(p.role || 'הורה')}: ${esc(p.name)} ${esc(fmtPhone(p.phone))}`)].filter(Boolean).join('<br>') || '<span class="muted">רק השם</span>'}</div></div>`;
const inviteText = m => {
  const names = m.kidNames || (m.kids || []).map(id => { const k = st.kids.find(x => x.id === id); return k ? fullName(k) : ''; }).filter(Boolean);
  return `שלום${m.name ? ' ' + m.name : ''}, אישרתי את הצטרפותך לדף הקשר של ${classLabel(st.dir.title)}${names.length ? ` (${names.join(', ')})` : ''}.\nאפשר להיכנס, להשלים את הפרטים ולערוך אותם כאן:\n${dirUrl(st.dirId)}`;
};
const notifyBtns = m => {
  const text = inviteText(m);
  const wa = `https://wa.me/${m.phone ? intl(m.phone) : ''}?text=${encodeURIComponent(text)}`;
  const mail = `mailto:${m.email}?subject=${encodeURIComponent('הצטרפות לדף הקשר של ' + classLabel(st.dir.title))}&body=${encodeURIComponent(text)}`;
  return `<div class="notify">
    <a class="btn wa" href="${wa}" target="_blank" rel="noopener">${I.wa} שלחי בוואטסאפ${m.phone ? '' : ' (תבחרי איש קשר)'}</a>
    <a class="btn ghost" href="${mail}">✉ שלחי במייל</a>
    <button type="button" class="link" data-act="copyinvite" data-email="${esc(m.email)}">העתקת ההודעה</button></div>`;
};

function fillAdmin(d = $('dialog.admin-dlg')) {
  if (!d) return;
  d.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === st.adminTab));
  const rq = d.querySelector('.tabs [data-tab=requests]'); if (rq) rq.innerHTML = `בקשות${st.requests.length ? ` <b>${st.requests.length}</b>` : ''}`;
  const body = $('.tabbody', d);
  const kids = liveKids();
  const kidChips = (name, sel = []) => `<div class="chips pick">${kids.map(k => `<label><input type="checkbox" name="${name}" value="${k.id}" ${sel.includes(k.id) ? 'checked' : ''}><span>${esc(fullName(k))}</span></label>`).join('')}</div>`;
  const joinedTag = m => { const ms = tsMs(m.addedAt); return ` <span class="tag">${m.self ? 'התחבר/ה לבד' : m.role === 'admin' ? 'מנהל/ת' : 'אושר/ה'}${ms ? ' · ' + new Date(ms).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' }) : ''}</span>`; };
  const kidsOf = email => kids.filter(k => (k.parentEmails || []).includes(email));
  const t = st.adminTab;
  if (t === 'requests') {
    const done = st.approved.map((m, i) => `
      <div class="req done"><div class="who"><b>${esc(m.name || m.email)}</b> אושר/ה ✓</div>
        ${lines('עכשיו שולחים לו/ה את הקישור.', 'שום הודעה לא נשלחת לבד: את לוחצת בעצמך.')}
        ${notifyBtns(m)}
        <button class="link" data-act="dismissapproved" data-i="${i}">סיימתי, להסתיר</button></div>`).join('');
    body.innerHTML = done + (st.requests.length ? st.requests.map(r => {
      const asked = (r.kids || []).map(id => kids.find(k => k.id === id)).filter(Boolean);
      const taken = asked.filter(k => (k.parentEmails || []).length);
      return `
      <form class="req" data-form="approve" data-id="${esc(r.id)}">
        <div class="who"><b>${esc(r.name || r.email)}</b> <span dir="ltr">${esc(r.email)}</span>${r.phone ? ` · <span dir="ltr">${esc(fmtPhone(r.phone))}</span>` : ''}</div>
        ${r.note ? `<p class="note">"${esc(r.note)}"</p>` : ''}
        ${taken.length ? `<p class="warn">הורה נוסף: ל${esc(taken.map(fullName).join(', '))} כבר מקושר ${esc(taken.flatMap(k => k.parentEmails).join(', '))}.<br>כדאי לוודא שהבקשה באמת ממשפחה.</p>` : ''}
        <label class="inline">תפקיד <select name="role">${['parent', 'viewer', 'admin'].map(x => `<option value="${x}" ${(r.role === x) ? 'selected' : ''}>${ROLE_HE[x]}</option>`).join('')}</select></label>
        <p class="lbl">מקושר/ת לכרטיס של:</p>${kidChips('kid', r.kids || [])}
        ${r.newKid ? newKidPreview(cleanNewKid(r.newKid)) + `<label class="inline"><input type="checkbox" name="mknew" checked> השם לא נמצא ברשימה. ליצור כרטיס חדש: <b>${esc(r.newKid.first)} ${esc(r.newKid.last)}</b></label>` : ''}
        <div class="dlg-actions"><button class="btn">אישור</button><button type="button" class="btn ghost danger" data-act="reject" data-id="${esc(r.id)}">דחייה</button><button type="button" class="link danger" data-act="rejectblock" data-id="${esc(r.id)}">דחייה וחסימה</button></div>
      </form>`; }).join('') : (done ? '' : `<div class="empty"><b>אין בקשות ממתינות</b><span>כשמישהו יבקש להצטרף, זה יופיע כאן.</span></div>`));
  } else if (t === 'members') {
    const ms = [...st.members].sort((a, b) => (a.role > b.role ? 1 : -1) || (a.name || '').localeCompare(b.name || '', 'he'));
    body.innerHTML = `
      <form class="addmember" data-form="addmember">
        <p class="lbl">הוספה ידנית (אישור מראש לפי מייל)</p>
        <div class="row"><input type="email" name="email" required placeholder="מייל" dir="ltr">
        <select name="role">${['parent', 'viewer', 'admin'].map(x => `<option value="${x}">${ROLE_HE[x]}</option>`).join('')}</select>
        <select name="kid"><option value="">— ילד/ה —</option>${kids.map(k => `<option value="${k.id}">${esc(fullName(k))}</option>`).join('')}</select>
        <button class="btn">הוספה</button></div>
      </form>
      <ul class="members">${ms.map(m => `<li>
        <div class="who"><b>${esc(m.name || '')}</b> <span dir="ltr">${esc(m.email)}</span>${joinedTag(m)}</div>
        ${m.email === st.user.email ? `<span class="tag" title="אי אפשר לשנות תפקיד לעצמך">${ROLE_HE[m.role]} · זה את/ה</span>` : `<select data-act="setrole" data-email="${esc(m.email)}">${['parent', 'viewer', 'admin'].map(x => `<option value="${x}" ${m.role === x ? 'selected' : ''}>${ROLE_HE[x]}</option>`).join('')}</select>`}
        <div class="linked">${kidsOf(m.email).map(k => `<span class="tag">${esc(fullName(k))}<button data-act="unlink" data-email="${esc(m.email)}" data-id="${k.id}" aria-label="ניתוק">×</button></span>`).join('')}
          <select data-act="link" data-email="${esc(m.email)}"><option value="">+ קישור לילד/ה</option>${kids.filter(k => !kidsOf(m.email).includes(k)).map(k => `<option value="${k.id}">${esc(fullName(k))}</option>`).join('')}</select></div>
        ${m.email === st.user.email ? '' : `<details class="inv"><summary>הודעת כניסה</summary>${notifyBtns(m)}</details>`}
        ${m.email === st.user.email ? '' : `<span class="mact"><button class="link danger" data-act="rmmember" data-email="${esc(m.email)}">הסרה</button> <button class="link danger" data-act="block" data-email="${esc(m.email)}">חסימה</button></span>`}
      </li>`).join('')}</ul>`;
  } else if (t === 'recent') {
    const recent = [...st.members].filter(m => m.email !== st.user.email).sort((a, b) => tsMs(b.addedAt) - tsMs(a.addedAt)).slice(0, 15);
    body.innerHTML = `<p class="lines lead">מי נכנס לאחרונה, ואיך.<br>אם משהו נראה לא נכון: ניתוק מהילד/ה, הסרה או חסימה.</p>
      <ul class="members">${recent.map(m => `<li>
        <div class="who"><b>${esc(m.name || '')}</b> <span dir="ltr">${esc(m.email)}</span>${joinedTag(m)}</div>
        <div class="linked">${kidsOf(m.email).map(k => `<span class="tag">${esc(fullName(k))}<button data-act="unlink" data-email="${esc(m.email)}" data-id="${k.id}" aria-label="ניתוק">×</button></span>`).join('') || '<span class="muted">לא מקושר/ת לילד/ה</span>'}</div>
        <span class="mact"><button class="link danger" data-act="rmmember" data-email="${esc(m.email)}">הסרה</button> <button class="link danger" data-act="block" data-email="${esc(m.email)}">חסימה</button></span>
      </li>`).join('') || '<li class="muted">עוד אין משתמשים.</li>'}</ul>`;
  } else if (t === 'blocked') {
    body.innerHTML = `<p class="lines lead">כתובת חסומה לא יכולה להצטרף, לשלוח בקשה או לחפש בדף.<br>החשבון עצמו (Google או סיסמה) נשאר קיים, כי מחיקתו דורשת שרת בתשלום.<br>בלי חברות בדף אין לו שום גישה.</p>
      <form class="addmember" data-form="blockemail"><div class="row"><input type="email" name="email" required placeholder="מייל לחסימה" dir="ltr"><button class="btn">חסימה</button></div></form>
      <ul class="members">${st.blockedList.map(b => `<li><div class="who"><span dir="ltr">${esc(b.email)}</span></div><button class="link" data-act="unblock" data-email="${esc(b.email)}">ביטול חסימה</button></li>`).join('') || '<li class="empty"><b>אין כתובות חסומות</b></li>'}</ul>`;
  } else if (t === 'roster') {
    const unclaimed = kids.filter(k => !(k.parentEmails || []).length);
    body.innerHTML = `
      <div class="stats">
        <div class="stat"><b>${kids.length}</b><span>ילדים בדף</span></div>
        <div class="stat"><b>${kids.length - unclaimed.length}</b><span>עם הורה מקושר</span></div>
        <div class="stat ${unclaimed.length ? 'warnstat' : ''}"><b>${unclaimed.length}</b><span>מחכים להורה</span></div>
      </div>
      <form class="bcard" data-form="roster">
        <h3>הוספת ילדים מרשימה</h3>
        <p class="lines lead">מדביקים את הרשימה מהמורה.<br>שם אחד בכל שורה: שם פרטי ואז שם משפחה.<br>נוצרים כרטיסים ריקים, ושמות שכבר קיימים מדולגים.</p>
        <textarea name="names" rows="5" placeholder="שם פרטי שם משפחה&#10;שם פרטי שם משפחה"></textarea>
        <button class="btn">הוספה לרשימה</button>
        <p class="lines hint">בכניסה הראשונה הורה מקליד את שם הילד/ה ובוחר מהתוצאות.<br>שם הילד/ה (בלי פרטים נוספים) נראה לכל מי שנכנס עם חשבון מאומת, עד שהוא/היא מקושר/ת.</p>
      </form>
      ${unclaimed.length ? `<div class="bcard"><h3>מחכים להורה</h3><div class="chips">${unclaimed.map(k => `<span class="tag">${esc(fullName(k))}</span>`).join('')}</div></div>` : ''}`;
  } else if (t === 'settings') {
    const s = st.dir.settings || {}, f = fields();
    body.innerHTML = `<form data-form="settings" class="grid2">
      <label>שם הכיתה<input name="title" required value="${esc(st.dir.title)}"></label>
      <label>שנת לימודים<input name="year" value="${esc(st.dir.year || '')}"></label>
      <label>בית ספר<input name="school" value="${esc(st.dir.school || '')}"></label>
      <label>יישוב (לקישורי מפה)<input name="city" value="${esc(st.dir.city || '')}"></label>
      <fieldset class="span2 optset colors"><legend>צבע רקע</legend>
        <div class="swatches" role="radiogroup" aria-label="צבע רקע">${Object.entries(COLORS).map(([k, l]) => `<label class="sw-opt"><input type="radio" name="color" value="${k}" ${(st.dir.color || 'sky') === k ? 'checked' : ''}><span class="sw" data-sw="${k}" aria-hidden="true"><i></i></span><b>${l}</b></label>`).join('')}</div>
        <p class="lines hint">הרקע של הדף משתנה מיד כשבוחרים.<br>הוא נשמר רק אחרי ״שמירת הגדרות״. סגירה בלי שמירה מחזירה את הצבע הקודם.</p>
      </fieldset>
      <fieldset class="span2 optset"><legend>איורי רקע</legend>
        <label class="inline"><input type="checkbox" name="doodles" ${st.dir.doodles !== false ? 'checked' : ''}> הצגת איורים ברקע</label>
        <p class="lines hint">בוחרים סט איורים, גוררים כל איור למקום אחר וקובעים שקיפות.<br>רואים תצוגה מקדימה בעמוד, ורק אחרי אישור הרקע מוחלף.</p>
        <div><button type="button" class="btn ghost" data-act="bgedit">עריכת הרקע בעמוד</button></div>
      </fieldset>
      <fieldset class="span2 optset"><legend>איך הורה מתחבר לילד/ה שלו</legend>
        <label class="opt"><input type="radio" name="claimMode" value="self" ${(s.claimMode || 'self') === 'self' ? 'checked' : ''}><span><b>כל מי שיש לו את הקישור מתחבר לבד</b><small>בוחר את הילד/ה, מאשר, ומקושר מיד, גם הורה שני.<br>אם נכנס מישהו שלא אמור, מסירים אותו בלשונית ״הצטרפו לאחרונה״.</small></span></label>
        <label class="opt"><input type="radio" name="claimMode" value="approve" ${s.claimMode === 'approve' ? 'checked' : ''}><span><b>כל הורה מחכה לאישור (הכי סגור)</b><small>שום קישור לא נוצר בלי אישור שלכם.</small></span></label>
      </fieldset>
      <fieldset class="span2 optset"><legend>מי יכול להוסיף ילד/ה שלא מופיע/ה ברשימה</legend>
        <label class="opt"><input type="checkbox" name="addParents" ${addParentsOn() ? 'checked' : ''}><span><b>הורים</b><small>בכפתור ״+ ילד/ה״ ובמסך ״לא מצאתי את הילד/ה״.</small></span></label>
        <label class="opt"><input type="checkbox" name="addStudents" ${addStudentsOn() ? 'checked' : ''}><span><b>תלמידים</b><small>חשבון של ילד/ה. ההוספה תמיד מחכה לאישור שלכם.</small></span></label>
        <p class="lines hint">בלי סימון: רק מנהלות מוסיפות. מנהלות תמיד יכולות.</p>
        <div class="subopt">
          <p class="lbl">כשהורה מוסיף</p>
          <label class="opt"><input type="radio" name="newKidMode" value="approve" ${s.newKidMode !== 'self' ? 'checked' : ''}><span><b>ההוספה מחכה לאישור שלכם</b><small>הפרטים מגיעים אליכם בלשונית ״בקשות״.</small></span></label>
          <label class="opt"><input type="radio" name="newKidMode" value="self" ${s.newKidMode === 'self' ? 'checked' : ''}><span><b>ההורה מוסיף ללא אישור</b><small>הכרטיס נוצר מיד והילד/ה נכנס/ת לכיתה.<br>כרטיס שנוסף בטעות מוחקים בסל.<br>עובד רק כשההתחברות לבד פתוחה.</small></span></label>
        </div>
      </fieldset>
      <fieldset class="span2 optset"><legend>עריכה על ידי הילדים</legend>
        <label class="opt"><input type="radio" name="kidsEdit" value="no" ${s.kidsEdit !== true ? 'checked' : ''}><span><b>הילדים רק צופים</b><small>את הפרטים עורכים ההורים והמנהלות.</small></span></label>
        <label class="opt"><input type="radio" name="kidsEdit" value="yes" ${s.kidsEdit === true ? 'checked' : ''}><span><b>ילד/ה יכול/ה לערוך את הכרטיס של עצמו/ה</b><small>רק מי שמקושר/ת לכרטיס הזה.</small></span></label>
      </fieldset>
      <fieldset class="span2 optset"><legend>שדות מותאמים וטבלת תלמידים</legend>
        <label class="inline"><input type="checkbox" name="advOn" ${advOn() ? 'checked' : ''}> הפעלת שדות מותאמים וטבלת תלמידים</label>
        <p class="lines hint">שדות נוספים בכרטיס (טלפון, תאריך, בחירה מרשימה ועוד), וטבלה למנהלות עם עריכה, היסטוריית שינויים וביטול.<br>להפעיל רק אחרי שהכללים החדשים פורסמו.</p>
      </fieldset>
      <fieldset class="span2 optset"><legend>גלריית תמונות</legend>
        <label class="inline"><input type="checkbox" name="galleryOn" ${s.galleryOn === true ? 'checked' : ''}> הפעלת הגלריה</label>
        <p class="lines hint">הורים מקושרים מעלים תמונות לאלבומים, וכל מי שמקושר לכיתה רואה ומוריד.<br>מנהלות מסתירות, מוחקות ומסדרות הכול.<br>להפעיל רק אחרי שהכללים החדשים פורסמו.</p>
      </fieldset>
      <fieldset class="span2 optset"><legend>שדות בכרטיס</legend><div class="checks">
        ${FIELD_DEFS.map(([k, l]) => `<label class="inline"><input type="checkbox" name="f_${k}" ${f[k] ? 'checked' : ''}> ${l}</label>`).join('')}
      </div></fieldset>
      <button class="btn span2">שמירת הגדרות</button>
    </form>`;
  } else if (t === 'trash') {
    const del = st.kids.filter(k => k.deleted);
    body.innerHTML = del.length ? `<ul class="members">${del.map(k => `<li><div class="who"><b>${esc(fullName(k))}</b> <span>נמחק על ידי ${esc(k.deletedBy || '')}</span></div>
      <button class="btn ghost" data-act="restore" data-id="${k.id}">שחזור</button><button class="link danger" data-act="harddel" data-id="${k.id}">מחיקה לצמיתות</button></li>`).join('')}</ul>`
      : `<div class="empty"><b>הסל ריק</b><span>כרטיס שנמחק מופיע כאן ואפשר לשחזר אותו.</span></div>`;
  } else if (t === 'fields') FU.paint();
  wireTextFields(body);
}

// ---------------- change log, undo, removal (admins) ----------------
// Every change an admin makes to a card goes through adminSave(): the change and its history entry are written together (see api.saveKidLogged).
// A parent's own edit is not logged: only an admin may write history, and the rules say so.
async function adminSave(kidId, patch, action = 'edit', meta = null, opts = {}) {
  const k = st.kids.find(x => x.id === kidId);
  if (opts.restore) patch = { ...patch, noSelfClaim: false };
  const d = H.diffPatch(k, patch);
  if (!d.keys.length && !d.photo) { await api.saveKid(st.dirId, kidId, patch, st.user); return null; }
  const entry = { action, kidName: fullName(k), before: d.before, after: d.after, ...(d.photo ? { photo: true } : {}), ...(meta ? { meta } : {}) };
  const id = await api.saveKidLogged(st.dirId, kidId, patch, entry, st.user);
  if (!opts.noUndo) {
    const defs = st.fdoc.defs;
    const what = action === 'edit' ? `${H.keyLabel(d.keys[0] || 'photo', defs).replace('photo', 'תמונה')}${d.keys.length > 1 ? ` ועוד ${d.keys.length - 1}` : ''}` : H.actionLabel(action);
    st.undo.push({ id, kidId, entry: { ...entry, id }, label: `${fullName(k)}, ${what}` });
    if (st.undo.length > 30) st.undo.shift();
    if (st.view === 'table') render();
  }
  return id;
}
async function undoLast() {
  const u = st.undo.pop(); if (!u) return;
  const k = st.kids.find(x => x.id === u.kidId);
  if (!k) { toast('הילד/ה כבר לא בכיתה'); return; }
  if (!H.stillAsWritten(k, u.entry)) {
    const ok = await askPanel({ title: 'הכרטיס השתנה מאז', lead: `אחרי השינוי הזה ${fullName(k)} שונה/תה שוב. הביטול יחזיר את הערכים הישנים ויכתוב מעל מה שהשתנה.`, confirm: 'לבטל בכל זאת', danger: true });
    if (!ok) { st.undo.push(u); return; }
  }
  await adminSave(u.kidId, H.patchFrom(k, u.entry.before), 'undo', u.id ? { of: u.id } : null, { noUndo: true, restore: u.entry.before.deleted === false });
  toast('השינוי בוטל ✓'); if (st.view === 'table') render();
}

// Who loses access if this card leaves the class: parents tied only to it do, parents tied to another child stay.
function parentImpact(k) {
  return (k.parentEmails || []).map(e => {
    const m = st.members.find(x => x.email === e);
    const others = m ? (m.kids || []).filter(i => i !== k.id).map(i => st.kids.find(x => x.id === i)).filter(x => x && !x.deleted).map(fullName) : [];
    return { email: e, who: m?.name ? `${m.name} (${e})` : e, member: !!m, others };
  });
}
async function removeKid(k) {
  if (!k) return false;
  const imp = parentImpact(k), photos = [k.photo, k.babyPhoto, k.grade1Photo].filter(Boolean).length;
  const filled = ['birth', 'address', 'kidPhone', 'bookName', 'gender'].filter(x => k[x]).length + (k.parents || []).filter(p => p.name || p.phone).length + Object.keys(k.x || {}).length;
  const ok = await askPanel({
    title: `הסרת ${fullName(k)} מהכיתה`, lead: 'הכרטיס לא נמחק. הוא עובר לסל המחזור, ואפשר להחזיר אותו.', confirm: 'העברה לסל המחזור', danger: true,
    sections: [
      { h: 'מה קורה לכרטיס', items: [
        { t: 'הכרטיס נעלם מהרשימה, מהטבלה ומהחיפוש', tone: 'warn' },
        { t: `נשמרים בסל: ${filled} פרטים${photos ? ` ו-${photos} תמונות` : ''}`, tone: 'ok' },
        { t: 'ההסרה נרשמת בהיסטוריה, ואפשר לבטל אותה מיד', tone: 'ok' }] },
      { h: 'ההורים המקושרים', items: imp.length ? imp.map(p => !p.member ? { t: p.who, d: 'עוד לא הצטרף/ה לדף. אין מה לאבד.', tone: 'ok' }
        : p.others.length ? { t: p.who, d: `נשאר/ת בדף, כי מקושר/ת גם ל${p.others.join(', ')}.`, tone: 'ok' }
          : { t: p.who, d: 'מקושר/ת רק לילד/ה הזה. תאבד/יאבד גישה לדף עד לשחזור.', tone: 'warn' }) : [{ t: 'אין הורים מקושרים לכרטיס הזה' }] }],
  });
  if (!ok) return false;
  await adminSave(k.id, { deleted: true, deletedAt: new Date().toISOString(), deletedBy: st.user.email, parentEmails: [], deletedParents: k.parentEmails || [] }, 'delete');
  for (const p of imp) if (p.member) await api.linkParent(st.dirId, p.email, [k.id], false);
  toast(`${fullName(k)} הוסר/ה מהכיתה. הכרטיס בסל המחזור`);
  return true;
}
async function restoreKid(k) {
  if (!k) return;
  const back = k.deletedParents || [];
  const ok = await askPanel({ title: `שחזור ${fullName(k)} לכיתה`, confirm: 'שחזור', sections: [
    { h: 'מה קורה', items: [{ t: 'הכרטיס חוזר לרשימה עם כל הפרטים', tone: 'ok' }, { t: 'השחזור נרשם בהיסטוריה, ואפשר לבטל אותו', tone: 'ok' }] },
    { h: 'ההורים', items: back.length ? back.map(e => ({ t: e, d: 'יחזור/תחזור להיות מקושר/ת, והגישה לדף חוזרת.', tone: 'ok' })) : [{ t: 'לא היו הורים מקושרים. אפשר לקשר מחדש בלשונית ״משתמשים״.' }] }] });
  if (!ok) return;
  await adminSave(k.id, { deleted: false, parentEmails: back, deletedParents: null }, 'restore', null, { restore: true });
  toast('שוחזר. ההורים יכולים להתחבר שוב');
}
const historyCount = id => new Promise(res => { let un; un = api.watchHistory(st.dirId, id, e => { res(e.length); setTimeout(() => un && un(), 0); }); });
async function purgeKid(k) {
  if (!k) return false;
  const n = await historyCount(k.id).catch(() => 0);
  const ok = await askPanel({
    title: `מחיקה לצמיתות של ${fullName(k)}`, lead: 'אי אפשר לשחזר אחרי זה. לא מהסל, לא מההיסטוריה ולא מהביטול.', confirm: 'מחיקה לצמיתות', danger: true, typeName: fullName(k),
    sections: [{ h: 'מה נמחק', items: [
      { t: 'הכרטיס וכל הפרטים שבו', tone: 'warn' },
      { t: 'כל התמונות שלו: התמונה הראשית, תמונת התינוק, כיתה א׳, וגם המקור בגודל מלא', tone: 'warn' },
      { t: n ? `כל ההיסטוריה של הילד/ה (${n} שינויים)` : 'ההיסטוריה של הילד/ה, אם יש', tone: 'warn' }] },
      { h: 'מה נשאר', items: [{ t: 'תמונות בגלריה שהילד/ה מתויג/ת בהן. התיוג מפסיק להצביע על כרטיס.', tone: 'ok' }] }],
  });
  if (!ok) return false;
  st.undo = st.undo.filter(u => u.kidId !== k.id);   // nothing left to undo for a child who is gone
  await api.hardDeleteKid(st.dirId, k.id);
  toast('נמחק לצמיתות');
  return true;
}

// ---------------- events ----------------
const AUTH_MSG = {
  'auth/invalid-credential': 'המייל או הסיסמה לא נכונים',
  'auth/wrong-password': 'המייל או הסיסמה לא נכונים',
  'auth/user-not-found': 'המייל או הסיסמה לא נכונים',
  'auth/email-already-in-use': 'כבר יש חשבון עם המייל הזה. נסו כניסה, או שכחתי סיסמה',
  'auth/weak-password': 'הסיסמה קצרה מדי (לפחות 6 תווים)',
  'auth/invalid-email': 'כתובת המייל לא תקינה',
  'auth/too-many-requests': 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות',
  'auth/operation-not-allowed': 'כניסה עם סיסמה עוד לא הופעלה בהגדרות Firebase',
  'auth/network-request-failed': 'אין חיבור לאינטרנט',
};
const guard = fn => async (...a) => {
  if (st.busy) return; st.busy = true;
  try { await fn(...a); } catch (err) {
    console.error(err);
    if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') return;
    toast(AUTH_MSG[err.code] || 'משהו השתבש: ' + (err.code || err.message || err));
  } finally { st.busy = false; }
};

document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.bg === 'all' && st.bgDraft) {
    const o = +el.value / 100; st.bgDraft.opacity = o;
    for (const id of Object.keys(st.bgDraft.items)) { delete st.bgDraft.items[id].o; bgTidy(id); }
    document.querySelectorAll('.doodles img').forEach(n => n.style.setProperty('--o', o));
    el.nextElementSibling.textContent = pct(o);
    $('#bgbar [data-act=bgown]')?.remove();
    const one = $('#bgbar [data-bg=one]'); if (one) { one.value = el.value; one.nextElementSibling.textContent = pct(o); }
  } else if (el.dataset.bg === 'one' && st.bgDraft?.sel) {
    const o = +el.value / 100; bgItem(st.bgDraft.sel).o = o;
    bgImg(st.bgDraft.sel)?.style.setProperty('--o', o); el.nextElementSibling.textContent = pct(o);
  } else if (el.dataset.act === 'claimq') claimSearch(el.value);
  else if (el.dataset.act === 'search') {
    st.q = el.value;
    const pos = el.selectionStart;
    render();
    const s = $('.search'); s.focus(); s.setSelectionRange(pos, pos);
  } else if (el.name === 'bookName') {
    delete el.dataset.mirror;   // the parent took it over; stop following the name fields
  } else if (el.name === 'first' || el.name === 'last') {
    const f = el.closest('form[data-form="kid"]'), bn = f?.elements.bookName;
    if (bn?.dataset.mirror) { bn.value = `${f.elements.first.value} ${f.elements.last.value}`.trim(); bn._paintText?.(); }
  }
});

document.addEventListener('change', guard(async e => {
  const el = e.target, a = el.dataset.act;
  if (el.name === 'sameaddr' && el.closest('form[data-form=kid]')) {
    // One address for the family, or one per parent. Switching never loses what was typed: it is copied across.
    const f = el.closest('form'), shared = f.elements.address, per = [...f.querySelectorAll('.paddr')];
    f.classList.toggle('sepaddr', !el.checked);
    if (!el.checked) per.forEach(i => { if (!i.value.trim()) i.value = shared?.value || ''; });
    else if (shared && !shared.value.trim()) shared.value = per.map(i => i.value.trim()).find(Boolean) || '';
    return;
  }
  if (el.dataset.bg === 'above' && st.bgDraft?.sel) {
    const id = st.bgDraft.sel, o = bgItem(id);
    if (el.checked) o.z = 1; else delete o.z;
    bgTidy(id); bgRepaint(); bgBar(); return;
  }
  if (a === 'setrole') {
    if (el.dataset.email === st.user.email) { toast('אי אפשר לשנות תפקיד לעצמך'); fillAdmin(); return; }
    await api.setRole(st.dirId, el.dataset.email, el.value);
    toast('התפקיד עודכן');
  } else if (a === 'link' && el.value) {
    await api.linkParent(st.dirId, el.dataset.email, [el.value], true);
    fillAdmin();
  }
}));

// Filter before guard(): a plain submit-button click must not mark the app busy, or the submit that follows is dropped.
const onAction = guard(async el => {
  const a = el.dataset.act, id = el.dataset.id;
  if (a === 'close') el.closest('dialog').close();
  else if (a === 'google') await api.signInGoogle();
  else if (a === 'unverified') { st.onlyUnverified = !st.onlyUnverified; render(); }
  else if (a === 'verify') {
    await api.saveKid(st.dirId, id, verifyPatch(), st.user); el.closest('dialog').close(); toast('תודה, הפרטים אושרו ✓');
  }
  else if (a === 'block') {
    const email = el.dataset.email;
    if (!confirm(`לחסום את ${email}? המשתמש/ת יוסר/ת מהדף ולא יוכל/תוכל להצטרף שוב.`)) return;
    await blockAddr(email); toast('נחסם/ה'); fillAdmin();
  }
  else if (a === 'unblock') { await api.unblockEmail(st.dirId, el.dataset.email); fillAdmin(); }
  else if (a === 'rejectblock') {
    const r = st.requests.find(x => x.id === id);
    if (!confirm(`לדחות את הבקשה של ${r.name || r.email} ולחסום את הכתובת?`)) return;
    await blockAddr(r.email); toast('נדחה ונחסם'); fillAdmin();
  }
  else if (a === 'authmode') { st.authMode = el.dataset.mode; render(); }
  else if (a === 'resetpw') {
    const addr = ($('[data-form=pwauth] [name=email]')?.value || '').trim();
    if (!addr) { toast('כתבו קודם את המייל בשדה שמעל'); return; }
    await api.resetPassword(addr); toast('שלחנו מייל לאיפוס הסיסמה');
  }
  else if (a === 'verified') { await api.refreshUser(); if (st.user && !st.user.verified) toast('המייל עוד לא אומת. לחצו על הקישור במייל ונסו שוב'); }
  else if (a === 'resendverify') { await api.resendVerification(); toast('שלחנו שוב'); }
  else if (a === 'bgedit') bgStart();
  else if (a === 'bday') BD.open();
  else if (a === 'print') {
    const { openPrint } = await mod('./print.js');
    openPrint({ dir: st.dir, kids: liveKids(), f: fields(), esc, I, fullName, fmtBirth, fmtPhone, kidAddresses, classLabel, toast,
      doodles: bgOff() ? [] : resolveDoodles(st.dir.bg) }, V);
  }
  else if (a === 'layoutedit') {
    const { openEditor } = await mod('./editor.js');
    openEditor({
      L, H: layoutHelpers(), layout: layout(), saved: !!layout(), kids: () => liveKids(), toast, V,
      onSave: async lay => { await api.updateDir(st.dirId, { layout: lay }); toast('העיצוב נשמר ונוסף לכל הכרטיסים ✓'); },
      onReset: async () => { await api.updateDir(st.dirId, { layout: null }); toast('חזרנו לעיצוב המקורי'); },
    });
  }
  else if (a === 'bgset') {
    const k = el.dataset.set;
    if (!k) st.bgDraft.off = true;
    else if (st.bgDraft.set !== k || st.bgDraft.off) { st.bgDraft.off = false; if (st.bgDraft.set !== k) { st.bgDraft.set = k; st.bgDraft.items = {}; } }
    st.bgDraft.sel = null; bgRepaint(); bgBar();
  }
  else if (a === 'bgreset') { const id = st.bgDraft.sel, o = bgItem(id); delete o.x; delete o.y; bgTidy(id); bgRepaint(); bgBar(); }
  else if (a === 'bgown') { const id = st.bgDraft.sel; delete bgItem(id).o; bgTidy(id); bgRepaint(); bgBar(); }
  else if (a === 'bgcancel') bgEnd();
  else if (a === 'bgsave') {
    const c = cleanBg({ set: st.bgDraft.set, opacity: st.bgDraft.opacity, items: st.bgDraft.items });
    await api.updateDir(st.dirId, { doodles: !st.bgDraft.off, bg: c });
    toast('הרקע הוחלף ✓'); bgEnd();
  }
  else if (a === 'claimpick') {
    const c = st.claim, list = await loadNameIdx(), k = (list || []).find(x => x.id === el.dataset.id);
    c.q = $('#claimres').closest('form').elements.q.value;
    const f0 = $('[data-form=claimname]');
    if (f0?.elements.yourname) c.yourname = f0.elements.yourname.value.trim();
    if (f0?.elements.role) c.role = f0.elements.role.value;
    if (k) await claimGo(c, k);
  }
  else if (a === 'claimback') { const c = st.claim; st.claim = { step: 'name', role: c?.role || 'parent', first: c?.first || '', last: c?.last || '', yourname: c?.yourname || '' }; render(); }
  else if (a === 'claimaddkid') kidDialog(null, { request: true, first: st.claim.first, last: st.claim.last });
  else if (a === 'claimnotfound') { st.claim.step = 'approval'; st.claim.kid = null; st.claim.already = false; render(); }
  else if (a === 'dismissapproved') { st.approved.splice(+el.dataset.i, 1); fillAdmin(); }
  else if (a === 'copyinvite') {
    const m = [...st.approved, ...st.members].find(x => x.email === el.dataset.email);
    try { await navigator.clipboard.writeText(inviteText(m)); toast('ההודעה הועתקה'); } catch { prompt('ההודעה:', inviteText(m)); }
  }
  else if (a === 'signout') await api.signOut();
  else if (a === 'cancelreq') await api.cancelRequest(st.dirId, st.user);
  else if (a === 'gallery') G.open();
  else if (a === 'add') {
    if (isAdmin() || (st.member?.role !== 'viewer' && newKidSelf() && st.dir.settings.joinMode === 'open')) kidDialog(null);   // creates the card at once (the rules check it)
    else kidDialog(null, { request: true, force: true });   // a student, or approval is needed: it goes to the managers as a request
  }
  else if (a === 'edit') { el.closest('dialog.sheet')?.close(); kidDialog(st.kids.find(k => k.id === id)); }
  else if (a === 'open') contactSheet(st.kids.find(k => k.id === id));
  else if (a === 'admin') adminDialog(el.dataset.tab);
  else if (a === 'tab') { st.adminTab = el.dataset.tab; fillAdmin(); }
  else if (a === 'addprow') { const f = el.closest('form'); $('.prows', f).insertAdjacentHTML('beforeend', el.closest('dialog')._pRow({ role: '' })); }
  else if (a === 'delprow') el.closest('.prow').remove();
  else if (a === 'delphoto') { const f = el.closest('form'); f.photo.value = ''; f._photo = { remove: true }; $('.photoedit .photo', f).innerHTML = `<span class="initials">+</span>`; el.remove(); }
  else if (a === 'photo') {
    el.closest('dialog.sheet')?.close();
    const k = st.kids.find(x => x.id === id);
    openViewer({
      name: esc(fullName(k)), photo: k.photo, canEdit: canEdit(k),
      getOriginal: () => api.getPhoto(st.dirId, id).catch(() => null),
      onSave: async res => { await api.savePhoto(st.dirId, id, res, st.user); toast(res.remove ? 'התמונה הוסרה' : 'התמונה נשמרה ✓'); },
    });
  } else if (a === 'dlgphoto') {
    const f = el.closest('form');
    let src = f._photo?.original ? { original: f._photo.original, crop: f._photo.crop } : null;
    if (!src && f.dataset.id && f.photo.value) src = (await api.getPhoto(st.dirId, f.dataset.id).catch(() => null)) || { original: f.photo.value, crop: null };
    if (!src) { const o = await pickImage(); if (!o) return; src = { original: o, crop: null }; }
    const res = await openCropper(src);
    if (!res) return;
    f._photo = res; f.photo.value = res.photo;
    $('.photoedit .photo', f).innerHTML = `<img src="${res.photo}" alt="">`;
  }
  // Optional photo slots: the same editor, saved to their own document per slot.
  else if (a === 'dlgslot') {
    const f = el.closest('form'), slot = el.dataset.slot;
    const def = PHOTO_SLOTS.find(s => s.slot === slot);
    const pend = f._slots?.[slot];
    let src = pend?.original ? { original: pend.original, crop: pend.crop } : null;
    if (!src && !pend && f.dataset.id) {
      const asset = await api.getAsset(st.dirId, f.dataset.id, slot).catch(() => null);
      if (asset?.original) src = { original: asset.original, crop: asset.crop };
    }
    if (!src) { const o = await pickImage(); if (!o) return; src = { original: o, crop: null }; }
    const res = await openCropper({ ...src, title: def.label });
    if (!res) return;
    res.thumb = await shrinkDataUrl(res.photo, THUMB);
    (f._slots ||= {})[slot] = res;
    const box = f.querySelector(`.slot[data-slot="${slot}"]`);
    $('.photo', box).innerHTML = `<img src="${res.thumb}" alt="">`;
    $('[data-act=delslot]', box).hidden = false;
  } else if (a === 'delslot') {
    const f = el.closest('form'), slot = el.dataset.slot;
    (f._slots ||= {})[slot] = { remove: true };
    const box = f.querySelector(`.slot[data-slot="${slot}"]`);
    $('.photo', box).innerHTML = `<span class="initials">+</span>`;
    el.hidden = true;
  } else if (a === 'slotview') {
    const slot = el.dataset.slot, k = st.kids.find(x => x.id === id);
    const def = PHOTO_SLOTS.find(s => s.slot === slot);
    el.closest('dialog.sheet')?.close();
    const asset = await api.getAsset(st.dirId, id, slot).catch(() => null);
    openViewer({
      name: esc(`${fullName(k)} · ${def.short}`), photo: asset?.photo || k[def.field], canEdit: canEdit(k),
      getOriginal: async () => asset?.original ? { original: asset.original, crop: asset.crop } : null,
      onSave: async res => {
        if (!res.remove) res.thumb = await shrinkDataUrl(res.photo, THUMB);
        await api.saveAsset(st.dirId, id, slot, res, st.user);
        toast(res.remove ? 'התמונה הוסרה' : 'התמונה נשמרה ✓');
      },
    });
  }
  else if (a === 'softdel') {
    const k = st.kids.find(x => x.id === id);
    if (isAdmin()) { if (await removeKid(k)) el.closest('dialog')?.close(); return; }
    const ok = await askPanel({ title: `מחיקת הכרטיס של ${fullName(k)}`, lead: 'הכרטיס עובר לסל המחזור. מנהלי הדף יכולים לשחזר אותו.', confirm: 'מחיקת הכרטיס', danger: true,
      sections: [{ h: 'מה קורה', items: [{ t: 'הכרטיס נעלם מהרשימה', tone: 'warn' }, { t: 'הפרטים והתמונות נשמרים בסל', tone: 'ok' }, { t: 'רק מנהלת יכולה להחזיר אותו', tone: 'warn' }] }] });
    if (!ok) return;
    await api.saveKid(st.dirId, id, { deleted: true, deletedAt: new Date().toISOString(), deletedBy: st.user.email }, st.user);
    el.closest('dialog').close(); toast('הכרטיס הועבר לסל המחזור');
  } else if (a === 'restore') { await restoreKid(st.kids.find(x => x.id === id)); fillAdmin(); }
  else if (a === 'harddel') { if (await purgeKid(st.kids.find(x => x.id === id))) fillAdmin(); }
  else if (a === 'table') {
    T.open();
  } else if (a === 'reject') {
    const r = st.requests.find(x => x.id === id);
    if (!confirm(`לדחות את הבקשה של ${r.name || r.email}?`)) return;
    await api.reject(st.dirId, r); fillAdmin();
  } else if (a === 'unlink') { await api.linkParent(st.dirId, el.dataset.email, [id], false); fillAdmin(); }
  else if (a === 'rmmember') {
    const email = el.dataset.email;
    if (email === st.user.email) { toast('אי אפשר להסיר את עצמך מהדף'); return; }
    if (!confirm(`להסיר את ${email} מהדף?`)) return;
    await api.removeMember(st.dirId, email, st.kids.filter(k => (k.parentEmails || []).includes(email)).map(k => k.id));
    fillAdmin();
  } else if (a === 'invite') {
    // Nothing is sent from here: each button only opens the app (or copies), and the admin presses send herself.
    const url = dirUrl(st.dirId), title = classLabel(st.dir.title);
    const text = `הצטרפו לדף הקשר של ${title}: ${url}`;
    const d = openDialog(`<header class="dlg-head"><h2>קישור להזמנה</h2><p class="hint">${esc(title)}</p></header>
      <p class="lines hint">בוחרים איך לשלוח.<br>ההודעה נפתחת מוכנה, ואת לוחצת שליחה.</p>
      <div class="invite-opts">
        <a class="btn wa-btn" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">${I.wa}<span>שליחה בוואטסאפ</span></a>
        <a class="btn ghost" href="mailto:?subject=${encodeURIComponent(`דף קשר · ${title}`)}&body=${encodeURIComponent(text)}">✉️ <span>שליחה במייל</span></a>
        <button class="btn ghost" data-act="invitecopy" data-url="${esc(url)}">📋 <span>העתקת הקישור</span></button>
        ${navigator.share ? `<button class="btn ghost" data-act="inviteshare">↗ <span>אפשרויות נוספות</span></button>` : ''}
      </div>
      <label class="inline-url">הקישור<input readonly dir="ltr" value="${esc(url)}" onfocus="this.select()"></label>`, 'invite-dlg');
    d._text = text; d._url = url;
  } else if (a === 'invitecopy') {
    try { await navigator.clipboard.writeText(el.dataset.url); toast('הקישור הועתק ✓'); } catch { toast('אפשר לסמן את הקישור ולהעתיק ידנית'); }
  } else if (a === 'inviteshare') {
    const d = el.closest('dialog');
    try { await navigator.share({ title: `דף קשר · ${classLabel(st.dir.title)}`, text: d._text, url: d._url }); } catch {}
  }
});
BD.init({ st, esc, liveKids, fullName, classLabel, toast, V, rerender: () => render(), dir: () => st.dir, doodles: () => bgOff() ? [] : resolveDoodles(st.dir.bg) });
G.init({ st, api, esc, toast, openDialog, fullName, byName, sanitizeText, toOriginal, rerender: () => render() });
T.init({ st, api, toast, guard, ask: askPanel, fullName, byName, fmtBirth, fmtPhone, phoneOk, GENDERS, sanitizeText, rerender: () => render(),
  openKid: k => kidDialog(k), addKid: () => kidDialog(null), openTrash: () => adminDialog('trash'),
  save: (...a) => adminSave(...a), undo: () => guard(undoLast)(), remove: k => guard(() => removeKid(k))() });
FU.init({ st, api, toast, guard, ask: askPanel, rerender: () => render() });
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && el.tagName !== 'INPUT' && el.tagName !== 'SELECT') onAction(el);
  else if (!el && !e.target.closest('a,button,input,select,textarea')) {   // a designed card opens on a click anywhere on it
    const k = st.kids.find(x => x.id === e.target.closest('[data-open]')?.dataset.open);
    if (k) contactSheet(k);
  }
});

document.addEventListener('submit', e => {
  const f = e.target, kind = f.dataset.form;
  if (!kind) return;
  e.preventDefault();
  guard(async () => {
    const v = n => (f.elements[n]?.value || '').trim();
    if (kind === 'emaillink') {
      await api.sendEmailLink(v('email'));
      f.innerHTML = `<p class="ok">שלחנו קישור כניסה ל-<b dir="ltr">${esc(v('email') || '')}</b>. אפשר לסגור את הדף ולפתוח את המייל.</p>`;
    } else if (kind === 'newdir') {
      const slug = v('slug').toLowerCase();
      if (await api.dirExists(slug)) { toast('הכתובת הזו כבר תפוסה'); return; }
      await api.createDir(slug, {
        title: v('title'), year: v('year'), school: v('school'), city: v('city'), color: 'sky', doodles: true,
        settings: { joinMode: 'roster', claimMode: 'self', newKidMode: 'approve', kidsEdit: false, fields: { birth: true, address: true, kidPhone: true, photo: true } },
      }, st.user);
      location.href = `${CD.base}?d=${encodeURIComponent(slug)}${DEMO ? '&demo' : ''}`;
    } else if (kind === 'pwauth') {
      if (st.authMode === 'up') await api.signUpPassword(v('email'), f.elements.password.value);
      else await api.signInPassword(v('email'), f.elements.password.value);
    } else if (kind === 'claimname') {
      const c = st.claim;
      c.q = v('q');
      if (f.elements.yourname) c.yourname = v('yourname');
      if (f.elements.role) c.role = f.elements.role.value;
      // One hit in the list = that child; otherwise treat the text as "first last" and look it up exactly.
      let only = null;
      try { const hits = searchNames(await loadNameIdx(), c.q); if (hits.length === 1) only = hits[0]; } catch { /* index unavailable: exact lookup below */ }
      await claimGo(c, only);
    } else if (kind === 'claimconfirm') {
      const c = st.claim;
      c.kid = c.matches.find(m => m.id === f.elements.kid.value);
      const myRole = st.member ? st.member.role : c.role;
      c.already = false;
      if ((myRole === 'parent' || myRole === 'viewer') && claimOpen()) {
        // First parent of a card: linked at once. The rules allow it only while the card has no parent yet.
        st.openEditFor = c.kid.id;   // set first: the card can arrive before this call returns
        try {
          await api.claimKid(st.dirId, c.kid.id, { ...st.user, name: st.user.name || c.yourname }, !!st.member, myRole);
          st.claim = null;
          toast('הילד/ה קושר/ה אליכם ✓ אפשר להשלים את הפרטים');
          return;
        } catch (err) { st.openEditFor = null; if (err.code !== 'permission-denied') throw err; c.already = true; }
      }
      c.step = 'approval'; render();
    } else if (kind === 'claimrequest') {
      const c = st.claim, phone = v('phone');
      if (phone && !phoneOk(phone)) { toast('המספר לא נראה תקין'); return; }
      const role = (st.member ? st.member.role : c.role) === 'parent' ? 'parent' : 'viewer';
      await api.requestJoin(st.dirId, { ...st.user, name: st.user.name || c.yourname }, {
        role, kids: c.kid ? [c.kid.id] : [], kidLabels: c.kid ? [c.kid.label] : [],
        newKid: c.kid ? null : { first: c.first, last: c.last }, note: sanitizeText(v('note')), phone,
      });
      st.claim = null;
    } else if (kind === 'kid') {
      // Print-clean every limited field before it is stored, not after it reaches a layout.
      if (cleanTextFields(f)) { toast('תווים שהדפוס לא מכיר הוסרו — בדקו ושמרו שוב'); return; }
      const sepMode = !!f.elements.sameaddr && !f.elements.sameaddr.checked;
      const rowsData = [...f.querySelectorAll('.prow')].map(r => {
        const q = n => r.querySelector(`[name=${n}]`);
        const sel = q('prole').value, role = sel === '__other' ? sanitizeText(q('prole2').value).trim().slice(0, 14) : sel;
        return { row: r, role, name: sanitizeText(q('pname').value), phone: q('pphone').value.trim(), email: (q('pemail')?.value || '').trim().toLowerCase(), address: sanitizeText(q('paddr')?.value || '').trim() };
      });
      // A row with a phone (or its own address) but no name is refused: the name is the one thing every parent needs. A relation alone is not content.
      const nameless = rowsData.find(p => !p.name && (p.phone || (sepMode && p.address)));
      if (nameless) { toast('לכל הורה צריך לכתוב שם'); nameless.row.querySelector('[name=pname]').focus(); return; }
      // A row with only an email is an account on the editor list, not a person: it feeds parentEmails and is not stored as a parent.
      const parents = rowsData.filter(p => p.name || p.phone || (sepMode && p.address)).map(p => {
        const o = { role: p.role, name: p.name, phone: p.phone };
        if (p.email) o.email = p.email;
        if (sepMode) o.address = p.address;
        return o;
      });
      if (parents.length > 6) { toast('אפשר עד 6 הורים בכרטיס'); return; }
      // Every child has at least one parent. A manager may still edit a card imported from the roster that has none yet, but cannot empty one that has.
      const cur = f.dataset.id ? st.kids.find(x => x.id === f.dataset.id) : null;
      if (!parents.length && (!isAdmin() || !cur || (cur.parents || []).some(p => p.name || p.phone))) { toast('צריך לפחות הורה אחד, עם שם'); $('[name=pname]', f)?.focus(); return; }
      const bad = parents.find(p => p.phone && !phoneOk(p.phone));
      if (bad && !confirm(`המספר של ${bad.name || 'ההורה'} (${bad.phone}) לא נראה תקין. לשמור בכל זאת?`)) return;
      const data = { first: v('first'), last: v('last'), parents };
      for (const n of ['birth', 'address', 'kidPhone', 'bookName', 'gender']) if (f.elements[n]) data[n] = v(n);
      if (f.elements.bookName && !data.bookName) data.bookName = `${data.first} ${data.last}`.trim();
      if (sepMode) data.address = '';   // the shared address is replaced by the one on each parent
      // Custom fields: checked and normalised by fields.js. Fields this person may not edit keep their stored answers.
      const cdefs = f.dataset.mode === 'request' || !advOn() ? [] : F.activeDefs(st.fdoc).filter(d => isAdmin() || d.parentEdit);
      if (cdefs.length) {
        const r = F.readForm(cdefs, f, { region: st.fdoc.region, sanitize: sanitizeText });
        F.showErrors(f, r.errors);
        if (Object.keys(r.errors).length) { toast('יש שדה שצריך לתקן'); return; }
        const old = (f.dataset.id && st.kids.find(x => x.id === f.dataset.id)?.x) || {};
        const x = { ...old };
        for (const d of cdefs) delete x[d.id];
        Object.assign(x, r.values);
        if (Object.keys(x).length || Object.keys(old).length) data.x = x;
      }
      if (isAdmin() && f.dataset.mode !== 'request') data.parentEmails = [...new Set(rowsData.map(p => p.email).filter(Boolean))];
      if (f.dataset.mode === 'request' && f.dataset.direct === '1') {
        // Allowed by the admin: the card is created at once and I am its parent (one batch, checked by the rules).
        const kidId = api.newKidId(st.dirId);
        Object.assign(data, verifyPatch());
        await api.createKidAndClaim(st.dirId, kidId, { photo: f._photo?.photo || '', babyPhoto: '', grade1Photo: '', ...data, bookName: data.bookName || `${data.first} ${data.last}`.trim(), deleted: false },
          { ...st.user, name: st.user.name || st.claim?.yourname || '' }, !!st.member);
        if (f._photo) await api.savePhoto(st.dirId, kidId, f._photo, st.user);
        f.closest('dialog').close(); st.claim = null; toast('הילד/ה נוסף/ה ✓');
        return;
      }
      if (f.dataset.mode === 'request') {
        const phone = v('reqphone');
        if (phone && !phoneOk(phone)) { toast('המספר לא נראה תקין'); return; }
        await api.requestJoin(st.dirId, { ...st.user, name: st.user.name || st.claim?.yourname || '' }, {
          role: st.member?.role === 'viewer' ? 'viewer' : 'parent', kids: [], kidLabels: [], note: '', phone,
          newKid: { ...data, photo: f._photo?.photo || '' },   // the 480px crop only; the card keeps no larger original
        });
        f.closest('dialog').close(); st.claim = null; toast('נשלח למנהלי הדף ✓');
        return;
      }
      let kidId = f.dataset.id;
      // A linked parent saving the card confirms it. An admin editing someone else's card does not.
      if (kidId && isParentOf(st.kids.find(x => x.id === kidId) || {})) Object.assign(data, verifyPatch());
      if (!kidId && !isAdmin()) Object.assign(data, verifyPatch());
      if (kidId) {
        if (isAdmin()) await adminSave(kidId, data, 'edit'); else await api.saveKid(st.dirId, kidId, data, st.user);
        // An email taken off the card must also leave that member's own list, or they would keep reading the class.
        if (data.parentEmails) {
          const before = st.kids.find(x => x.id === kidId)?.parentEmails || [];
          for (const e of before.filter(e => !data.parentEmails.includes(e) && st.members.some(m => m.email === e))) await api.linkParent(st.dirId, e, [kidId], false);
        }
      }
      else {
        if (!isAdmin()) data.parentEmails = [st.user.email];
        kidId = api.newKidId(st.dirId);
        await api.createKid(st.dirId, kidId, { parentEmails: [], photo: '', babyPhoto: '', grade1Photo: '', ...data, deleted: false }, st.user);
      }
      if (f._photo) await api.savePhoto(st.dirId, kidId, f._photo, st.user);
      for (const [slot, res] of Object.entries(f._slots || {})) await api.saveAsset(st.dirId, kidId, slot, res, st.user);
      f.closest('dialog').close(); toast('נשמר ✓');
    } else if (kind === 'approve') {
      const r = st.requests.find(x => x.id === f.dataset.id);
      const kids = [...f.querySelectorAll('[name=kid]:checked')].map(x => x.value);
      const mk = f.elements.mknew?.checked && r.newKid;
      const role = f.role.value;
      if (role !== 'admin' && !kids.length && !mk && !confirm('לא בחרת ילד/ה. בלי קישור לילד/ה המשתמש/ת לא יראה את הדף. לאשר בכל זאת?')) return;
      await api.approve(st.dirId, r, {
        role: f.role.value, kids,
        newKidId: mk ? api.newKidId(st.dirId) : null,
        newKid: mk ? (() => {
          const nk = cleanNewKid(r.newKid), filled = !!(nk.birth || nk.address || nk.kidPhone || nk.photo || nk.parents.length);
          return { ...nk, bookName: nk.bookName || `${nk.first} ${nk.last}`.trim(), babyPhoto: '', grade1Photo: '', deleted: false,
            // Details the parent typed themselves count as verified by that parent.
            ...(filled ? { verified: true, verifiedAt: new Date().toISOString(), verifiedBy: r.email } : {}) };
        })() : null,
      }, st.user);
      st.approved.unshift({ email: r.email, name: r.name || '', phone: r.phone || '',
        kidNames: [...kids.map(id => { const k = st.kids.find(x => x.id === id); return k ? fullName(k) : ''; }), mk ? `${r.newKid.first} ${r.newKid.last}`.trim() : ''].filter(Boolean) });
      toast(`${r.name || r.email} אושר/ה ✓`);
      fillAdmin();
    } else if (kind === 'blockemail') {
      const email = v('email').toLowerCase();
      if (!confirm(`לחסום את ${email}?`)) return;
      await blockAddr(email); f.reset(); toast('נחסם/ה'); fillAdmin();
    } else if (kind === 'addmember') {
      const email = v('email').toLowerCase();
      await api.setMember(st.dirId, email, { role: f.role.value, name: '' }, st.user);
      if (v('kid')) await api.linkParent(st.dirId, email, [v('kid')], true);
      toast('נוסף ✓'); fillAdmin();
    } else if (kind === 'roster') {
      const have = new Set(liveKids().map(fullName));
      const rows = v('names').split('\n').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean).filter(s => !have.has(s));
      const kids = rows.map(s => { const [first, ...rest] = s.split(' '); return { first, last: rest.join(' '), bookName: s, gender: '', birth: '', address: '', kidPhone: '', photo: '', babyPhoto: '', grade1Photo: '', parents: [], parentEmails: [], deleted: false }; });
      if (!kids.length) { toast('אין שמות חדשים להוספה'); return; }
      await api.addKidsBulk(st.dirId, kids, st.user);
      toast(`נוספו ${kids.length} ילדים`); fillAdmin();
    } else if (kind === 'settings') {
      const fl = {}; for (const [k] of FIELD_DEFS) fl[k] = f.elements['f_' + k].checked;
      // The rules only know joinMode and newKidMode, so the two choices are written in those terms too:
      // direct creation stays closed unless parents may add AND the admin chose "without approval".
      const newKidMode = f.addParents.checked ? f.newKidMode.value : 'approve';
      const joinMode = f.addParents.checked && newKidMode === 'self' ? 'open' : 'roster';
      await api.updateDir(st.dirId, {
        title: v('title'), year: v('year'), school: v('school'), city: v('city'), color: f.color.value, doodles: f.doodles.checked,
        settings: { joinMode: joinMode, claimMode: f.claimMode.value, newKidMode: newKidMode, addParents: f.addParents.checked, addStudents: f.addStudents.checked, galleryOn: f.galleryOn.checked, advOn: f.advOn.checked, kidsEdit: f.kidsEdit.value === 'yes', fields: fl },
      });
      toast('ההגדרות נשמרו ✓');
    }
  })();
});

// Admin-only console helper for the one-time Wix import: window.__importKids(arrayFromSeedJson)
window.__importKids = async (kids) => {
  if (!isAdmin()) throw new Error('admins only');
  const out = [];
  for (const k of kids) {
    let photo = '';
    if (k.photo) { try { photo = await photoToDataUrl(k.photo); } catch (err) { console.warn('photo failed', k.first, err); } }
    out.push({ ...k, photo, deleted: false });
  }
  await api.addKidsBulk(st.dirId, out, st.user);
  for (const k of out) if (k.photo) await api.savePhoto(st.dirId, k.id, { photo: k.photo, original: k.photo, crop: null }, st.user);
  return out.length;
};

render();

// Required fields get a red star (and a one-line legend on forms that also have optional fields); optional fields carry no label at all.
function markRequired(root = document.body) {
  root.querySelectorAll('label:not([data-star])').forEach(l => {
    const c = l.querySelector(':scope > input:not([type=checkbox]):not([type=radio]), :scope > select, :scope > textarea');
    if (!c) return;
    l.dataset.star = '1';
    if (!c.required) return;
    // The label is a grid: keep the text and the star in one cell, so the star sits right after the words.
    const i = document.createElement('i'); i.className = 'star'; i.textContent = '*'; i.setAttribute('aria-hidden', 'true');
    const t = document.createElement('span'); t.className = 'lt';
    while (l.firstChild && l.firstChild !== c) t.append(l.firstChild);
    t.append(i); l.insertBefore(t, c);
  });
  root.querySelectorAll('form:not([data-legend])').forEach(f => {
    const fields = [...f.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea')];
    if (!fields.length) return;
    f.dataset.legend = '1';
    if (!fields.some(x => x.required) || fields.every(x => x.required)) return;
    const n = document.createElement('p'); n.className = 'reqnote'; n.innerHTML = '<i class="star">*</i> שדה חובה';
    f.prepend(n);
  });
}
let starTimer = 0;
new MutationObserver(() => { clearTimeout(starTimer); starTimer = setTimeout(() => markRequired(), 30); }).observe(document.body, { childList: true, subtree: true });
markRequired();
