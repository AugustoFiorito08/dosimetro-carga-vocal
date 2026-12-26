// Analysis of the laboratory reading study (odd/tasks/modo-laboratorio.md, S4-S5). Every person reads
// under conditions A-D with the same reading time, so D0 is about the same in all her sessions and
// cannot explain why her fatigue differs between them; a dose with the right memory can. Everything
// here compares a person with herself: values are centred on each person's own mean. Exploratory:
// the confirmatory mixed model is done in R with the exported data.
import { LAB_CONDITIONS, STUDY_CONDITION_IDS, isTestCondition } from '../lab/lab-protocol.js';
import { tQuantile975 } from './inference.js';
import { choose, mulberry32, percentile, searchCandidates, sharedDoses } from './model-search.js';
import { outcomeValue } from './outcomes.js';

/** Rules of the laboratory analysis. */
export const LAB_RULES = Object.freeze({ minPersons: 6, bootstrap: 200, stableShare: 0.7 });

/** Continuous outcomes compared between conditions (the functional case is for the field study). */
export const LAB_OUTCOMES = Object.freeze(['deltaF', 'deltaE', 'deltaCpps']);

export const isLabSession = (w) => w.protocol?.mode === 'lab' && Boolean(LAB_CONDITIONS[w.protocol?.condition]);

/** The laboratory sessions of the study among the workdays, in a fixed order: the test condition E is left out. */
export function labSessions(workdays) {
  return workdays.filter((w) => isLabSession(w) && !isTestCondition(w.protocol.condition)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const mean = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;

/** Mean and t 95 % interval of a list (null with fewer than two values). */
function meanCi(xs) {
  if (xs.length < 2) return { n: xs.length, mean: xs.length ? xs[0] : NaN, ci: [NaN, NaN] };
  const m = mean(xs);
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / (xs.length - 1));
  const h = tQuantile975(xs.length - 1) * (sd / Math.sqrt(xs.length));
  return { n: xs.length, mean: m, ci: [m - h, m + h] };
}

/**
 * Each condition against A within each person: for an outcome (or 'dose' for D0), the mean per
 * condition and the mean of the person's difference with her own session A, with its 95 % CI.
 */
export function conditionComparison(sessions, outcome) {
  const value = outcome === 'dose' ? (w) => w.doses?.none : (w) => outcomeValue(w, outcome);
  const byPerson = new Map();
  for (const w of sessions) {
    const v = value(w);
    if (!Number.isFinite(v)) continue;
    if (!byPerson.has(w.participantId)) byPerson.set(w.participantId, {});
    byPerson.get(w.participantId)[w.protocol.condition] = v; // one session per condition: the last one by id
  }
  return STUDY_CONDITION_IDS.map((c) => {
    const values = [...byPerson.values()].map((p) => p[c]).filter(Number.isFinite);
    const diffs = [...byPerson.values()].filter((p) => Number.isFinite(p[c]) && Number.isFinite(p.A)).map((p) => p[c] - p.A);
    return { condition: c, ...meanCi(values), vsA: c === 'A' ? null : meanCi(diffs) };
  });
}

/**
 * Within-person model search: for each candidate dose, the outcome centred on each person's mean is
 * regressed through the origin on the log dose centred the same way; its error is measured on each
 * person left out. The simplest candidate within one standard error of the best is kept; its gain
 * over D0, its stability and the CI of its β come from resampling persons.
 */
export async function labModelSearch(workdays, { outcome = 'deltaF', seed = 2026, rules = LAB_RULES, pause = async () => {}, onProgress = () => {} } = {}) {
  const usable = labSessions(workdays).filter((w) => w.perSecond?.phonation?.length && Number.isFinite(outcomeValue(w, outcome)));
  const count = new Map();
  for (const w of usable) count.set(w.participantId, (count.get(w.participantId) ?? 0) + 1);
  const entries = usable.filter((w) => count.get(w.participantId) >= 2).map((w) => ({ id: String(w.id), person: String(w.participantId), series: w.perSecond, y: outcomeValue(w, outcome) }));
  const people = [...new Set(entries.map((e) => e.person))].sort();
  const base = { outcome, sessions: entries.length, persons: people.length, settings: { outcome, bootstrap: rules.bootstrap, seed, stage: 'p = 1, K = ∞, w = 1' } };
  if (people.length < rules.minPersons) return { status: 'insufficient', missing: { persons: rules.minPersons - people.length }, ...base };

  const idxOf = new Map(people.map((p) => [p, entries.map((e, i) => (e.person === p ? i : -1)).filter((i) => i >= 0)]));
  const centre = (xs) => {
    const out = new Array(xs.length);
    for (const idx of idxOf.values()) {
      const m = mean(idx.map((i) => xs[i]));
      for (const i of idx) out[i] = xs[i] - m;
    }
    return out;
  };
  const yc = centre(entries.map((e) => e.y));
  const candidates = searchCandidates();
  const losses = [];
  const slopes = [];
  for (let j = 0; j < candidates.length; j++) {
    const xc = centre(sharedDoses(entries, candidates[j]).map((d) => Math.log(Math.max(d, 1e-9))));
    const sxy = xc.reduce((s, x, i) => s + x * yc[i], 0);
    const sxx = xc.reduce((s, x) => s + x * x, 0);
    const loss = new Array(entries.length);
    for (const idx of idxOf.values()) {
      let a = sxy;
      let b = sxx;
      for (const i of idx) { a -= xc[i] * yc[i]; b -= xc[i] * xc[i]; }
      const slope = b > 1e-12 ? a / b : 0;
      for (const i of idx) loss[i] = (yc[i] - slope * xc[i]) ** 2;
    }
    losses.push(loss);
    slopes.push(sxx > 1e-12 ? sxy / sxx : 0);
    onProgress(j + 1, candidates.length);
    await pause();
  }

  const sampleAll = entries.map((e, i) => ({ i, cluster: e.person }));
  const { chosen, scores } = choose(losses, candidates, sampleAll);
  const d0 = candidates.findIndex((c) => c.id === 'none');
  const rand = mulberry32(seed);
  const gains = [];
  const betas = [];
  let same = 0;
  for (let b = 0; b < rules.bootstrap; b++) {
    const sample = [];
    for (let k = 0; k < people.length; k++) for (const i of idxOf.get(people[Math.floor(rand() * people.length)])) sample.push({ i, cluster: k });
    gains.push(sample.reduce((s, { i }) => s + losses[d0][i] - losses[chosen][i], 0) / sample.length);
    const pick = choose(losses, candidates, sample).chosen;
    const a = candidates[pick].params;
    const c = candidates[chosen].params;
    if ((a === null && c === null) || (a && c && a.lambda === c.lambda && a.beta1 === c.beta1)) same += 1;
    if (a) betas.push(a.beta1);
  }
  const gain = { delta: scores[d0] - scores[chosen], ci: [percentile(gains, 0.025), percentile(gains, 0.975)] };
  const stability = { share: same / rules.bootstrap, bootstrap: rules.bootstrap };
  const noGain = chosen === d0 || !(gain.ci[0] > 0);
  const status = noGain ? 'no-gain' : stability.share >= rules.stableShare ? 'stable' : 'candidate';
  const summary = (j) => ({ id: candidates[j].id, label: candidates[j].label, complexity: candidates[j].complexity, params: candidates[j].params, mse: scores[j], slope: slopes[j] });
  const ranking = scores.map((s, j) => [s, j]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, 5).map(([, j]) => summary(j));
  return {
    status, ...base, chosen: summary(chosen), d0: summary(d0), gain, stability,
    beta: candidates[chosen].params ? { value: candidates[chosen].params.beta1, ci: [percentile(betas, 0.025), percentile(betas, 0.975)], resamplesWithMemory: betas.length } : null,
    ranking,
  };
}

/**
 * β from the short recovery: after each laboratory session with a fatigue rise, the share of the
 * rise still felt at +5, +15 and +30 min, r(t) = (F(t) − F_pre)/ΔF, follows e^(−t/τ); the slope of
 * ln r on t through the origin gives 1/τ, and β = 1/τ in s⁻¹. CI by resampling persons.
 */
export function recoveryBeta(workdays, { seed = 2026, bootstrap = LAB_RULES.bootstrap } = {}) {
  const points = [];
  for (const w of labSessions(workdays)) {
    const { pre, post, recovery = [] } = w.fatigue ?? {};
    if (!Number.isFinite(pre) || !Number.isFinite(post) || post - pre <= 0) continue;
    for (const p of recovery) {
      if (!['L5', 'L15', 'R30'].includes(p.slot) || !(p.minutes > 0)) continue;
      const r = Math.min(1, Math.max(0.02, (p.value - pre) / (post - pre)));
      points.push({ person: w.participantId, t: p.minutes * 60, lr: Math.log(r) });
    }
  }
  const people = [...new Set(points.map((p) => p.person))].sort();
  const fit = (pts) => {
    const stt = pts.reduce((s, p) => s + p.t * p.t, 0);
    return stt > 0 ? Math.max(0, -pts.reduce((s, p) => s + p.t * p.lr, 0) / stt) : NaN;
  };
  if (points.length < 6 || people.length < 3) return { points: points.length, persons: people.length, beta: null };
  const byPerson = new Map(people.map((p) => [p, points.filter((x) => x.person === p)]));
  const rand = mulberry32(seed ^ 0x5eed);
  const draws = [];
  for (let b = 0; b < bootstrap; b++) {
    const pts = [];
    for (let k = 0; k < people.length; k++) pts.push(...byPerson.get(people[Math.floor(rand() * people.length)]));
    draws.push(fit(pts));
  }
  const beta = fit(points);
  return { points: points.length, persons: people.length, beta, ci: [percentile(draws, 0.025), percentile(draws, 0.975)], tauMin: beta > 0 ? 1 / beta / 60 : Infinity };
}
