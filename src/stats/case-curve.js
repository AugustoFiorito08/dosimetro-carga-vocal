// Dose-response with the response as the % of cases (Analítica; the epidemiological curve
// P(case | Dk) of documents 08 and 09). A logistic regression of the case (0/1, one per workday)
// on the dose gives a curve from 0 to 100 % with its 95 % band (Wald, on the logit), and the
// observed % of cases in bands of equal workdays is drawn over it. Workdays are treated as
// independent, although a person gives several: the mixed model is still pending.
import { quantile } from './descriptive.js';
import { wilsonInterval } from './inference.js';
import { outcomeCase } from './outcomes.js';

const Z975 = 1.959963984540054;
const sigmoid = (v) => 1 / (1 + Math.exp(-v));

/**
 * Logistic regression of y (0/1) on x by Newton-Raphson, with x centred and scaled inside.
 * @returns {{ n, cases, intercept, slope, band(x0): { fit, lo, hi } } | null} null without both
 *   cases and controls, with a single dose, or when it does not converge (complete separation)
 */
export function logisticRegression(xs, ys) {
  const pairs = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => Number.isFinite(x) && (y === 0 || y === 1))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]); // a fixed order: the same result for any input order
  const n = pairs.length;
  const cases = pairs.filter(([, y]) => y === 1).length;
  if (n < 3 || cases === 0 || cases === n) return null;
  const mx = pairs.reduce((s, [x]) => s + x, 0) / n;
  const sx = Math.sqrt(pairs.reduce((s, [x]) => s + (x - mx) ** 2, 0) / n);
  if (!(sx > 0)) return null;
  const z = pairs.map(([x]) => (x - mx) / sx);
  let b0 = 0;
  let b1 = 0;
  let cov = null;
  for (let iter = 0; iter < 100; iter++) {
    let g0 = 0; let g1 = 0; let h00 = 0; let h01 = 0; let h11 = 0;
    for (let i = 0; i < n; i++) {
      const p = sigmoid(b0 + b1 * z[i]);
      const w = p * (1 - p);
      const r = pairs[i][1] - p;
      g0 += r; g1 += r * z[i];
      h00 += w; h01 += w * z[i]; h11 += w * z[i] * z[i];
    }
    const det = h00 * h11 - h01 * h01;
    if (!(det > 1e-300)) return null;
    cov = { c00: h11 / det, c01: -h01 / det, c11: h00 / det };
    const d0 = cov.c00 * g0 + cov.c01 * g1;
    const d1 = cov.c01 * g0 + cov.c11 * g1;
    b0 += d0; b1 += d1;
    if (!Number.isFinite(b0) || !Number.isFinite(b1) || Math.abs(b1) > 50) return null; // separation
    if (Math.abs(d0) < 1e-12 && Math.abs(d1) < 1e-12) {
      // covariance at the final estimate
      let k00 = 0; let k01 = 0; let k11 = 0;
      for (let i = 0; i < n; i++) {
        const p = sigmoid(b0 + b1 * z[i]);
        const w = p * (1 - p);
        k00 += w; k01 += w * z[i]; k11 += w * z[i] * z[i];
      }
      const dd = k00 * k11 - k01 * k01;
      const c = { c00: k11 / dd, c01: -k01 / dd, c11: k00 / dd };
      return {
        n,
        cases,
        intercept: b0 - (b1 * mx) / sx,
        slope: b1 / sx,
        band(x0) {
          const zz = (x0 - mx) / sx;
          const eta = b0 + b1 * zz;
          const se = Math.sqrt(Math.max(0, c.c00 + 2 * zz * c.c01 + zz * zz * c.c11));
          return { fit: sigmoid(eta), lo: sigmoid(eta - Z975 * se), hi: sigmoid(eta + Z975 * se) };
        },
      };
    }
  }
  return null;
}

/**
 * @param {object[]} workdays
 * @param {{ dose: string, outcome: string, threshold: number, bands?: number }} options
 * @returns {{ fit: object | null, bins: { lo, hi, xMid, n, cases, pct, ci }[] }} bins of equal
 *   workdays by dose, low to high (none with fewer than two workdays per band)
 */
export function caseCurve(workdays, { dose, outcome, threshold, bands = 10, value = (w) => w.doses?.[dose] }) {
  const items = workdays
    .map((w) => ({ id: String(w.id), x: value(w), y: outcomeCase(w, outcome, threshold) }))
    .filter((r) => Number.isFinite(r.x) && (r.y === 0 || r.y === 1))
    .sort((a, b) => a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const fit = logisticRegression(items.map((r) => r.x), items.map((r) => r.y));
  if (items.length < 2 * bands) return { fit, bins: [] };
  const bins = Array.from({ length: bands }, (_, i) => {
    const band = items.slice(Math.floor((i * items.length) / bands), Math.floor(((i + 1) * items.length) / bands));
    const cases = band.filter((r) => r.y === 1).length;
    return {
      lo: band[0].x,
      hi: band.at(-1).x,
      xMid: quantile(band.map((r) => r.x), 0.5, { sorted: true }),
      n: band.length,
      cases,
      pct: cases / band.length,
      ci: wilsonInterval(cases, band.length),
    };
  });
  return { fit, bins };
}
