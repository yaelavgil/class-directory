// Class photo gallery: albums, photos, tags, kids tagged in a photo, downloads (single, selected, all) for the yearbook.
// Everything lives in Firestore (no Storage: that needs the Blaze plan). Each photo is two documents:
//   gallery/{id}      the small card: 360px thumbnail + album, date, caption, tags, tagged kids, order, who added it
//   galleryFull/{id}  the 1200px picture, read only when a photo is opened or downloaded
// Listing an album therefore reads only thumbnails. This module owns its own events (data-g / data-gform),
// so app.js only has to call init(), view(), paint() and open().
let C = null;
const g = {
  album: '*', albums: [], photos: [], loading: true, started: false,
  sel: new Set(), selecting: false, kid: '', tag: '', lb: null, lbDlg: null, full: new Map(), busy: false,
  unA: null, unP: null,
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const role = () => C.st.member?.role;
const me = () => C.st.user?.email;
const admin = () => role() === 'admin';
const canUp = () => admin() || role() === 'parent';
const canEdit = p => admin() || (role() === 'parent' && p.by === me());
const dirId = () => C.st.dirId;
const kids = () => C.st.kids.filter(k => !k.deleted).sort(C.byName);
const kidName = id => { const k = C.st.kids.find(x => x.id === id); return k ? C.fullName(k) : ''; };
const fmtDate = s => { if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return ''; const [y, m, d] = s.split('-'); return `${+d}.${+m}.${y.slice(2)}`; };
const parseTags = s => [...new Set(String(s || '').split(/[,،\n]+/).map(t => t.trim().slice(0, 24)).filter(Boolean))].slice(0, 12);
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.title || a.id).localeCompare(String(b.title || b.id), 'he');

// ---------- albums ----------
const realAlbums = () => g.albums.filter(a => admin() || !a.hidden).sort(byOrder);
const defaultAlbumId = () => g.albums.find(a => a.isDefault && !a.hidden)?.id || '';
const albumTitle = id => id === '' ? 'כללי' : (g.albums.find(a => a.id === id)?.title || 'אלבום שנמחק');
const albumChoices = () => [{ id: '', title: 'כללי' }, ...realAlbums()];
const albumOptions = sel => albumChoices().map(a => `<option value="${esc(a.id)}" ${a.id === sel ? 'selected' : ''}>${esc(a.title)}${a.id === defaultAlbumId() ? ' (ברירת מחדל)' : ''}</option>`).join('');

// ---------- data ----------
function watchAlbums() { g.unA?.(); g.unA = C.api.watchAlbums(dirId(), admin(), list => { g.albums = list; paint(); }); }
function watchPhotos() {
  g.unP?.(); g.photos = []; g.loading = true; g.sel.clear();
  g.unP = C.api.watchGallery(dirId(), g.album === '*' ? null : g.album, admin(), list => {
    g.photos = list.sort(byOrder); g.loading = false;
    for (const id of [...g.sel]) if (!g.photos.some(p => p.id === id)) g.sel.delete(id);
    paint(); if (g.lbDlg?.open) showLb();
  });
}
function shown() {
  return g.photos.filter(p => (!g.kid || (p.kids || []).includes(g.kid)) && (!g.tag || (p.tags || []).includes(g.tag)));
}

export function init(ctx) {
  C = ctx;
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./gallery.css', import.meta.url).href;
  document.head.append(css);
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', e => {
    if (!g.lbDlg?.open) return;
    if (e.key === 'ArrowLeft') step(1); else if (e.key === 'ArrowRight') step(-1);
  });
}

export function open() {
  C.st.view = 'gallery';
  g.kid = ''; g.tag = ''; g.selecting = false; g.sel.clear();
  g.album = defaultAlbumId();
  g.started = true; watchAlbums(); watchPhotos();
  C.rerender(); window.scrollTo(0, 0);
}
export function close() {
  C.st.view = 'dir'; g.unA?.(); g.unP?.(); g.unA = g.unP = null; g.started = false; g.full.clear();
  C.rerender(); window.scrollTo(0, 0);
}
export const isOpen = () => C?.st.view === 'gallery';

// ---------- view ----------
export function view() {
  return `<div id="galroot" class="gal">${html()}</div>`;
}
export function paint() {
  const el = document.getElementById('galroot');
  if (el && isOpen()) el.innerHTML = html();
}

function html() {
  const list = shown();
  const tagsHere = [...new Set(g.photos.flatMap(p => p.tags || []))].sort((a, b) => a.localeCompare(b, 'he'));
  const albumNow = g.album === '*' ? null : g.albums.find(a => a.id === g.album);
  const tabs = [{ id: '*', title: 'הכול' }, ...albumChoices()];
  const kidsHere = [...new Set(g.photos.flatMap(p => p.kids || []))];
  return `
  <div class="gbar">
    <button class="chip-btn" data-g="back">← חזרה לכיתה</button>
    <h2>גלריה</h2>
    <div class="gact">
      ${canUp() ? `<button class="chip-btn gadd" data-g="upload">+ הוספת תמונות</button>` : ''}
      <button class="chip-btn ${g.selecting ? 'on' : ''}" data-g="select">${g.selecting ? 'סיום בחירה' : 'בחירה'}</button>
      <button class="chip-btn" data-g="dlall" ${list.length ? '' : 'disabled'}>הורדת הכול (${list.length})</button>
      ${admin() ? `<button class="chip-btn" data-g="albums">אלבומים</button>` : ''}
    </div>
  </div>
  <div class="gtabs" role="tablist">${tabs.map(t => `<button role="tab" class="gtab ${t.id === g.album ? 'on' : ''}" data-g="tab" data-id="${esc(t.id)}">${esc(t.title)}${t.id !== '*' && g.albums.find(a => a.id === t.id)?.hidden ? ' 🙈' : ''}</button>`).join('')}</div>
  ${albumNow && (albumNow.date || (albumNow.tags || []).length) ? `<p class="galmeta">${albumNow.date ? esc(fmtDate(albumNow.date)) : ''} ${(albumNow.tags || []).map(t => `<span class="gtag">${esc(t)}</span>`).join('')}</p>` : ''}
  <div class="gfilters">
    <label>ילד/ה <select data-gf="kid"><option value="">כולם</option>${kids().filter(k => kidsHere.includes(k.id) || k.id === g.kid).map(k => `<option value="${esc(k.id)}" ${k.id === g.kid ? 'selected' : ''}>${esc(C.fullName(k))}</option>`).join('')}</select></label>
    ${tagsHere.length ? `<label>תגית <select data-gf="tag"><option value="">הכול</option>${tagsHere.map(t => `<option ${t === g.tag ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : ''}
    ${g.kid || g.tag ? `<button class="link" data-g="clearf">ניקוי סינון</button>` : ''}
  </div>
  ${g.selecting ? selBar() : ''}
  ${g.loading ? `<p class="muted gempty">טוענים…</p>` : list.length ? `<div class="ggrid">${list.map(tile).join('')}</div>` : emptyMsg()}`;
}

const emptyMsg = () => `<div class="gempty"><b>${g.kid || g.tag ? 'אין תמונות שמתאימות לסינון' : 'עוד אין תמונות כאן'}</b>
  ${canUp() && !g.kid && !g.tag ? `<span>אפשר להתחיל עם ״הוספת תמונות״ למעלה.</span>` : ''}</div>`;

function tile(p) {
  const on = g.sel.has(p.id);
  return `<figure class="gtile ${on ? 'sel' : ''} ${p.hidden ? 'hid' : ''}">
    <button class="gimg" data-g="tile" data-id="${esc(p.id)}" aria-label="${esc(p.caption || 'תמונה')}"><img src="${esc(p.thumb)}" alt="" loading="lazy"></button>
    ${g.selecting ? `<span class="gck">${on ? '✓' : ''}</span>` : ''}
    ${p.hidden ? `<span class="ghid">מוסתרת</span>` : ''}
    ${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}
  </figure>`;
}

function selBar() {
  const ps = g.photos.filter(p => g.sel.has(p.id));
  const n = ps.length, allMine = n > 0 && ps.every(canEdit);
  return `<div class="gselbar"><b>${n ? `נבחרו ${n}` : 'לוחצים על תמונות כדי לבחור'}</b>
    <button class="chip-btn" data-g="dlsel" ${n ? '' : 'disabled'}>הורדה</button>
    <button class="chip-btn" data-g="selall">בחירת כל מה שמוצג</button>
    ${allMine ? `<button class="chip-btn" data-g="movesel">העברה לאלבום</button><button class="chip-btn danger" data-g="delsel">מחיקה</button>` : ''}
    ${n ? `<button class="link" data-g="selnone">ניקוי</button>` : ''}</div>`;
}

// ---------- events ----------
function onClick(e) {
  const el = e.target.closest('[data-g]'); if (!el || !C) return;
  const a = el.dataset.g, id = el.dataset.id;
  const run = fn => fn().catch(err => { console.error(err); C.toast('משהו השתבש: ' + (err.code || err.message || err)); });
  if (a === 'back') close();
  else if (a === 'tab') { g.album = id; watchPhotos(); paint(); }
  else if (a === 'select') { g.selecting = !g.selecting; g.sel.clear(); paint(); }
  else if (a === 'tile') { if (g.selecting) { g.sel.has(id) ? g.sel.delete(id) : g.sel.add(id); paint(); } else openLb(id); }
  else if (a === 'selall') { shown().forEach(p => g.sel.add(p.id)); paint(); }
  else if (a === 'selnone') { g.sel.clear(); paint(); }
  else if (a === 'clearf') { g.kid = ''; g.tag = ''; paint(); }
  else if (a === 'upload') uploadDialog();
  else if (a === 'dlsel') run(() => downloadMany(g.photos.filter(p => g.sel.has(p.id))));
  else if (a === 'dlall') run(() => downloadMany(shown()));
  else if (a === 'delsel') run(() => deleteMany(g.photos.filter(p => g.sel.has(p.id))));
  else if (a === 'movesel') moveDialog(g.photos.filter(p => g.sel.has(p.id)));
  else if (a === 'albums') albumsDialog();
  else if (a === 'lbprev') step(-1);
  else if (a === 'lbnext') step(1);
  else if (a === 'lbdl') run(() => downloadMany([g.photos.find(p => p.id === g.lb)], true));
  else if (a === 'lbedit') editDialog(g.photos.find(p => g.lb === p.id));
  else if (a === 'lbdel') run(async () => { const p = g.photos.find(x => x.id === g.lb); if (await deleteMany([p])) g.lbDlg?.close(); });
  else if (a === 'lbhide') run(async () => { const p = g.photos.find(x => x.id === g.lb); await C.api.savePhotoMeta(dirId(), p.id, { hidden: !p.hidden }, C.st.user); C.toast(p.hidden ? 'התמונה מוצגת שוב' : 'התמונה מוסתרת מכולם חוץ ממנהלות'); });
  else if (a === 'lbfwd' || a === 'lbback') run(() => nudge(g.photos.find(p => p.id === g.lb), a === 'lbback' ? -1 : 1));
  else if (a === 'newalbum') albumForm(null);
  else if (a === 'albedit') albumForm(g.albums.find(x => x.id === id));
  else if (a === 'albup' || a === 'albdown') run(() => nudgeAlbum(id, a === 'albup' ? -1 : 1));
  else if (a === 'albhide') run(async () => { const al = g.albums.find(x => x.id === id); await C.api.setAlbumHidden(dirId(), id, !al.hidden, C.st.user); C.toast(al.hidden ? 'האלבום מוצג שוב' : 'האלבום והתמונות שבו מוסתרים'); refreshAlbums(); });
  else if (a === 'albdef') run(async () => { for (const al of g.albums) if (!!al.isDefault !== (al.id === id)) await C.api.saveAlbum(dirId(), al.id, { isDefault: al.id === id }, C.st.user); C.toast(id ? 'ברירת המחדל עודכנה' : 'ברירת המחדל: כללי'); refreshAlbums(); });
  else if (a === 'albdel') run(async () => {
    const al = g.albums.find(x => x.id === id);
    if (!confirm(`למחוק את האלבום ״${al.title}״ ואת כל התמונות שבו? אי אפשר לשחזר.`)) return;
    await C.api.deleteAlbum(dirId(), id); if (g.album === id) { g.album = ''; watchPhotos(); } C.toast('האלבום נמחק'); refreshAlbums();
  });
}

function onChange(e) {
  const el = e.target; if (!C) return;
  if (el.dataset.gf) { g[el.dataset.gf] = el.value; paint(); }
  else if (el.name === 'gfiles' && el.closest('form[data-gform=upload]')) {
    const n = el.files.length; el.closest('form').querySelector('.gpicked').textContent = n ? `${n} תמונות נבחרו` : '';
  }
}
function onInput(e) {
  const el = e.target;
  if (el.dataset?.gkidfilter !== undefined) {
    const q = el.value.trim();
    el.closest('.gkids').querySelectorAll('label').forEach(l => { l.hidden = !!q && !l.textContent.includes(q); });
  }
}
function onSubmit(e) {
  const f = e.target, kind = f.dataset.gform; if (!kind || !C) return;
  e.preventDefault();
  if (g.busy) return;
  const run = async fn => { g.busy = true; try { await fn(); } catch (err) { console.error(err); C.toast('משהו השתבש: ' + (err.code || err.message || err)); } finally { g.busy = false; } };
  if (kind === 'upload') run(() => doUpload(f));
  else if (kind === 'edit') run(() => doEdit(f));
  else if (kind === 'move') run(() => doMove(f));
  else if (kind === 'album') run(() => doAlbum(f));
}

// ---------- pickers ----------
const kidPicks = sel => `<div class="gkids"><input type="search" placeholder="חיפוש ילד/ה" data-gkidfilter aria-label="חיפוש ילד/ה">
  <div class="gkidlist">${kids().map(k => `<label><input type="checkbox" name="gkid" value="${esc(k.id)}" ${sel.includes(k.id) ? 'checked' : ''}> ${esc(C.fullName(k))}</label>`).join('')}</div></div>`;
const pickedKids = f => [...f.querySelectorAll('[name=gkid]:checked')].map(i => i.value);

// ---------- upload ----------
async function reencode(dataUrl, max, q) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return { url: c.toDataURL('image/jpeg', q), w: c.width, h: c.height };
}
// 1200px for opening and downloading (kept under what a rule allows), 360px for the grid.
async function prepare(file) {
  const full = await C.toOriginal(file);
  let big = { url: full };
  if (full.length > 600000) big = await reencode(full, 1000, 0.7);
  if (big.url.length > 650000) big = await reencode(full, 800, 0.65);
  const thumb = await reencode(full, 360, 0.7);
  return { full: big.url, thumb: thumb.url };
}

function uploadDialog() {
  const d = C.openDialog(`<h2>הוספת תמונות</h2>
    <form data-gform="upload" class="gform">
      <label class="gdrop"><input type="file" name="gfiles" accept="image/*,.heic,.heif" multiple>
        <span class="big">📷</span><b>בחירת תמונות</b><span class="hint">אפשר לבחור כמה בבת אחת, גם מהאייפון.</span><span class="gpicked"></span></label>
      <label>לאיזה אלבום<select name="album">${albumOptions(g.album !== '*' && albumChoices().some(a => a.id === g.album) ? g.album : defaultAlbumId())}</select></label>
      <div class="grid2">
        <label>תאריך (לא חובה)<input type="date" name="date"></label>
        <label>תגיות (מופרדות בפסיק)<input name="tags" placeholder="למשל: טיול, יום ספורט" data-maxlen="80"></label>
      </div>
      <details class="gdet"><summary>מי בתמונות (לא חובה)</summary>${kidPicks([])}<p class="hint">הסימון חל על כל התמונות שבהעלאה הזו. אפשר לשנות לכל תמונה אחר כך.</p></details>
      <p class="gprog" role="status"></p>
      <div class="dlg-actions"><button class="btn">העלאה</button></div>
    </form>`, 'gdlg');
  return d;
}

async function doUpload(f) {
  const files = [...f.elements.gfiles.files];
  if (!files.length) { C.toast('לא נבחרו תמונות'); return; }
  const meta = { album: f.elements.album.value, date: f.elements.date.value || '', tags: parseTags(f.elements.tags.value), kids: pickedKids(f), caption: '' };
  const prog = f.querySelector('.gprog'), btn = f.querySelector('.btn'); btn.disabled = true;
  let ok = 0; const bad = [];
  const t0 = Date.now();
  for (const [i, file] of files.entries()) {
    prog.textContent = `מעלים ${i + 1} מתוך ${files.length}…`;
    try {
      const { full, thumb } = await prepare(file);
      await C.api.addPhoto(dirId(), { ...meta, thumb, order: t0 + i }, full, C.st.user);
      ok++;
    } catch (err) { console.error(err); bad.push(file.name || `#${i + 1}`); }
  }
  f.closest('dialog').close();
  C.toast(bad.length ? `נוספו ${ok}. לא הצלחנו: ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? '…' : ''}` : `נוספו ${ok} תמונות ✓`);
  if (ok && g.album !== '*' && g.album !== meta.album) { g.album = meta.album; watchPhotos(); }
}

// ---------- lightbox ----------
async function fullOf(id) {
  if (g.full.has(id)) return g.full.get(id);
  const r = await C.api.getFull(dirId(), id);
  if (r?.data) { if (g.full.size > 12) g.full.delete(g.full.keys().next().value); g.full.set(id, r.data); }
  return r?.data || '';
}
function lbHtml(p, i, n) {
  const kidsT = (p.kids || []).map(kidName).filter(Boolean);
  return `<div class="lbtop"><span class="lbn">${i + 1} / ${n}</span><span class="lbal">${esc(albumTitle(p.album || ''))}${p.date ? ` · ${esc(fmtDate(p.date))}` : ''}</span></div>
    <div class="lbstage"><button class="lbnav" data-g="lbnext" aria-label="הבאה">‹</button>
      <img class="lbimg" src="${esc(p.thumb)}" alt="${esc(p.caption || '')}" data-pid="${esc(p.id)}">
      <button class="lbnav" data-g="lbprev" aria-label="הקודמת">›</button></div>
    ${p.caption ? `<p class="lbcap">${esc(p.caption)}</p>` : ''}
    ${(p.tags || []).length || kidsT.length ? `<p class="lbtags">${(p.tags || []).map(t => `<span class="gtag">${esc(t)}</span>`).join('')}${kidsT.map(n => `<span class="gtag kid">${esc(n)}</span>`).join('')}</p>` : ''}
    <div class="lbacts"><button class="btn" data-g="lbdl">הורדה</button>
      ${canEdit(p) ? `<button class="btn ghost" data-g="lbedit">עריכה</button><button class="btn ghost danger" data-g="lbdel">מחיקה</button>` : ''}
      ${admin() ? `<button class="btn ghost" data-g="lbhide">${p.hidden ? 'להציג לכולם' : 'להסתיר'}</button><button class="btn ghost" data-g="lbback" title="מקדימה בסדר">קדימה ↑</button><button class="btn ghost" data-g="lbfwd" title="מאחרת בסדר">אחורה ↓</button>` : ''}</div>`;
}
async function openLb(id) {
  g.lb = id;
  if (!g.lbDlg || !g.lbDlg.isConnected) {
    g.lbDlg = C.openDialog('<div class="lbbody"></div>', 'glb');
    g.lbDlg.addEventListener('close', () => { g.lb = null; g.lbDlg = null; });
  }
  await showLb();
}
async function showLb() {
  const list = shown(), i = list.findIndex(p => p.id === g.lb);
  if (i < 0) { g.lbDlg?.close(); return; }
  const p = list[i], body = g.lbDlg.querySelector('.lbbody');
  body.innerHTML = lbHtml(p, i, list.length);
  const url = await fullOf(p.id).catch(() => '');
  const img = body.querySelector('.lbimg');
  if (url && img?.dataset.pid === p.id) img.src = url;
  else if (!url && img) body.querySelector('.lbtop').insertAdjacentHTML('beforeend', '<span class="lbwarn">לא הצלחנו לטעון את התמונה המלאה</span>');
}
function step(d) {
  const list = shown(), i = list.findIndex(p => p.id === g.lb); if (i < 0) return;
  g.lb = list[(i + d + list.length) % list.length].id; showLb();
}
// (re-render the open picture after its data changed under it)
const refreshLb = () => { if (g.lbDlg?.open) showLb(); };

// ---------- edit / move / delete ----------
function editDialog(p) {
  if (!p) return;
  const d = C.openDialog(`<h2>עריכת תמונה</h2>
    <form data-gform="edit" data-id="${esc(p.id)}" class="gform">
      <img class="gprev" src="${esc(p.thumb)}" alt="">
      <label>אלבום<select name="album">${albumOptions(p.album || '')}</select></label>
      <div class="grid2">
        <label>תאריך<input type="date" name="date" value="${esc(p.date || '')}"></label>
        <label>תגיות (מופרדות בפסיק)<input name="tags" value="${esc((p.tags || []).join(', '))}" data-maxlen="80"></label>
      </div>
      <label>כיתוב (לא חובה)<input name="caption" value="${esc(p.caption || '')}" data-maxlen="80"></label>
      <p class="lbl">מי בתמונה</p>${kidPicks(p.kids || [])}
      <div class="dlg-actions"><button class="btn">שמירה</button></div>
    </form>`, 'gdlg');
  return d;
}
async function doEdit(f) {
  const id = f.dataset.id;
  await C.api.savePhotoMeta(dirId(), id, {
    album: f.elements.album.value, date: f.elements.date.value || '', tags: parseTags(f.elements.tags.value),
    caption: C.sanitizeText(f.elements.caption.value).trim().slice(0, 80), kids: pickedKids(f),
  }, C.st.user);
  f.closest('dialog').close(); C.toast('נשמר ✓');
}
function moveDialog(ps) {
  if (!ps.length) return;
  C.openDialog(`<h2>העברה לאלבום</h2><form data-gform="move" class="gform" data-ids="${esc(ps.map(p => p.id).join(','))}">
    <label>לאיזה אלבום<select name="album">${albumOptions('')}</select></label>
    <p class="hint">${ps.length} תמונות יועברו.</p><div class="dlg-actions"><button class="btn">העברה</button></div></form>`, 'gdlg');
}
async function doMove(f) {
  const ids = f.dataset.ids.split(','), album = f.elements.album.value;
  for (const id of ids) await C.api.savePhotoMeta(dirId(), id, { album }, C.st.user);
  f.closest('dialog').close(); g.sel.clear(); C.toast('הועברו ✓');
}
async function deleteMany(ps) {
  ps = ps.filter(p => p && canEdit(p));
  if (!ps.length) return false;
  if (!confirm(ps.length === 1 ? 'למחוק את התמונה? אי אפשר לשחזר.' : `למחוק ${ps.length} תמונות? אי אפשר לשחזר.`)) return false;
  for (const p of ps) { await C.api.deletePhoto(dirId(), p.id); g.full.delete(p.id); }
  g.sel.clear(); C.toast('נמחק ✓'); return true;
}
// Order: the photo swaps its place with the neighbour in the list as it is shown now.
async function nudge(p, dir) {
  const list = shown(), i = list.findIndex(x => x.id === p.id), q = list[i + dir];
  if (!q) { C.toast(dir < 0 ? 'כבר ראשונה' : 'כבר אחרונה'); return; }
  const a = p.order ?? 0, b = q.order ?? 0;
  await C.api.savePhotoMeta(dirId(), p.id, { order: b === a ? b + dir : b }, C.st.user);
  await C.api.savePhotoMeta(dirId(), q.id, { order: a === b ? a - dir : a }, C.st.user);
  g.lb = p.id;
}

// ---------- albums (managers) ----------
function albumsDialog() {
  const d = C.openDialog('<div class="galbs"></div>', 'gdlg galbd');
  g.albDlg = d; d.addEventListener('close', () => { g.albDlg = null; });
  refreshAlbums();
}
function refreshAlbums() {
  const d = g.albDlg; if (!d?.isConnected) return;
  const list = g.albums.slice().sort(byOrder);
  d.querySelector('.galbs').innerHTML = `<h2>אלבומים</h2>
    <p class="hint">״כללי״ תמיד קיים. התמונות החדשות נכנסות לאלבום ברירת המחדל, אלא אם בוחרים אחר בהעלאה.</p>
    <ul class="galbl"><li><div class="who"><b>כללי</b> ${defaultAlbumId() === '' ? '<span class="gtag">ברירת מחדל</span>' : ''}</div>
      ${defaultAlbumId() !== '' ? `<button class="link" data-g="albdef" data-id="">להפוך לברירת מחדל</button>` : ''}</li>
    ${list.map((a, i) => `<li><div class="who"><b>${esc(a.title)}</b> ${a.isDefault ? '<span class="gtag">ברירת מחדל</span>' : ''} ${a.hidden ? '<span class="gtag">מוסתר</span>' : ''}
        <small>${[a.date ? fmtDate(a.date) : '', ...(a.tags || [])].filter(Boolean).map(esc).join(' · ')}</small></div>
      <div class="gal-acts">
        <button class="link" data-g="albup" data-id="${esc(a.id)}" ${i ? '' : 'disabled'} aria-label="למעלה">▲</button>
        <button class="link" data-g="albdown" data-id="${esc(a.id)}" ${i < list.length - 1 ? '' : 'disabled'} aria-label="למטה">▼</button>
        <button class="link" data-g="albedit" data-id="${esc(a.id)}">עריכה</button>
        ${a.isDefault ? '' : `<button class="link" data-g="albdef" data-id="${esc(a.id)}">ברירת מחדל</button>`}
        <button class="link" data-g="albhide" data-id="${esc(a.id)}">${a.hidden ? 'להציג' : 'להסתיר'}</button>
        <button class="link danger" data-g="albdel" data-id="${esc(a.id)}">מחיקה</button></div></li>`).join('')}</ul>
    <div class="dlg-actions"><button class="btn" data-g="newalbum">+ אלבום חדש</button></div>`;
}
function albumForm(a) {
  C.openDialog(`<h2>${a ? 'עריכת אלבום' : 'אלבום חדש'}</h2>
    <form data-gform="album" data-id="${a ? esc(a.id) : ''}" class="gform">
      <label>שם האלבום<input name="title" required value="${esc(a?.title || '')}" data-maxlen="40"></label>
      <div class="grid2"><label>תאריך (לא חובה)<input type="date" name="date" value="${esc(a?.date || '')}"></label>
      <label>תגיות (מופרדות בפסיק)<input name="tags" value="${esc((a?.tags || []).join(', '))}" data-maxlen="80"></label></div>
      <div class="dlg-actions"><button class="btn">שמירה</button></div></form>`, 'gdlg');
}
async function doAlbum(f) {
  const id = f.dataset.id || null;
  const title = C.sanitizeText(f.elements.title.value).trim().slice(0, 40);
  if (!title) return;
  const data = { title, date: f.elements.date.value || '', tags: parseTags(f.elements.tags.value) };
  if (!id) { data.order = Date.now(); data.hidden = false; data.isDefault = false; }
  const nid = await C.api.saveAlbum(dirId(), id, data, C.st.user);
  f.closest('dialog').close(); C.toast('נשמר ✓');
  if (!id) { g.album = nid; watchPhotos(); }
  setTimeout(refreshAlbums, 400);
}
async function nudgeAlbum(id, dir) {
  const list = g.albums.slice().sort(byOrder), i = list.findIndex(a => a.id === id), q = list[i + dir];
  if (!q) return;
  // Re-number the whole list so equal or missing order values can never leave two albums tied.
  const next = list.map((a, k) => ({ a, o: k * 10 }));
  [next[i].o, next[i + dir].o] = [next[i + dir].o, next[i].o];
  for (const { a, o } of next) if (a.order !== o) await C.api.saveAlbum(dirId(), a.id, { order: o }, C.st.user);
  setTimeout(refreshAlbums, 300);
}

// ---------- download ----------
const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = crcT[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
// A zip with no compression (JPEG is already compressed). Names are UTF-8, so Hebrew album names survive.
export function zipFiles(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  const now = new Date();
  const dt = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  const tm = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  for (const f of files) {
    const n = enc.encode(f.name), c = crc32(f.data), sz = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, tm, true); h.setUint16(12, dt, true); h.setUint32(14, c, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true);
    h.setUint16(26, n.length, true); h.setUint16(28, 0, true);
    parts.push(h.buffer, n, f.data);
    const e = new DataView(new ArrayBuffer(46));
    e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x0800, true); e.setUint16(10, 0, true);
    e.setUint16(12, tm, true); e.setUint16(14, dt, true); e.setUint32(16, c, true); e.setUint32(20, sz, true); e.setUint32(24, sz, true);
    e.setUint16(28, n.length, true); e.setUint32(42, off, true);
    cen.push(e.buffer, n); off += 30 + n.length + sz;
  }
  const cs = cen.reduce((a, b) => a + (b.byteLength ?? b.length), 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cs, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...cen, end.buffer], { type: 'application/zip' });
}
const bytes = url => { const b = atob(url.split(',')[1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const safe = s => String(s || '').replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 40);
function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
const fileName = (p, i) => `${String(i + 1).padStart(3, '0')}${p.date ? '-' + p.date : ''}${p.caption ? '-' + safe(p.caption) : ''}.jpg`;
async function downloadMany(ps, single) {
  ps = ps.filter(Boolean); if (!ps.length) return;
  if (ps.length === 1 || single) {
    const url = await fullOf(ps[0].id); if (!url) { C.toast('לא הצלחנו לטעון את התמונה'); return; }
    save(new Blob([bytes(url)], { type: 'image/jpeg' }), fileName(ps[0], 0)); return;
  }
  const files = [], per = {};
  for (const [i, p] of ps.entries()) {
    C.toast(`מכינים ${i + 1} מתוך ${ps.length}…`);
    const url = await fullOf(p.id); if (!url) continue;
    const folder = safe(albumTitle(p.album || '')) || 'כללי';
    per[folder] = (per[folder] || 0) + 1;
    files.push({ name: `${folder}/${fileName(p, per[folder] - 1)}`, data: bytes(url) });
  }
  if (!files.length) { C.toast('לא הצלחנו לטעון תמונות'); return; }
  save(zipFiles(files), `${safe(C.st.dir?.title) || 'כיתה'}-תמונות.zip`);
  C.toast(`הורדו ${files.length} תמונות בקובץ zip ✓`);
}
