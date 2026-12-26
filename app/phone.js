// Phone numbers for the custom "phone" field. No library: Israel is checked exactly, every other region by length.
// Stored as E.164 ("+972521234567"), shown the way people write it at home ("052-123-4567").
// Pure functions, no DOM, so the form, the table and the checks can share them.

// [code, Hebrew name, dial code, keeps a leading 0 when dialled from abroad]
export const REGIONS = [
  ['IL', 'ישראל', '972'], ['US', 'ארה״ב', '1', true], ['CA', 'קנדה', '1', true], ['GB', 'בריטניה', '44'], ['DE', 'גרמניה', '49'],
  ['FR', 'צרפת', '33'], ['IT', 'איטליה', '39', true], ['ES', 'ספרד', '34', true], ['GR', 'יוון', '30', true], ['CY', 'קפריסין', '357', true],
  ['RU', 'רוסיה', '7'], ['UA', 'אוקראינה', '380'], ['AU', 'אוסטרליה', '61'], ['AR', 'ארגנטינה', '54'], ['BR', 'ברזיל', '55'],
  ['NL', 'הולנד', '31'], ['CH', 'שווייץ', '41'], ['TH', 'תאילנד', '66'],
];
const BY_CODE = Object.fromEntries(REGIONS.map(r => [r[0], r]));
export const regionOk = c => !!BY_CODE[c];
export const dialOf = c => (BY_CODE[c] || BY_CODE.IL)[2];

const dig = s => String(s || '').replace(/\D/g, '');

// -> { ok, e164 } or { ok:false, error }
export function parsePhone(raw, region = 'IL') {
  let s = String(raw || '').trim();
  if (!s) return { ok: true, e164: '' };
  if (/[^\d+\s\-().]/.test(s)) return { ok: false, error: 'במספר טלפון יש רק ספרות, רווחים ומקף' };
  const plus = s.startsWith('+') || s.startsWith('00');
  let d = dig(s);
  if (s.startsWith('00')) d = d.slice(2);
  if (plus) {
    if (d.length < 8 || d.length > 15) return { ok: false, error: 'מספר בינלאומי הוא 8 עד 15 ספרות אחרי ה-+' };
    if (d.startsWith('972')) return israel('0' + d.slice(3));
    return { ok: true, e164: '+' + d };
  }
  if (region === 'IL') return israel(d);
  const r = BY_CODE[region] || BY_CODE.IL, keep = !!r[3];
  const n = !keep && d.startsWith('0') ? d.slice(1) : d;
  if (n.length < 6 || n.length > 12) return { ok: false, error: `מספר ${r[1]} הוא 6 עד 12 ספרות` };
  return { ok: true, e164: '+' + r[2] + n };
}

// Israeli numbers: mobile 05X, landline 02/03/04/08/09, VoIP 07X (all 10 or 9 digits with the 0), 1-700 / 1-800 numbers.
function israel(d) {
  if (/^5\d{8}$/.test(d)) d = '0' + d;   // typed without the leading 0
  if (/^05\d{8}$/.test(d) || /^07\d{8}$/.test(d) || /^0[23489]\d{7}$/.test(d)) return { ok: true, e164: '+972' + d.slice(1) };
  if (/^1[78]00\d{6}$/.test(d)) return { ok: true, e164: d };   // toll-free / shared-cost: kept as dialled
  if (/^0\d+$/.test(d) && d.length < 9) return { ok: false, error: 'חסרה ספרה במספר' };
  if (d.length > 10) return { ok: false, error: 'יש יותר מדי ספרות' };
  return { ok: false, error: 'מספר ישראלי נראה כך: 052-123-4567 או 03-123-4567' };
}

export function formatPhone(e164) {
  if (!e164) return '';
  if (/^1[78]00\d{6}$/.test(e164)) return `${e164.slice(0, 4)}-${e164.slice(4, 7)}-${e164.slice(7)}`;
  if (e164.startsWith('+972')) {
    const n = '0' + e164.slice(4);
    return n.length === 10 ? `${n.slice(0, 3)}-${n.slice(3, 6)}-${n.slice(6)}` : `${n.slice(0, 2)}-${n.slice(2, 5)}-${n.slice(5)}`;
  }
  const d = dig(e164);
  const r = [...REGIONS].sort((a, b) => b[2].length - a[2].length).find(x => d.startsWith(x[2]));
  return r ? `+${r[2]} ${d.slice(r[2].length)}` : '+' + d;
}
export const telHref = e164 => e164 ? 'tel:' + e164 : '';
export const waDigits = e164 => /^\+/.test(e164 || '') ? dig(e164) : '';
