// Dose-response as the share of persons with a case (Analítica; documents 08 and 09 ask for the
// share with a relevant functional response along Dk). The workdays with a dose and a known case
// status are split into bands of equal size by dose; in each band, the share is the persons with
// at least one case workday in it over the persons with any workday in it, with the Wilson 95 %
// interval. A person counts once per band, however many workdays she has there.
import { quantile } from './descriptive.js';
import { wilsonInterval } from './inference.js';
import { outcomeCase } from './outcomes.js';

/**
 * @param {object[]} workdays
 * @param {{ dose: string, outcome: string, threshold: number, bands?: number }} options
 * @returns {{ lo: number, hi: number, xMid: number, sessions: number, persons: number,
 *   casePersons: number, pct: number, ci: [number, number] }[]} one entry per band, low to high
 *   dose; empty with fewer than two workdays per band
 */
export function personCaseCurve(workdays, { dose, outcome, threshold, bands = 5 }) {
  const items = workdays
    .map((w) => ({ id: String(w.id), person: w.participantId, x: w.doses?.[dose], case: outcomeCase(w, outcome, threshold) }))
    .filter((r) => Number.isFinite(r.x) && (r.case === 0 || r.case === 1))
    .sort((a, b) => a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (items.length < 2 * bands) return [];
  return Array.from({ length: bands }, (_, i) => {
    const band = items.slice(Math.floor((i * items.length) / bands), Math.floor(((i + 1) * items.length) / bands));
    const persons = new Set(band.map((r) => r.person));
    const withCase = new Set(band.filter((r) => r.case === 1).map((r) => r.person));
    return {
      lo: band[0].x,
      hi: band.at(-1).x,
      xMid: quantile(band.map((r) => r.x), 0.5, { sorted: true }),
      sessions: band.length,
      persons: persons.size,
      casePersons: withCase.size,
      pct: withCase.size / persons.size,
      ci: wilsonInterval(withCase.size, persons.size),
    };
  });
}
