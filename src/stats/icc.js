// Intraclass correlation of sessions within persons (document 09, FR-ICC-01..03). One-way
// random-intercept model by ANOVA: Y_ij = mu + b_i + e_ij, with sigma_b^2 between persons and
// sigma_w^2 within a person. ICC = sigma_b^2 / (sigma_b^2 + sigma_w^2), never negative, with
// the F-based 95 % interval of Searle (1971); for unbalanced designs the group size is the
// average n0. It describes where the variability lies, not risk or cause. No school level and
// no covariates: those need the full mixed model.
import { fQuantile } from './inference.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * @param {{person: string, value: number}[]} rows one row per session; non-finite values are ignored
 * @returns counts (persons N, sessions n) and, when there are at least two persons and some
 *   repeated session, the ICC with its 95 % interval, both variance components and the ANOVA terms.
 */
export function sessionIcc(rows) {
  const groups = new Map();
  for (const { person, value } of rows) {
    if (!Number.isFinite(value)) continue;
    if (!groups.has(person)) groups.set(person, []);
    groups.get(person).push(value);
  }
  // Sum in a fixed order (persons and values sorted), so the result does not depend on the
  // order of the rows down to the last bit (reproducible, document 09 AC-ICC-08).
  const lists = [...groups.keys()].sort().map((p) => groups.get(p).sort((a, b) => a - b));
  const k = lists.length;
  const n = lists.reduce((s, g) => s + g.length, 0);
  const result = { persons: k, sessions: n, icc: null, ci: null, varBetween: null, varWithin: null, msBetween: null, msWithin: null, df1: k - 1, df2: n - k, n0: null };
  if (k < 2 || n - k < 1) return result;

  const grand = lists.flat().reduce((s, v) => s + v, 0) / n;
  let ssBetween = 0;
  let ssWithin = 0;
  for (const g of lists) {
    const mean = g.reduce((s, v) => s + v, 0) / g.length;
    ssBetween += g.length * (mean - grand) ** 2;
    for (const v of g) ssWithin += (v - mean) ** 2;
  }
  const df1 = k - 1;
  const df2 = n - k;
  const msBetween = ssBetween / df1;
  const msWithin = ssWithin / df2;
  const n0 = (n - lists.reduce((s, g) => s + g.length ** 2, 0) / n) / df1;
  const varWithin = msWithin;
  const varBetween = Math.max(0, (msBetween - msWithin) / n0);
  Object.assign(result, { msBetween, msWithin, n0, varWithin, varBetween });
  if (varBetween + varWithin === 0) return result; // every value equal: nothing to split
  result.icc = varBetween / (varBetween + varWithin);
  if (msWithin === 0) {
    result.ci = [1, 1];
    return result;
  }
  const f = msBetween / msWithin;
  const lo = f / fQuantile(0.975, df1, df2);
  const hi = f * fQuantile(0.975, df2, df1);
  result.ci = [clamp01((lo - 1) / (lo + n0 - 1)), clamp01((hi - 1) / (hi + n0 - 1))];
  return result;
}
