// Print / save as PDF. Opens a preview of A4 pages drawn like the site (hand lettering, the class colour, the doodles, the
// kids' photos), and "הדפסה" hands them to the browser's own print dialog, where "Save as PDF" is one of the choices.
// Loaded on demand by app.js. It reads the cards the page already holds (nothing is fetched, nothing is written anywhere),
// and which fields appear follows the class's own settings, so a field the class switched off is not printed either.
//
// Pages are real A4 boxes in both the preview and the print, so what is seen is what comes out.
// Page 1 carries the title (one row of cards fewer); every page has the doodles, a footer with the page number and the date.

const MM_PAGE_W = 210;
const REF_W = 1440;        // window width the doodle sizes were drawn for (see doodles.js)
const PER = { 9: { cols: 3, rows: 3 }, 12: { cols: 3, rows: 4 } };

// How many cards on page 1 (it holds the title) and on the others.
export function paginate(list, per) {
  const { cols, rows } = PER[per] || PER[9];
  const first = cols * (rows - 1), rest = cols * rows;
  const pages = [list.slice(0, first)];
  for (let i = first; i < list.length; i += rest) pages.push(list.slice(i, i + rest));
  return pages;
}

// Doodles of the class's own set (and its own positions). Page 1 gets all of them, the others every second one shifted,
// so the pages are not copies of each other.
function doodlesFor(items, page) {
  const pick = page === 0 ? items : items.filter((_, i) => (i + page) % 2 === 0);
  return pick.map(d => `<img src="${d.src}" alt="" style="left:${d.x}%;top:${d.y}%;width:${(d.w / REF_W * MM_PAGE_W * 1.15).toFixed(1)}mm;--r:${d.r}deg;opacity:${d.o}">`).join('');
}

function cardHtml(k, c) {
  const { esc, I, f } = c;
  const ads = f.address ? c.kidAddresses(k) : [];
  const parents = (k.parents || []).filter(p => p && (p.name || p.phone));
  const phone = p => `<span class="pc-num">${esc(c.fmtPhone(p))}</span>`;
  return `<article class="pc">
    ${f.photo ? `<div class="pc-photo">${k.photo ? `<img src="${esc(k.photo)}" alt="">` : `<span>${esc((k.first || '?')[0])}</span>`}</div>` : ''}
    <h3>${esc(c.fullName(k))}</h3>
    ${f.birth && k.birth ? `<div class="pc-birth">${I.balloon}<span>${c.fmtBirth(k.birth)}</span>${I.balloon}</div>` : ''}
    ${ads.length ? `<div class="pc-addr">${ads.map(a => `<div>${I.house}<span>${a.label ? `<b>${esc(a.label)}:</b> ` : ''}${esc(a.addr)}</span></div>`).join('')}</div>` : ''}
    ${f.kidPhone && k.kidPhone ? `<div class="pc-kid"><span class="pc-mob">${I.mobile}</span>${phone(k.kidPhone)}</div>` : ''}
    ${parents.length ? `<div class="pc-parents">${parents.map(p => `<div class="pc-ph"><span class="pc-pname">${esc([p.role, p.name].filter(Boolean).join(' '))}</span>${p.phone ? phone(p.phone) : ''}</div>`).join('')}</div>` : ''}
  </article>`;
}

export function pagesHtml(c, per) {
  const pages = paginate(c.kids, per);
  const total = pages.length;
  const date = new Date().toLocaleDateString('he-IL');
  const title = c.classLabel(c.dir.title);
  return pages.map((kids, i) => `<section class="pp" data-per="${per}">
    <div class="pp-doodles" aria-hidden="true">${doodlesFor(c.doodles, i)}</div>
    ${i === 0 ? `<header class="pp-hero"><div><p class="pp-year">${c.esc(c.dir.year || '')}</p><h1>${c.esc(title)}</h1>${c.dir.school ? `<p class="pp-school">${c.esc(c.dir.school)}</p>` : ''}</div></header>` : ''}
    <div class="pp-grid">${kids.map(k => cardHtml(k, c)).join('')}</div>
    <footer class="pp-foot"><span>${c.esc(title)}</span><span>עמוד ${i + 1} מתוך ${total}</span><span>עודכן ${date}</span></footer>
  </section>`).join('');
}

// Everything on the pages has to be in before the browser prints, or the photos and the hand lettering come out blank / in a plain font.
const ready = async root => {
  await Promise.race([document.fonts?.ready, new Promise(r => setTimeout(r, 4000))]).catch(() => {});
  await Promise.all([...root.querySelectorAll('img')].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; setTimeout(r, 6000); })));
};

export async function openPrint(c, V = '') {
  if (document.getElementById('ppov')) return;
  if (!c.kids.length) { c.toast('אין עדיין ילדים להדפסה'); return; }
  if (!document.querySelector('link[data-print]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = new URL('./print.css' + V, import.meta.url).href; l.dataset.print = '1';
    document.head.append(l);
    await new Promise(r => { l.onload = l.onerror = r; });
  }
  let per = 9, bg = true;
  const ov = document.createElement('div');
  ov.id = 'ppov';
  ov.innerHTML = `<div class="pp-bar">
    <div class="pp-ctl">
      <span class="pp-lbl">בעמוד</span>
      <button type="button" data-per="9" class="on">9 כרטיסים</button>
      <button type="button" data-per="12">12 כרטיסים</button>
    </div>
    <label class="pp-chk"><input type="checkbox" data-bg checked> רקע צבעוני</label>
    <span class="pp-grow"></span>
    <button type="button" class="pp-go" data-go>הדפסה / שמירה כ-PDF</button>
    <button type="button" class="pp-x" data-close aria-label="סגירה">×</button>
  </div>
  <p class="pp-tip">בחלון ההדפסה בוחרים ״שמירה כ-PDF״ בשדה היעד. אם הרקע חסר, מסמנים ״גרפיקת רקע״.</p>
  <div class="pp-pages"></div>`;
  document.body.append(ov);
  document.body.classList.add('pp-open');
  const pagesEl = ov.querySelector('.pp-pages');
  const draw = () => { pagesEl.innerHTML = pagesHtml(c, per); ov.classList.toggle('nobg', !bg); fit(); };
  const fit = () => ov.style.setProperty('--z', Math.min(1, (ov.clientWidth - 24) / (MM_PAGE_W * 96 / 25.4)).toFixed(3));
  const close = () => { ov.remove(); document.body.classList.remove('pp-open'); window.removeEventListener('resize', fit); window.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  window.addEventListener('resize', fit);
  window.addEventListener('keydown', onKey);
  ov.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.per) { per = +b.dataset.per; ov.querySelectorAll('[data-per]').forEach(x => x.classList.toggle('on', x === b)); draw(); }
    else if ('close' in b.dataset) close();
    else if ('go' in b.dataset) {
      b.disabled = true; b.textContent = 'מכינים…';
      await ready(ov);
      // Chrome and Safari offer the page title as the file name when saving as PDF.
      const t = document.title;
      document.title = `דף קשר ${c.classLabel(c.dir.title)}${c.dir.year ? ' ' + c.dir.year : ''}`.replace(/[\\/:*?"<>|]/g, '');
      const back = () => { document.title = t; window.removeEventListener('afterprint', back); };
      window.addEventListener('afterprint', back);
      window.print();
      b.disabled = false; b.textContent = 'הדפסה / שמירה כ-PDF';
    }
  });
  ov.addEventListener('change', e => { if (e.target.matches('[data-bg]')) { bg = e.target.checked; ov.classList.toggle('nobg', !bg); } });
  draw();
}
