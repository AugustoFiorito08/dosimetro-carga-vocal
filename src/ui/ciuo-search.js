// CIUO search (odd/tasks/codes-input-rules.md, S3): a text box above the CIUO select. Digits find
// the codes that start with them; words find the descriptions that contain all of them, accents and
// capitals aside. The select shows only the matches (the full grouped list when the box is empty),
// keeps the current choice, and picks the only match by itself. Only the code is stored.
import { CIUO88, CIUO88_MAJOR_GROUPS } from '../store/ciuo88.js';
import { ciuoLabel } from '../store/work-activity.js';

const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const INDEX = CIUO88.map(([code, title]) => [code, fold(`${code} ${title}`)]);

/** The codes matching the search, in list order. */
export function matchCiuo(query) {
  const q = fold(query).trim();
  if (!q) return CIUO88.map(([code]) => code);
  if (/^\d+$/.test(q)) return CIUO88.filter(([code]) => code.startsWith(q)).map(([code]) => code);
  const words = q.split(/\s+/);
  return INDEX.filter(([, text]) => words.every((w) => text.includes(w))).map(([code]) => code);
}

/** Fills `select` with the matches of `query`, keeping its current value. */
export function renderCiuoOptions(select, query = '') {
  const current = select.value;
  const codes = matchCiuo(query);
  const nodes = [];
  if (!String(query).trim()) {
    nodes.push(new Option('Elegí el código CIUO…', ''), ...CIUO88_MAJOR_GROUPS.map(([major, title]) => {
      const group = document.createElement('optgroup');
      group.label = `${major} · ${title}`;
      group.append(...codes.filter((c) => c[0] === major).map((c) => new Option(ciuoLabel(c), c)));
      return group;
    }));
  } else {
    const shown = current && !codes.includes(current) ? [current, ...codes] : codes;
    nodes.push(new Option(codes.length ? `${codes.length} ${codes.length === 1 ? 'resultado' : 'resultados'}: elegí uno…` : 'Sin resultados: probá con otras letras', ''),
      ...shown.map((c) => new Option(ciuoLabel(c), c)));
  }
  select.replaceChildren(...nodes);
  select.value = current;
  return codes;
}

/** Wires the search box to its select; the only match is chosen by itself. */
export function attachCiuoSearch({ input, select }) {
  renderCiuoOptions(select, input.value);
  input.addEventListener('input', () => {
    const codes = renderCiuoOptions(select, input.value);
    if (codes.length === 1 && select.value !== codes[0]) {
      select.value = codes[0];
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
}
