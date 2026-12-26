// A designed confirmation panel, used instead of the browser's confirm(): says what will happen, to whom, and what is kept.
//   askPanel({ title, lead, sections:[{ h, items:[{ t, d, tone }] }], confirm, cancel, danger, typeName }) -> Promise<boolean>
// tone: '' | 'ok' (stays as it is) | 'warn' (something is lost or changes) . typeName: the confirm button stays off until that text is typed.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICON = { ok: '✓', warn: '!', '': '•' };

export function askPanel({ title, lead = '', sections = [], confirm = 'אישור', cancel = 'ביטול', danger = false, typeName = '' }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'askdlg' + (danger ? ' danger' : '');
    d.setAttribute('aria-labelledby', 'askt');
    d.innerHTML = `<h2 id="askt">${esc(title)}</h2>
      ${lead ? `<p class="asklead">${esc(lead)}</p>` : ''}
      ${sections.map(s => `<section class="asksec"><h3>${esc(s.h)}</h3><ul>${s.items.map(i => `<li class="${i.tone ? 't-' + i.tone : ''}"><i aria-hidden="true">${ICON[i.tone || '']}</i><span>${esc(i.t)}${i.d ? `<small>${esc(i.d)}</small>` : ''}</span></li>`).join('')}</ul></section>`).join('')}
      ${typeName ? `<label class="asktype">כדי לאשר, כתבו <b>${esc(typeName)}</b><input autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="אישור בהקלדת השם"></label>` : ''}
      <div class="askacts"><button type="button" class="btn ${danger ? 'dangerbtn' : ''}" data-ask="yes" ${typeName ? 'disabled' : ''}>${esc(confirm)}</button><button type="button" class="btn ghost" data-ask="no">${esc(cancel)}</button></div>`;
    let ans = false;
    const yes = d.querySelector('[data-ask=yes]'), inp = d.querySelector('.asktype input');
    inp?.addEventListener('input', () => { yes.disabled = inp.value.trim().toLowerCase() !== typeName.trim().toLowerCase(); });
    d.addEventListener('click', e => {
      const b = e.target.closest('[data-ask]');
      if (b) { ans = b.dataset.ask === 'yes' && !b.disabled; d.close(); }
      else if (e.target === d) d.close();
    });
    d.addEventListener('close', () => { d.remove(); resolve(ans); });
    document.body.append(d);
    d.showModal();
    (inp || d.querySelector('[data-ask=no]')).focus();   // the safe button has focus, so a stray Enter cancels
  });
}
