// "עורך": the admin's card designer. It edits a DRAFT of dir.layout on a live preview and saves it for every card at once.
// Loaded on demand by app.js (mod('./editor.js')), so parents never download it. Nothing is saved before "שמירה והחלה על כולם".
// The model is a tree of flex boxes (see layout.js): rows and columns inside rows and columns, every element Fill / Hug / Fixed / Percent,
// with align-self, align-items, justify-content and gap. Pattern as the background editor: draft in memory, pointer events for drag, confirm / cancel.
// No data-act attributes here: app.js has a document-wide click handler for those, and this overlay handles its own events.

const V = new URL(import.meta.url).search;
const clone = o => JSON.parse(JSON.stringify(o));
const SWATCHES = ['#2a2a33', '#5d6273', '#ffffff', '#4f6fb3', '#7553b0', '#b5567a', '#c0392b', '#e8a33d', '#a8742a', '#3d8a5d', '#2a9d8f', '#000000'];
const BG_SWATCHES = ['#ffffff', '#f3f5fb', '#e8eefc', '#fdf1e6', '#fbe9ef', '#e6f4ec', '#fff7d6', '#eceff4'];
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
const BOX_ROW = svg('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M9.5 5v14M14.5 5v14"/>');
const BOX_COL = svg('<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17"/>');
const SPACE = svg('<path d="M12 4v16M8 7l4-3 4 3M8 17l4 3 4-3"/>');
const ARROW_ROW = svg('<path d="M4 12h15M14 7l5 5-5 5"/>');   // the page is right-to-left: a row runs from the right
const ARROW_COL = svg('<path d="M12 4v15M7 14l5 5 5-5"/>');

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

  // ---------------- tree helpers ----------------
  const bidOf = L.bid;
  const rootOf = v => ed.draft[v || ed.view].root;
  const node = (id, v) => (id ? L.findNode(rootOf(v), id) : null);
  const cur = () => node(ed.sel);
  const isEl = b => L.isIconEl(b);
  const isBox = n => L.isBox(n), isSp = n => L.isSpace(n);
  const parentOfSel = () => ed.sel ? L.parentOf(rootOf(), ed.sel) : null;
  const allIds = () => new Set(['card', 'detail'].flatMap(v => L.nodesOf(rootOf(v)).map(bidOf)));
  const nextId = prefix => { const used = allIds(); for (let n = 1; n < 1000; n++) if (!used.has(prefix + n)) return prefix + n; return prefix + '999'; };
  const iconCount = () => new Set(['card', 'detail'].flatMap(v => L.leavesOf(rootOf(v)).filter(isEl).map(bidOf))).size;
  const boxCount = () => L.nodesOf(rootOf()).length;
  const setting = f => L.FIELDS[f]?.set;
  const offBySettings = f => setting(f) && H.fieldsOn()[setting(f)] === false;
  const label = n => isBox(n) ? (bidOf(n) === 'root' ? 'הכרטיס (הקופסה הראשית)' : n.dir === 'row' ? 'קופסה אופקית' : 'קופסה אנכית') : isSp(n) ? 'מרווח' : isEl(n) ? 'אייקון' : L.FIELDS[n.f].label;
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
      <aside class="ly-list" aria-label="שכבות"></aside>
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
    if (ed.sel && !node(ed.sel)) ed.sel = null;
    L.ensureFonts(L.fontsOf(ed.draft)); paint();
  }
  const select = (f, fromList) => { ed.sel = f; ed.pop = null; paint(); if (f && fromList && innerWidth <= 980) $('.ly-body').scrollTo({ top: 0, behavior: 'smooth' }); };

  // ---------------- paint ----------------
  function paintTop() {
    $('.ly-views').innerHTML = VIEWS.map(([v, l]) => `<button type="button" role="tab" aria-selected="${ed.view === v}" class="${ed.view === v ? 'on' : ''}" data-ed="view" data-v="${v}">${l}</button>`).join('');
    $('[data-ed=undo]').disabled = !ed.hist.length; $('[data-ed=redo]').disabled = !ed.fut.length;
  }
  function paintList() {
    const inTree = new Set(L.nodesOf(rootOf()).map(bidOf)), del = ed.draft.deleted || [];
    const otherEls = L.leavesOf(rootOf(ed.view === 'card' ? 'detail' : 'card')).filter(b => isEl(b) && !inTree.has(bidOf(b))).map(bidOf);
    const rest = [...L.FIELD_ORDER.filter(f => !inTree.has(f) && !del.includes(f)), ...otherEls];
    const here = (f, v) => !!node(f, v);
    const rows = [];
    const row = (n, depth, on) => {
      const id = bidOf(n), root = id === 'root', box = isBox(n), sp = isSp(n), el = isEl(n);
      const off = !box && !sp && !el && offBySettings(id), sel = ed.sel === id && on;
      const hid = !box && !sp && !el && here(id, 'detail') && !here(id, 'card');
      const ico = box ? (n.dir === 'row' ? BOX_ROW : BOX_COL) : sp ? SPACE : el ? iconPrev(n.icon) : '';
      const sub = box ? `<small class="mut">${root ? 'הכל בתוכה' : `${n.kids.length} בפנים`}</small>` : sp ? '<small class="mut">דוחף את מה שאחריו</small>'
        : off ? '<small>כבוי בהגדרות</small>' : hid ? '<small class="mut">מוסתר בכרטיס · נשאר בפתוח</small>' : '';
      const pills = box || sp ? '' : `<span class="pills">${VIEWS.map(([v, l]) => `<button type="button" class="pill ${here(id, v) ? 'on' : ''}" data-ed="tog" data-f="${id}" data-v="${v}" ${off ? 'disabled' : ''} aria-pressed="${here(id, v)}" title="${here(id, v) ? 'מוצג ב' : 'לא מוצג ב'}${l}">${v === 'card' ? 'בכרטיס' : 'בפתוח'}</button>`).join('')}</span>`;
      const acts = !sel ? '' : `<span class="mv">${box && !root ? `<button type="button" class="ly-btn quiet sm" data-ed="ungroup" data-f="${id}">פירוק</button>` : ''}${root ? '' : `<button type="button" class="ly-btn quiet sm" data-ed="${box ? 'delbox' : sp ? 'delsp' : el ? 'delel' : 'delfield'}" data-f="${id}">${box ? 'מחיקה' : sp ? 'מחיקה' : el ? 'מחיקה' : 'מחיקה לגמרי…'}</button>`}</span>`;
      return `<div class="ly-row ${box ? 'is-box' : ''} ${sel ? 'sel' : ''} ${on ? '' : 'dim'} ${off ? 'off' : ''}" data-row="${id}" style="--d:${depth}">
        <span class="grip" aria-hidden="true">${on && !root ? GRIP : ''}</span>
        <span class="nm"><span class="elprev">${ico}</span><span class="nt">${esc(label(n))}</span>${sub}</span>${pills}${acts}</div>`;
    };
    const walkRows = (n, depth) => { rows.push(row(n, depth, true)); if (isBox(n)) for (const c of n.kids) walkRows(c, depth + 1); };
    walkRows(rootOf(), 0);
    const restRow = f => { const n = L.FIELDS[f] ? L.newBlock(f, ed.view) : (L.leavesOf(rootOf(ed.view === 'card' ? 'detail' : 'card')).find(b => bidOf(b) === f)); return row(n, 0, false); };
    const gone = f => `<div class="ly-row gone"><span></span><span class="nm">${esc(L.FIELDS[f].label)}<small>נמחק לגמרי · לא מופיע בשום מקום</small></span><button type="button" class="ly-btn quiet sm" data-ed="restore" data-f="${f}">שחזור</button></div>`;
    $('.ly-list').innerHTML = `<h2>שכבות</h2><p class="hint">גוררים כדי לסדר, גם לתוך קופסה. כל אלמנט נבחר ומוזז לבד.</p>
      <div class="adds">
        <button type="button" class="ly-btn add" data-ed="addbox" data-d="row" title="קופסה שהאלמנטים בה בשורה">＋ קופסה אופקית</button>
        <button type="button" class="ly-btn add" data-ed="addbox" data-d="col" title="קופסה שהאלמנטים בה בטור">＋ קופסה אנכית</button>
        <button type="button" class="ly-btn add" data-ed="addicon" ${iconCount() >= L.ICON_EL_MAX ? 'disabled' : ''}>＋ אייקון</button>
        <button type="button" class="ly-btn add" data-ed="addsp" title="דוחף את האלמנטים שאחריו לקצה">＋ מרווח</button>
      </div>
      <div class="rows">${rows.join('')}
        ${rest.length ? `<div class="sep">לא מוצגים ב${ed.view === 'card' ? 'כרטיס' : 'כרטיס הפתוח'}</div>${rest.map(restRow).join('')}` : ''}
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
    $('.ly-stage').innerHTML = `<div class="ly-stagehead"><label>תצוגה על <select data-ed="kid">${opts}</select></label><span class="hint">לחיצה בוחרת, גרירה מזיזה, גם לתוך קופסה</span></div>${body}`;
    $('.ly-stage').scrollTop = keep;
  }
  const outP = (n, lo, hi) => `min="${lo}" max="${hi}" value="${n}"`;
  const crossLabels = dir => dir === 'row' ? ['למעלה', 'באמצע', 'למטה', 'מתיחה'] : ['לימין', 'למרכז', 'לשמאל', 'מתיחה'];
  const mainLabels = dir => dir === 'row' ? ['לימין', 'למרכז', 'לשמאל', 'פיזור', 'רווחים'] : ['למעלה', 'באמצע', 'למטה', 'פיזור', 'רווחים'];
  const segOf = (action, list, labels, val) => `<div class="seg sm">${list.map(([k], i) => `<button type="button" class="${val === k ? 'on' : ''}" data-ed="${action}" data-v="${k}">${labels[i]}</button>`).join('')}</div>`;

  // Width / height: Fill, Hug, Fixed (px) or Percent, as in the Wix inspector.
  function sizeRow(n, axis) {
    const s = n[axis], name = axis === 'w' ? 'רוחב' : 'גובה';
    return `<div class="szrow"><span class="szl">${name}</span>
      <div class="seg sm">${L.SIZE_MODES.map(([m, l]) => `<button type="button" class="${s.m === m ? 'on' : ''}" data-ed="szm" data-ax="${axis}" data-v="${m}">${l}</button>`).join('')}</div>
      ${s.m === 'px' || s.m === 'pct' ? `<label class="szv"><input type="number" data-ed="szv" data-ax="${axis}" min="${s.m === 'px' ? 8 : 5}" max="${s.m === 'px' ? 900 : 100}" value="${s.v}"><em>${s.m === 'px' ? 'px' : '%'}</em></label>` : ''}</div>`;
  }
  function sizingSection(n, par) {
    if (!par) return '';
    const pd = par.dir;
    return `<section><h3>גודל</h3>${sizeRow(n, 'w')}${isSp(n) ? '' : sizeRow(n, 'h')}
      <p class="hint">מילוי: תופס את המקום הפנוי. לפי התוכן: בגודל התוכן. קבוע: בפיקסלים. %: מתוך ההורה. אפשר גם לגרור את הקצה של האלמנט בתצוגה.</p></section>
      ${isSp(n) ? '' : `<section><h3>יישור עצמי (מבטל את יישור ההורה)</h3>
        <div class="seg sm"><button type="button" class="${!n.self ? 'on' : ''}" data-ed="self" data-v="" title="כמו ההורה" aria-label="כמו ההורה">✕</button>${['start', 'center', 'end', 'stretch'].map((k, i) => `<button type="button" class="${n.self === k ? 'on' : ''}" data-ed="self" data-v="${k}">${crossLabels(pd)[i]}</button>`).join('')}</div></section>`}`;
  }
  function boxSection(b) {
    const root = bidOf(b) === 'root';
    return `<section><h3>כיוון האלמנטים בקופסה</h3>
        <div class="seg"><button type="button" class="${b.dir === 'row' ? 'on' : ''}" data-ed="dir" data-v="row">${ARROW_ROW} בשורה</button><button type="button" class="${b.dir === 'col' ? 'on' : ''}" data-ed="dir" data-v="col">${ARROW_COL} בטור</button></div>
        ${b.dir === 'row' ? `<label class="chk"><input type="checkbox" data-ed="wrap" ${b.wrap ? 'checked' : ''}> לעבור לשורה חדשה כשאין מקום</label>` : ''}</section>
      <section><h3>${b.dir === 'row' ? 'יישור אנכי של האלמנטים' : 'יישור אופקי של האלמנטים'}</h3>${segOf('ai', L.FLEX_ITEMS, crossLabels(b.dir), b.ai)}</section>
      <section><h3>${b.dir === 'row' ? 'פיזור לאורך השורה' : 'פיזור לאורך הטור'}</h3>${segOf('jc', L.FLEX_JUSTIFY, mainLabels(b.dir), b.jc)}</section>
      <section><h3>רווחים</h3>
        <div class="slide"><span>בין אלמנטים</span><input type="range" data-ed="gap" ${outP(b.gap, 0, 40)}><output>${b.gap}</output></div>
        <div class="slide"><span>ריפוד פנימי</span><input type="range" data-ed="pad" ${outP(b.pad, 0, 32)}><output>${b.pad}</output></div></section>
      ${root ? '' : `<section><h3>מראה הקופסה</h3>
        <div class="icol"><span>צבע רקע</span><div class="swt"><button type="button" class="${!b.bg ? 'on' : ''}" data-ed="bgc" data-c="" title="בלי רקע" aria-label="בלי רקע">∅</button>${BG_SWATCHES.map(c => `<button type="button" class="${b.bg === c ? 'on' : ''}" data-ed="bgc" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div>
        <div class="slide"><span>עיגול פינות</span><input type="range" data-ed="radius" ${outP(b.radius, 0, 40)}><output>${b.radius}</output></div></section>`}`;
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
    if (!b) { p.innerHTML = `<div class="empty"><b>בחרו אלמנט</b><p>לוחצים על אלמנט או על קופסה בכרטיס, או על שורה ברשימה.<br>קופסה אופקית או אנכית מסדרת את מה שבתוכה, וגוררים אלמנטים אליה.<br>את הכרטיס כולו עורכים דרך השורה ״הכרטיס״ ברשימה.</p></div>`; return; }
    const id = bidOf(b), root = id === 'root', par = root ? null : L.parentOf(rootOf(), id);
    const box = isBox(b), sp = isSp(b), el = isEl(b), photo = b.f === 'photo', hasText = !box && !sp && !photo && !el && b.f !== 'memories';
    const ic = b.icon;
    const vis = box || sp ? '' : `<section class="vis"><h3>הצגה</h3>
        <div class="pills big">${VIEWS.map(([v]) => { const on = !!node(id, v); return `<button type="button" class="pill ${on ? 'on' : ''}" data-ed="tog" data-f="${id}" data-v="${v}" aria-pressed="${on}">${v === 'card' ? 'מוצג בכרטיס' : 'מוצג בכרטיס הפתוח'}</button>`; }).join('')}</div>
        <p class="hint">להסתיר מהכרטיס בלבד: לכבות את ״מוצג בכרטיס״ ולהשאיר ״מוצג בכרטיס הפתוח״.</p>
        <button type="button" class="ly-btn danger" data-ed="${el ? 'delel' : 'delfield'}" data-f="${id}">${el ? 'מחיקת האייקון' : 'מחיקה לגמרי…'}</button>
        ${el ? '' : '<p class="hint">מחיקה לגמרי: האלמנט לא יופיע בשום מקום, לא בכרטיס ולא בפתוח. אפשר לשחזר מהרשימה.</p>'}</section>`;
    const grp = root ? '' : `<section class="grp">
        ${box ? '' : `<button type="button" class="ly-btn quiet" data-ed="wrapin" data-d="row">עטיפה בקופסה אופקית</button><button type="button" class="ly-btn quiet" data-ed="wrapin" data-d="col">עטיפה בקופסה אנכית</button>`}
        ${box ? `<button type="button" class="ly-btn quiet" data-ed="ungroup" data-f="${id}">פירוק הקופסה (התוכן נשאר)</button><button type="button" class="ly-btn danger" data-ed="delbox" data-f="${id}">מחיקת הקופסה והתוכן…</button>` : ''}
        ${sp ? `<button type="button" class="ly-btn danger" data-ed="delsp" data-f="${id}">מחיקת המרווח</button>` : ''}</section>`;
    const sizeSec = el ? `<section><h3>גודל האייקון</h3><div class="slide"><input type="range" data-ed="size" ${outP(ic.size, 10, 64)}><output>${ic.size}</output></div></section>`
      : photo || hasText ? `<section><h3>${photo ? 'גודל התמונה בתוך המסגרת' : 'גודל הטקסט'}</h3><div class="slide"><input type="range" data-ed="size" ${photo ? outP(b.sz, 20, 100) : outP(b.fs, 10, 64)}><output>${photo ? b.sz + '%' : b.fs}</output></div></section>` : '';
    const iconSec = el ? `<section><h3>איזה אייקון</h3>${iconPicker(b, true)}${colorRow(ic)}</section>`
      : box || sp || photo ? '' : `<section><h3>אייקון של השדה</h3>
        <label class="chk big"><input type="checkbox" data-ed="icontog" ${ic ? 'checked' : ''}> הצגת אייקון ליד השדה</label>
        ${ic ? `${iconPicker(b, true)}
          <div class="seg sm">${L.ICON_POS.map(([pp, l]) => `<button type="button" class="${ic.pos === pp ? 'on' : ''}" data-ed="ipos" data-v="${pp}">${l}</button>`).join('')}</div>
          <div class="slide"><span>גודל</span><input type="range" data-ed="isize" ${outP(ic.size, 10, 64)}><output>${ic.size}</output></div>
          ${L.ICONS[ic.k] ? colorRow(ic) : ''}
          <button type="button" class="ly-btn quiet" data-ed="detach">הפרדת האייקון לאלמנט נפרד שמזיזים לבד</button>
          <p class="hint">אפשר להעלות תמונה קטנה משלכם (עד ${L.ICON_MAX_COUNT}). היא מוקטנת ל-64 פיקסלים.</p>` : '<p class="hint">האייקון מוסתר. הטקסט נשאר כמו שהוא.</p>'}</section>`;
    const btnSec = L.PHONE_FIELDS.includes(b.f) ? `<section><h3>כפתורי החיוג והווטסאפ</h3>
        <label class="chk big"><input type="checkbox" data-ed="btntog" ${b.nobtn ? '' : 'checked'}> הצגת כפתורי חיוג ווטסאפ</label>
        <p class="hint">כשהם כבויים נשאר רק המספר.</p></section>` : '';
    p.innerHTML = `<h2>${esc(label(b))}</h2>
      ${vis}${box ? boxSection(b) : ''}${sizingSection(b, par)}${sizeSec}
      ${photo ? `<section><h3>צורת התמונה</h3><div class="masks">${L.MASK_KEYS.map(m => `<button type="button" class="${b.mask === m ? 'on' : ''}" data-ed="mask" data-v="${m}" title="${L.MASKS[m][0]}" aria-label="${L.MASKS[m][0]}">${L.maskPreview(m)}</button>`).join('')}</div></section>` : ''}
      ${box || sp || photo || el ? '' : `<section><h3>כותרת קטנה מעל השדה</h3><input type="text" data-ed="label" maxlength="30" value="${esc(b.label || '')}" placeholder="בלי כותרת"></section>`}
      ${iconSec}${btnSec}${grp}
      ${box || sp || el ? '' : '<section class="foot"><button type="button" class="ly-btn quiet" data-ed="fieldreset">איפוס האלמנט לברירת המחדל</button></section>'}`;
  }
  function paintTb() {
    const tb = $('.ly-tb'), b = cur();
    if (!b || isSp(b)) { tb.hidden = true; return; }
    const box = isBox(b), photo = b.f === 'photo', memo = b.f === 'memories', iel = isEl(b);
    const fnt = L.FONTS.find(f => f.id === b.font) || L.FONTS[0];
    const sep = '<i class="tsep"></i>';
    const align = ['end', 'center', 'start'].map(a => `<button type="button" class="tb ${b.align === a ? 'on' : ''}" data-ed="align" data-v="${a}" aria-label="יישור ${a === 'start' ? 'לימין' : a === 'end' ? 'לשמאל' : 'למרכז'}" title="${a === 'start' ? 'לימין' : a === 'end' ? 'לשמאל' : 'למרכז'}">${svg(ALIGN_ICON[a])}</button>`).join('');
    const size = iel ? `<button type="button" class="tb" data-ed="step" data-d="-2" aria-label="הקטנה">−</button><span class="tval">${b.icon.size}</span><button type="button" class="tb" data-ed="step" data-d="2" aria-label="הגדלה">+</button>` : photo ? `<button type="button" class="tb" data-ed="step" data-d="-5" aria-label="הקטנה">−</button><span class="tval">${b.sz}%</span><button type="button" class="tb" data-ed="step" data-d="5" aria-label="הגדלה">+</button>`
      : `<button type="button" class="tb" data-ed="step" data-d="-1" aria-label="הקטנת הטקסט">A<small>−</small></button><span class="tval">${b.fs}</span><button type="button" class="tb" data-ed="step" data-d="1" aria-label="הגדלת הטקסט">A<small>+</small></button>`;
    let html;
    if (box) html = `<span class="tlab">${bidOf(b) === 'root' ? 'הכרטיס' : 'קופסה'}</span><button type="button" class="tb ${b.dir === 'row' ? 'on' : ''}" data-ed="dir" data-v="row" title="בשורה" aria-label="בשורה">${ARROW_ROW}</button><button type="button" class="tb ${b.dir === 'col' ? 'on' : ''}" data-ed="dir" data-v="col" title="בטור" aria-label="בטור">${ARROW_COL}</button>${sep}
      <button type="button" class="tb" data-ed="gapstep" data-d="-2" aria-label="פחות רווח">−</button><span class="tval" title="רווח">${b.gap}</span><button type="button" class="tb" data-ed="gapstep" data-d="2" aria-label="יותר רווח">+</button>`;
    else if (iel) html = `<span class="tlab">אייקון</span>${size}${sep}${align}`;
    else if (photo) html = `<span class="tlab">צורה</span><button type="button" class="tb wide" data-ed="pop" data-p="mask">${esc(L.MASKS[b.mask || 'soft'][0])} ▾</button>${sep}${size}${sep}${align}`;
    else if (memo) html = `${align}`;
    else html = `<button type="button" class="tb font" data-ed="pop" data-p="font" style="font-family:${fnt.css}">${esc(fnt.label)} ▾</button>${sep}${size}${sep}
      <button type="button" class="tb ${b.bold ? 'on' : ''}" data-ed="bold" aria-pressed="${!!b.bold}" aria-label="מודגש"><b>B</b></button>
      <button type="button" class="tb ${b.italic ? 'on' : ''}" data-ed="italic" aria-pressed="${!!b.italic}" aria-label="נטוי"><i>I</i></button>${sep}${align}${sep}
      <button type="button" class="tb" data-ed="pop" data-p="color" aria-label="צבע הטקסט" title="צבע הטקסט"><span class="dot" style="background:${b.color || 'var(--ink)'}"></span>▾</button>${b.icon ? `${sep}<button type="button" class="tb wide" data-ed="noicon" title="הסרת האייקון של השדה">אייקון ✕</button>` : ''}`;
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
  // The toolbar floats above the selected element (below it when there is no room); on a phone it docks to the bottom.
  function placeTb() {
    const tb = $('.ly-tb'); if (tb.hidden) return;
    const el = $(`.ly-stage [data-b="${ed.sel}"]`);
    if (innerWidth < 760 || !el) { tb.classList.add('dock'); tb.style.cssText = ''; return; }
    tb.classList.remove('dock');
    const r = el.getBoundingClientRect(), t = tb.getBoundingClientRect(), top0 = $('.ly-top').offsetHeight + 6;
    let top = r.top - t.height - 10; if (top < top0) top = Math.min(r.bottom + 10, innerHeight - t.height - 8);
    const sr = $('.ly-stage').getBoundingClientRect();   // stay inside the stage so the toolbar does not cover the list
    let left = r.left + r.width / 2 - t.width / 2;
    left = t.width >= sr.width - 16 ? sr.left + (sr.width - t.width) / 2 : Math.max(sr.left + 8, Math.min(sr.right - t.width - 8, left));
    left = Math.max(8, Math.min(innerWidth - t.width - 8, left));
    tb.style.top = `${top}px`; tb.style.left = `${left}px`; tb.style.right = 'auto'; tb.style.bottom = 'auto';
  }
  function paint() { paintTop(); paintList(); paintStage(); paintPanel(); paintTb(); }
  const repaintLive = () => { paintStage(); paintTb(); };   // while a slider moves: the panel keeps its focus

  // ---------------- edits ----------------
  const sizeOf = b => isEl(b) ? b.icon.size : b.f === 'photo' ? b.sz : b.fs;
  function setSize(b, v) { if (isEl(b)) b.icon.size = Math.max(10, Math.min(64, v)); else if (b.f === 'photo') b.sz = Math.max(20, Math.min(100, v)); else b.fs = Math.max(10, Math.min(64, v)); }
  // Move a node to (parentId, index). A box cannot go inside itself.
  function moveNode(id, parentId, index) {
    const n = node(id), target = node(parentId);
    if (!n || !target || !isBox(target) || id === 'root' || (isBox(n) && L.hasNode(n, parentId))) return;
    const par = L.parentOf(rootOf(), id), oldI = par.kids.findIndex(c => bidOf(c) === id);
    if (par === target && (index === oldI || index === oldI + 1)) return;
    mutate(() => {
      L.removeNode(rootOf(), id);
      let i = index; if (par === target && oldI < index) i--;
      L.insertNode(rootOf(), parentId, i, n);
    });
    paint();
  }
  // Where a new element goes: inside the selected box, or right after the selected element, or at the end of the card.
  function addTarget() {
    const s = cur();
    if (s && isBox(s)) return [bidOf(s), s.kids.length];
    if (s) { const p = parentOfSel(); if (p) return [bidOf(p), p.kids.findIndex(c => bidOf(c) === ed.sel) + 1]; }
    return ['root', rootOf().kids.length];
  }
  function addNode(n) { const [pid, i] = addTarget(); mutate(() => { L.insertNode(rootOf(), pid, i, n); ed.sel = bidOf(n); }); paint(); }
  function toggle(f, v) {
    const root = rootOf(v), n = L.findNode(root, f);
    mutate(() => {
      if (n) { ed.stash[v][f] = L.removeNode(root, f); if (ed.sel === f && v === ed.view) ed.sel = null; }
      else {
        const other = L.findNode(rootOf(v === 'card' ? 'detail' : 'card'), f);
        root.kids.push(ed.stash[v][f] || (L.FIELDS[f] ? L.newBlock(f, v) : { ...clone(other), w: { m: 'hug' }, h: { m: 'hug' } }));
        if (v === ed.view) ed.sel = f;
      }
    });
    paint();
  }
  function deleteField(f) {
    if (!confirm(`למחוק את ״${L.FIELDS[f].label}״ לגמרי?\n\nהוא לא יופיע בשום מקום: לא בכרטיס ולא בכרטיס הפתוח.\nאפשר לשחזר אותו מהרשימה (״נמחקו לגמרי״), ואפשר לבטל עם ביטול פעולה.`)) return;
    mutate(() => {
      for (const v of ['card', 'detail']) { L.removeNode(rootOf(v), f); delete ed.stash[v][f]; }
      ed.draft.deleted = [...new Set([...(ed.draft.deleted || []), f])];
      if (ed.sel === f) ed.sel = null;
    });
    paint();
  }
  function ungroup(id) {
    const n = node(id), p = L.parentOf(rootOf(), id); if (!n || !p || !isBox(n)) return;
    mutate(() => { const i = p.kids.findIndex(c => bidOf(c) === id); p.kids.splice(i, 1, ...n.kids); ed.sel = null; });
    paint();
  }
  function deleteBox(id) {
    const n = node(id); if (!n || !isBox(n)) return;
    const inside = L.nodesOf(n).filter(x => !isBox(x) && !isSp(x)).length;
    if (inside && !confirm(`למחוק את הקופסה ואת מה שבתוכה (${inside} אלמנטים)?\n\nהאלמנטים יוסרו מהתצוגה הזאת בלבד. אפשר להחזיר אותם מהרשימה ״לא מוצגים״, ואפשר לבטל עם ביטול פעולה.`)) return;
    mutate(() => { L.removeNode(rootOf(), id); ed.sel = null; });
    paint();
  }
  function wrapIn(id, dir) {
    const n = node(id), p = L.parentOf(rootOf(), id); if (!n || !p) return;
    mutate(() => {
      const bx = L.newBox(nextId('b'), dir, [], { w: n.w, h: n.h, ...(n.self ? { self: n.self } : {}), ai: dir === 'row' ? 'center' : 'stretch' });
      const i = p.kids.findIndex(c => bidOf(c) === id);
      p.kids.splice(i, 1, bx); bx.kids.push(n);
      n.w = { m: 'fill' }; n.h = { m: 'hug' }; delete n.self; ed.sel = bidOf(bx);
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
  // The size a node has on screen now, so switching to Fixed / Percent starts from what the user sees.
  function measured(n, axis) {
    const el = $(`.ly-stage [data-b="${bidOf(n)}"]`), host = el?.parentElement;
    if (!el || !host) return { px: axis === 'w' ? 120 : 40, pct: 50 };
    const r = el.getBoundingClientRect(), hr = host.getBoundingClientRect();
    return { px: Math.round(axis === 'w' ? r.width : r.height), pct: Math.round((axis === 'w' ? r.width / hr.width : r.height / hr.height) * 100) };
  }

  // ---------------- events ----------------
  ov.addEventListener('click', async e => {
    if (ed.justDragged) { ed.justDragged = false; return; }
    const t = e.target, el = t.closest('[data-ed]'), b = cur();
    if (!el) {
      const lb = t.closest('.ly-live [data-b], .ly-sheet [data-b]');
      const row = t.closest('.ly-row:not(.dim):not(.gone)');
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
      mutate(() => { delete ed.draft.icons[id]; for (const vw of ['card', 'detail']) for (const x of L.leavesOf(rootOf(vw))) if (x.icon?.k === id) { if (isEl(x)) L.removeNode(rootOf(vw), bidOf(x)); else delete x.icon; } });
      if (ed.sel && !node(ed.sel)) ed.sel = null;
      paint(); return;
    }
    if (a === 'view') { ed.view = v; ed.sel = ed.sel && node(ed.sel) ? ed.sel : null; ed.pop = null; paint(); }
    else if (a === 'undo') jump(ed.hist, ed.fut);
    else if (a === 'redo') jump(ed.fut, ed.hist);
    else if (a === 'tog') toggle(el.dataset.f, v);
    else if (a === 'addbox') { if (boxCount() >= 70) return; const id = nextId('b'); addNode(L.newBox(id, el.dataset.d)); }
    else if (a === 'addicon') { if (iconCount() >= L.ICON_EL_MAX) return; addNode(L.newIconBlock(ed.view, nextId('i'))); }
    else if (a === 'addsp') addNode(L.newSpacer(nextId('s')));
    else if (a === 'delfield') deleteField(el.dataset.f);
    else if (a === 'delbox') deleteBox(el.dataset.f);
    else if (a === 'ungroup') ungroup(el.dataset.f);
    else if (a === 'wrapin') wrapIn(ed.sel, el.dataset.d);
    else if (a === 'delsp') { const f = el.dataset.f; mutate(() => { L.removeNode(rootOf(), f); if (ed.sel === f) ed.sel = null; }); paint(); }
    else if (a === 'delel') { const f = el.dataset.f; mutate(() => { for (const vw of ['card', 'detail']) { L.removeNode(rootOf(vw), f); delete ed.stash[vw][f]; } if (ed.sel === f) ed.sel = null; }); paint(); }
    else if (a === 'restore') {
      const f = el.dataset.f;
      mutate(() => { ed.draft.deleted = (ed.draft.deleted || []).filter(x => x !== f); for (const vw of ['card', 'detail']) rootOf(vw).kids.push(L.newBlock(f, vw)); ed.sel = null; }); paint();
    }
    else if (a === 'cancel') close(true);
    else if (a === 'save') save();
    else if (a === 'original') {
      if (!confirm('לחזור לעיצוב המקורי של הכרטיסים?\nהעיצוב שבנית יימחק מכל הכרטיסים.')) return;
      try { await cfg.onReset(); ed.dirty = false; close(false); } catch (err) { console.error(err); toast('לא הצלחנו לחזור לעיצוב המקורי'); }
    }
    else if (b) {
      const par = ed.sel === 'root' ? null : L.parentOf(rootOf(), ed.sel);
      if (a === 'szm') {
        const ax = el.dataset.ax, m = measured(b, ax);
        mutate(() => { b[ax] = v === 'px' ? { m: 'px', v: Math.max(8, m.px || 100) } : v === 'pct' ? { m: 'pct', v: Math.max(5, Math.min(100, m.pct || 50)) } : { m: v }; }); paint();
      }
      else if (a === 'self') mutate(() => { if (v) b.self = v; else delete b.self; }), paint();
      else if (a === 'dir') mutate(() => { b.dir = v; if (v === 'col') b.wrap = false; }), paint();
      else if (a === 'ai') mutate(() => { b.ai = v; }), paint();
      else if (a === 'jc') mutate(() => { b.jc = v; }), paint();
      else if (a === 'bgc') mutate(() => { if (el.dataset.c) b.bg = el.dataset.c; else delete b.bg; }), paint();
      else if (a === 'gapstep') mutate(() => { b.gap = Math.max(0, Math.min(40, b.gap + +el.dataset.d)); }, 'gap'), repaintLive(), paintPanel();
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
          const id = nextId('i'), nb = L.newIconBlock(ed.view, id, b.icon.k);
          nb.icon = { k: b.icon.k, pos: 'start', size: Math.max(b.icon.size, 24), ...(b.icon.color ? { color: b.icon.color } : {}) };
          const i = par.kids.indexOf(b); par.kids.splice(i, 0, nb);
          delete b.icon; ed.sel = id;
        });
        paint();
      }
      else if (a === 'noicon' && b.icon) { mutate(() => { (ed.stashIcon ||= {})[bidOf(b)] = b.icon; delete b.icon; }); paint(); }
      else if (a === 'upload') ov.querySelector('#ly-file').click();
      else if (a === 'fieldreset' && !isBox(b) && !isSp(b) && !isEl(b)) mutate(() => { const d = L.newBlock(b.f, ed.view); Object.keys(b).forEach(k => delete b[k]); Object.assign(b, clone(d)); }), paint();
    }
  });
  ov.addEventListener('input', e => {
    const el = e.target, a = el.dataset.ed, b = cur(); if (!a) return;
    if (a === 'kid') { ed.kidId = el.value; paintStage(); paintTb(); return; }
    if (!b) return;
    const out = el.nextElementSibling;
    if (a === 'gap') { mutate(() => { b.gap = +el.value; }, 'gap'); out.textContent = el.value; paintStage(); paintTb(); }
    else if (a === 'pad') { mutate(() => { b.pad = +el.value; }, 'pad'); out.textContent = el.value; paintStage(); }
    else if (a === 'radius') { mutate(() => { b.radius = +el.value; }, 'radius'); out.textContent = el.value; paintStage(); }
    else if (a === 'szv') {
      const ax = el.dataset.ax, s = b[ax], lo = s.m === 'px' ? 8 : 5, hi = s.m === 'px' ? 900 : 100;
      const n = Math.max(lo, Math.min(hi, Math.round(+el.value || lo)));
      mutate(() => { b[ax] = { m: s.m, v: n }; }, 'sz' + ax); paintStage(); paintTb();
    }
    else if (a === 'size') { mutate(() => setSize(b, +el.value), 'size'); out.textContent = b.f === 'photo' ? b.sz + '%' : sizeOf(b); repaintLive(); }
    else if (a === 'isize' && b.icon) { mutate(() => { b.icon.size = +el.value; }, 'isize'); out.textContent = b.icon.size; paintStage(); }
    else if (a === 'label') { mutate(() => { const t = el.value.replace(/[<>]/g, '').slice(0, 30); if (t.trim()) b.label = t.trim(); else delete b.label; }, 'label'); paintStage(); }
    else if (a === 'colorpick') { mutate(() => { b.color = el.value; }, 'color'); paintStage(); const d = $('.ly-tb .dot'); if (d) d.style.background = el.value; }
  });
  ov.addEventListener('change', async e => {
    const el = e.target;
    if (el.dataset.ed === 'icontog') {
      const b = cur(); if (!b) return;
      mutate(() => {
        if (el.checked) b.icon = ed.stashIcon?.[bidOf(b)] || { k: L.newBlock(b.f, ed.view).icon?.k || 'star', pos: 'start', size: 20, ...(L.newBlock(b.f, ed.view).icon?.color ? { color: L.newBlock(b.f, ed.view).icon.color } : {}) };
        else { (ed.stashIcon ||= {})[bidOf(b)] = b.icon; delete b.icon; }
      }); paint(); return;
    }
    if (el.dataset.ed === 'btntog') { const b = cur(); if (!b) return; mutate(() => { if (el.checked) delete b.nobtn; else b.nobtn = true; }); paint(); return; }
    if (el.dataset.ed === 'wrap') { const b = cur(); if (!b) return; mutate(() => { b.wrap = el.checked; }); paint(); return; }
    if (el.dataset.ed === 'szv') { paintPanel(); return; }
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

  // ---------------- drag: an element or box in the preview, or a row in the list, into any box ----------------
  // Where would a drop at this point land? -> { parent, index, el, mode } ; works on the preview (by direction) and on the list (by row height).
  const STAGE_SEL = '.ly-live [data-b], .ly-sheet [data-b]';
  function dropAt(x, y, dragId, fromList) {
    const sel = fromList ? '.ly-row[data-row]:not(.dim):not(.gone)' : STAGE_SEL;
    const hit = document.elementsFromPoint(x, y).map(n => n.closest?.(sel)).find(n => n && ov.contains(n) && (n.dataset.b || n.dataset.row) !== dragId);
    if (!hit) return null;
    const id = hit.dataset.b || hit.dataset.row, n = node(id), dragged = node(dragId);
    if (!n) return null;
    if (dragged && isBox(dragged) && L.hasNode(dragged, id)) return null;
    const r = hit.getBoundingClientRect();
    if (fromList) {
      const f = (y - r.top) / r.height, p = L.parentOf(rootOf(), id);
      if (isBox(n) && f > .28 && f < .72) return { parent: id, index: n.kids.length, el: hit, mode: 'in' };
      if (!p) return { parent: id, index: n.kids.length, el: hit, mode: 'in' };
      const i = p.kids.findIndex(c => bidOf(c) === id);
      return { parent: bidOf(p), index: f < .5 ? i : i + 1, el: hit, mode: f < .5 ? 'before' : 'after', dir: 'col' };
    }
    if (isBox(n)) {   // the box itself (its gap or padding), or an empty box: drop inside, among its children
      let idx = n.kids.length;
      for (let i = 0; i < n.kids.length; i++) {
        const c = hit.querySelector(`:scope > [data-b="${bidOf(n.kids[i])}"]`); if (!c) continue;
        const cr = c.getBoundingClientRect();
        const before = n.dir === 'row' ? x > cr.left + cr.width / 2 : y < cr.top + cr.height / 2;   // the page is right-to-left
        if (before) { idx = i; break; }
      }
      return { parent: id, index: idx, el: hit, mode: 'in' };
    }
    const p = L.parentOf(rootOf(), id); if (!p) return null;
    const i = p.kids.findIndex(c => bidOf(c) === id);
    const before = p.dir === 'row' ? x > r.left + r.width / 2 : y < r.top + r.height / 2;
    return { parent: bidOf(p), index: before ? i : i + 1, el: hit, mode: before ? 'before' : 'after', dir: p.dir };
  }
  let drag = null;
  ov.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const lb = e.target.closest(STAGE_SEL);
    const row = e.target.closest('.ly-row:not(.dim):not(.gone)');
    const grip = e.target.closest('.grip');
    const rz = e.target.closest('[data-rz]');
    if (rz) {
      const lbx = rz.closest('[data-b]'), b = cur(), host = lbx.parentElement;
      if (b) { drag = { rz: true, b, host, lb: lbx, x0: e.clientX, pid: e.pointerId, on: true, w0: lbx.getBoundingClientRect().width }; ov.setPointerCapture?.(e.pointerId); ov.classList.add('is-dragging'); e.preventDefault(); }
      return;
    }
    if (e.target.closest('button,input,select,.ly-tb')) return;
    if (lb && e.pointerType !== 'touch' && lb.dataset.b !== 'root') drag = { id: lb.dataset.b, item: lb, list: false };
    else if (row && row.dataset.row !== 'root' && (e.pointerType !== 'touch' || grip)) drag = { id: row.dataset.row, item: row, list: true };
    if (drag) Object.assign(drag, { x0: e.clientX, y0: e.clientY, on: false, pid: e.pointerId, target: null });
  });
  const clearDrop = () => ov.querySelectorAll('.drop,.dp-before,.dp-after,.dp-row,.dp-col').forEach(n => n.classList.remove('drop', 'dp-before', 'dp-after', 'dp-row', 'dp-col'));
  ov.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pid) return;
    if (drag.rz) {   // the element's left edge is the handle: pulling it left widens it (the page is right-to-left); the result is a percentage of the parent
      const total = drag.host.getBoundingClientRect().width;
      let pct = ((drag.w0 - (e.clientX - drag.x0)) / total) * 100;
      pct = Math.max(5, Math.min(100, Math.round(pct / 5) * 5));
      const b = drag.b, par = L.parentOf(rootOf(), bidOf(b));
      if (par && (b.w.m !== 'pct' || b.w.v !== pct)) {
        mutate(() => { b.w = { m: 'pct', v: pct }; }, 'w');
        const o = $('.ly-panel [data-ed=szv][data-ax=w]'); if (o) o.value = pct;
        paintStage(); paintTb(); drag.lb = $(`.ly-stage [data-b="${ed.sel}"]`); drag.host = drag.lb?.parentElement || drag.host;
      }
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
    clearDrop();
    drag.target = dropAt(e.clientX, e.clientY, drag.id, drag.list);
    const t = drag.target;
    if (t) {
      if (t.mode === 'in') t.el.classList.add('drop'); else t.el.classList.add('dp-' + t.mode, 'dp-' + t.dir);
    }
  });
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.pid) return;
    const d = drag; drag = null;
    if (d.rz) { ov.classList.remove('is-dragging'); ed.justDragged = true; setTimeout(() => { ed.justDragged = false; }, 60); paintPanel(); return; }
    ov.classList.remove('is-dragging'); clearDrop();
    if (!d.on) return;
    d.item.style.transform = ''; d.item.style.pointerEvents = ''; d.item.classList.remove('dragging');
    ed.justDragged = true; setTimeout(() => { ed.justDragged = false; }, 60);
    if (d.target && e.type === 'pointerup') moveNode(d.id, d.target.parent, d.target.index); else paint();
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
    const shown = v => L.leavesOf(out[v].root).some(x => !L.isIconEl(x) && !L.isSpace(x));
    if (!shown('card') || !shown('detail')) { toast('צריך לפחות שדה אחד בכל תצוגה'); return; }
    ed.busy = true; $('[data-ed=save]').disabled = true;
    try { await cfg.onSave(L.pruneIcons(out)); ed.dirty = false; close(false); }
    catch (err) { console.error(err); toast('השמירה לא הצליחה. נסו שוב'); $('[data-ed=save]').disabled = false; }
    finally { ed.busy = false; }
  }

  paint();
  ov.querySelector('.ly-views button.on')?.focus({ preventScroll: true });
}
