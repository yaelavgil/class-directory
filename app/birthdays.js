// Birthday calendar: a year of twelve small months, a click opens one month big, and the same months print as 12 landscape A4 pages
// (print.js shell). Every child sits on their date as their own photo inside a hand-drawn frame with a party hat and the age they turn.
// It reads only what the page already holds (`birth`, `photo`, first name): nothing is fetched, written or sent anywhere.
// Photos stay in Firestore and in this page. No generator, no external service.
import { openSheet, doodlesFor } from './print.js';

let C = null;
// The year ahead: in the last weeks of December the calendar opens on the coming year.
const startYear = () => new Date(Date.now() + 30 * 864e5).getFullYear();
const bd = { year: startYear(), month: null };   // month null = the whole year

const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const DAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const DAYS_LONG = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

export function init(ctx) { C = ctx; }
export const isOpen = () => C?.st.view === 'bday';

// ---------- data ----------
// Who has a birthday when: { month(0-11): { day: [kid, ...] } }. 29 February falls on the 28th in a year without one.
export function birthdaysByDay(kids, year) {
  const out = Array.from({ length: 12 }, () => ({}));
  for (const k of kids) {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(k.birth || ''); if (!m) continue;
    const mo = +m[2] - 1; let d = +m[3];
    if (mo < 0 || mo > 11 || d < 1 || d > 31) continue;
    d = Math.min(d, new Date(year, mo + 1, 0).getDate());
    (out[mo][d] ||= []).push(k);
  }
  for (const mo of out) for (const d of Object.keys(mo)) mo[d].sort((a, b) => (a.first || '').localeCompare(b.first || '', 'he'));
  return out;
}
const birthYear = k => +String(k.birth).slice(0, 4);

// Cells of a month, Sunday first: 0 = empty, otherwise the day number.
export function monthCells(year, m) {
  const lead = new Date(year, m, 1).getDay(), days = new Date(year, m + 1, 0).getDate();
  const cells = [...Array(lead).fill(0), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(0);
  return cells;
}

// ---------- pieces ----------
const hat = `<svg class="bda-hat" viewBox="0 0 40 44" aria-hidden="true"><path d="M20 3 6 40h28z" fill="var(--accent)" stroke="var(--ink)" stroke-width="2.4" stroke-linejoin="round"/><path d="M11 29c5 3 13 3 18 0M15 17c3 2 7 2 10 0" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><circle cx="20" cy="4" r="3.4" fill="#fff" stroke="var(--ink)" stroke-width="2"/></svg>`;

// One child: the photo (or the initial) in a hand-drawn frame, a party hat, the age they turn, and the first name.
function avatar(k, year, name = true) {
  const age = year - birthYear(k);
  const ph = k.photo ? `<img src="${C.esc(k.photo)}" alt="">` : `<span>${C.esc((k.first || '?')[0])}</span>`;
  return `<figure class="bda"><span class="bda-ph">${ph}</span>${hat}${age > 0 && age < 100 ? `<i class="bda-age">${age}</i>` : ''}${name ? `<figcaption>${C.esc(k.first || '')}</figcaption>` : ''}</figure>`;
}

function dayCell(day, list, year) {
  if (!day) return `<div class="bdc pad"></div>`;
  return `<div class="bdc ${list?.length ? 'has n' + Math.min(list.length, 4) : ''}"><b class="bdn">${day}</b>${(list || []).map(k => avatar(k, year)).join('')}</div>`;
}

// The big month: weekday header and the grid. Used on screen and for each printed page.
export function monthHtml(by, year, m) {
  const cells = monthCells(year, m);
  return `<div class="bdgrid" style="--wk:${cells.length / 7}">${DAYS.map((d, i) => `<div class="bdw" title="יום ${DAYS_LONG[i]}">${d}</div>`).join('')}${cells.map(d => dayCell(d, by[m][d], year)).join('')}</div>`;
}

// A small month for the year view: the days as numbers, a birthday day shows the child's small photo.
function miniMonth(by, year, m) {
  const cells = monthCells(year, m), n = Object.keys(by[m]).length;
  return `<button type="button" class="bdm" data-bd="month" data-m="${m}" aria-label="${MONTHS[m]}: ${n ? Object.values(by[m]).flat().map(k => k.first).join(', ') : 'אין ימי הולדת'}">
    <h3>${MONTHS[m]}</h3>
    <div class="bdmg">${DAYS.map(d => `<i class="bdmw">${d}</i>`).join('')}${cells.map(d => {
      if (!d) return `<span></span>`;
      const l = by[m][d];
      if (!l) return `<span class="bdmd">${d}</span>`;
      const k = l[0];
      return `<span class="bdmd has" title="${C.esc(l.map(x => x.first).join(', '))}"><span class="bdmp">${k.photo ? `<img src="${C.esc(k.photo)}" alt="">` : C.esc((k.first || '?')[0])}</span><em>${d}</em>${l.length > 1 ? `<sup>+${l.length - 1}</sup>` : ''}</span>`;
    }).join('')}</div>
  </button>`;
}

// ---------- screen ----------
const kids = () => C.liveKids().filter(k => k.birth);

export function view() {
  const by = birthdaysByDay(kids(), bd.year), m = bd.month;
  const head = `<header class="bdbar">
      <button class="chip-btn" data-bd="back">→ חזרה לכיתה</button>
      <h2>לוח ימי הולדת</h2>
      <button class="chip-btn" data-bd="print">🖨 הדפסה / PDF</button>
    </header>`;
  if (m === null) {
    const total = Object.values(by).reduce((n, mo) => n + Object.values(mo).reduce((a, l) => a + l.length, 0), 0);
    return `<div class="bdpage">${head}
      <nav class="bdnav"><button class="chip-btn" data-bd="prev" aria-label="שנה קודמת">›</button><b>${bd.year}</b><button class="chip-btn" data-bd="next" aria-label="שנה הבאה">‹</button></nav>
      ${total ? '' : `<p class="muted center-t">עוד לא הוזנו תאריכי לידה.</p>`}
      <section class="bdyear">${MONTHS.map((_, i) => miniMonth(by, bd.year, i)).join('')}</section>
      <p class="hint center-t">לוחצים על חודש כדי לראות אותו בגדול.</p>
    </div>`;
  }
  const list = Object.entries(by[m]).flatMap(([d, l]) => l.map(k => ({ d: +d, k }))).sort((a, b) => a.d - b.d);
  return `<div class="bdpage">${head}
    <nav class="bdnav"><button class="chip-btn" data-bd="prev" aria-label="החודש הקודם">›</button><b>${MONTHS[m]} ${bd.year}</b><button class="chip-btn" data-bd="next" aria-label="החודש הבא">‹</button></nav>
    <div><button class="link" data-bd="year">כל השנה</button></div>
    <section class="bdmonth">${monthHtml(by, bd.year, m)}</section>
    ${list.length ? `<ul class="bdlist">${list.map(({ d, k }) => `<li><span class="bdlp">${k.photo ? `<img src="${C.esc(k.photo)}" alt="">` : C.esc((k.first || '?')[0])}</span><b>${d} ב${MONTHS[m]}</b> ${C.esc(C.fullName(k))} <small>(${bd.year - birthYear(k)})</small></li>`).join('')}</ul>` : `<p class="muted center-t">אין ימי הולדת ב${MONTHS[m]}.</p>`}
  </div>`;
}

export function open() {
  if (!document.querySelector('link[data-print="birthdays.css"]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = new URL('./birthdays.css' + C.V, import.meta.url).href; l.dataset.print = 'birthdays.css';
    document.head.append(l);
  }
  C.st.view = 'bday'; bd.month = null; bd.year = startYear(); C.rerender(); window.scrollTo(0, 0); }
function close() { C.st.view = 'dir'; C.rerender(); window.scrollTo(0, 0); }

function print() {
  const list = kids(), by = birthdaysByDay(list, bd.year);
  const title = C.classLabel(C.dir().title), date = new Date().toLocaleDateString('he-IL');
  // Landscape pages carry the month title at the top right: keep the doodles out of that corner.
  const doodles = C.doodles().filter(d => !(d.x > 50 && d.y < 20));
  return openSheet({
    V: C.V, toast: C.toast, land: true, css: ['birthdays.css'],
    empty: list.length ? '' : 'עוד לא הוזנו תאריכי לידה',
    fileName: `לוח ימי הולדת ${title} ${bd.year}`,
    build: () => MONTHS.map((name, m) => `<section class="pp bp">
      <div class="pp-doodles" aria-hidden="true">${doodlesFor(doodles, m, 297)}</div>
      <header class="bp-head"><h2>${name}</h2><p>${bd.year} · ${C.esc(title)}</p></header>
      ${monthHtml(by, bd.year, m)}
      <footer class="pp-foot"><span>${C.esc(title)} · לוח ימי הולדת</span><span>${m + 1} מתוך 12</span><span>עודכן ${date}</span></footer>
    </section>`).join(''),
  });
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-bd]'); if (!el || !C || !isOpen()) return;
  const a = el.dataset.bd;
  if (a === 'back') close();
  else if (a === 'print') print();
  else if (a === 'month') { bd.month = +el.dataset.m; C.rerender(); window.scrollTo(0, 0); }
  else if (a === 'year') { bd.month = null; C.rerender(); }
  else if (a === 'prev' || a === 'next') {
    const s = a === 'next' ? 1 : -1;
    if (bd.month === null) bd.year += s;
    else { bd.month += s; if (bd.month > 11) { bd.month = 0; bd.year++; } if (bd.month < 0) { bd.month = 11; bd.year--; } }
    C.rerender();
  }
});
