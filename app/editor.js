// "עורך": the admin's card designer. It edits a DRAFT of dir.layout on a live preview and saves it for every card at once.
// Loaded on demand by app.js (mod('./editor.js')), so parents never download it. Nothing is saved before "שמירה והחלה על כולם".
// Pattern as the background editor: draft in memory, pointer events for drag, confirm / cancel. No data-act attributes here:
// app.js has a document-wide click handler for those, and this overlay handles its own events.

const V = new URL(import.meta.url).search;
const clone = o => JSON.parse(JSON.stringify(o));
const SWATCHES = ['#2a2a33', '#5d6273', '#ffffff', '#4f6fb3', '#7553b0', '#b5567a', '#c0392b', '#e8a33d', '#a8742a', '#3d8a5d', '#2a9d8f', '#000000'];
const WIDTHS = [[100, 'מלא'], [75, '¾'], [50, 'חצי'], [33, 'שליש'], [25, 'רבע']];
const VIEWS = [['card', 'כרטיס'], ['detail', 'כרטיס פתוח']];
const ALIGN_ICON = {
  start: '<path d="M4 6h16M10 12h10M6 18h14"/>',
  center: '<path d="M4 6h16M7 12h10M5 18h14"/>',
  end: '<path d="M4 6h16M4 12h10M4 18h14"/>',
};
const svg = (d, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const UNDO = svg('<path d="M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-2"/>');
const REDO = svg('<path d="M15 7l4.5 4.5L15 16M19 11.5h-9a5 5 0 0 0 0 10h2"/>');
const GRIP = svg('<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>', 'grip-i');

export function openEditor(cfg) {
  const { L, H, toast } = cfg;
  if (document.getElementById('lyed')) return;
  if (!document.getElementById('lyed-css')) {
    const l = document.createElement('link'); l.id = 'lyed-css'; l.rel = 'stylesheet'; l.href = new URL('./editor.css', import.meta.url).href + V;
    document.head.append(l);
  }
  const esc = H.esc;
  const iconPrev = i => !i ? '' : L.ICONS[i.k] ? svg(L.ICONS[i.k][1]) : (ed.draft.icons[i.k] ? `<img src="${ed.draft.icons[i.k]}" alt="">` : '');
  const ed = {
    draft: clone(cfg.layout || L.defaultLayout()),
    view: 'card', sel: null, kidId: null, hist: [], fut: [], pop: null, dirty: false,
    stash: { card: {}, detail: {} }, lastKey: '', lastT: 0, busy: false,
  };
  const kids = () => cfg.kids();
  const kid = () => kids().find(k => k.id === ed.kidId) || kids().find(k => k.photo) || kids()[0] || { id: '_', first: 'נועה', last: 'כהן', parents: [] };
  ed.kidId = kid().id;
  const blocks = () => ed.draft[ed.view].blocks;
  const bidOf = b => L.bid(b);
  const block = f => blocks().find(b => bidOf(b) === f);
  const isEl = b => L.isIconEl(b);
  const nextIconId = () => { const used = new Set(['card', 'detail'].flatMap(v => ed.draft[v].blocks.map(bidOf))); for (let n = 1; n < 1000; n++) if (!used.has('i' + n)) return 'i' + n; return 'i999'; };
  const iconCount = () => new Set(['card', 'detail'].flatMap(v => ed.draft[v].blocks.filter(isEl).map(bidOf))).size;
  const cur = () => (ed.sel ? block(ed.sel) : null);
  const setting = f => L.FIELDS[f]?.set;
  const offBySettings = f => setting(f) && H.fieldsOn()[setting(f)] === false;
  L.ensureFonts(L.fontsOf(ed.draft));

  const ov = document.createElement('div');
  ov.id = 'lyed'; ov.className = 'lyed'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'עורך');
  ov.innerHTML = `
    <header class="ly-top">
      <div class="ly-title"><b>עורך</b><span>עיצוב הכרטיס · חל על כל הכרטיסים</span></div>
      <div class="ly-views" role="tablist"></div>
      <div class="ly-acts">
        <button type="button" class="ly-ib" data-ed="undo" title="ביטול פעולה (Ctrl+Z)" aria-label="ביטול פעולה">${UNDO}</button>
        <button type="button" class="ly-ib" data-ed="redo" title="שחזור פעולה" aria-label="שחזור פעולה">${REDO}</button>
        ${cfg.saved ? `<button type="button" class="ly-btn quiet" data-ed="original">חזרה לעיצוב המקורי</button>` : ''}
        <button type="button" class="ly-btn ghost" data-ed="cancel">ביטול</button>
        <button type="button" class="ly-btn primary" data-ed="save">שמירה והחלה על כולם</button>
      </div>
    </header>
    <div class="ly-body">
      <aside class="ly-list" aria-label="שדות"></aside>
      <main class="ly-stage"></main>
      <aside class="ly-panel" aria-label="מאפיינים"></aside>
    </div>
    <div class="ly-tb" hidden></div>
    <input type="file" id="ly-file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>`;
  document.body.append(ov);
  document.body.classList.add('ly-open');
  const $ = s => ov.querySelector(s);

  // ---------------- state changes ----------------
  function mutate(fn, key) {
    const now = Date.now();
    if (!(key && key === ed.lastKey && now - ed.lastT < 800)) { ed.hist.push(JSON.stringify(ed.draft)); if (ed.hist.length > 60) ed.hist.shift(); }
    ed.lastKey = key || ''; ed.lastT = now; ed.fut = []; ed.dirty = true;
    fn();
  }
  function jump(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(ed.draft));
    ed.draft = JSON.parse(from.pop()); ed.dirty = true; ed.lastKey = '';
    if (ed.sel && !block(ed.sel)) ed.sel = null;
    L.ensureFonts(L.fontsOf(ed.draft)); paint();
  }
  const select = (f, fromList) => { ed.sel = f; ed.pop = null; paint(); if (f && fromList && innerWidth <= 980) $('.ly-body').scrollTo({ top: 0, behavior: 'smooth' }); };

  // ---------------- paint ----------------
  function paintTop() {
    $('.ly-views').innerHTML = VIEWS.map(([v, l]) => `<button type="button" role="tab" aria-selected="${ed.view === v}" class="${ed.view === v ? 'on' : ''}" data-ed="view" data-v="${v}">${l}</button>`).join('');
    $('[data-ed=undo]').disabled = !ed.hist.length; $('[data-ed=redo]').disabled = !ed.fut.length;
  }
  function paintList() {
    const ids = blocks().map(bidOf), del = ed.draft.deleted || [];
    const otherEls = ed.draft[ed.view === 'card' ? 'detail' : 'card'].blocks.filter(b => isEl(b) && !ids.includes(bidOf(b))).map(bidOf);
    const rest = [...L.FIELD_ORDER.filter(f => !ids.includes(f) && !del.includes(f)), ...otherEls];
    const find = (f, v) => ed.draft[v].blocks.find(b => bidOf(b) === f);
    const row = (f, on) => {
      const off = offBySettings(f), inView = v => !!find(f, v), el = /^i\d/.test(f);
      const ib = find(f, ed.view) || find(f, 'card') || find(f, 'detail');
      const sel = ed.sel === f && on;
      const hid = !el && inView('detail') && !inView('card');
      const label = el ? `<span class="nm"><span class="elprev">${ib?.icon ? iconPrev(ib.icon) : ''}</span>אייקון<small class="mut">אלמנט נפרד</small></span>` : `<span class="nm">${esc(L.FIELDS[f].label)}${off ? '<small>כבוי בהגדרות</small>' : ''}${hid ? '<small class="mut">מוסתר בכרטיס · נשאר בפתוח</small>' : ''}</span>`;
      return `<div class="ly-row ${sel ? 'sel' : ''} ${on ? '' : 'dim'} ${off ? 'off' : ''}" data-row="${f}" ${on ? 'draggable="false"' : ''}>
        <span class="grip" aria-hidden="true">${on ? GRIP : ''}</span>
        ${label}
        <span class="pills">${VIEWS.map(([v, l]) => `<button type="button" class="pill ${inView(v) ? 'on' : ''}" data-ed="tog" data-f="${f}" data-v="${v}" ${off ? 'disabled' : ''} aria-pressed="${inView(v)}" title="${inView(v) ? 'מוצג ב' : 'לא מוצג ב'}${l}">${v === 'card' ? 'בכרטיס' : 'בפתוח'}</button>`).join('')}</span>
        ${sel ? `<span class="mv"><button type="button" class="ly-btn quiet sm" data-ed="${el ? 'delel' : 'delfield'}" data-f="${f}">${el ? 'מחיקה' : 'מחיקה לגמרי…'}</button><button type="button" class="ly-ib sm" data-ed="mv" data-d="-1" aria-label="הזזה למעלה">${svg('<path d="m6 14 6-6 6 6"/>')}</button><button type="button" class="ly-ib sm" data-ed="mv" data-d="1" aria-label="הזזה למטה">${svg('<path d="m6 10 6 6 6-6"/>')}</button></span>` : ''}
      </div>`;
    };
    const gone = f => `<div class="ly-row gone"><span></span><span class="nm">${esc(L.FIELDS[f].label)}<small>נמחק לגמרי · לא מופיע בשום מקום</small></span><button type="button" class="ly-btn quiet sm" data-ed="restore" data-f="${f}">שחזור</button></div>`;
    $('.ly-list').innerHTML = `<h2>אלמנטים</h2><p class="hint">גוררים כדי לסדר. כל אלמנט, גם אייקון, נבחר ומוזז לבד.</p>
      <div class="rows">${ids.map(f => row(f, true)).join('')}
        <button type="button" class="ly-btn add" data-ed="addicon" ${iconCount() >= L.ICON_EL_MAX ? 'disabled' : ''}>＋ הוספת אייקון</button>
        ${rest.length ? `<div class="sep">לא מוצגים ב${ed.view === 'card' ? 'כרטיס' : 'כרטיס הפתוח'}</div>` : ''}${rest.map(f => row(f, false)).join('')}
        ${del.length ? `<div class="sep del">נמחקו לגמרי</div>${del.map(gone).join('')}` : ''}</div>`;
  }
  function paintStage() {
    const k = kid(), o = { editor: true, sample: true, sel: ed.sel };
    const others = kids().filter(x => x.id !== k.id).slice(0, 2);
    const opts = kids().map(x => `<option value="${x.id}" ${x.id === k.id ? 'selected' : ''}>${esc(H.fullName(x))}</option>`).join('');
    let body;
    if (ed.view === 'card') {
      const ghost = x => `<div class="ly-ghost" aria-hidden="true">${L.cardHtml(ed.draft, x, H, { editor: true })}</div>`;
      body = `<div class="ly-cards">${others[0] ? ghost(others[0]) : ''}<div class="ly-live">${L.cardHtml(ed.draft, k, H, o)}</div>${others[1] ? ghost(others[1]) : ''}</div>
        <p class="ly-note">הכרטיסים האחרים מתעדכנים ביחד, כי העיצוב אחד לכולם.</p>`;
    } else {
      body = `<div class="ly-sheet">${L.sheetHtml(ed.draft, k, H, o)}<div class="ly-fake"><span class="btn wide">✓ הפרטים נכונים</span><span class="btn ghost wide">עריכת הפרטים</span></div></div>
        <p class="ly-note">כך נראה כרטיס שנפתח בלחיצה. הכפתורים שבתחתית קבועים.</p>`;
    }
    const keep = $('.ly-stage')?.scrollTop || 0;
    $('.ly-stage').innerHTML = `<div class="ly-stagehead"><label>תצוגה על <select data-ed="kid">${opts}</select></label><span class="hint">לחיצה על שדה בוחרת אותו, וגרירה מזיזה אותו</span></div>${body}`;
    $('.ly-stage').scrollTop = keep;
  }
  const outP = (n, lo, hi) => `min="${lo}" max="${hi}" value="${n}"`;
  function flexSection() {
    const v = ed.draft[ed.view];
    return `<section class="flexsec"><h3>פריסת השורות (${ed.view === 'card' ? 'כרטיס' : 'כרטיס פתוח'})</h3>
      <div class="slide"><span>רווח בין שדות</span><input type="range" data-ed="gap" ${outP(v.gap, 0, 40)}><output>${v.gap}</output></div>
      <h3 class="sub">פיזור השדות בשורה</h3><div class="seg sm">${L.FLEX_JUSTIFY.map(([k, l]) => `<button type="button" class="${v.justify === k ? 'on' : ''}" data-ed="cj" data-v="${k}">${l}</button>`).join('')}</div>
      <h3 class="sub">יישור אנכי בשורה</h3><div class="seg sm">${L.FLEX_ITEMS.map(([k, l]) => `<button type="button" class="${v.items === k ? 'on' : ''}" data-ed="ci" data-v="${k}">${l}</button>`).join('')}</div></section>`;
  }
  function iconPicker(b, el) {
    const ic = b.icon;
    return `<div class="icons">
          ${el ? '' : `<button type="button" class="${!ic ? 'on' : ''}" data-ed="icon" data-k="" title="בלי אייקון" aria-label="בלי אייקון">${svg('<circle cx="12" cy="12" r="8"/><path d="m6.5 17.5 11-11"/>')}</button>`}
          ${L.ICON_KEYS.map(k => `<button type="button" class="${ic?.k === k ? 'on' : ''}" data-ed="icon" data-k="${k}" title="${L.ICONS[k][0]}" aria-label="${L.ICONS[k][0]}">${svg(L.ICONS[k][1])}</button>`).join('')}
          ${Object.entries(ed.draft.icons).map(([id, u]) => `<button type="button" class="up ${ic?.k === id ? 'on' : ''}" data-ed="icon" data-k="${id}" aria-label="אייקון שהועלה"><img src="${u}" alt=""><i data-ed="delicon" data-k="${id}" title="מחיקה" role="button" aria-label="מחיקת האייקון">×</i></button>`).join('')}
          <button type="button" class="add" data-ed="upload" ${Object.keys(ed.draft.icons).length >= L.ICON_MAX_COUNT ? 'disabled' : ''} title="העלאת אייקון משלכם" aria-label="העלאת אייקון">＋</button>
        </div>`;
  }
  const colorRow = ic => `<div class="icol"><span>צבע האייקון</span><div class="swt">${['', ...SWATCHES.slice(1, 11)].map(c => `<button type="button" class="${(ic.color || '') === c ? 'on' : ''}" data-ed="icolor" data-c="${c}" style="${c ? `background:${c}` : ''}" title="${c || 'כמו הטקסט'}" aria-label="${c || 'כמו הטקסט'}">${c ? '' : 'A'}</button>`).join('')}</div></div>`;
  function paintPanel() {
    const b = cur(), p = $('.ly-panel');
    if (!b) { p.innerHTML = `<div class="empty"><b>בחרו אלמנט</b><p>לוחצים על אלמנט בכרטיס או ברשימה כדי לעצב אותו.<br>כל שדה, וכל אייקון, נבחר ומוזז לבד.<br>פונט, גודל, צבע ויישור נמצאים בסרגל שצף מעל האלמנט.</p></div>${flexSection()}`; return; }
    const el = isEl(b), id = bidOf(b), fd = L.FIELDS[b.f], photo = b.f === 'photo', hasText = !photo && !el && b.f !== 'memories';
    const ic = b.icon;
    const vis = `<section class="vis"><h3>הצגה</h3>
        <div class="pills big">${VIEWS.map(([v]) => { const on = !!ed.draft[v].blocks.find(x => bidOf(x) === id); return `<button type="button" class="pill ${on ? 'on' : ''}" data-ed="tog" data-f="${id}" data-v="${v}" aria-pressed="${on}">${v === 'card' ? 'מוצג בכרטיס' : 'מוצג בכרטיס הפתוח'}</button>`; }).join('')}</div>
        <p class="hint">להסתיר מהכרטיס בלבד: לכבות את ״מוצג בכרטיס״ ולהשאיר ״מוצג בכרטיס הפתוח״.</p>
        <button type="button" class="ly-btn danger" data-ed="${el ? 'delel' : 'delfield'}" data-f="${id}">${el ? 'מחיקת האייקון' : 'מחיקה לגמרי…'}</button>
        ${el ? '' : '<p class="hint">מחיקה לגמרי: האלמנט לא יופיע בשום מקום, לא בכרטיס ולא בפתוח. אפשר לשחזר מהרשימה.</p>'}</section>`;
    const sizeSec = el ? `<section><h3>גודל האייקון</h3><div class="slide"><input type="range" data-ed="size" ${outP(ic.size, 10, 64)}><output>${ic.size}</output></div></section>`
      : photo || hasText ? `<section><h3>${photo ? 'גודל התמונה' : 'גודל הטקסט'}</h3><div class="slide"><input type="range" data-ed="size" ${photo ? outP(b.sz, 20, 100) : outP(b.fs, 10, 64)}><output>${photo ? b.sz + '%' : b.fs}</output></div></section>` : '';
    const iconSec = el ? `<section><h3>איזה אייקון</h3>${iconPicker(b, true)}${colorRow(ic)}</section>`
      : photo ? '' : `<section><h3>אייקון של השדה</h3>
        ${iconPicker(b, false)}
        ${ic ? `<div class="seg sm">${L.ICON_POS.map(([pp, l]) => `<button type="button" class="${ic.pos === pp ? 'on' : ''}" data-ed="ipos" data-v="${pp}">${l}</button>`).join('')}</div>
          <div class="slide"><span>גודל</span><input type="range" data-ed="isize" ${outP(ic.size, 10, 64)}><output>${ic.size}</output></div>
          ${L.ICONS[ic.k] ? colorRow(ic) : ''}
          <button type="button" class="ly-btn quiet" data-ed="detach">הפרדת האייקון לאלמנט נפרד שמזיזים לבד</button>` : ''}
        <p class="hint">אפשר להעלות תמונה קטנה משלכם (עד ${L.ICON_MAX_COUNT}). היא מוקטנת ל-64 פיקסלים.</p></section>`;
    p.innerHTML = `<h2>${el ? 'אייקון' : esc(fd.label)}</h2>
      ${vis}
      <section><h3>רוחב בשורה</h3><div class="seg">${WIDTHS.map(([w, l]) => `<button type="button" class="${b.w === w ? 'on' : ''}" data-ed="w" data-v="${w}">${l}</button>`).join('')}</div>
        <div class="slide"><input type="range" data-ed="wslide" ${outP(b.w, 10, 100)}><output>${b.w}%</output></div>
        <p class="hint">אפשר גם לגרור את הקצה השמאלי של האלמנט בתצוגה.</p></section>
      <section><h3>מיקום בשורה</h3>
        <label class="chk"><input type="checkbox" data-ed="grow" ${b.grow ? 'checked' : ''}> להתמלא בשארית השורה</label>
        <label class="chk"><input type="checkbox" data-ed="nl" ${b.nl ? 'checked' : ''}> להתחיל שורה חדשה</label>
        ${ed.view === 'card' ? `<label class="chk"><input type="checkbox" data-ed="bottom" ${b.bottom ? 'checked' : ''}> להצמיד לתחתית הכרטיס</label>` : ''}
        <div class="seg sm" role="group" aria-label="יישור אנכי בשורה">${[['', 'כמו השורה'], ...L.FLEX_ITEMS].map(([v, l]) => `<button type="button" class="${(b.self || '') === v ? 'on' : ''}" data-ed="self" data-v="${v}">${l}</button>`).join('')}</div></section>
      ${sizeSec}
      ${photo ? `<section><h3>צורת התמונה</h3><div class="masks">${L.MASK_KEYS.map(m => `<button type="button" class="${b.mask === m ? 'on' : ''}" data-ed="mask" data-v="${m}" title="${L.MASKS[m][0]}" aria-label="${L.MASKS[m][0]}">${L.maskPreview(m)}</button>`).join('')}</div></section>` : ''}
      ${photo || el ? '' : `<section><h3>כותרת קטנה מעל השדה</h3><input type="text" data-ed="label" maxlength="30" value="${esc(b.label || '')}" placeholder="בלי כותרת"></section>`}
      ${iconSec}
      ${flexSection()}
      ${el ? '' : '<section class="foot"><button type="button" class="ly-btn quiet" data-ed="fieldreset">איפוס האלמנט לברירת המחדל</button></section>'}`;
  }
  function paintTb() {
    const tb = $('.ly-tb'), b = cur();
    if (!b) { tb.hidden = true; return; }
    const photo = b.f === 'photo', memo = b.f === 'memories', iel = isEl(b);
    const fnt = L.FONTS.find(f => f.id === b.font) || L.FONTS[0];
    const sep = '<i class="tsep"></i>';
    const align = ['end', 'center', 'start'].map(a => `<button type="button" class="tb ${b.align === a ? 'on' : ''}" data-ed="align" data-v="${a}" aria-label="יישור ${a === 'start' ? 'לימין' : a === 'end' ? 'לשמאל' : 'למרכז'}" title="${a === 'start' ? 'לימין' : a === 'end' ? 'לשמאל' : 'למרכז'}">${svg(ALIGN_ICON[a])}</button>`).join('');
    const size = iel ? `<button type="button" class="tb" data-ed="step" data-d="-2" aria-label="הקטנה">−</button><span class="tval">${b.icon.size}</span><button type="button" class="tb" data-ed="step" data-d="2" aria-label="הגדלה">+</button>` : photo ? `<button type="button" class="tb" data-ed="step" data-d="-5" aria-label="הקטנה">−</button><span class="tval">${b.sz}%</span><button type="button" class="tb" data-ed="step" data-d="5" aria-label="הגדלה">+</button>`
      : `<button type="button" class="tb" data-ed="step" data-d="-1" aria-label="הקטנת הטקסט">A<small>−</small></button><span class="tval">${b.fs}</span><button type="button" class="tb" data-ed="step" data-d="1" aria-label="הגדלת הטקסט">A<small>+</small></button>`;
    let html;
    if (iel) html = `<span class="tlab">אייקון</span>${size}${sep}${align}`;
    else if (photo) html = `<span class="tlab">צורה</span><button type="button" class="tb wide" data-ed="pop" data-p="mask">${esc(L.MASKS[b.mask || 'soft'][0])} ▾</button>${sep}${size}${sep}${align}`;
    else if (memo) html = `${align}`;
    else html = `<button type="button" class="tb font" data-ed="pop" data-p="font" style="font-family:${fnt.css}">${esc(fnt.label)} ▾</button>${sep}${size}${sep}
      <button type="button" class="tb ${b.bold ? 'on' : ''}" data-ed="bold" aria-pressed="${!!b.bold}" aria-label="מודגש"><b>B</b></button>
      <button type="button" class="tb ${b.italic ? 'on' : ''}" data-ed="italic" aria-pressed="${!!b.italic}" aria-label="נטוי"><i>I</i></button>${sep}${align}${sep}
      <button type="button" class="tb" data-ed="pop" data-p="color" aria-label="צבע הטקסט" title="צבע הטקסט"><span class="dot" style="background:${b.color || 'var(--ink)'}"></span>▾</button>`;
    let pop = '';
    if (ed.pop === 'font') pop = `<div class="pop fonts" role="listbox">${L.FONTS.map(f => `<button type="button" role="option" aria-selected="${f.id === b.font}" class="${f.id === b.font ? 'on' : ''}" data-ed="font" data-v="${f.id}" style="font-family:${f.css}"><span>${esc(f.label)}</span><em>${f.he ? 'עברית + English' : 'English'}</em><b>${f.he ? 'שלום Abc' : 'Hello Abc'}</b></button>`).join('')}</div>`;
    if (ed.pop === 'color') pop = `<div class="pop colors"><div class="swt">${SWATCHES.map(c => `<button type="button" class="${b.color === c ? 'on' : ''}" data-ed="color" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div>
      <label class="cust">צבע אחר <input type="color" data-ed="colorpick" value="${b.color || '#2a2a33'}"></label>
      <button type="button" class="ly-btn quiet" data-ed="color" data-c="">כמו ברירת המחדל</button></div>`;
    if (ed.pop === 'mask') pop = `<div class="pop masks2">${L.MASK_KEYS.map(m => `<button type="button" class="${b.mask === m ? 'on' : ''}" data-ed="mask" data-v="${m}" title="${L.MASKS[m][0]}" aria-label="${L.MASKS[m][0]}">${L.maskPreview(m)}</button>`).join('')}</div>`;
    tb.hidden = false; tb.innerHTML = `<div class="tbar">${html}</div>${pop}`;
    if (ed.pop === 'font') L.ensureFonts(L.FONTS.map(f => f.id));
    placeTb();
  }
  // The toolbar floats above the selected block (below it when there is no room); on a phone it docks to the bottom.
  function placeTb() {
    const tb = $('.ly-tb'); if (tb.hidden) return;
    const el = $(`.ly-stage .lb[data-b="${ed.sel}"]`);
    if (innerWidth < 760 || !el) { tb.classList.add('dock'); tb.style.cssText = ''; return; }
    tb.classList.remove('dock');
    const r = el.getBoundingClientRect(), t = tb.getBoundingClientRect(), top0 = $('.ly-top').offsetHeight + 6;
    let top = r.top - t.height - 10; if (top < top0) top = Math.min(r.bottom + 10, innerHeight - t.height - 8);
    const sr = $('.ly-stage').getBoundingClientRect();   // stay inside the stage so the toolbar does not cover the field list
    let left = r.left + r.width / 2 - t.width / 2;
    left = t.width >= sr.width - 16 ? sr.left + (sr.width - t.width) / 2 : Math.max(sr.left + 8, Math.min(sr.right - t.width - 8, left));
    left = Math.max(8, Math.min(innerWidth - t.width - 8, left));
    tb.style.top = `${top}px`; tb.style.left = `${left}px`; tb.style.right = 'auto'; tb.style.bottom = 'auto';
  }
  function paint() { paintTop(); paintList(); paintStage(); paintPanel(); paintTb(); }
  const repaintLive = () => { paintStage(); paintTb(); };   // while a slider moves: the panel keeps its focus

  // ---------------- edits ----------------
  const MIN = { fs: 10, sz: 20 };
  const sizeOf = b => isEl(b) ? b.icon.size : b.f === 'photo' ? b.sz : b.fs;
  function setSize(b, v) { if (isEl(b)) b.icon.size = Math.max(10, Math.min(64, v)); else if (b.f === 'photo') b.sz = Math.max(20, Math.min(100, v)); else b.fs = Math.max(10, Math.min(64, v)); }
  function moveBlock(from, to) {
    const a = blocks(), i = a.findIndex(b => bidOf(b) === from), j = a.findIndex(b => bidOf(b) === to);
    if (i < 0 || j < 0 || i === j) return;
    mutate(() => a.splice(j, 0, a.splice(i, 1)[0]));
    paint();
  }
  function toggle(f, v) {
    const arr = ed.draft[v].blocks, i = arr.findIndex(b => bidOf(b) === f);
    mutate(() => {
      if (i >= 0) { ed.stash[v][f] = arr.splice(i, 1)[0]; if (ed.sel === f && v === ed.view) ed.sel = null; }
      else {
        const other = ed.draft[v === 'card' ? 'detail' : 'card'].blocks.find(b => bidOf(b) === f);
        arr.push(ed.stash[v][f] || (L.FIELDS[f] ? L.newBlock(f, v) : { ...clone(other), w: v === 'card' ? 15 : 10 }));
        if (v === ed.view) ed.sel = f;
      }
    });
    paint();
  }
  function deleteField(f) {
    if (!confirm(`למחוק את ״${L.FIELDS[f].label}״ לגמרי?\n\nהוא לא יופיע בשום מקום: לא בכרטיס ולא בכרטיס הפתוח.\nאפשר לשחזר אותו מהרשימה (״נמחקו לגמרי״), ואפשר לבטל עם ביטול פעולה.`)) return;
    mutate(() => {
      for (const v of ['card', 'detail']) { const a = ed.draft[v].blocks, i = a.findIndex(b => bidOf(b) === f); if (i >= 0) a.splice(i, 1); delete ed.stash[v][f]; }
      ed.draft.deleted = [...new Set([...(ed.draft.deleted || []), f])];
      if (ed.sel === f) ed.sel = null;
    });
    paint();
  }
  async function shrinkIcon(file) {
    const url = URL.createObjectURL(file), img = new Image();
    try { img.src = url; await img.decode(); } catch { URL.revokeObjectURL(url); return null; }
    try {
      for (const [px, type] of [[64, 'image/png'], [64, 'image/webp'], [48, 'image/png'], [32, 'image/png']]) {
        const c = document.createElement('canvas'); c.width = c.height = px;
        const s = Math.min(px / img.naturalWidth, px / img.naturalHeight), w = img.naturalWidth * s, h = img.naturalHeight * s;
        c.getContext('2d').drawImage(img, (px - w) / 2, (px - h) / 2, w, h);
        const d = c.toDataURL(type, 0.8);
        if (/^data:image\/(png|webp|jpeg)/.test(d) && d.length <= L.ICON_MAX_CHARS) return d;
      }
      return null;
    } finally { URL.revokeObjectURL(url); }
  }

  // ---------------- events ----------------
  ov.addEventListener('click', async e => {
    if (ed.justDragged) { ed.justDragged = false; return; }
    const t = e.target, el = t.closest('[data-ed]'), b = cur();
    if (!el) {
      const lb = t.closest('.ly-live .lb[data-b], .ly-sheet .lb[data-b]');
      const row = t.closest('.ly-row:not(.dim)');
      if (lb) select(lb.dataset.b);
      else if (row) select(row.dataset.row, true);
      else if (!t.closest('.ly-tb') && !t.closest('.ly-panel') && ed.sel) select(null);
      else if (ed.pop && !t.closest('.pop')) { ed.pop = null; paintTb(); }
      return;
    }
    const a = el.dataset.ed, v = el.dataset.v;
    if (a === 'delicon') {
      e.stopPropagation();
      const id = el.dataset.k;
      mutate(() => { delete ed.draft.icons[id]; for (const vw of ['card', 'detail']) for (const x of ed.draft[vw].blocks) if (x.icon?.k === id) delete x.icon; });
      paint(); return;
    }
    if (a === 'view') { ed.view = v; ed.sel = ed.sel && block(ed.sel) ? ed.sel : null; ed.pop = null; paint(); }
    else if (a === 'undo') jump(ed.hist, ed.fut);
    else if (a === 'redo') jump(ed.fut, ed.hist);
    else if (a === 'tog') toggle(el.dataset.f, v);
    else if (a === 'addicon') {
      if (iconCount() >= L.ICON_EL_MAX) return;
      const id = nextIconId(); mutate(() => { blocks().push(L.newIconBlock(ed.view, id)); ed.sel = id; }); paint();
    }
    else if (a === 'delfield') deleteField(el.dataset.f);
    else if (a === 'delel') { const f = el.dataset.f; mutate(() => { for (const vw of ['card', 'detail']) { const arr = ed.draft[vw].blocks, i = arr.findIndex(x => bidOf(x) === f); if (i >= 0) arr.splice(i, 1); delete ed.stash[vw][f]; } if (ed.sel === f) ed.sel = null; }); paint(); }
    else if (a === 'restore') {
      const f = el.dataset.f;
      mutate(() => { ed.draft.deleted = (ed.draft.deleted || []).filter(x => x !== f); for (const vw of ['card', 'detail']) ed.draft[vw].blocks.push(L.newBlock(f, vw)); ed.sel = null; }); paint();
    }
    else if (a === 'mv' && ed.sel) { const a2 = blocks(), i = a2.findIndex(x => x.f === ed.sel), j = i + +el.dataset.d; if (j >= 0 && j < a2.length) moveBlock(ed.sel, a2[j].f); }
    else if (a === 'cancel') close(true);
    else if (a === 'save') save();
    else if (a === 'original') {
      if (!confirm('לחזור לעיצוב המקורי של הכרטיסים?\nהעיצוב שבנית יימחק מכל הכרטיסים.')) return;
      try { await cfg.onReset(); ed.dirty = false; close(false); } catch (err) { console.error(err); toast('לא הצלחנו לחזור לעיצוב המקורי'); }
    } else if (a === 'cj' || a === 'ci') { mutate(() => { ed.draft[ed.view][a === 'cj' ? 'justify' : 'items'] = v; }); paint(); }
    else if (b) {
      if (a === 'w') mutate(() => { b.w = +v; }), paint();
      else if (a === 'self') mutate(() => { if (v) b.self = v; else delete b.self; }), paint();
      else if (a === 'align') mutate(() => { b.align = v; }), repaintLive(), paintPanel();
      else if (a === 'bold') mutate(() => { b.bold = !b.bold; }), repaintLive();
      else if (a === 'italic') mutate(() => { b.italic = !b.italic; }), repaintLive();
      else if (a === 'step') mutate(() => setSize(b, sizeOf(b) + +el.dataset.d), 'step'), repaintLive(), paintPanel();
      else if (a === 'pop') { ed.pop = ed.pop === el.dataset.p ? null : el.dataset.p; paintTb(); }
      else if (a === 'font') { mutate(() => { b.font = v; }); L.ensureFonts([v]); ed.pop = null; repaintLive(); paintPanel(); }
      else if (a === 'color') { mutate(() => { if (el.dataset.c) b.color = el.dataset.c; else delete b.color; }); ed.pop = null; repaintLive(); }
      else if (a === 'mask') mutate(() => { b.mask = v; }), ed.pop = null, paint();
      else if (a === 'icon') {
        const k = el.dataset.k;
        mutate(() => { if (!k) delete b.icon; else b.icon = { k, pos: b.icon?.pos || 'start', size: b.icon?.size || 20, ...(b.icon?.color ? { color: b.icon.color } : {}) }; });
        paint();
      }
      else if (a === 'ipos' && b.icon) mutate(() => { b.icon.pos = v; }), paint();
      else if (a === 'icolor' && b.icon) mutate(() => { if (el.dataset.c) b.icon.color = el.dataset.c; else delete b.icon.color; }), paint();
      else if (a === 'detach' && b.icon && !isEl(b)) {
        if (iconCount() >= L.ICON_EL_MAX) { toast('אפשר עד ' + L.ICON_EL_MAX + ' אייקונים נפרדים'); return; }
        mutate(() => {
          const id = nextIconId(), nb = L.newIconBlock(ed.view, id, b.icon.k);
          nb.icon = { k: b.icon.k, pos: 'start', size: Math.max(b.icon.size, 24), ...(b.icon.color ? { color: b.icon.color } : {}) };
          nb.align = b.align === 'end' ? 'end' : 'center'; nb.w = 12;
          const arr = blocks(); arr.splice(arr.indexOf(b), 0, nb);
          delete b.icon; if (b.w > 85) b.w = 85; ed.sel = id;
        });
        paint();
      }
      else if (a === 'upload') ov.querySelector('#ly-file').click();
      else if (a === 'fieldreset' && !isEl(b)) mutate(() => { const d = L.newBlock(b.f, ed.view); Object.keys(b).forEach(k => delete b[k]); Object.assign(b, clone(d)); }), paint();
    }
  });
  ov.addEventListener('input', e => {
    const el = e.target, a = el.dataset.ed, b = cur(); if (!a) return;
    if (a === 'kid') { ed.kidId = el.value; paintStage(); paintTb(); return; }
    if (a === 'gap') { mutate(() => { ed.draft[ed.view].gap = +el.value; }, 'gap'); el.nextElementSibling.textContent = el.value; paintStage(); paintTb(); return; }
    if (!b) return;
    if (a === 'size') { mutate(() => setSize(b, +el.value), 'size'); el.nextElementSibling.textContent = b.f === 'photo' ? b.sz + '%' : sizeOf(b); repaintLive(); }
    else if (a === 'wslide') { mutate(() => { b.w = +el.value; }, 'w'); el.nextElementSibling.textContent = b.w + '%'; paintStage(); paintTb(); }
    else if (a === 'isize' && b.icon) { mutate(() => { b.icon.size = +el.value; }, 'isize'); el.nextElementSibling.textContent = b.icon.size; paintStage(); }
    else if (a === 'label') { mutate(() => { const t = el.value.replace(/[<>]/g, '').slice(0, 30); if (t.trim()) b.label = t.trim(); else delete b.label; }, 'label'); paintStage(); }
    else if (a === 'colorpick') { mutate(() => { b.color = el.value; }, 'color'); paintStage(); const d = $('.ly-tb .dot'); if (d) d.style.background = el.value; }
  });
  ov.addEventListener('change', async e => {
    const el = e.target;
    if (el.dataset.ed === 'grow' || el.dataset.ed === 'nl' || el.dataset.ed === 'bottom') {
      const b = cur(); if (!b) return;
      mutate(() => { if (el.checked) b[el.dataset.ed] = true; else delete b[el.dataset.ed]; }); paint(); return;
    }
    if (el.id !== 'ly-file' || !el.files[0]) return;
    const f = el.files[0]; el.value = '';
    const b = cur(); if (!b) return;
    if (Object.keys(ed.draft.icons).length >= L.ICON_MAX_COUNT) { toast(`אפשר עד ${L.ICON_MAX_COUNT} אייקונים`); return; }
    const url = await shrinkIcon(f);
    if (!url) { toast('התמונה לא נפתחה, או שהיא כבדה מדי לאייקון. נסו תמונה פשוטה יותר'); return; }
    const id = 'u' + Date.now().toString(36);
    mutate(() => { ed.draft.icons[id] = url; b.icon = { k: id, pos: b.icon?.pos || 'start', size: b.icon?.size || 24 }; });
    paint();
  });

  // Drag to arrange: a block in the preview (mouse), or a row in the list (mouse, or touch by its handle).
  let drag = null;
  ov.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const lb = e.target.closest('.ly-live .lb[data-b], .ly-sheet .lb[data-b]');
    const row = e.target.closest('.ly-row:not(.dim)');
    const grip = e.target.closest('.grip');
    const rz = e.target.closest('[data-rz]');
    if (rz) {
      const lb = rz.closest('.lb'), b = cur(), host = lb.parentElement;
      if (b) { drag = { rz: true, b, host, lb, w0: b.w, x0: e.clientX, pid: e.pointerId, on: true }; ov.setPointerCapture?.(e.pointerId); ov.classList.add('is-dragging'); e.preventDefault(); }
      return;
    }
    if (e.target.closest('button,input,select,.ly-tb')) return;
    if (lb && e.pointerType !== 'touch') drag = { id: lb.dataset.b, item: lb, sel: '.ly-live .lb[data-b], .ly-sheet .lb[data-b]', key: 'b' };
    else if (row && (e.pointerType !== 'touch' || grip)) drag = { id: row.dataset.row, item: row, sel: '.ly-row:not(.dim)', key: 'row' };
    if (drag) Object.assign(drag, { x0: e.clientX, y0: e.clientY, on: false, pid: e.pointerId, target: null });
  });
  ov.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pid) return;
    if (drag.rz) {   // the block's left edge is the handle: pulling it left widens the block (the page is right-to-left)
      const total = drag.host.getBoundingClientRect().width;
      let w = drag.w0 + (-(e.clientX - drag.x0) / total) * 100;
      w = Math.max(10, Math.min(100, Math.round(w / 5) * 5));
      if (w !== drag.b.w) { mutate(() => { drag.b.w = w; }, 'w'); const o = $('.ly-panel [data-ed=wslide]'); if (o) { o.value = w; o.nextElementSibling.textContent = w + '%'; } paintStage(); $('.ly-tb') && paintTb(); drag.lb = $(`.ly-stage .lb[data-b="${ed.sel}"]`); drag.host = drag.lb?.parentElement || drag.host; }
      return;
    }
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.on) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.on = true; drag.item.classList.add('dragging'); ov.setPointerCapture?.(e.pointerId); ov.classList.add('is-dragging');
      drag.item.style.pointerEvents = 'none';
      $('.ly-tb').hidden = true;
    }
    drag.item.style.transform = `translate(${dx}px,${dy}px)`;
    const hit = document.elementsFromPoint(e.clientX, e.clientY).map(n => n.closest?.(drag.sel)).find(n => n && n !== drag.item);
    ov.querySelectorAll('.drop').forEach(n => n.classList.remove('drop'));
    drag.target = hit && ov.contains(hit) ? (hit.dataset.b || hit.dataset.row) : null;
    if (drag.target) hit.classList.add('drop');
  });
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.pid) return;
    const d = drag; drag = null;
    if (d.rz) { ov.classList.remove('is-dragging'); ed.justDragged = true; setTimeout(() => { ed.justDragged = false; }, 60); paintPanel(); return; }
    ov.classList.remove('is-dragging'); ov.querySelectorAll('.drop').forEach(n => n.classList.remove('drop'));
    if (!d.on) return;
    d.item.style.transform = ''; d.item.style.pointerEvents = ''; d.item.classList.remove('dragging');
    ed.justDragged = true; setTimeout(() => { ed.justDragged = false; }, 60);
    if (d.target && e.type === 'pointerup') moveBlock(d.id, d.target); else paint();
  };
  ov.addEventListener('pointerup', endDrag);
  ov.addEventListener('pointercancel', endDrag);

  const onKey = e => {
    if (e.key === 'Escape') {
      if (document.querySelector('dialog[open]')) return;
      if (ed.pop) { ed.pop = null; paintTb(); } else if (ed.sel) select(null); else close(true);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !/INPUT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); e.shiftKey ? jump(ed.fut, ed.hist) : jump(ed.hist, ed.fut); }
  };
  document.addEventListener('keydown', onKey);
  const onResize = () => placeTb();
  addEventListener('resize', onResize);
  ov.addEventListener('scroll', onResize, true);

  function close(ask) {
    if (ask && ed.dirty && !confirm('לצאת בלי לשמור? השינויים שעשיתם יאבדו.')) return;
    document.removeEventListener('keydown', onKey); removeEventListener('resize', onResize);
    ov.remove(); document.body.classList.remove('ly-open');
  }
  async function save() {
    if (ed.busy) return;
    const out = L.cleanLayout(ed.draft);
    if (!out.card.blocks.some(x => !L.isIconEl(x)) || !out.detail.blocks.some(x => !L.isIconEl(x))) { toast('צריך לפחות שדה אחד בכל תצוגה'); return; }
    ed.busy = true; $('[data-ed=save]').disabled = true;
    try { await cfg.onSave(L.pruneIcons(out)); ed.dirty = false; close(false); }
    catch (err) { console.error(err); toast('השמירה לא הצליחה. נסו שוב'); $('[data-ed=save]').disabled = false; }
    finally { ed.busy = false; }
  }

  paint();
  ov.querySelector('.ly-views button.on')?.focus({ preventScroll: true });
}
