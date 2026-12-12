// Breakdown of a workday dose into its factors (spec §12.3). Because the dose is a product,
// D = Σ F0·I·Φ·f(H)·Δt, it splits exactly into D = D_t × F0̄ × Ī × f̄:
//   D_t = Σ Φ·Δt               time of attributed phonation (s)
//   F0̄  = D_c / D_t            mean F0 over phonation (Hz)
//   Ī   = D_0 / D_c            mean intensity, weighted by cycles (1 = own normal voice when units are 'normalized')
//   f̄   = D_model / D_0        mean weight of the recent load H (1 for D_0)
// Each factor is compared with the same person's earlier workdays (P25-P75). A deviation says
// "more than usual for you", not that it causes fatigue: that association is for Analítica.
import { describe } from './descriptive.js';

export const BREAKDOWN_RULES = Object.freeze({ minHistory: 3 });

export const FACTOR_IDS = Object.freeze(['time', 'f0', 'intensity', 'memory']);

const ratio = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? a / b : NaN);

/** The four factors of one workday for a dose model ('none', 'linear', ...). */
export function doseFactors(w, dose) {
  const d = w.doses ?? {};
  return {
    time: Number.isFinite(d.time) ? d.time : NaN,
    f0: ratio(d.cycle, d.time),
    intensity: ratio(d.none, d.cycle),
    memory: dose === 'none' ? (d.none > 0 ? 1 : NaN) : ratio(d[dose], d.none),
  };
}

function compare(value, values, applicable) {
  if (!applicable) return { n: 0, p25: NaN, p50: NaN, p75: NaN, status: 'not-applicable' };
  const d = describe(values.filter(Number.isFinite));
  if (d.n < BREAKDOWN_RULES.minHistory || !Number.isFinite(value)) return { n: d.n, p25: NaN, p50: NaN, p75: NaN, status: 'no-history' };
  const status = value > d.p75 ? 'above' : value < d.p25 ? 'below' : 'within';
  return { n: d.n, p25: d.p25, p50: d.p50, p75: d.p75, status };
}

/**
 * The factors of workday `w` and, for each one, the habitual range of the same person: her
 * workdays that started before `w` (intensity only with the same units).
 */
export function doseBreakdown(w, workdays, dose) {
  const earlier = workdays.filter((x) => x.participantId === w.participantId && x.id !== w.id && x.startedAt < w.startedAt);
  const today = doseFactors(w, dose);
  const past = (id, pool = earlier) => pool.map((x) => doseFactors(x, dose)[id]);
  const sameUnits = earlier.filter((x) => x.units === w.units);
  const factors = FACTOR_IDS.map((id) => ({
    id,
    value: today[id],
    ...compare(today[id], past(id, id === 'intensity' ? sameUnits : earlier), !(id === 'memory' && dose === 'none')),
  }));
  return { dose, units: w.units, history: earlier.length, factors };
}
