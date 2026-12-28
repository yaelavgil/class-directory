// Firestore/Auth backend. Same interface as api-mock.js.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut as fbSignOut,
  sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, reload,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, collectionGroup, query, where,
  onSnapshot, writeBatch, serverTimestamp, arrayUnion, arrayRemove, getDocs, orderBy, limit,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { FIREBASE_CONFIG } from './config.js';
import { PHOTO_SLOTS, slotField } from './slots.js';
// loaded with the same ?v= as this file, so a deploy never pairs a new backend with a cached names.js
const { typedKeys, NAMES_KEY } = await import('./names.js' + new URL(import.meta.url).search);

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);
const EMAIL_KEY = 'cd.emailForSignIn';

const email = () => (auth.currentUser?.email || '').toLowerCase();
const userOut = u => u && { uid: u.uid, email: u.email.toLowerCase(), name: u.displayName || '', photo: u.photoURL || '', verified: !!u.emailVerified };
let userCb = null;
const snapList = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
// A listener that the server refuses is dead for good, so a refusal is retried a few times. That matters right after a parent links
// themself: the member document shows up locally before the server has committed the batch, the first listen on the kids is refused, and
// without a retry the page stayed empty until a reload (28.12.2026). The first refusal still reports "nothing" at once, as before.
const watch = (ref, cb, map) => {
  let off = () => {}, timer, tries = 0, dead = false;
  const go = () => { off = onSnapshot(ref, s => { tries = 0; cb(map(s)); }, err => {
    console.warn(err); if (tries === 0) cb(map(null));
    if (!dead && err?.code === 'permission-denied' && tries < 4) timer = setTimeout(go, 700 * ++tries);
  }); };
  go();
  return () => { dead = true; clearTimeout(timer); off(); };
};

export const api = {
  mode: 'firebase',

  // ---------- auth ----------
  onUser(cb) { userCb = cb; return onAuthStateChanged(auth, u => cb(userOut(u))); },
  signInGoogle() { return signInWithPopup(auth, new GoogleAuthProvider()); },
  // Email + password. A new account must verify its address before the rules let it in (email_verified).
  async signUpPassword(addr, pass, name) {
    const cred = await createUserWithEmailAndPassword(auth, addr, pass);
    await sendEmailVerification(cred.user, { url: location.href.split('#')[0] });
    return cred;
  },
  signInPassword(addr, pass) { return signInWithEmailAndPassword(auth, addr, pass); },
  resetPassword(addr) { return sendPasswordResetEmail(auth, addr, { url: location.href.split('#')[0] }); },
  resendVerification() { return sendEmailVerification(auth.currentUser, { url: location.href.split('#')[0] }); },
  // Verification happens in the mailbox, so the signed-in session has to be told. Reload, take a fresh token, re-announce.
  async refreshUser() {
    if (!auth.currentUser) return;
    await reload(auth.currentUser);
    await auth.currentUser.getIdToken(true);
    userCb?.(userOut(auth.currentUser));
  },
  async sendEmailLink(addr) {
    await sendSignInLinkToEmail(auth, addr, { url: location.href.split('#')[0], handleCodeInApp: true });
    try { localStorage.setItem(EMAIL_KEY, addr); } catch {}
  },
  async completeEmailLink(askEmail) {
    if (!isSignInWithEmailLink(auth, location.href)) return false;
    let addr = null;
    try { addr = localStorage.getItem(EMAIL_KEY); } catch {}
    if (!addr) addr = await askEmail();
    if (!addr) return false;
    await signInWithEmailLink(auth, addr, location.href);
    try { localStorage.removeItem(EMAIL_KEY); } catch {}
    history.replaceState(null, '', location.pathname);
    return true;
  },
  signOut() { return fbSignOut(auth); },

  // ---------- directories ----------
  // creators/{email} marks who may open directories. The owner (hard-coded in the rules only) self-registers on first sign-in.
  async isCreator() {
    try {
      if ((await getDoc(doc(db, 'creators', email()))).exists()) return true;
      await setDoc(doc(db, 'creators', email()), { at: serverTimestamp() });
      return true;
    } catch { return false; }
  },
  async getDir(id) {
    const s = await getDoc(doc(db, 'dirs', id));
    return s.exists() ? { id, ...s.data() } : null;
  },
  watchDir(id, cb) { return watch(doc(db, 'dirs', id), cb, s => s?.exists() ? { id, ...s.data() } : null); },
  async myDirs() {
    const ms = await getDocs(query(collectionGroup(db, 'members'), where('email', '==', email())));
    const out = [];
    for (const m of ms.docs) {
      const dirId = m.ref.parent.parent.id;
      const dir = await this.getDir(dirId);
      if (dir) out.push({ ...dir, role: m.data().role });
    }
    return out;
  },
  async dirExists(id) { return (await getDoc(doc(db, 'dirs', id))).exists(); },
  async createDir(id, data, me) {
    const b = writeBatch(db);
    b.set(doc(db, 'dirs', id), { ...data, createdBy: me.email, createdAt: serverTimestamp() });
    b.set(doc(db, 'dirs', id, 'members', me.email), { email: me.email, name: me.name, role: 'admin', kids: [], addedAt: serverTimestamp(), addedBy: me.email });
    await b.commit();
  },
  updateDir(id, patch) { return updateDoc(doc(db, 'dirs', id), patch); },

  // ---------- membership ----------
  watchMembership(id, cb) { return watch(doc(db, 'dirs', id, 'members', email()), cb, s => s?.exists() ? s.data() : null); },
  watchMembers(id, cb) { return watch(collection(db, 'dirs', id, 'members'), cb, s => s ? snapList(s) : []); },
  async setMember(id, addr, data, me) {
    addr = addr.toLowerCase();
    const b = writeBatch(db);
    // No default `kids` here: with merge an array is replaced, so re-adding a member would wipe their children.
    b.set(doc(db, 'dirs', id, 'members', addr), { email: addr, addedAt: serverTimestamp(), addedBy: me.email, ...data }, { merge: true });
    await b.commit();
  },
  setRole(id, addr, role) { return updateDoc(doc(db, 'dirs', id, 'members', addr), { role }); },
  async linkParent(id, addr, kidIds, linked) {
    const b = writeBatch(db);
    const op = linked ? arrayUnion : arrayRemove;
    // Unlinking marks the card noSelfClaim, so the removed person cannot link themself back through the self-service step.
    for (const k of kidIds) b.update(doc(db, 'dirs', id, 'kids', k), linked ? { parentEmails: op(addr) } : { parentEmails: op(addr), noSelfClaim: true });
    b.update(doc(db, 'dirs', id, 'members', addr), { kids: op(...kidIds) });
    await b.commit();
  },
  // ---------- blocking ----------
  // A blocked email cannot link itself, file a request or look names up again (the rules check dirs/{d}/blocked/{email}).
  // The Auth account itself cannot be deleted from here (that needs the Admin SDK and a server, i.e. Blaze), but with no
  // membership and no way back in it has no access at all.
  async isBlocked(id, addr) {
    try { return (await getDoc(doc(db, 'dirs', id, 'blocked', addr))).exists(); } catch { return false; }
  },
  watchBlocked(id, cb) { return watch(collection(db, 'dirs', id, 'blocked'), cb, s => s ? snapList(s) : []); },
  async blockEmail(id, addr, { kidIds = [], requestIds = [] } = {}, me) {
    addr = addr.toLowerCase();
    const b = writeBatch(db);
    b.set(doc(db, 'dirs', id, 'blocked', addr), { email: addr, at: serverTimestamp(), by: me.email });
    b.delete(doc(db, 'dirs', id, 'members', addr));
    for (const k of kidIds) b.update(doc(db, 'dirs', id, 'kids', k), { parentEmails: arrayRemove(addr), noSelfClaim: true });
    for (const r of requestIds) b.delete(doc(db, 'dirs', id, 'requests', r));
    await b.commit();
  },
  unblockEmail(id, addr) { return deleteDoc(doc(db, 'dirs', id, 'blocked', addr)); },
  async removeMember(id, addr, kidIds) {
    const b = writeBatch(db);
    b.delete(doc(db, 'dirs', id, 'members', addr));
    for (const k of kidIds) b.update(doc(db, 'dirs', id, 'kids', k), { parentEmails: arrayRemove(addr), noSelfClaim: true });
    await b.commit();
  },

  // ---------- finding a child by name ----------
  // Exact-name lookup only (dirs/{d}/lookup/{key}). The class list itself is not readable before a parent is linked.
  async findKids(id, first, last) {
    const out = [];
    for (const key of await typedKeys(id, first, last)) {
      // Errors are NOT swallowed: "the index is not available" must not look like "no such child".
      const s = await getDoc(doc(db, 'dirs', id, 'lookup', key));
      for (const k of s.data()?.kids || []) if (!out.some(o => o.id === k.id)) out.push(k);
    }
    return out;
  },
  // Names for the type-ahead (dirs/{d}/lookup/_names). null = the index has not been built yet.
  async nameIndex(id) {
    const s = await getDoc(doc(db, 'dirs', id, 'lookup', NAMES_KEY));
    return s.exists() ? s.data().kids || [] : null;
  },
  // Admin: keep the lookup in step with the cards. map: key -> [{id,label}].
  async syncLookup(id, map) {
    const have = await getDocs(collection(db, 'dirs', id, 'lookup'));
    const ops = [];
    for (const [key, kids] of map) {
      const cur = have.docs.find(d => d.id === key)?.data()?.kids;
      if (JSON.stringify(cur) !== JSON.stringify(kids)) ops.push(b => b.set(doc(db, 'dirs', id, 'lookup', key), { kids }));
    }
    for (const d of have.docs) if (!map.has(d.id)) ops.push(b => b.delete(d.ref));
    for (let i = 0; i < ops.length; i += 400) { const b = writeBatch(db); ops.slice(i, i + 400).forEach(f => f(b)); await b.commit(); }
    return ops.length;
  },
  // Self-service link: add me as a parent of the card. The rules accept it only as this exact pair of writes (card gains exactly me + my member doc).
  async claimKid(id, kidId, me, hasMember, role = 'parent') {
    const b = writeBatch(db);
    // A parent confirming "this is my child" also verifies the card (verified/verifiedBy are checked by the rules). A child's own account does not.
    const ver = role === 'parent' ? { verified: true, verifiedAt: new Date().toISOString(), verifiedBy: me.email } : {};
    b.update(doc(db, 'dirs', id, 'kids', kidId), { parentEmails: arrayUnion(me.email), ...ver });
    const mref = doc(db, 'dirs', id, 'members', me.email);
    if (hasMember) b.update(mref, { kids: arrayUnion(kidId) });
    else b.set(mref, { email: me.email, name: me.name || '', role, kids: [kidId], addedAt: serverTimestamp(), addedBy: me.email, self: true });
    await b.commit();
  },
  // A parent adds a child who is not on the list (when the admin allows it): the new card and my own member document in one batch.
  async createKidAndClaim(id, kidId, data, me, hasMember) {
    const b = writeBatch(db);
    b.set(doc(db, 'dirs', id, 'kids', kidId), { ...data, parentEmails: [me.email], createdAt: serverTimestamp(), createdBy: me.email });
    const mref = doc(db, 'dirs', id, 'members', me.email);
    if (hasMember) b.update(mref, { kids: arrayUnion(kidId) });
    else b.set(mref, { email: me.email, name: me.name || '', role: 'parent', kids: [kidId], addedAt: serverTimestamp(), addedBy: me.email, self: true });
    await b.commit();
  },
  // Admin housekeeping: the member's own `kids` list is what opens the class page to them, so it must match the cards.
  async reconcileMembers(id, members, kids) {
    const ops = [];
    for (const m of members) {
      // Additive only: a card that lists this parent must be on their list. Removals go through linkParent(…, false).
      const have = [...(m.kids || [])];
      const want = [...new Set([...have, ...kids.filter(k => (k.parentEmails || []).includes(m.email)).map(k => k.id)])];
      if (want.length !== have.length) ops.push([m.email, want]);
    }
    if (!ops.length) return 0;
    const b = writeBatch(db);
    for (const [e, want] of ops) b.update(doc(db, 'dirs', id, 'members', e), { kids: want });
    await b.commit();
    return ops.length;
  },

  // ---------- join requests ----------
  requestJoin(id, me, req) {
    return setDoc(doc(db, 'dirs', id, 'requests', me.uid), { ...req, uid: me.uid, email: me.email, name: me.name, photo: me.photo, at: serverTimestamp() });
  },
  watchMyRequest(id, me, cb) { return watch(doc(db, 'dirs', id, 'requests', me.uid), cb, s => s?.exists() ? s.data() : null); },
  cancelRequest(id, me) { return deleteDoc(doc(db, 'dirs', id, 'requests', me.uid)); },
  watchRequests(id, cb) { return watch(collection(db, 'dirs', id, 'requests'), cb, s => s ? snapList(s) : []); },
  async approve(id, req, { role, kids, newKidId, newKid }, me) {
    const b = writeBatch(db);
    const linked = [...kids];
    if (newKid) {
      b.set(doc(db, 'dirs', id, 'kids', newKidId), { ...newKid, parentEmails: [req.email], createdAt: serverTimestamp(), createdBy: me.email });
      linked.push(newKidId);
      // A photo the parent attached to the request becomes the card's photo, with itself as the "original" (the same as the Wix import).
      if (newKid.photo) b.set(doc(db, 'dirs', id, 'photos', newKidId), { original: newKid.photo, crop: null, at: serverTimestamp(), by: me.email });
    }
    // merge + arrayUnion: approving a second request for someone already in must add to their children, not replace them.
    b.set(doc(db, 'dirs', id, 'members', req.email), { email: req.email, name: req.name || '', role, kids: arrayUnion(...linked), ...(req.phone ? { phone: req.phone } : {}), addedAt: serverTimestamp(), addedBy: me.email }, { merge: true });
    for (const k of kids) b.update(doc(db, 'dirs', id, 'kids', k), { parentEmails: arrayUnion(req.email) });
    b.delete(doc(db, 'dirs', id, 'requests', req.id));
    await b.commit();
  },
  reject(id, req) { return deleteDoc(doc(db, 'dirs', id, 'requests', req.id)); },

  // ---------- kids ----------
  watchKids(id, cb) { return watch(collection(db, 'dirs', id, 'kids'), cb, s => s ? snapList(s) : []); },
  newKidId(id) { return doc(collection(db, 'dirs', id, 'kids')).id; },
  createKid(id, kidId, data, me) {
    return setDoc(doc(db, 'dirs', id, 'kids', kidId), { ...data, createdAt: serverTimestamp(), createdBy: me.email });
  },
  saveKid(id, kidId, patch, me) {
    return updateDoc(doc(db, 'dirs', id, 'kids', kidId), { ...patch, updatedAt: serverTimestamp(), updatedBy: me.email });
  },
  async addKidsBulk(id, kids, me) {
    for (let i = 0; i < kids.length; i += 400) {
      const b = writeBatch(db);
      for (const k of kids.slice(i, i + 400)) {
        const { id: kidId = doc(collection(db, 'dirs', id, 'kids')).id, ...data } = k;
        b.set(doc(db, 'dirs', id, 'kids', kidId), { parentEmails: [], ...data, createdAt: serverTimestamp(), createdBy: me.email });
      }
      await b.commit();
    }
  },
  async hardDeleteKid(id, kidId) {
    const b = writeBatch(db);
    b.delete(doc(db, 'dirs', id, 'kids', kidId));
    b.delete(doc(db, 'dirs', id, 'photos', kidId));
    // Deleting a document leaves its subcollections behind, so the extra photo slots go explicitly.
    for (const s of PHOTO_SLOTS) b.delete(doc(db, 'dirs', id, 'kids', kidId, 'assets', s.slot));
    await b.commit();
    // A permanent deletion is a real one: the change history of this child goes too.
    const hs = await getDocs(query(collection(db, 'dirs', id, 'history'), where('kid', '==', kidId)));
    for (let i = 0; i < hs.docs.length; i += 400) {
      const hb = writeBatch(db);
      hs.docs.slice(i, i + 400).forEach(d => hb.delete(d.ref));
      await hb.commit();
    }
  },

  // ---------- custom fields + change history (admin) ----------
  // dirs/{d}/public/fields = { defs, region, parentIds }: only labels and settings, never a child's data.
  watchFieldDefs(id, cb) { return watch(doc(db, 'dirs', id, 'public', 'fields'), cb, s => s && s.exists() ? s.data() : null); },
  saveFieldDefs(id, data, me) { return setDoc(doc(db, 'dirs', id, 'public', 'fields'), { ...data, updatedAt: serverTimestamp(), updatedBy: me.email }); },
  // history/{id}: one entry per admin change, readable and writable by admins only. before/after hold only the fields that changed
  // (never the photos, which are too big to copy). Entries are never edited.
  watchHistory(id, kidId, cb) {
    const c = collection(db, 'dirs', id, 'history');
    return watch(kidId ? query(c, where('kid', '==', kidId)) : query(c, orderBy('ms', 'desc'), limit(300)), cb, s => s ? snapList(s).sort((a, b) => b.ms - a.ms) : []);
  },
  // The card change and its history entry are written in one batch, so one never exists without the other.
  // Until the history rules are published the batch is refused as a whole; then the card is saved without an entry, so editing never breaks.
  async saveKidLogged(id, kidId, patch, entry, me) {
    const ref = doc(db, 'dirs', id, 'kids', kidId), upd = { ...patch, updatedAt: serverTimestamp(), updatedBy: me.email };
    if (!this.historyDenied) {
      const b = writeBatch(db), h = doc(collection(db, 'dirs', id, 'history'));
      b.update(ref, upd);
      b.set(h, { kid: kidId, ...entry, by: me.email, ms: Date.now(), at: serverTimestamp() });
      try { await b.commit(); return h.id; } catch (err) {
        if (err.code !== 'permission-denied') throw err;
        this.historyDenied = true; console.warn('history rules are not published yet: saving without a history entry');
      }
    }
    await updateDoc(ref, upd);
    return null;
  },

  // Card image lives on the kid doc; the larger original + framing sit in photos/{kidId} so the list stays light.
  async getPhoto(id, kidId) {
    const s = await getDoc(doc(db, 'dirs', id, 'photos', kidId));
    return s.exists() ? s.data() : null;
  },
  async savePhoto(id, kidId, res, me) {
    const b = writeBatch(db);
    if (res.remove) {
      b.update(doc(db, 'dirs', id, 'kids', kidId), { photo: '', updatedAt: serverTimestamp(), updatedBy: me.email });
      b.delete(doc(db, 'dirs', id, 'photos', kidId));
    } else {
      b.update(doc(db, 'dirs', id, 'kids', kidId), { photo: res.photo, updatedAt: serverTimestamp(), updatedBy: me.email });
      b.set(doc(db, 'dirs', id, 'photos', kidId), { original: res.original, crop: res.crop || null, at: serverTimestamp(), by: me.email });
    }
    await b.commit();
  },

  // Extra photo slots (baby, grade 1, …). One document per slot under the kid, since a Firestore
  // document caps at 1MB and several 1200px originals do not fit together. The kid document keeps
  // only the small thumbnail, so loading the directory stays cheap.
  async getAsset(id, kidId, slot) {
    const s = await getDoc(doc(db, 'dirs', id, 'kids', kidId, 'assets', slot));
    return s.exists() ? s.data() : null;
  },
  async saveAsset(id, kidId, slot, res, me) {
    const field = slotField(slot);
    if (!field) throw new Error('unknown slot: ' + slot);
    const b = writeBatch(db);
    const ref = doc(db, 'dirs', id, 'kids', kidId, 'assets', slot);
    if (res.remove) {
      b.update(doc(db, 'dirs', id, 'kids', kidId), { [field]: '', updatedAt: serverTimestamp(), updatedBy: me.email });
      b.delete(ref);
    } else {
      b.update(doc(db, 'dirs', id, 'kids', kidId), { [field]: res.thumb, updatedAt: serverTimestamp(), updatedBy: me.email });
      b.set(ref, { photo: res.photo, original: res.original, crop: res.crop || null, at: serverTimestamp(), by: me.email });
    }
    await b.commit();
  },

  // ---------- photo gallery ----------
  // albums/{id}: title, date, tags, order, hidden, isDefault. gallery/{id}: thumbnail + details of one photo.
  // galleryFull/{id}: the 1200px picture, read only when a photo is opened or downloaded.
  // A non-admin asks only for albums that are not hidden: the rules let them read nothing else.
  watchAlbums(id, admin, cb) {
    const c = collection(db, 'dirs', id, 'albums');
    return watch(admin ? c : query(c, where('hidden', '==', false)), cb, s => s ? snapList(s) : []);
  },
  async saveAlbum(id, albumId, data, me) {
    const ref = albumId ? doc(db, 'dirs', id, 'albums', albumId) : doc(collection(db, 'dirs', id, 'albums'));
    await setDoc(ref, { ...data, updatedAt: serverTimestamp(), updatedBy: me.email }, { merge: true });
    return ref.id;
  },
  // album === null: every album. Non-admins only ever ask for photos that are not hidden (the rules require it).
  watchGallery(id, album, admin, cb) {
    const c = collection(db, 'dirs', id, 'gallery'), q = [];
    if (album !== null) q.push(where('album', '==', album));
    if (!admin) q.push(where('hidden', '==', false));
    return watch(q.length ? query(c, ...q) : c, cb, s => s ? snapList(s) : []);
  },
  async addPhoto(id, meta, full, me) {
    const ref = doc(collection(db, 'dirs', id, 'gallery'));
    const b = writeBatch(db);
    b.set(ref, { ...meta, hidden: false, by: me.email, at: serverTimestamp() });
    b.set(doc(db, 'dirs', id, 'galleryFull', ref.id), { data: full, by: me.email, at: serverTimestamp() });
    await b.commit();
    return ref.id;
  },
  savePhotoMeta(id, photoId, patch, me) {
    return updateDoc(doc(db, 'dirs', id, 'gallery', photoId), { ...patch, updatedAt: serverTimestamp(), updatedBy: me.email });
  },
  async getFull(id, photoId) {
    const s = await getDoc(doc(db, 'dirs', id, 'galleryFull', photoId));
    return s.exists() ? s.data() : null;
  },
  async deletePhoto(id, photoId) {
    const b = writeBatch(db);
    b.delete(doc(db, 'dirs', id, 'gallery', photoId));
    b.delete(doc(db, 'dirs', id, 'galleryFull', photoId));
    await b.commit();
  },
  // Hiding an album hides its photos too (admin only), so nothing stays readable through the "all" tab.
  async setAlbumHidden(id, albumId, hidden, me) {
    const snap = await getDocs(query(collection(db, 'dirs', id, 'gallery'), where('album', '==', albumId)));
    const refs = snap.docs.map(d => d.ref);
    for (let i = 0; i < refs.length; i += 400) {
      const b = writeBatch(db);
      for (const r of refs.slice(i, i + 400)) b.update(r, { hidden, updatedAt: serverTimestamp(), updatedBy: me.email });
      await b.commit();
    }
    await updateDoc(doc(db, 'dirs', id, 'albums', albumId), { hidden, updatedAt: serverTimestamp(), updatedBy: me.email });
  },
  async deleteAlbum(id, albumId) {
    const snap = await getDocs(query(collection(db, 'dirs', id, 'gallery'), where('album', '==', albumId)));
    const ids = snap.docs.map(d => d.id);
    for (let i = 0; i < ids.length; i += 200) {
      const b = writeBatch(db);
      for (const pid of ids.slice(i, i + 200)) { b.delete(doc(db, 'dirs', id, 'gallery', pid)); b.delete(doc(db, 'dirs', id, 'galleryFull', pid)); }
      await b.commit();
    }
    await deleteDoc(doc(db, 'dirs', id, 'albums', albumId));
  },
};
