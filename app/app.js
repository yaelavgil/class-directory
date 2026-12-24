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

const { openViewer, openCropper, pickImage, shrinkDataUrl } = await mod('./photo.js');
const { wireTextFields, cleanTextFields, sanitizeText } = await mod('./text.js');
import { PHOTO_SLOTS, THUMB } from './slots.js';
import { buildLookup } from './names.js';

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
  ['gender', 'בן / בת'],
  ['memories', 'תמונת תינוקות ותמונה מכיתה א׳'],
];
const FIELD_DEFAULTS = Object.fromEntries(FIELD_DEFS.map(([k]) => [k, true]));
const GENDERS = [['f', 'בת'], ['m', 'בן'], ['x', 'אחר']];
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

const DOODLE_BASE = 'https://static.wixstatic.com/media/';
const DOODLES = [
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
];
const doodlesHtml = () => `<div class="doodles" aria-hidden="true">${DOODLES.map(([f, st]) =>
  `<img src="${DOODLE_BASE}${f}" style="${st}" alt="" loading="lazy">`).join('')}</div>`;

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
  openEditFor: null,   // a card to open for editing as soon as it arrives (right after a parent links themself)
};
const isAdmin = () => st.member?.role === 'admin';
// A member sees the class only once tied to a child (admins always). Mirrors isLinked() in firestore.rules.
const isLinked = () => isAdmin() || (st.member?.kids || []).length > 0;
const claimOpen = () => (st.dir?.settings?.claimMode || 'self') === 'self';
// A card is "verified" once a linked parent confirmed it ("this is my child") or saved a change. An admin's own edits do not count.
const isParentOf = k => !!st.user && (k.parentEmails || []).includes(st.user.email);
const tsMs = v => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : v ? Date.parse(v) || 0 : 0);
const canEdit = k => isAdmin() || (st.user && (k.parentEmails || []).includes(st.user.email));
const fields = () => ({ ...FIELD_DEFAULTS, ...(st.dir?.settings?.fields || {}) });
const liveKids = () => st.kids.filter(k => !k.deleted).sort(byName);
const clearSubs = () => { st.unsub.forEach(u => u()); st.unsub = []; };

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
  root.innerHTML = shell(dirView(), true);
}

const shell = (inner, wide = false) => `${st.dir?.doodles !== false ? doodlesHtml() : ''}<main class="wrap ${wide ? 'wide' : ''}">${inner}</main>`;

const titleBlock = () => st.dir ? `
  <header class="hero">
    <p class="year">${esc(st.dir.year || '')}</p>
    <h1>${esc(classLabel(st.dir.title))}</h1>
    ${st.dir.school ? `<p class="school">${esc(st.dir.school)}</p>` : ''}
  </header>` : `<header class="hero"><p class="year">Class Directory</p><h1>דפי קשר</h1></header>`;

function gateView() {
  const up = st.authMode === 'up';
  return `${titleBlock()}
  <section class="panel gate">
    <h2>${up ? 'יצירת חשבון' : 'כניסה לדף הקשר'}</h2>
    <p>הדף פתוח רק להורים ולילדי הכיתה. בכניסה הראשונה תתבקשו לבחור את הילד/ה שלכם.</p>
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
    ${up ? `<p class="hint">נשלח אליכם מייל עם קישור לאימות הכתובת. בלי האימות אי אפשר להיכנס.</p>` : ''}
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
    <p>שלחנו מייל אל <b dir="ltr">${esc(st.user.email)}</b>.</p>
    <p>לוחצים על הקישור שבמייל, וחוזרים לכאן.</p>
    <button class="btn" data-act="verified">אימתתי, להמשיך</button>
    <button class="btn ghost" data-act="resendverify">שלחו לי שוב</button>
    <p class="hint">לא רואים? כדאי לבדוק בספאם. הכתובת לא נכונה? יציאה ואז יצירת חשבון מחדש.</p>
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
        <label>בית ספר<input name="school" placeholder="לא חובה"></label>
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
      <h2>הבקשה נשלחה ✓</h2>
      <p>מנהלי הדף יאשרו אותך בקרוב.</p>
      <p>אחרי האישור תקבלו מהם קישור בוואטסאפ או במייל, והדף ייפתח כאן גם אם תחזרו אליו בעצמכם.</p>
      <p class="muted">${r.role === 'parent' ? `ביקשת להצטרף כהורה של ${esc(names.join(', ') || '…')}` : `ביקשת להצטרף כילד/ה: ${esc(names.join(', ') || '…')}`}</p>
      <button class="btn ghost" data-act="cancelreq">ביטול הבקשה</button>
    </section>`;
  }
  if (st.blocked) return `${titleBlock()}${userBar()}
    <section class="panel"><h2>אין גישה לדף עם החשבון הזה</h2>
      <p>הכתובת <b dir="ltr">${esc(st.user.email)}</b> לא יכולה להצטרף לדף הזה.</p>
      <p class="muted">אם זו טעות, אפשר לפנות למנהלת הדף.</p></section>`;
  const c = st.claim || (st.claim = { step: 'name', role: 'parent', first: '', last: '', yourname: st.user.name || '' });
  const intro = st.member ? `<p class="ok">החשבון שלך אושר, אבל הוא עוד לא מקושר לילד/ה. בלי קישור אי אפשר לראות את הדף.</p>` : '';

  if (c.step === 'confirm') {
    if (!c.matches.length) return `${titleBlock()}${userBar()}
      <section class="panel">
        <h2>${esc(`${c.first} ${c.last}`.trim())} עוד לא מופיע/ה בדף הקשר</h2>
        ${c.role === 'parent' ? `<p>להוסיף את הילד/ה? תוכלו למלא את כל הפרטים, כולל תמונה, והמנהלת תאשר.</p>
          <button class="btn" data-act="claimaddkid">כן, להוסיף את הילד/ה</button>
          <button class="btn ghost" data-act="claimback">לא, אולי האיות שונה. נסו שוב</button>`
        : `<p>בדקו את האיות (שם פרטי ושם משפחה, כפי שרשום בכיתה), או שלחו בקשה למנהלי הדף והם יטפלו.</p>
          <button class="btn" data-act="claimback">נסו שוב</button>
          <button class="btn ghost" data-act="claimnotfound">שלחו בקשה למנהלי הדף</button>`}
      </section>`;
    return `${titleBlock()}${userBar()}
      <section class="panel">
        <h2>זה הילד/ה שלך?</h2>
        <form data-form="claimconfirm" class="join">
          <div class="kidopts">${c.matches.map((m, i) => `<label class="kidopt"><input type="radio" name="kid" value="${esc(m.id)}" ${i === 0 ? 'checked' : ''}><span><b>${esc(m.label)}</b><small>${esc(dirName)}${st.dir.year ? ` · ${esc(st.dir.year)}` : ''}</small>${(m.parents || []).length ? `<small>הורים: ${esc(m.parents.join(', '))}</small>` : ''}</span></label>`).join('')}</div>
          <p class="hint">${c.role === 'parent' ? 'אחרי האישור תראו את כל הפרטים של הילד/ה ותוכלו להשלים ולעדכן אותם.' : 'בקשה של ילד/ה עוברת לאישור מנהלי הדף.'}</p>
          <button class="btn">${c.role === 'parent' ? 'כן, זה הילד/ה שלי' : 'כן, זה אני'}</button>
          <button type="button" class="btn ghost" data-act="claimback">לא, חזרה</button>
        </form>
      </section>`;
  }

  if (c.step === 'approval') {
    const why = !c.kid ? 'השם לא נמצא ברשימה. מנהלי הדף יבדקו ויוסיפו.'
      : c.already ? 'לא הצלחנו לקשר אוטומטית: כנראה שלילד/ה הזה כבר מקושר הורה אחר. כדי להצטרף כהורה נוסף צריך אישור של מנהלי הדף.'
      : c.role !== 'parent' || (st.member && st.member.role !== 'parent') ? 'הצטרפות של ילד/ה מאושרת על ידי מנהלי הדף.'
      : 'בדף הזה כל הצטרפות מאושרת על ידי מנהלי הדף.';
    const who = c.kid ? c.kid.label : `${c.first} ${c.last}`.trim();
    return `${titleBlock()}${userBar()}
      <section class="panel">
        <h2>בקשה לאישור מנהלי הדף</h2>
        <p>${esc(why)}</p>
        <p class="muted">${c.role === 'parent' ? 'הורה של' : 'ילד/ה'}: <b>${esc(who)}</b></p>
        <form data-form="claimrequest" class="join">
          <label>טלפון נייד (לא חובה)<input name="phone" type="tel" dir="ltr" placeholder="05X-XXXXXXX"><small class="hint">כדי שהמנהלת תוכל לשלוח לכם את הקישור בוואטסאפ.</small></label>
          <label>משהו שיעזור לזהות אתכם (לא חובה)<input name="note" placeholder="למשל: אבא של ${esc(c.first || 'הילד')}" data-maxlen="80"></label>
          <button class="btn">שליחת הבקשה</button>
          <button type="button" class="btn ghost" data-act="claimback">חזרה</button>
        </form>
      </section>`;
  }

  return `${titleBlock()}${userBar()}${intro}
  <section class="panel">
    <h2>מה שם הילד/ה שלכם?</h2>
    <form data-form="claimname" class="join">
      <div class="grid2">
        <label>שם פרטי<input name="first" required value="${esc(c.first)}" autocomplete="off"></label>
        <label>שם משפחה<input name="last" value="${esc(c.last)}" autocomplete="off"></label>
      </div>
      ${st.user.name ? '' : `<label>השם שלכם<input name="yourname" required value="${esc(c.yourname)}" autocomplete="name" placeholder="כדי שנדע מי אתם"></label>`}
      ${st.member ? '' : `<fieldset class="seg">
        <label><input type="radio" name="role" value="parent" ${c.role === 'parent' ? 'checked' : ''}> אני הורה</label>
        <label><input type="radio" name="role" value="viewer" ${c.role === 'viewer' ? 'checked' : ''}> אני ילד/ה בכיתה</label>
      </fieldset>`}
      <button class="btn">המשך</button>
    </form>
    <p class="hint">הרשימה של הכיתה לא מוצגת: מקלידים את השם, והדף מחפש אותו.</p>
  </section>`;
}

function dirView() {
  const q = st.q.trim();
  const all = liveKids();
  const unver = all.filter(k => !k.verified).length;
  const base = isAdmin() && st.onlyUnverified ? all.filter(k => !k.verified) : all;
  const kids = q ? base.filter(k => [fullName(k), k.address, ...(k.parents || []).map(p => p.name)].join(' ').includes(q)) : base;
  const pend = st.requests.length;
  const canAdd = isAdmin() || st.dir.settings?.joinMode === 'open';
  return `${titleBlock()}${userBar()}
  <div class="toolbar">
    <input type="search" class="search" placeholder="חיפוש ילד/ה, הורה או רחוב" value="${esc(st.q)}" data-act="search">
    ${isAdmin() ? `<button class="chip-btn ${pend ? 'alert' : ''}" data-act="admin" data-tab="requests">בקשות${pend ? ` <b>${pend}</b>` : ''}</button>
      <button class="chip-btn ${st.onlyUnverified ? 'on' : ''}" data-act="unverified" title="כרטיסים שאף הורה עוד לא אישר">ממתינים לאישור הורים <b>${unver}</b></button>
      <button class="chip-btn" data-act="admin" data-tab="members">משתמשים</button>
      <button class="chip-btn" data-act="admin" data-tab="roster">רשימת שמות</button>
      <button class="chip-btn" data-act="admin" data-tab="settings">הגדרות</button>
      <button class="chip-btn" data-act="invite">🔗 קישור להזמנה</button>` : ''}
  </div>
  <section class="grid">
    ${canAdd && !q ? `<button class="addcard" data-act="add" aria-label="הוספת ילד/ה"><span>+ הוסף</span></button>` : ''}
    ${kids.map(card).join('') || `<p class="muted">לא נמצאו תוצאות.</p>`}
  </section>
  <section class="list" aria-label="רשימת הילדים">
    ${canAdd && !q ? `<button class="addrow" data-act="add">+ הוספת ילד/ה</button>` : ''}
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
  const sub = [parents.join(' ו'), f.address ? k.address?.split(',')[0] : ''].filter(Boolean).join(' · ');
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
  const d = openDialog(`
    <div class="sh-head">
      ${f.photo ? `<button class="sh-photo" data-act="photo" data-id="${k.id}" aria-label="הגדלת התמונה">${k.photo ? `<img src="${esc(k.photo)}" alt="">` : `<span class="initials">${esc((k.first || '?')[0])}</span>`}</button>` : ''}
      <h2>${esc(fullName(k))}</h2>
      ${f.birth && k.birth ? `<p class="sh-birth">🎈 ${fmtBirth(k.birth)}${age !== null ? ` · גיל ${age}` : ''}${days !== null && days <= 14 ? ` · <b>${days === 0 ? 'יום הולדת היום!' : `יום הולדת בעוד ${days} ימים`}</b>` : ''}</p>` : ''}
    </div>
    ${f.kidPhone && k.kidPhone ? `<section class="cgroup"><h3>הנייד של ${esc(k.first)}</h3>${pr(k.first, k.kidPhone)}</section>` : ''}
    ${parents.length ? `<section class="cgroup"><h3>הורים</h3>${parents.map(p => pr([p.role, p.name].filter(Boolean).join(' '), p.phone) || `<div class="crow"><div class="cinfo"><span class="clabel">${esc([p.role, p.name].filter(Boolean).join(' '))}</span></div></div>`).join('')}</section>` : ''}
    ${f.address && k.address ? `<section class="cgroup"><h3>כתובת</h3><a class="caddr" href="${mapsUrl(k.address, st.dir.city)}" target="_blank" rel="noopener">${I.house}<span>${esc(k.address)}</span><em>פתיחה במפות ›</em></a></section>` : ''}
    ${shots.length ? `<section class="cgroup"><h3>תמונות משנים קודמות</h3><div class="shots">${shots.map(s => `
      <div class="shot"><button data-act="slotview" data-id="${k.id}" data-slot="${s.slot}" aria-label="${esc(s.label)} של ${esc(fullName(k))}"><img src="${esc(k[s.field])}" alt=""></button><span>${esc(s.short)}</span></div>`).join('')}</div></section>` : ''}
    ${!k.verified && isParentOf(k) ? `<button class="btn wide" data-act="verify" data-id="${k.id}">✓ הפרטים נכונים</button>` : ''}
    ${!k.verified && !isParentOf(k) ? `<p class="hint pad">הפרטים האלה עוד לא אושרו על ידי ההורים.</p>` : ''}
    ${canEdit(k) ? `<button class="btn ghost wide" data-act="edit" data-id="${k.id}">${I.edit} עריכת הפרטים</button>` : ''}
  `, 'sheet');
  return d;
}

function card(k) {
  const f = fields();
  const days = f.birth ? daysToBirthday(k.birth) : null;
  const bday = days === 0 ? `<span class="bday">🎉 יום הולדת היום!</span>` : days !== null && days <= 14 ? `<span class="bday">🎈 יום הולדת בעוד ${days} ימים</span>` : '';
  const parents = (k.parents || []).filter(p => p.name || p.phone);
  return `<article class="card">
    ${canEdit(k) ? `<button class="editbtn" data-act="edit" data-id="${k.id}" aria-label="עריכת ${esc(fullName(k))}">${I.edit}</button>` : ''}
    ${!k.verified ? `<span class="flag">ממתין לאישור ההורים</span>` : ''}
    ${f.photo ? `<button class="photo" data-act="photo" data-id="${k.id}" aria-label="התמונה של ${esc(fullName(k))}">${k.photo ? `<img src="${esc(k.photo)}" alt="" loading="lazy">` : `<span class="initials">${esc((k.first || '?')[0])}</span>`}</button>` : ''}
    <h3>${esc(fullName(k))}</h3>
    ${bday}
    ${f.birth && k.birth ? `<div class="birth">${I.balloon}<span>${fmtBirth(k.birth)}</span>${I.balloon}</div>` : ''}
    ${f.address && k.address ? `<a class="addr" href="${mapsUrl(k.address, st.dir.city)}" target="_blank" rel="noopener">${I.house}<span>${esc(k.address)}</span></a>` : ''}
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
  d.addEventListener('close', () => d.remove());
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
  k = k || { first: opts.first || '', last: opts.last || '', bookName: '', gender: '', birth: '', address: '', kidPhone: '', parents: [{ role: 'אמא', name: '', phone: '' }, { role: 'אבא', name: '', phone: '' }], parentEmails: [] };
  // Offered pre-filled from the name, for the parent to confirm or correct.
  const bookName = k.bookName || fullName(k);
  const pRow = (p = {}) => `<div class="prow">
    <select name="prole">${['אמא', 'אבא', ''].map(r => `<option value="${r}" ${p.role === r ? 'selected' : ''}>${r || '—'}</option>`).join('')}</select>
    <input name="pname" placeholder="שם" value="${esc(p.name || '')}">
    <input name="pphone" type="tel" placeholder="נייד" value="${esc(p.phone || '')}" dir="ltr">
    <button type="button" class="link danger" data-act="delprow" aria-label="הסרה">✕</button></div>`;
  const d = openDialog(`
    <h2>${asReq ? `הוספת ${esc(opts.first || 'הילד/ה')} לדף הקשר` : isNew ? 'הוספת ילד/ה' : `עריכת ${esc(fullName(k))}`}</h2>
    ${asReq ? `<p class="hint">הפרטים נשלחים למנהלי הדף. אחרי האישור הילד/ה נכנס/ת לדף, ואתם רואים את הכיתה. אפשר למלא כמה שיש עכשיו ולהשלים אחר כך.</p>` : ''}
    <form data-form="kid" data-id="${isNew ? '' : k.id}" ${asReq ? 'data-mode="request"' : ''}>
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
        ${f.gender ? `<label>בן / בת<select name="gender"><option value="">—</option>${GENDERS.map(([v, l]) => `<option value="${v}" ${k.gender === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
        ${f.kidPhone ? `<label>הנייד של הילד/ה<input type="tel" name="kidPhone" value="${esc(k.kidPhone)}" dir="ltr" placeholder="אם יש"></label>` : ''}
        ${f.address ? `<label class="span2">כתובת<input name="address" value="${esc(k.address)}" placeholder="רחוב ומספר, יישוב" data-maxlen="60"></label>` : ''}
      </div>
      ${f.memories && !asReq ? `<fieldset class="memories">
        <legend>תמונות משנים קודמות — לא חובה</legend>
        <p class="hint">נשמור אותן לספר המחזור בכיתה ו׳.</p>
        <div class="slots">${PHOTO_SLOTS.map(s => slotBox(s, k)).join('')}</div>
      </fieldset>` : ''}
      <p class="lbl">הורים</p>
      <div class="prows">${(k.parents || []).map(pRow).join('')}</div>
      <button type="button" class="link" data-act="addprow">+ הוספת הורה</button>
      ${isAdmin() ? `<label class="span2">מיילים של הורים שיכולים לערוך את הכרטיס (מופרדים בפסיק)
        <textarea name="parentEmails" rows="2" dir="ltr">${esc((k.parentEmails || []).join(', '))}</textarea></label>` : ''}
      ${asReq ? `<label>הנייד שלכם (לא חובה)<input name="reqphone" type="tel" dir="ltr" placeholder="05X-XXXXXXX"><small class="hint">כדי שהמנהלת תוכל לשלוח לכם את הקישור בוואטסאפ.</small></label>` : ''}
      <div class="dlg-actions">
        <button class="btn">${asReq ? 'שליחה לאישור' : 'שמירה'}</button>
        ${isNew ? '' : `<button type="button" class="btn ghost danger" data-act="softdel" data-id="${k.id}">מחיקת הכרטיס</button>`}
      </div>
    </form>`, 'kid-dlg');
  d._pRow = pRow;
}

function adminDialog(tab) {
  st.adminTab = tab;
  const d = openDialog(`<div class="tabs">${[['requests', 'בקשות'], ['recent', 'הצטרפו לאחרונה'], ['members', 'משתמשים'], ['roster', 'רשימת שמות'], ['settings', 'הגדרות'], ['blocked', 'חסומים'], ['trash', 'סל מחזור']]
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
    parents: (Array.isArray(nk.parents) ? nk.parents : []).slice(0, 4).map(p => ({ role: ['אמא', 'אבא', ''].includes(p?.role) ? p.role : '', name: s(p?.name, 24), phone: s(p?.phone, 20) })),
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
  const body = $('.tabbody', d);
  const kids = liveKids();
  const kidChips = (name, sel = []) => `<div class="chips pick">${kids.map(k => `<label><input type="checkbox" name="${name}" value="${k.id}" ${sel.includes(k.id) ? 'checked' : ''}><span>${esc(fullName(k))}</span></label>`).join('')}</div>`;
  const joinedTag = m => { const ms = tsMs(m.addedAt); return ` <span class="tag">${m.self ? 'התחבר/ה לבד' : m.role === 'admin' ? 'מנהל/ת' : 'אושר/ה'}${ms ? ' · ' + new Date(ms).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' }) : ''}</span>`; };
  const kidsOf = email => kids.filter(k => (k.parentEmails || []).includes(email));
  const t = st.adminTab;
  if (t === 'requests') {
    const done = st.approved.map((m, i) => `
      <div class="req done"><div class="who"><b>${esc(m.name || m.email)}</b> אושר/ה ✓</div>
        <p class="hint">עכשיו שלחי לו/ה את הקישור. שום הודעה לא נשלחת לבד, את לוחצת בעצמך.</p>
        ${notifyBtns(m)}
        <button class="link" data-act="dismissapproved" data-i="${i}">סיימתי, להסתיר</button></div>`).join('');
    body.innerHTML = done + (st.requests.length ? st.requests.map(r => {
      const asked = (r.kids || []).map(id => kids.find(k => k.id === id)).filter(Boolean);
      const taken = asked.filter(k => (k.parentEmails || []).length);
      return `
      <form class="req" data-form="approve" data-id="${esc(r.id)}">
        <div class="who"><b>${esc(r.name || r.email)}</b> <span dir="ltr">${esc(r.email)}</span>${r.phone ? ` · <span dir="ltr">${esc(fmtPhone(r.phone))}</span>` : ''}</div>
        ${r.note ? `<p class="note">"${esc(r.note)}"</p>` : ''}
        ${taken.length ? `<p class="warn">הורה נוסף: ל${esc(taken.map(fullName).join(', '))} כבר מקושר ${esc(taken.flatMap(k => k.parentEmails).join(', '))}. בדקי שהבקשה באמת ממשפחה.</p>` : ''}
        <label class="inline">תפקיד <select name="role">${['parent', 'viewer', 'admin'].map(x => `<option value="${x}" ${(r.role === x) ? 'selected' : ''}>${ROLE_HE[x]}</option>`).join('')}</select></label>
        <p class="lbl">מקושר/ת לכרטיס של:</p>${kidChips('kid', r.kids || [])}
        ${r.newKid ? newKidPreview(cleanNewKid(r.newKid)) + `<label class="inline"><input type="checkbox" name="mknew" checked> השם לא נמצא ברשימה. ליצור כרטיס חדש: <b>${esc(r.newKid.first)} ${esc(r.newKid.last)}</b></label>` : ''}
        <div class="dlg-actions"><button class="btn">אישור</button><button type="button" class="btn ghost danger" data-act="reject" data-id="${esc(r.id)}">דחייה</button><button type="button" class="link danger" data-act="rejectblock" data-id="${esc(r.id)}">דחייה וחסימה</button></div>
      </form>`; }).join('') : (done ? '' : `<p class="muted">אין בקשות ממתינות 🎉</p>`));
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
        <select data-act="setrole" data-email="${esc(m.email)}">${['parent', 'viewer', 'admin'].map(x => `<option value="${x}" ${m.role === x ? 'selected' : ''}>${ROLE_HE[x]}</option>`).join('')}</select>
        <div class="linked">${kidsOf(m.email).map(k => `<span class="tag">${esc(fullName(k))}<button data-act="unlink" data-email="${esc(m.email)}" data-id="${k.id}" aria-label="ניתוק">×</button></span>`).join('')}
          <select data-act="link" data-email="${esc(m.email)}"><option value="">+ קישור לילד/ה</option>${kids.filter(k => !kidsOf(m.email).includes(k)).map(k => `<option value="${k.id}">${esc(fullName(k))}</option>`).join('')}</select></div>
        ${m.email === st.user.email ? '' : `<details class="inv"><summary>הודעת כניסה</summary>${notifyBtns(m)}</details>`}
        ${m.email === st.user.email ? '' : `<span class="mact"><button class="link danger" data-act="rmmember" data-email="${esc(m.email)}">הסרה</button> <button class="link danger" data-act="block" data-email="${esc(m.email)}">חסימה</button></span>`}
      </li>`).join('')}</ul>`;
  } else if (t === 'recent') {
    const recent = [...st.members].filter(m => m.email !== st.user.email).sort((a, b) => tsMs(b.addedAt) - tsMs(a.addedAt)).slice(0, 15);
    body.innerHTML = `<p class="hint">מי נכנס לאחרונה ואיך. אם משהו נראה לא נכון: ניתוק מהילד/ה, הסרה, או חסימה של הכתובת.</p>
      <ul class="members">${recent.map(m => `<li>
        <div class="who"><b>${esc(m.name || '')}</b> <span dir="ltr">${esc(m.email)}</span>${joinedTag(m)}</div>
        <div class="linked">${kidsOf(m.email).map(k => `<span class="tag">${esc(fullName(k))}<button data-act="unlink" data-email="${esc(m.email)}" data-id="${k.id}" aria-label="ניתוק">×</button></span>`).join('') || '<span class="muted">לא מקושר/ת לילד/ה</span>'}</div>
        <span class="mact"><button class="link danger" data-act="rmmember" data-email="${esc(m.email)}">הסרה</button> <button class="link danger" data-act="block" data-email="${esc(m.email)}">חסימה</button></span>
      </li>`).join('') || '<li class="muted">עוד אין משתמשים.</li>'}</ul>`;
  } else if (t === 'blocked') {
    body.innerHTML = `<p class="hint">כתובת חסומה לא יכולה להצטרף, לשלוח בקשה או לחפש ילד/ה בדף הזה. החשבון עצמו (ב-Google או בסיסמה) נשאר קיים, כי מחיקה שלו דורשת שרת ותשלום, אבל בלי חברות בדף אין לו שום גישה.</p>
      <form class="addmember" data-form="blockemail"><div class="row"><input type="email" name="email" required placeholder="מייל לחסימה" dir="ltr"><button class="btn">חסימה</button></div></form>
      <ul class="members">${st.blockedList.map(b => `<li><div class="who"><span dir="ltr">${esc(b.email)}</span></div><button class="link" data-act="unblock" data-email="${esc(b.email)}">ביטול חסימה</button></li>`).join('') || '<li class="muted">אין כתובות חסומות.</li>'}</ul>`;
  } else if (t === 'roster') {
    const unclaimed = kids.filter(k => !(k.parentEmails || []).length);
    body.innerHTML = `
      <p>מדביקים את רשימת השמות מהמורה, שם אחד בכל שורה ("שם פרטי שם משפחה"). נוצרים כרטיסים ריקים, וכל הורה מקליד את שם הילד/ה שלו בכניסה הראשונה. הרשימה עצמה לא מוצגת להורים. שמות שכבר קיימים מדלגים עליהם.</p>
      <form data-form="roster"><textarea name="names" rows="8" placeholder="שם פרטי שם משפחה&#10;שם פרטי שם משפחה"></textarea><button class="btn">הוספה לרשימה</button></form>
      <p class="lbl">${kids.length} ילדים בדף · ${unclaimed.length} עוד בלי הורה מקושר</p>
      ${unclaimed.length ? `<div class="chips">${unclaimed.map(k => `<span class="tag">${esc(fullName(k))}</span>`).join('')}</div>` : ''}`;
  } else if (t === 'settings') {
    const s = st.dir.settings || {}, f = fields();
    body.innerHTML = `<form data-form="settings" class="grid2">
      <label>שם הכיתה<input name="title" required value="${esc(st.dir.title)}"></label>
      <label>שנת לימודים<input name="year" value="${esc(st.dir.year || '')}"></label>
      <label>בית ספר<input name="school" value="${esc(st.dir.school || '')}"></label>
      <label>יישוב (לקישורי מפה)<input name="city" value="${esc(st.dir.city || '')}"></label>
      <label>צבע רקע<select name="color">${Object.entries(COLORS).map(([k, l]) => `<option value="${k}" ${st.dir.color === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="inline"><input type="checkbox" name="doodles" ${st.dir.doodles !== false ? 'checked' : ''}> איורים ברקע</label>
      <fieldset class="span2"><legend>איך מוסיפים ילדים</legend>
        <label class="inline"><input type="radio" name="joinMode" value="roster" ${(s.joinMode || 'roster') === 'roster' ? 'checked' : ''}> מרשימת המורה: הורים מקלידים את שם הילד שלהם</label>
        <label class="inline"><input type="radio" name="joinMode" value="open" ${s.joinMode === 'open' ? 'checked' : ''}> הורה מאושר יכול להוסיף כרטיס לילד שלו</label>
        <label class="inline"><input type="radio" name="joinMode" value="admin" ${s.joinMode === 'admin' ? 'checked' : ''}> רק מנהלים מוסיפים</label>
      </fieldset>
      <fieldset class="span2"><legend>איך הורה מתחבר לילד/ה שלו</legend>
        <label class="inline"><input type="radio" name="claimMode" value="self" ${(s.claimMode || 'self') === 'self' ? 'checked' : ''}> הורה ראשון מתחבר לבד: מקליד את שם הילד/ה, מאשר, ומקושר מיד. הורה נוסף לאותו ילד/ה מחכה לאישור שלכם</label>
        <label class="inline"><input type="radio" name="claimMode" value="approve" ${s.claimMode === 'approve' ? 'checked' : ''}> כל הורה מחכה לאישור שלכם (הכי סגור)</label>
      </fieldset>
      <fieldset class="span2"><legend>שדות בכרטיס</legend>
        ${FIELD_DEFS.map(([k, l]) => `<label class="inline"><input type="checkbox" name="f_${k}" ${f[k] ? 'checked' : ''}> ${l}</label>`).join('')}
      </fieldset>
      <button class="btn span2">שמירת הגדרות</button>
    </form>`;
  } else if (t === 'trash') {
    const del = st.kids.filter(k => k.deleted);
    body.innerHTML = del.length ? `<ul class="members">${del.map(k => `<li><div class="who"><b>${esc(fullName(k))}</b> <span>נמחק על ידי ${esc(k.deletedBy || '')}</span></div>
      <button class="btn ghost" data-act="restore" data-id="${k.id}">שחזור</button><button class="link danger" data-act="harddel" data-id="${k.id}">מחיקה לצמיתות</button></li>`).join('')}</ul>`
      : `<p class="muted">הסל ריק.</p>`;
  }
  wireTextFields(body);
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
  if (el.dataset.act === 'search') {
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
  if (a === 'setrole') {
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
  else if (a === 'add') kidDialog(null);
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
    if (!confirm(`למחוק את הכרטיס של ${fullName(k)}? ${isAdmin() ? 'אפשר לשחזר מסל המחזור.' : 'מנהלי הדף יוכלו לשחזר אותו.'}`)) return;
    await api.saveKid(st.dirId, id, { deleted: true, deletedAt: new Date().toISOString(), deletedBy: st.user.email }, st.user);
    el.closest('dialog').close(); toast('הכרטיס הועבר לסל המחזור');
  } else if (a === 'restore') { await api.saveKid(st.dirId, id, { deleted: false }, st.user); fillAdmin(); toast('שוחזר'); }
  else if (a === 'harddel') {
    if (!confirm('מחיקה לצמיתות, בלי אפשרות לשחזר. להמשיך?')) return;
    await api.hardDeleteKid(st.dirId, id); fillAdmin();
  } else if (a === 'reject') {
    const r = st.requests.find(x => x.id === id);
    if (!confirm(`לדחות את הבקשה של ${r.name || r.email}?`)) return;
    await api.reject(st.dirId, r); fillAdmin();
  } else if (a === 'unlink') { await api.linkParent(st.dirId, el.dataset.email, [id], false); fillAdmin(); }
  else if (a === 'rmmember') {
    const email = el.dataset.email;
    if (!confirm(`להסיר את ${email} מהדף?`)) return;
    await api.removeMember(st.dirId, email, st.kids.filter(k => (k.parentEmails || []).includes(email)).map(k => k.id));
    fillAdmin();
  } else if (a === 'invite') {
    const url = dirUrl(st.dirId);
    const text = `הצטרפו לדף הקשר של ${classLabel(st.dir.title)}: ${url}`;
    if (navigator.share) { try { await navigator.share({ title: `דף קשר · ${classLabel(st.dir.title)}`, text, url }); return; } catch {} }
    try { await navigator.clipboard.writeText(url); toast('הקישור הועתק'); } catch { prompt('הקישור להזמנה:', url); }
  }
});
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && el.tagName !== 'INPUT' && el.tagName !== 'SELECT') onAction(el);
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
        settings: { joinMode: 'roster', claimMode: 'self', fields: { birth: true, address: true, kidPhone: true, photo: true } },
      }, st.user);
      location.href = `${CD.base}?d=${encodeURIComponent(slug)}${DEMO ? '&demo' : ''}`;
    } else if (kind === 'pwauth') {
      if (st.authMode === 'up') await api.signUpPassword(v('email'), f.elements.password.value);
      else await api.signInPassword(v('email'), f.elements.password.value);
    } else if (kind === 'claimname') {
      const c = st.claim;
      c.first = v('first'); c.last = v('last');
      if (f.elements.yourname) c.yourname = v('yourname');
      if (f.elements.role) c.role = f.elements.role.value;
      c.matches = await api.findKids(st.dirId, c.first, c.last);
      c.step = 'confirm'; render();
    } else if (kind === 'claimconfirm') {
      const c = st.claim;
      c.kid = c.matches.find(m => m.id === f.elements.kid.value);
      const asParent = st.member ? st.member.role === 'parent' : c.role === 'parent';
      c.already = false;
      if (asParent && claimOpen()) {
        // First parent of a card: linked at once. The rules allow it only while the card has no parent yet.
        st.openEditFor = c.kid.id;   // set first: the card can arrive before this call returns
        try {
          await api.claimKid(st.dirId, c.kid.id, { ...st.user, name: st.user.name || c.yourname }, !!st.member);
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
      const parents = [...f.querySelectorAll('.prow')].map(r => ({ role: r.querySelector('[name=prole]').value, name: sanitizeText(r.querySelector('[name=pname]').value), phone: r.querySelector('[name=pphone]').value.trim() })).filter(p => p.name || p.phone);
      const bad = parents.find(p => p.phone && !phoneOk(p.phone));
      if (bad && !confirm(`המספר של ${bad.name || 'ההורה'} (${bad.phone}) לא נראה תקין. לשמור בכל זאת?`)) return;
      const data = { first: v('first'), last: v('last'), parents };
      for (const n of ['birth', 'address', 'kidPhone', 'bookName', 'gender']) if (f.elements[n]) data[n] = v(n);
      if (f.elements.bookName && !data.bookName) data.bookName = `${data.first} ${data.last}`.trim();
      if (isAdmin() && f.elements.parentEmails) data.parentEmails = v('parentEmails').split(/[,\s]+/).map(s => s.toLowerCase()).filter(Boolean);
      if (f.dataset.mode === 'request') {
        const phone = v('reqphone');
        if (phone && !phoneOk(phone)) { toast('המספר לא נראה תקין'); return; }
        await api.requestJoin(st.dirId, { ...st.user, name: st.user.name || st.claim?.yourname || '' }, {
          role: 'parent', kids: [], kidLabels: [], note: '', phone,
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
        await api.saveKid(st.dirId, kidId, data, st.user);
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
      await api.updateDir(st.dirId, {
        title: v('title'), year: v('year'), school: v('school'), city: v('city'), color: f.color.value, doodles: f.doodles.checked,
        settings: { joinMode: f.joinMode.value, claimMode: f.claimMode.value, fields: fl },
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
