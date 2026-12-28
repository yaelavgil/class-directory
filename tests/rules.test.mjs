// Security-rules tests for firestore.rules, for the Firebase emulator.
//
//   npm i --no-save firebase-tools @firebase/rules-unit-testing firebase
//   npx firebase emulators:exec --only firestore --project demo-cd "node tests/rules.test.mjs"
//
// Fictional data only. Written 24.12.2026 alongside the rules. First run 28.12.2026 (Temurin JDK 25 + firebase-tools in a scratch folder):
// 79 of 79 pass against the rules with custom fields + history; the 6 custom-field/history cases fail against the older rules, as they should.
// firebase-tools needs a JDK 25 or newer.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, writeBatch, arrayUnion, query, where, serverTimestamp } from 'firebase/firestore';

const D = 'c1';
const env = await initializeTestEnvironment({ projectId: 'demo-cd', firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') } });
const who = (email, extra = {}) => env.authenticatedContext('uid-' + email, { email, email_verified: true, ...extra }).firestore();
const path = (...p) => ['dirs', D, ...p];

async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'dirs', D), { title: 'ד3', createdBy: 'admin@x.com', settings: { joinMode: 'roster', claimMode: 'self' } });
    await setDoc(doc(db, ...path('members', 'admin@x.com')), { email: 'admin@x.com', role: 'admin', kids: [] });
    await setDoc(doc(db, ...path('members', 'p1@x.com')), { email: 'p1@x.com', role: 'parent', kids: ['k1'] });
    await setDoc(doc(db, ...path('members', 'viewer@x.com')), { email: 'viewer@x.com', role: 'viewer', kids: [] });
    await setDoc(doc(db, ...path('kids', 'k1')), { first: 'א', last: 'ב', parentEmails: ['p1@x.com'], deleted: false });
    await setDoc(doc(db, ...path('kids', 'k2')), { first: 'ג', last: 'ד', parentEmails: [], deleted: false });
    await setDoc(doc(db, ...path('kids', 'k3')), { first: 'ה', last: 'ו', parentEmails: [], deleted: true });
    await setDoc(doc(db, ...path('lookup', 'abc')), { kids: [{ id: 'k2', label: 'ג ד' }] });
    await setDoc(doc(db, ...path('photos', 'k1')), { original: 'x' });
  });
}
let n = 0, bad = 0;
const t = async (name, fn) => { await seed(); try { await fn(); n++; console.log('ok  ', name); } catch (e) { bad++; console.log('FAIL', name, '\n    ', e.message.split('\n')[0]); } };

// ---- reading ----
await t('unlinked member cannot read cards', () => assertFails(getDocs(collection(who('viewer@x.com'), ...path('kids')))));
await t('unlinked member cannot read a photo', () => assertFails(getDoc(doc(who('viewer@x.com'), ...path('photos', 'k1')))));
await t('non-member cannot read cards', () => assertFails(getDocs(collection(who('stranger@x.com'), ...path('kids')))));
await t('unverified email cannot read anything', () => assertFails(getDocs(collection(who('p1@x.com', { email_verified: false }), ...path('kids')))));
await t('linked parent reads the cards', () => assertSucceeds(getDocs(collection(who('p1@x.com'), ...path('kids')))));
await t('admin reads the cards', () => assertSucceeds(getDocs(collection(who('admin@x.com'), ...path('kids')))));

// ---- lookup ----
await t('stranger can get one lookup entry', () => assertSucceeds(getDoc(doc(who('stranger@x.com'), ...path('lookup', 'abc')))));
await t('stranger cannot list the lookup', () => assertFails(getDocs(collection(who('stranger@x.com'), ...path('lookup')))));
await t('parent cannot write the lookup', () => assertFails(setDoc(doc(who('p1@x.com'), ...path('lookup', 'zzz')), { kids: [] })));
await t('legacy roster not readable by a stranger', () => assertFails(getDoc(doc(who('stranger@x.com'), ...path('public', 'roster')))));

// ---- self-link (first parent) ----
const claim = (db, email, kid, extra = {}) => {
  const b = writeBatch(db);
  b.update(doc(db, ...path('kids', kid)), { parentEmails: arrayUnion(email) });
  b.set(doc(db, ...path('members', email)), { email, name: 'n', role: 'parent', kids: [kid], addedBy: email, addedAt: new Date(), self: true, ...extra });
  return b.commit();
};
await t('stranger links themself to a card with no parent', () => assertSucceeds(claim(who('new@x.com'), 'new@x.com', 'k2')));
await t('...and can then read the cards', async () => { await claim(who('new@x.com'), 'new@x.com', 'k2'); await assertSucceeds(getDocs(collection(who('new@x.com'), ...path('kids')))); });
await t('...and can edit that card, but not parentEmails', async () => {
  const db = who('new@x.com'); await claim(db, 'new@x.com', 'k2');
  await assertSucceeds(updateDoc(doc(db, ...path('kids', 'k2')), { address: 'x' }));
  await assertFails(updateDoc(doc(db, ...path('kids', 'k2')), { parentEmails: ['new@x.com', 'other@x.com'] }));
});
await t('a second parent may link themself to a card that already has one (by design)', () => assertSucceeds(claim(who('new@x.com'), 'new@x.com', 'k1')));
await t('cannot add someone else as a parent', () => {
  const db = who('new@x.com'), b = writeBatch(db);
  b.update(doc(db, ...path('kids', 'k2')), { parentEmails: arrayUnion('other@x.com') });
  b.set(doc(db, ...path('members', 'new@x.com')), { email: 'new@x.com', name: 'n', role: 'parent', kids: ['k2'], addedBy: 'new@x.com', addedAt: new Date(), self: true });
  return assertFails(b.commit());
});
await t('cannot link twice to the same card', () => assertFails(claim(who('p1@x.com'), 'p1@x.com', 'k1')));
await t('cannot link to a deleted card', () => assertFails(claim(who('new@x.com'), 'new@x.com', 'k3')));
await t('admin cannot demote themself', () => assertFails(updateDoc(doc(who('admin@x.com'), ...path('members', 'admin@x.com')), { role: 'viewer' })));
await t('admin cannot delete their own membership', () => assertFails(deleteDoc(doc(who('admin@x.com'), ...path('members', 'admin@x.com')))));
await t('admin can still change someone else\'s role', () => assertSucceeds(updateDoc(doc(who('admin@x.com'), ...path('members', 'p1@x.com')), { role: 'viewer' })));
await t('cannot link as admin', () => assertFails(claim(who('new@x.com'), 'new@x.com', 'k2', { role: 'admin' })));
await t('cannot link two cards at once', () => assertFails(claim(who('new@x.com'), 'new@x.com', 'k2', { kids: ['k2', 'k1'] })));
await t('cannot link someone else', () => assertFails(claim(who('new@x.com'), 'other@x.com', 'k2')));
await t('cannot add extra fields to my member document', () => assertFails(claim(who('new@x.com'), 'new@x.com', 'k2', { phone: '1' })));
await t('card write alone (no member document) is refused', () => assertFails(updateDoc(doc(who('new@x.com'), ...path('kids', 'k2')), { parentEmails: ['new@x.com'] })));
await t('member document alone (no card write) is refused', () => assertFails(setDoc(doc(who('new@x.com'), ...path('members', 'new@x.com')), { email: 'new@x.com', name: '', role: 'parent', kids: ['k2'], addedBy: 'new@x.com', self: true })));
await t('a linked parent cannot claim a second card', async () => {
  const db = who('p1@x.com'); const b = writeBatch(db);
  b.update(doc(db, ...path('kids', 'k2')), { parentEmails: ['p1@x.com'] });
  b.update(doc(db, ...path('members', 'p1@x.com')), { kids: arrayUnion('k2') });
  await assertFails(b.commit());
});
await t('an unlinked parent member can link themself via update', async () => {
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), ...path('members', 'u@x.com')), { email: 'u@x.com', role: 'parent', kids: [] }));
  const db = who('u@x.com'); const b = writeBatch(db);
  b.update(doc(db, ...path('kids', 'k2')), { parentEmails: ['u@x.com'] });
  b.update(doc(db, ...path('members', 'u@x.com')), { kids: ['k2'] });
  await assertSucceeds(b.commit());
});
await t('claimMode approve switches self-link off', async () => {
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), 'dirs', D), { settings: { joinMode: 'roster', claimMode: 'approve' } }));
  await assertFails(claim(who('new@x.com'), 'new@x.com', 'k2'));
});

// ---- requests ----
const req = (db, uid, extra = {}) => setDoc(doc(db, ...path('requests', uid)), { uid, email: uid.replace('uid-', ''), name: 'n', photo: '', role: 'parent', kids: ['k1'], kidLabels: ['א ב'], newKid: null, note: '', phone: '0501234567', at: new Date(), ...extra });
await t('second parent can file a request', () => assertSucceeds(req(who('two@x.com'), 'uid-two@x.com')));
await t('a request cannot ask for admin', () => assertFails(req(who('two@x.com'), 'uid-two@x.com', { role: 'admin' })));
await t('a request cannot carry extra fields', () => assertFails(req(who('two@x.com'), 'uid-two@x.com', { isAdmin: true })));
await t('a request cannot be filed for someone else', () => assertFails(req(who('two@x.com'), 'uid-other@x.com')));
await t('admin can read requests, a stranger cannot', async () => {
  await req(who('two@x.com'), 'uid-two@x.com');
  await assertSucceeds(getDocs(collection(who('admin@x.com'), ...path('requests'))));
  await assertFails(getDocs(collection(who('stranger@x.com'), ...path('requests'))));
});

// ---- editing ----
await t('parent edits own card fields', () => assertSucceeds(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { address: 'x' })));
await t('parent cannot edit another card', () => assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k2')), { address: 'x' })));
await t('parent cannot add an email to their own card', () => assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { parentEmails: ['p1@x.com', 'x@x.com'] })));
await t('parent cannot promote themself', () => assertFails(updateDoc(doc(who('p1@x.com'), ...path('members', 'p1@x.com')), { role: 'admin' })));
await t('admin links a second parent', async () => {
  const db = who('admin@x.com'); const b = writeBatch(db);
  b.update(doc(db, ...path('kids', 'k1')), { parentEmails: arrayUnion('p2@x.com') });
  b.set(doc(db, ...path('members', 'p2@x.com')), { email: 'p2@x.com', role: 'parent', kids: arrayUnion('k1') }, { merge: true });
  await assertSucceeds(b.commit());
});

// ---- added after the independent review (24.12.2026) ----
await t('an unlinked card (noSelfClaim) cannot be self-claimed', async () => {
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), ...path('kids', 'k2')), { noSelfClaim: true }));
  await assertFails(claim(who('new@x.com'), 'new@x.com', 'k2'));
});
await t('a parent cannot clear noSelfClaim or set it', () => assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { noSelfClaim: false })));
await t('claim cannot point at a sub-document through the card id', async () => {
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), ...path('kids', 'k1', 'assets', 'baby')), { parentEmails: [] }));
  const db = who('p1@x.com'); // already linked, so this must fail on the member rule as well; the point is the path check
  await assertFails(setDoc(doc(who('inj@x.com'), ...path('members', 'inj@x.com')), { email: 'inj@x.com', name: '', role: 'parent', kids: ['k1/assets/baby'], addedBy: 'inj@x.com', self: true }));
});
await t('a parent cannot restore a card from the trash', async () => {
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), ...path('kids', 'k1')), { deleted: true }));
  await assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { deleted: false }));
});
await t('a parent can move their card to the trash', () => assertSucceeds(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { deleted: true, deletedBy: 'p1@x.com', updatedBy: 'p1@x.com' })));
await t('an oversized photo is refused', () => assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { photo: 'x'.repeat(400000) })));
await t('updatedBy cannot be spoofed', () => assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { address: 'x', updatedBy: 'admin@x.com' })));
await t('a viewer cannot create cards even in open mode', async () => {
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), 'dirs', D), { settings: { joinMode: 'open', claimMode: 'self' } }));
  await assertFails(setDoc(doc(who('viewer@x.com'), ...path('kids', 'n1')), { first: 'a', last: 'b', parentEmails: ['viewer@x.com'], deleted: false }));
});
await t('a request needs an existing directory', () => assertFails(setDoc(doc(who('two@x.com'), 'dirs', 'nope', 'requests', 'uid-two@x.com'), { uid: 'uid-two@x.com', email: 'two@x.com', name: '', photo: '', role: 'parent', kids: [], at: new Date() })));

// ---- blocking and verification (24.12.2026, second round) ----
await t('a blocked address cannot link itself', async () => {
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), ...path('blocked', 'new@x.com')), { email: 'new@x.com' }));
  await assertFails(claim(who('new@x.com'), 'new@x.com', 'k2'));
});
await t('a blocked address cannot look names up or file a request', async () => {
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), ...path('blocked', 'two@x.com')), { email: 'two@x.com' }));
  await assertFails(getDoc(doc(who('two@x.com'), ...path('lookup', 'abc'))));
  await assertFails(req(who('two@x.com'), 'uid-two@x.com'));
});
await t('a parent cannot write the block list; the blocked person can read only their own entry', async () => {
  await assertFails(setDoc(doc(who('p1@x.com'), ...path('blocked', 'x@x.com')), { email: 'x@x.com' }));
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), ...path('blocked', 'two@x.com')), { email: 'two@x.com' }));
  await assertSucceeds(getDoc(doc(who('two@x.com'), ...path('blocked', 'two@x.com'))));
  await assertFails(getDoc(doc(who('two@x.com'), ...path('blocked', 'other@x.com'))));
});
await t('admin blocks: removes member, unlinks card, records the block, in one batch', async () => {
  const db = who('admin@x.com'); const b = writeBatch(db);
  b.set(doc(db, ...path('blocked', 'p1@x.com')), { email: 'p1@x.com' });
  b.delete(doc(db, ...path('members', 'p1@x.com')));
  b.update(doc(db, ...path('kids', 'k1')), { parentEmails: [], noSelfClaim: true });
  await assertSucceeds(b.commit());
});
await t('linked parent verifies their own card as themself', () => assertSucceeds(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { verified: true, verifiedAt: 'x', verifiedBy: 'p1@x.com', updatedBy: 'p1@x.com' })));
await t('a parent cannot sign verification as someone else', () => assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { verified: true, verifiedBy: 'admin@x.com' })));
await t('a parent cannot verify another child\'s card', () => assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k2')), { verified: true, verifiedBy: 'p1@x.com' })));
await t('self-link may set verification as the claimer, not as someone else', async () => {
  const mk = by => { const db = who('new@x.com'); const b = writeBatch(db);
    b.update(doc(db, ...path('kids', 'k2')), { parentEmails: ['new@x.com'], verified: true, verifiedBy: by });
    b.set(doc(db, ...path('members', 'new@x.com')), { email: 'new@x.com', name: '', role: 'parent', kids: ['k2'], addedBy: 'new@x.com', self: true });
    return b.commit(); };
  await assertFails(mk('admin@x.com'));
  await assertSucceeds(mk('new@x.com'));
});


// ---- settings newKidMode / kidsEdit (24.12.2026, third round) ----
const setSettings = patch => env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'dirs', D), { title: 'ד3', createdBy: 'admin@x.com', settings: { joinMode: 'roster', claimMode: 'self', ...patch } }));
const newCard = (email, kid, extra = {}) => { const db = who(email), b = writeBatch(db);
  b.set(doc(db, ...path('kids', kid)), { first: 'חדש', last: 'ילד', parentEmails: [email], deleted: false, createdBy: email, ...extra });
  b.set(doc(db, ...path('members', email)), { email, name: 'n', role: 'parent', kids: [kid], addedBy: email, addedAt: new Date(), self: true });
  return b.commit(); };
await t('new card by a stranger is refused while newKidMode is approve (default)', () => assertFails(newCard('fresh@x.com', 'kn1')));
await t('new card by a stranger works when newKidMode is self', async () => { await setSettings({ newKidMode: 'self' }); await assertSucceeds(newCard('fresh@x.com', 'kn2')); await setSettings({}); });
await t('...but not when claimMode is approve', async () => { await setSettings({ newKidMode: 'self', claimMode: 'approve' }); await assertFails(newCard('fresh@x.com', 'kn3')); await setSettings({}); });
await t('...and the new card must list only me as parent', async () => { await setSettings({ newKidMode: 'self' }); await assertFails(newCard('fresh@x.com', 'kn4', { parentEmails: ['fresh@x.com', 'other@x.com'] })); await setSettings({}); });
await t('a child account (viewer) cannot edit the card while kidsEdit is off', async () => {
  await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), ...path('members', 'kid@x.com')), { email: 'kid@x.com', role: 'viewer', kids: ['k4'] }); await setDoc(doc(c.firestore(), ...path('kids', 'k4')), { first: 'ט', last: 'י', parentEmails: ['kid@x.com'], deleted: false }); });
  await assertFails(updateDoc(doc(who('kid@x.com'), ...path('kids', 'k4')), { address: 'x' }));
});
await t('...and can when kidsEdit is on', async () => {
  // every test starts from a fresh seed, so the child account and card are created here (the previous test's setup is gone)
  await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), ...path('members', 'kid@x.com')), { email: 'kid@x.com', role: 'viewer', kids: ['k4'] }); await setDoc(doc(c.firestore(), ...path('kids', 'k4')), { first: 'ט', last: 'י', parentEmails: ['kid@x.com'], deleted: false }); });
  await setSettings({ kidsEdit: true }); await assertSucceeds(updateDoc(doc(who('kid@x.com'), ...path('kids', 'k4')), { address: 'x' })); await setSettings({});
});
await t('a child account can link itself to a card (role viewer)', () => {
  const db = who('kid2@x.com'), b = writeBatch(db);
  b.update(doc(db, ...path('kids', 'k2')), { parentEmails: arrayUnion('kid2@x.com') });
  b.set(doc(db, ...path('members', 'kid2@x.com')), { email: 'kid2@x.com', name: '', role: 'viewer', kids: ['k2'], addedBy: 'kid2@x.com', addedAt: new Date(), self: true });
  return assertSucceeds(b.commit());
});

// ---- custom fields + history (rules added 26.12.2026; NOT yet run, no emulator on the machine) ----
const setFields = parentIds => env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), ...path('public', 'fields')), { defs: [], region: 'IL', parentIds }));
await t('parent may fill a custom field that is on the parent list', async () => { await setFields(['ca']); await assertSucceeds(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { x: { ca: 'v' } })); });
await t('parent may not touch a custom field that is admin-only', async () => { await setFields(['ca']); await assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { x: { cb: 'v' } })); });
await t('parent keeps an admin-only answer when saving the rest', async () => {
  await env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), ...path('kids', 'k1')), { x: { cb: 'secret' } }));
  await setFields(['ca']);
  await assertSucceeds(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { x: { cb: 'secret', ca: 'v' } }));
});
await t('parent may not change an existing admin-only answer', async () => {
  await env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), ...path('kids', 'k1')), { x: { cb: 'secret' } }));
  await setFields(['ca']);
  await assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { x: { cb: 'changed' } }));
});
await t('with no field list at all a parent cannot write x', () => assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { x: { ca: 'v' } })));
await t('admin writes any custom field', () => assertSucceeds(updateDoc(doc(who('admin@x.com'), ...path('kids', 'k1')), { x: { cz: 1 } })));
await t('x too large (31 keys) is refused for a parent', async () => {
  const ids = Array.from({ length: 31 }, (_, i) => 'c' + i); await setFields(ids);
  await assertFails(updateDoc(doc(who('p1@x.com'), ...path('kids', 'k1')), { x: Object.fromEntries(ids.map(i => [i, 1])) }));
});
const entry = { kid: 'k1', kidName: 'א ב', action: 'edit', before: { first: 'א' }, after: { first: 'ב' }, by: 'admin@x.com', ms: 1 };
await t('admin writes a history entry', () => assertSucceeds(setDoc(doc(who('admin@x.com'), ...path('history', 'h1')), entry)));
await t('history entry must carry the admin\'s own email', () => assertFails(setDoc(doc(who('admin@x.com'), ...path('history', 'h1')), { ...entry, by: 'other@x.com' })));
await t('history entry with an unknown key is refused', () => assertFails(setDoc(doc(who('admin@x.com'), ...path('history', 'h1')), { ...entry, extra: 1 })));
await t('a history entry cannot be edited', async () => { await setDoc(doc(who('admin@x.com'), ...path('history', 'h1')), entry); await assertFails(updateDoc(doc(who('admin@x.com'), ...path('history', 'h1')), { after: {} })); });
await t('a parent cannot write history', () => assertFails(setDoc(doc(who('p1@x.com'), ...path('history', 'h1')), { ...entry, by: 'p1@x.com' })));
await t('a parent cannot read history', async () => { await setDoc(doc(who('admin@x.com'), ...path('history', 'h1')), entry); await assertFails(getDoc(doc(who('p1@x.com'), ...path('history', 'h1')))); });
await t('a parent cannot list history', () => assertFails(getDocs(collection(who('p1@x.com'), ...path('history')))));
await t('admin lists and deletes history', async () => { const db = who('admin@x.com'); await setDoc(doc(db, ...path('history', 'h1')), entry); await assertSucceeds(getDocs(collection(db, ...path('history')))); await assertSucceeds(deleteDoc(doc(db, ...path('history', 'h1')))); });
await t('only linked members read the field list; only admin writes it', async () => {
  await setFields([]);
  await assertSucceeds(getDoc(doc(who('p1@x.com'), ...path('public', 'fields'))));
  await assertFails(getDoc(doc(who('stranger@x.com'), ...path('public', 'fields'))));
  await assertFails(setDoc(doc(who('p1@x.com'), ...path('public', 'fields')), { defs: [], parentIds: ['ca'] }));
  await assertSucceeds(setDoc(doc(who('admin@x.com'), ...path('public', 'fields')), { defs: [], parentIds: ['ca'] }));
});

// ---- photo gallery (rules added 25.12.2026; first run 28.12.2026) ----
const galOn = () => setSettings({ galleryOn: true });
const seedGal = () => env.withSecurityRulesDisabled(async c => {
  const db = c.firestore();
  await setDoc(doc(db, ...path('albums', 'a1')), { title: 'טיול', hidden: false });
  await setDoc(doc(db, ...path('albums', 'a2')), { title: 'מוסתר', hidden: true });
  await setDoc(doc(db, ...path('gallery', 'p1')), { album: 'a1', thumb: 't', hidden: false, by: 'p1@x.com', kids: [], tags: [] });
  await setDoc(doc(db, ...path('gallery', 'p2')), { album: 'a1', thumb: 't', hidden: true, by: 'admin@x.com', kids: [], tags: [] });
  await setDoc(doc(db, ...path('gallery', 'p3')), { album: 'a1', thumb: 't', hidden: false, by: 'other@x.com', kids: [], tags: [] });
  for (const id of ['p1', 'p2', 'p3']) await setDoc(doc(db, ...path('galleryFull', id)), { data: 'x', by: 'p1@x.com' });
  await setDoc(doc(db, ...path('members', 'other@x.com')), { email: 'other@x.com', role: 'parent', kids: ['k2'] });
  await setDoc(doc(db, ...path('members', 'kidv@x.com')), { email: 'kidv@x.com', role: 'viewer', kids: ['k2'] });
});
const meta = (extra = {}) => ({ album: 'a1', thumb: 't', caption: '', date: '', tags: [], kids: [], order: 1, hidden: false, by: 'p1@x.com', at: serverTimestamp(), ...extra });
const upload = (email, m = meta(), full = { data: 'x', by: email, at: serverTimestamp() }) => { const db = who(email), b = writeBatch(db); b.set(doc(db, ...path('gallery', 'new1')), m); b.set(doc(db, ...path('galleryFull', 'new1')), full); return b.commit(); };
await t('gallery off: a parent reads no album and no photo', async () => { await seedGal(); await assertFails(getDoc(doc(who('p1@x.com'), ...path('gallery', 'p1')))); await assertFails(getDoc(doc(who('p1@x.com'), ...path('albums', 'a1')))); });
await t('gallery off: a parent cannot upload', async () => { await seedGal(); await assertFails(upload('p1@x.com')); });
await t('gallery on: a linked parent reads a visible photo and album', async () => { await seedGal(); await galOn(); await assertSucceeds(getDoc(doc(who('p1@x.com'), ...path('gallery', 'p1')))); await assertSucceeds(getDoc(doc(who('p1@x.com'), ...path('albums', 'a1')))); });
await t('gallery on: a hidden photo and a hidden album are not readable by a parent', async () => { await seedGal(); await galOn(); await assertFails(getDoc(doc(who('p1@x.com'), ...path('gallery', 'p2')))); await assertFails(getDoc(doc(who('p1@x.com'), ...path('albums', 'a2')))); });
await t('gallery on: a parent can list only with hidden == false', async () => { await seedGal(); await galOn(); const db = who('p1@x.com'); await assertSucceeds(getDocs(query(collection(db, ...path('gallery')), where('hidden', '==', false)))); await assertFails(getDocs(collection(db, ...path('gallery')))); });
await t('gallery on: admin reads hidden photos and albums', async () => { await seedGal(); await galOn(); await assertSucceeds(getDoc(doc(who('admin@x.com'), ...path('gallery', 'p2')))); await assertSucceeds(getDocs(collection(who('admin@x.com'), ...path('albums')))); });
await t('gallery on: a student (viewer) reads the photos but cannot upload', async () => { await seedGal(); await galOn(); await assertSucceeds(getDoc(doc(who('kidv@x.com'), ...path('gallery', 'p1')))); await assertFails(upload('kidv@x.com', meta({ by: 'kidv@x.com' }))); });
await t('gallery on: an unlinked member reads nothing', async () => { await seedGal(); await galOn(); await assertFails(getDoc(doc(who('viewer@x.com'), ...path('gallery', 'p1')))); });
await t('gallery on: a parent uploads a photo (card + full picture in one batch)', async () => { await seedGal(); await galOn(); await assertSucceeds(upload('p1@x.com')); });
await t('upload as someone else is refused', async () => { await seedGal(); await galOn(); await assertFails(upload('p1@x.com', meta({ by: 'other@x.com' }))); });
await t('upload already hidden is refused', async () => { await seedGal(); await galOn(); await assertFails(upload('p1@x.com', meta({ hidden: true }))); });
await t('upload with an unknown key is refused', async () => { await seedGal(); await galOn(); await assertFails(upload('p1@x.com', meta({ extra: 1 }))); });
await t('upload with an oversized thumbnail is refused', async () => { await seedGal(); await galOn(); await assertFails(upload('p1@x.com', meta({ thumb: 'x'.repeat(100001) }))); });
await t('upload with an oversized full picture is refused', async () => { await seedGal(); await galOn(); await assertFails(upload('p1@x.com', meta(), { data: 'x'.repeat(700001), by: 'p1@x.com', at: serverTimestamp() })); });
await t('a parent edits the caption of their own photo', async () => { await seedGal(); await galOn(); await assertSucceeds(updateDoc(doc(who('p1@x.com'), ...path('gallery', 'p1')), { caption: 'שלום', updatedBy: 'p1@x.com' })); });
await t('a parent cannot edit someone else\'s photo', async () => { await seedGal(); await galOn(); await assertFails(updateDoc(doc(who('p1@x.com'), ...path('gallery', 'p3')), { caption: 'x', updatedBy: 'p1@x.com' })); });
await t('a parent cannot hide their own photo or change its owner', async () => { await seedGal(); await galOn(); const r = doc(who('p1@x.com'), ...path('gallery', 'p1')); await assertFails(updateDoc(r, { hidden: true })); await assertFails(updateDoc(r, { by: 'other@x.com' })); });
await t('a parent deletes their own photo, not someone else\'s', async () => { await seedGal(); await galOn(); await assertSucceeds(deleteDoc(doc(who('p1@x.com'), ...path('gallery', 'p1')))); await assertFails(deleteDoc(doc(who('p1@x.com'), ...path('gallery', 'p3')))); });
await t('a parent cannot create or change albums', async () => { await seedGal(); await galOn(); await assertFails(setDoc(doc(who('p1@x.com'), ...path('albums', 'a9')), { title: 'x' })); await assertFails(updateDoc(doc(who('p1@x.com'), ...path('albums', 'a1')), { title: 'y' })); });
await t('admin hides, reorders and deletes anything', async () => { await seedGal(); await galOn(); const db = who('admin@x.com'); await assertSucceeds(updateDoc(doc(db, ...path('gallery', 'p3')), { hidden: true, order: 5 })); await assertSucceeds(deleteDoc(doc(db, ...path('gallery', 'p3')))); await assertSucceeds(setDoc(doc(db, ...path('albums', 'a9')), { title: 'x' })); });
await t('the full picture of a hidden photo is not readable by a parent', async () => { await seedGal(); await galOn(); await assertSucceeds(getDoc(doc(who('p1@x.com'), ...path('galleryFull', 'p1')))); await assertFails(getDoc(doc(who('p1@x.com'), ...path('galleryFull', 'p2')))); });

console.log(`\n${n} passed, ${bad} failed`);
await env.cleanup();
process.exit(bad ? 1 : 0);
