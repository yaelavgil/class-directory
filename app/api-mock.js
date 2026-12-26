// In-memory backend for local preview (?demo). Same interface as api-firebase.js.
// A persona switcher picks who is "signed in", so every role can be tried without real accounts.
import { PHOTO_SLOTS, slotField } from './slots.js';
// loaded with the same ?v= as this file, so a deploy never pairs a new backend with a cached names.js
const { typedKeys, buildLookup, NAMES_KEY } = await import('./names.js' + new URL(import.meta.url).search);

const subs = new Set();
const fire = () => subs.forEach(f => f());
const sub = (fn) => { const f = () => fn(); subs.add(f); queueMicrotask(f); return () => subs.delete(f); };
const clone = o => JSON.parse(JSON.stringify(o));
let seq = 100;
const DAY = 864e5;

export const PERSONAS = [
  { key: 'out', label: 'לא מחובר/ת', user: null },
  { key: 'admin', label: 'מנהלת', user: { uid: 'u-admin', email: 'admin@example.com', name: 'מנהלת לדוגמה', photo: '' } },
  { key: 'parent', label: 'הורה (כרטיס אחד)', user: { uid: 'u-par', email: 'parent@example.com', name: 'הורה לדוגמה', photo: '' } },
  { key: 'viewer', label: 'ילד/ה (צפייה)', user: { uid: 'u-kid', email: 'kid@example.com', name: 'ילד/ה לדוגמה', photo: '' } },
  { key: 'new', label: 'הורה חדש/ה (גוגל)', user: { uid: 'u-new', email: 'new@example.com', name: 'הורה חדש/ה', photo: '', verified: true } },
  { key: 'second', label: 'הורה שני/ה (חשבון אחר)', user: { uid: 'u-second', email: 'second@example.com', name: 'הורה שני/ה', photo: '', verified: true } },
  { key: 'unverified', label: 'נרשם/ה בסיסמה (לא אימת מייל)', user: { uid: 'u-unv', email: 'unverified@example.com', name: '', photo: '', verified: false } },
];
for (const p of PERSONAS) if (p.user && p.user.verified === undefined) p.user.verified = true;

const S = { user: null, dirs: {}, members: {}, kids: {}, requests: {}, lookup: {}, photos: {}, assets: {}, blocked: {}, albums: {}, gallery: {}, galleryFull: {}, fieldDefs: {}, history: {} };

// id: the directory the page asks for, so ?demo works on a class page and not only at the root.
export async function seedMock(id = 'd3-2026') {
  // The real roster (seed.local.json) is never published, so the demo falls back to fictional names
  // — which is what the published ?demo link runs on.
  const load = u => fetch(new URL(u, import.meta.url)).then(r => r.ok ? r.json() : Promise.reject()).catch(() => null);
  // ?fiction forces the fictional roster even where a local seed exists (used for screenshots and tests).
  const fiction = new URLSearchParams(location.search).has('fiction');
  const kids = (!fiction && await load('../seed.local.json')) || (await load('./demo-seed.json')) || [];
  const d = id;
  S.dirs[d] = { id: d, title: 'כיתה ד3', year: '2026-2027', school: 'בית ספר שדות', city: 'בת חפר', color: 'sky', doodles: true,
    settings: { joinMode: 'roster', claimMode: 'self', fields: { birth: true, address: true, kidPhone: true, photo: true, memories: true, bookName: true, gender: true } },
    createdBy: 'admin@example.com' };
  S.kids[d] = {}; S.blocked[d] = {};
  for (const k of kids) S.kids[d][k.id] = { ...k };
  const ids = kids.map(k => k.id);
  if (ids[2]) S.kids[d][ids[2]].parentEmails = ['parent@example.com'];
  if (ids[0]) S.kids[d][ids[0]].parentEmails = ['admin@example.com'];
  if (ids[3]) S.kids[d][ids[3]].parentEmails = ['kid@example.com'];
  S.members[d] = {
    'admin@example.com': { email: 'admin@example.com', name: 'מנהלת לדוגמה', role: 'admin', kids: ids.slice(0, 1), addedAt: Date.now() - 90 * DAY },
    'parent@example.com': { email: 'parent@example.com', name: 'הורה לדוגמה', role: 'parent', kids: ids.slice(2, 3), addedAt: Date.now() - 20 * DAY },
    'kid@example.com': { email: 'kid@example.com', name: 'ילד/ה לדוגמה', role: 'viewer', kids: ids.slice(3, 4), addedAt: Date.now() - 2 * DAY },
  };
  S.requests[d] = {
    'u-x1': { id: 'u-x1', uid: 'u-x1', email: 'req1@example.com', name: 'בקשה לדוגמה', role: 'parent', kids: ids.slice(1, 2), note: 'הורה של הילד/ה השני ברשימה (לדוגמה)', phone: '0501234567' },
    'u-x2': { id: 'u-x2', uid: 'u-x2', email: 'req2@example.com', name: 'בקשה נוספת', role: 'parent', kids: [], newKid: { first: 'נטע', last: 'כהן' }, note: 'הצטרפה השנה' },
  };
  S.lookup[d] = await buildLookup(d, kids);
}

let userCb = null;
function setUser(u) { S.user = u; userCb?.(S.user && { ...S.user }); fire(); }
export function setPersona(key) { setUser(PERSONAS.find(p => p.key === key)?.user || null); }
const authErr = code => Object.assign(new Error(code), { code });

const me = () => S.user?.email;

export const api = {
  mode: 'mock',
  onUser(cb) { userCb = cb; queueMicrotask(() => cb(S.user && { ...S.user })); return () => { userCb = null; }; },
  async signInGoogle() { setPersona('new'); },
  async signUpPassword(addr, pass) {
    if (pass.length < 6) throw authErr('auth/weak-password');
    if (PERSONAS.some(p => p.user?.email === addr.toLowerCase())) throw authErr('auth/email-already-in-use');
    setUser({ uid: 'u-pw', email: addr.toLowerCase(), name: '', photo: '', verified: false });
  },
  async signInPassword(addr, pass) {
    const p = PERSONAS.find(x => x.user?.email === addr.toLowerCase());
    if (!p || pass.length < 6) throw authErr('auth/invalid-credential');
    setUser(p.user);
  },
  async resetPassword() {},
  async resendVerification() {},
  // The demo has no mailbox: "I verified" simply flips the flag.
  async refreshUser() { if (S.user && !S.user.verified) setUser({ ...S.user, verified: true }); },
  async sendEmailLink() {},
  async completeEmailLink() { return false; },
  async signOut() { setPersona('out'); },

  async isCreator() { return me() === 'admin@example.com'; },
  async getDir(id) { return S.dirs[id] ? clone(S.dirs[id]) : null; },
  watchDir(id, cb) { return sub(() => cb(S.dirs[id] ? clone(S.dirs[id]) : null)); },
  async myDirs() {
    return Object.keys(S.members).filter(d => S.members[d][me()]).map(d => ({ ...clone(S.dirs[d]), role: S.members[d][me()].role }));
  },
  async dirExists(id) { return !!S.dirs[id]; },
  async createDir(id, data, u) {
    S.dirs[id] = { id, ...clone(data), createdBy: u.email };
    S.members[id] = { [u.email]: { email: u.email, name: u.name, role: 'admin', kids: [] } };
    S.kids[id] = {}; S.requests[id] = {}; S.lookup[id] = new Map(); S.blocked[id] = {};
    fire();
  },
  async updateDir(id, patch) { Object.assign(S.dirs[id], clone(patch)); fire(); },

  watchMembership(id, cb) { return sub(() => cb(S.members[id]?.[me()] ? clone(S.members[id][me()]) : null)); },
  watchMembers(id, cb) { return sub(() => cb(Object.entries(S.members[id] || {}).map(([k, v]) => ({ id: k, ...clone(v) })))); },
  async setMember(id, addr, data) {
    addr = addr.toLowerCase();
    S.members[id][addr] = { email: addr, kids: [], ...(S.members[id][addr] || {}), ...clone(data) };
    fire();
  },
  async setRole(id, addr, role) { if (addr === me()) throw authErr('permission-denied'); S.members[id][addr].role = role; fire(); },
  async linkParent(id, addr, kidIds, linked) {
    for (const k of kidIds) {
      const pe = new Set(S.kids[id][k].parentEmails || []);
      linked ? pe.add(addr) : pe.delete(addr);
      S.kids[id][k].parentEmails = [...pe];
      if (!linked) S.kids[id][k].noSelfClaim = true;   // same as the real backend: an unlinked card is not self-claimable again
    }
    const m = S.members[id][addr];
    if (m) { const ks = new Set(m.kids || []); kidIds.forEach(k => linked ? ks.add(k) : ks.delete(k)); m.kids = [...ks]; }
    fire();
  },
  async isBlocked(id, addr) { return !!S.blocked[id]?.[addr]; },
  watchBlocked(id, cb) { return sub(() => cb(Object.values(S.blocked[id] || {}).map(clone))); },
  async blockEmail(id, addr, { kidIds = [], requestIds = [] } = {}, u) {
    addr = addr.toLowerCase();
    S.blocked[id][addr] = { id: addr, email: addr, at: Date.now(), by: u.email };
    delete S.members[id][addr];
    for (const k of kidIds) { const kk = S.kids[id][k]; kk.parentEmails = (kk.parentEmails || []).filter(e => e !== addr); kk.noSelfClaim = true; }
    for (const r of requestIds) delete S.requests[id][r];
    fire();
  },
  async unblockEmail(id, addr) { delete S.blocked[id][addr]; fire(); },
  async removeMember(id, addr, kidIds) {
    delete S.members[id][addr];
    for (const k of kidIds) { S.kids[id][k].parentEmails = (S.kids[id][k].parentEmails || []).filter(e => e !== addr); S.kids[id][k].noSelfClaim = true; }
    fire();
  },

  async findKids(id, first, last) {
    const out = [];
    if (S.blocked[id]?.[me()]) return out;
    for (const key of await typedKeys(id, first, last)) for (const k of S.lookup[id]?.get(key) || []) if (!out.some(o => o.id === k.id)) out.push(clone(k));
    return out;
  },
  async nameIndex(id) { if (S.blocked[id]?.[me()]) throw authErr('permission-denied'); return clone(S.lookup[id]?.get(NAMES_KEY) || null); },
  async syncLookup(id, map) { S.lookup[id] = map; return 0; },
  // Same rule as firestore.rules: only a card with no parent yet can be claimed; anything else is permission-denied.
  async claimKid(id, kidId, u, hasMember, role = 'parent') {
    const k = S.kids[id][kidId], cm = S.dirs[id].settings?.claimMode || 'self';
    if (S.blocked[id]?.[u.email]) throw authErr('permission-denied');
    if (!k || k.deleted || k.noSelfClaim || (k.parentEmails || []).length >= 4 || (k.parentEmails || []).includes(u.email) || cm !== 'self') throw authErr('permission-denied');
    const m = S.members[id][u.email];
    if (m && (!['parent', 'viewer'].includes(m.role) || (m.kids || []).length)) throw authErr('permission-denied');   // self-link is for one child
    Object.assign(k, { parentEmails: [...(k.parentEmails || []), u.email], ...(role === 'parent' ? { verified: true, verifiedAt: new Date().toISOString(), verifiedBy: u.email } : {}) });
    if (m) m.kids = [...(m.kids || []), kidId];
    else S.members[id][u.email] = { email: u.email, name: u.name || '', role, kids: [kidId], self: true, addedAt: Date.now() };
    fire();
  },
  async createKidAndClaim(id, kidId, data, u, hasMember) {
    const st = S.dirs[id].settings || {};
    if (S.blocked[id]?.[u.email] || (st.claimMode || 'self') !== 'self' || (st.newKidMode || 'approve') !== 'self') throw authErr('permission-denied');
    const m = S.members[id][u.email];
    if (m && (m.role !== 'parent' || (m.kids || []).length)) throw authErr('permission-denied');
    S.kids[id][kidId] = { ...clone(data), id: kidId, parentEmails: [u.email], createdBy: u.email };
    if (m) m.kids = [kidId];
    else S.members[id][u.email] = { email: u.email, name: u.name || '', role: 'parent', kids: [kidId], self: true, addedAt: Date.now() };
    fire();
  },
  async reconcileMembers(id, members, kids) {
    let n = 0;
    for (const m of members) {
      const mm = S.members[id][m.email];
      const have = [...(mm?.kids || [])];
      const want = [...new Set([...have, ...kids.filter(k => (k.parentEmails || []).includes(m.email)).map(k => k.id)])];
      if (mm && want.length !== have.length) { mm.kids = want; n++; }
    }
    if (n) fire();
    return n;
  },
  async requestJoin(id, u, req) { if (S.blocked[id]?.[u.email]) throw authErr('permission-denied'); S.requests[id][u.uid] = { id: u.uid, uid: u.uid, email: u.email, name: u.name, ...clone(req) }; fire(); },
  watchMyRequest(id, u, cb) { return sub(() => cb(S.requests[id]?.[u.uid] ? clone(S.requests[id][u.uid]) : null)); },
  async cancelRequest(id, u) { delete S.requests[id][u.uid]; fire(); },
  watchRequests(id, cb) { return sub(() => cb(Object.values(S.requests[id] || {}).map(clone))); },
  async approve(id, req, { role, kids, newKidId, newKid }) {
    const linked = [...kids];
    if (newKid) { S.kids[id][newKidId] = { id: newKidId, ...clone(newKid), parentEmails: [req.email] }; linked.push(newKidId); if (newKid.photo) S.photos[id + newKidId] = { original: newKid.photo, crop: null }; }
    const prev = S.members[id][req.email];
    S.members[id][req.email] = { ...(prev || {}), addedAt: Date.now(), email: req.email, name: req.name, role, kids: [...new Set([...(prev?.kids || []), ...linked])], ...(req.phone ? { phone: req.phone } : {}) };
    for (const k of kids) S.kids[id][k].parentEmails = [...new Set([...(S.kids[id][k].parentEmails || []), req.email])];
    delete S.requests[id][req.id];
    fire();
  },
  async reject(id, req) { delete S.requests[id][req.id]; fire(); },

  // Mirrors the rules: only an admin, or a member linked to at least one child, can read the cards.
  watchKids(id, cb) {
    return sub(() => {
      const m = S.members[id]?.[me()];
      const linked = m && (m.role === 'admin' || (m.kids || []).length);
      cb(linked ? Object.entries(S.kids[id] || {}).map(([k, v]) => ({ ...clone(v), id: k })) : []);
    });
  },
  newKidId() { return 'k' + (++seq); },
  async createKid(id, kidId, data) { S.kids[id][kidId] = { ...clone(data), id: kidId }; fire(); },
  async saveKid(id, kidId, patch, u) { Object.assign(S.kids[id][kidId], clone(patch), { updatedBy: u.email }); fire(); },
  async addKidsBulk(id, kids) {
    for (const k of kids) { const kidId = k.id || 'k' + (++seq); S.kids[id][kidId] = { parentEmails: [], ...clone(k), id: kidId }; }
    fire();
  },
  async hardDeleteKid(id, kidId) {
    delete S.kids[id][kidId]; delete S.photos[id + kidId];
    for (const s of PHOTO_SLOTS) delete S.assets[id + kidId + s.slot];
    for (const [k, h] of Object.entries(S.history[id] || {})) if (h.kid === kidId) delete S.history[id][k];
    fire();
  },

  // ---------- custom fields + change history (in memory) ----------
  watchFieldDefs(id, cb) { return sub(() => cb(S.fieldDefs[id] ? clone(S.fieldDefs[id]) : null)); },
  async saveFieldDefs(id, data) { S.fieldDefs[id] = clone(data); fire(); },
  watchHistory(id, kidId, cb) {
    return sub(() => cb(Object.entries(S.history[id] || {}).filter(([, h]) => !kidId || h.kid === kidId).map(([k, h]) => ({ id: k, ...clone(h) })).sort((a, b) => b.ms - a.ms).slice(0, kidId ? 1e3 : 300)));
  },
  async saveKidLogged(id, kidId, patch, entry, u) {
    Object.assign(S.kids[id][kidId], clone(patch), { updatedBy: u.email });
    const h = 'h' + (++seq);
    (S.history[id] ||= {})[h] = { kid: kidId, ...clone(entry), by: u.email, ms: Date.now() + seq };
    fire(); return h;
  },
  async getPhoto(id, kidId) { return S.photos[id + kidId] ? clone(S.photos[id + kidId]) : null; },
  async savePhoto(id, kidId, res) {
    if (res.remove) { S.kids[id][kidId].photo = ''; delete S.photos[id + kidId]; }
    else { S.kids[id][kidId].photo = res.photo; S.photos[id + kidId] = { original: res.original, crop: res.crop || null }; }
    fire();
  },

  async getAsset(id, kidId, slot) {
    const a = S.assets[id + kidId + slot];
    return a ? clone(a) : null;
  },
  async saveAsset(id, kidId, slot, res) {
    const field = slotField(slot);
    if (!field) throw new Error('unknown slot: ' + slot);
    if (res.remove) { S.kids[id][kidId][field] = ''; delete S.assets[id + kidId + slot]; }
    else {
      S.kids[id][kidId][field] = res.thumb;
      S.assets[id + kidId + slot] = { photo: res.photo, original: res.original, crop: res.crop || null };
    }
    fire();
  },

  // ---------- photo gallery (in memory) ----------
  watchAlbums(id, admin, cb) { return sub(() => cb(Object.entries(S.albums[id] || {}).filter(([, v]) => admin || !v.hidden).map(([k, v]) => ({ id: k, ...clone(v) })))); },
  async saveAlbum(id, albumId, data) {
    const k = albumId || 'a' + (++seq);
    (S.albums[id] ||= {})[k] = { ...(S.albums[id][k] || {}), ...clone(data) };
    fire(); return k;
  },
  watchGallery(id, album, admin, cb) {
    return sub(() => cb(Object.entries(S.gallery[id] || {}).filter(([, v]) => (album === null || v.album === album) && (admin || !v.hidden)).map(([k, v]) => ({ id: k, ...clone(v) }))));
  },
  async addPhoto(id, meta, full, me) {
    const k = 'p' + (++seq);
    (S.gallery[id] ||= {})[k] = { ...clone(meta), hidden: false, by: me.email };
    (S.galleryFull[id] ||= {})[k] = { data: full, by: me.email };
    fire(); return k;
  },
  async savePhotoMeta(id, photoId, patch) { Object.assign(S.gallery[id][photoId], clone(patch)); fire(); },
  async getFull(id, photoId) { return S.galleryFull[id]?.[photoId] ? clone(S.galleryFull[id][photoId]) : null; },
  async deletePhoto(id, photoId) { delete S.gallery[id]?.[photoId]; delete S.galleryFull[id]?.[photoId]; fire(); },
  async setAlbumHidden(id, albumId, hidden) {
    for (const v of Object.values(S.gallery[id] || {})) if (v.album === albumId) v.hidden = hidden;
    S.albums[id][albumId].hidden = hidden; fire();
  },
  async deleteAlbum(id, albumId) {
    for (const [k, v] of Object.entries(S.gallery[id] || {})) if (v.album === albumId) { delete S.gallery[id][k]; delete S.galleryFull[id]?.[k]; }
    delete S.albums[id][albumId]; fire();
  },
};
