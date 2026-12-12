// Vocal velocity V_v = D / T_j (spec §12.3 and §12.5): the mean speed at which the dose builds up
// over the workday, like an equivalent level over the working time. T_j is the declared work time
// of that day, from start to end of the schedule with its pauses included. The dose only counts
// the measured time, so V_v needs the measurement to cover most of the workday.
// velocityComparison asks whether the cases follow the total dose D or its velocity V_v: three
// logistic models (log D; log V_v; log D + log T_j) compared by their out-of-fold log-loss with
// folds by person. log V_v = log D − log T_j, so the third model contains the other two.
import { outcomeCase } from './outcomes.js';
import { scheduleFor } from '../store/schedule.js';
import { hash } from './model-search.js';

/** Provisional rules: minimum coverage of the workday, data for the comparison. */
export const VELOCITY_RULES = Object.freeze({ minCoverage: 0.8, minWorkdays: 20, minCases: 5, minControls: 5, folds: 5, ridge: 1, maxCorrelation: 0.98 });

const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Work time of a schedule day in seconds, pauses included (NaN for a day without work). */
export function workTimeOf(day) {
  return day ? (minutesOf(day.end) - minutesOf(day.start)) * 60 : NaN;
}

/**
 * Copies of the workdays with `workTimeS` (T_j) from the schedule of each person valid on the
 * workday date; a workday that already has it keeps it.
 * @param {object[]} workdays
 * @param {Record<string, object[]>} schedulesByPerson
 */
export function withWorkTime(workdays, schedulesByPerson) {
  return workdays.map((w) => {
    if (Number.isFinite(w.workTimeS)) return w;
    const tj = workTimeOf(scheduleFor(schedulesByPerson[w.participantId] ?? [], w.date));
    return Number.isFinite(tj) ? { ...w, workTimeS: tj } : w;
  });
}

/** V_v of one workday for a dose model, with T_j, the coverage and whether it can be used. */
export function vocalVelocity(w, dose) {
  const tj = Number.isFinite(w.workTimeS) && w.workTimeS > 0 ? w.workTimeS : NaN;
  if (!Number.isFinite(tj)) return { tj, coverage: NaN, vv: NaN, status: 'no-schedule' };
  const coverage = Number.isFinite(w.durationS) ? w.durationS / tj : NaN;
  const d = w.doses?.[dose];
  if (!(coverage >= VELOCITY_RULES.minCoverage)) return { tj, coverage, vv: NaN, status: 'low-coverage' };
  return { tj, coverage, vv: Number.isFinite(d) ? d / tj : NaN, status: 'ok' };
}

const sigmoid = (v) => 1 / (1 + Math.exp(-v));
const EPS = 1e-6;

/** Logistic regression with a small ridge penalty on the standardized slopes (always converges). */
function ridgeLogistic(rows, ys, ridge) {
  const p = rows[0].length;
  const mean = Array.from({ length: p }, (_, j) => rows.reduce((s, r) => s + r[j], 0) / rows.length);
  const sd = mean.map((m, j) => Math.sqrt(rows.reduce((s, r) => s + (r[j] - m) ** 2, 0) / rows.length) || 1);
  const z = rows.map((r) => [1, ...r.map((v, j) => (v - mean[j]) / sd[j])]);
  const b = new Array(p + 1).fill(0);
  for (let iter = 0; iter < 50; iter++) {
    const g = new Array(p + 1).fill(0);
    const h = Array.from({ length: p + 1 }, () => new Array(p + 1).fill(0));
    z.forEach((x, i) => {
      const q = sigmoid(x.reduce((s, v, j) => s + v * b[j], 0));
      for (let j = 0; j <= p; j++) {
        g[j] += (ys[i] - q) * x[j];
        for (let k = 0; k <= p; k++) h[j][k] += q * (1 - q) * x[j] * x[k];
      }
    });
    for (let j = 1; j <= p; j++) { g[j] -= ridge * b[j]; h[j][j] += ridge; }
    const step = solve(h, g);
    for (let j = 0; j <= p; j++) b[j] += step[j];
    if (Math.max(...step.map(Math.abs)) < 1e-9) break;
  }
  return (r) => sigmoid(b[0] + r.reduce((s, v, j) => s + b[j + 1] * ((v - mean[j]) / sd[j]), 0));
}

/** Gaussian elimination for the small Newton systems. */
function solve(a, y) {
  const n = y.length;
  const m = a.map((row, i) => [...row, y[i]]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c || !m[c][c]) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => (row[i] ? row[n] / row[i] : 0));
}

function pearson(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let sxy = 0; let sxx = 0; let syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 1;
}

const MODELS = Object.freeze([
  { id: 'dose', label: 'Dosis D', row: (e) => [e.logD] },
  { id: 'velocity', label: 'Velocidad vocal V_v = D / T_j', row: (e) => [e.logD - e.logT] },
  { id: 'both', label: 'Dosis D y tiempo de jornada T_j', row: (e) => [e.logD, e.logT] },
]);

/**
 * Do the cases follow the dose D or the vocal velocity V_v? Out-of-fold log-loss of each model
 * (folds by person), the paired difference velocity − dose with its standard error clustered by
 * person, and the correlation of log D with log V_v (near 1: they cannot be told apart).
 */
export function velocityComparison(workdays, { dose, outcome, threshold, rules = VELOCITY_RULES }) {
  const excluded = { noSchedule: 0, lowCoverage: 0 };
  const entries = [];
  for (const w of workdays) {
    const v = vocalVelocity(w, dose);
    if (v.status === 'no-schedule') { excluded.noSchedule += 1; continue; }
    if (v.status === 'low-coverage') { excluded.lowCoverage += 1; continue; }
    const y = outcomeCase(w, outcome, threshold);
    const d = w.doses?.[dose];
    if ((y !== 0 && y !== 1) || !(d > 0)) continue;
    entries.push({ id: String(w.id), person: String(w.participantId), y, logD: Math.log(d), logT: Math.log(v.tj) });
  }
  entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const n = entries.length;
  const cases = entries.filter((e) => e.y === 1).length;
  const base = { dose, n, cases, controls: n - cases, persons: new Set(entries.map((e) => e.person)).size, excluded };
  if (n < rules.minWorkdays || cases < rules.minCases || n - cases < rules.minControls) return { status: 'insufficient', ...base };

  const correlation = pearson(entries.map((e) => e.logD), entries.map((e) => e.logD - e.logT));
  const folds = entries.map((e) => hash(e.person) % rules.folds);
  const ys = entries.map((e) => e.y);
  const losses = MODELS.map((m) => {
    const loss = new Array(n);
    for (let f = 0; f < rules.folds; f++) {
      const train = entries.map((_, i) => i).filter((i) => folds[i] !== f);
      const test = entries.map((_, i) => i).filter((i) => folds[i] === f);
      if (!test.length) continue;
      const predict = ridgeLogistic(train.map((i) => m.row(entries[i])), train.map((i) => ys[i]), rules.ridge);
      for (const i of test) {
        const q = Math.min(1 - EPS, Math.max(EPS, predict(m.row(entries[i]))));
        loss[i] = -(ys[i] * Math.log(q) + (1 - ys[i]) * Math.log(1 - q));
      }
    }
    return loss;
  });
  const meanOf = (l) => l.reduce((s, v) => s + v, 0) / n;
  const models = MODELS.map((m, j) => ({ id: m.id, label: m.label, loss: meanOf(losses[j]) }));
  // velocity − dose, paired, standard error clustered by person
  const diff = losses[1].map((v, i) => v - losses[0][i]);
  const md = meanOf(diff);
  const byPerson = new Map();
  entries.forEach((e, i) => byPerson.set(e.person, (byPerson.get(e.person) ?? 0) + diff[i] - md));
  const g = byPerson.size;
  const se = g > 1 ? Math.sqrt((g / (g - 1)) * [...byPerson.values()].reduce((s, v) => s + v * v, 0)) / n : Infinity;
  const best = models.reduce((a, b) => (b.loss < a.loss ? b : a)).id;
  const status = correlation > rules.maxCorrelation ? 'indistinguishable' : 'ok';
  return { status, ...base, correlation, models, best, velocityMinusDose: { mean: md, se } };
}
