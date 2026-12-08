// Automatic model and cut search (odd/tasks/busqueda-modelo.md, S2-S4). From the workdays with a
// per-second series and a known functional case, it tries a grid of the general nested model
// (src/math/general-model.js) and D0, scores each one by how well its dose predicts the case on
// persons left out, keeps the simplest one that is not clearly worse than the best, checks its
// gain over D0 and its stability by resampling persons, and proposes its cut. It proposes; it
// never changes the model in use (MODEL_DK_v1.0) nor the stored doses.
import { anchoredStrength, generalDose, makeGeneralF } from '../math/general-model.js';
import { actionLevels } from '../ui/boards/aggregate.js';
import { logisticRegression } from './case-curve.js';
import { quantile } from './descriptive.js';
import { rocCurve, youden } from './inference.js';
import { CASE_FUNC, outcomeCase } from './outcomes.js';

/** Grid of the first stage: p = 1, K = ∞, w = 1 (one memory state). */
export const SEARCH_GRID = Object.freeze({
  betas: Object.freeze([1 / 30, 1 / 60, 1 / 120, 1 / 300, 1 / 600, 1 / 1200, 1 / 1800, 1 / 3600]),
  lambdas: Object.freeze([1, 0.5, 0]),
  fStars: Object.freeze([1.25, 1.5, 2, 3, 5]),
});

/** Minimum data, and the cases needed before a curved (λ ≠ 1) model is allowed (10 per parameter). */
export const SEARCH_RULES = Object.freeze({ minPersons: 10, minCases: 20, minControls: 20, curvedMinCases: 30, folds: 5, bootstrap: 200, stableShare: 0.7 });

const LAMBDA_NAMES = Object.freeze({ 1: 'recta (como D_L)', 0.5: 'intermedia', 0: 'exponencial (como D_E)' });
const EPS = 1e-6;

/** Candidates of the grid, D0 first; complexity 0 (D0), 2 (β and strength) or 3 (plus λ). */
export function searchCandidates(grid = SEARCH_GRID) {
  const out = [{ id: 'none', label: 'D0 · sin memoria', complexity: 0, params: null }];
  for (const lambda of grid.lambdas) {
    for (const beta of grid.betas) {
      for (const fStar of grid.fStars) {
        const c = anchoredStrength({ beta, lambda, fStar });
        out.push({
          id: `b${Math.round(1 / beta)}-l${lambda}-f${fStar}`,
          label: `β = 1/${Math.round(1 / beta)} s⁻¹ · ${LAMBDA_NAMES[lambda] ?? `λ = ${lambda}`} · f(1/β) = ${String(fStar).replace('.', ',')}`,
          complexity: lambda === 1 ? 2 : 3,
          params: { beta1: beta, w: 1, c, p: 1, K: Infinity, lambda, fStar },
        });
      }
    }
  }
  return out;
}

/** FNV-1a, 32 bit: a fixed fold for each person, whatever the order of the workdays. */
export function hash(text) {
  let h = 0x811c9dc5;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
  return h;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sigmoid = (v) => 1 / (1 + Math.exp(-v));

/** The workdays the search can use: a per-second series and a known functional case. */
export function searchEntries(workdays, threshold) {
  return workdays
    .filter((w) => w.perSecond?.phonation?.length)
    .map((w) => ({ id: String(w.id), person: String(w.participantId), series: w.perSecond, storedD0: w.doses?.none, y: outcomeCase(w, 'caseFunc', threshold) }))
    .filter((e) => e.y === 0 || e.y === 1)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Dose of a candidate for every entry (generalDose, src/math/general-model.js). */
export function candidateDoses(entries, candidate) {
  const params = candidate.params ?? { beta1: 0, w: 1, c: 0, p: 1, K: Infinity, lambda: 1 };
  return entries.map((e) => generalDose(e.series, params));
}

/**
 * The voiced seconds of each entry with their weight (phonation · F0·I) and their H for one β:
 * the memory depends on β only, so the candidates that share it reuse it.
 */
function voicedStates(entries, beta) {
  const decay = Math.exp(-beta);
  return entries.map(({ series: { phonation, f0I } }) => {
    const base = [];
    const hs = [];
    let h = 0;
    for (let k = 0; k < phonation.length; k++) {
      h = h * decay + phonation[k];
      const b = phonation[k] * f0I[k];
      if (b === 0) continue;
      base.push(b);
      hs.push(h);
    }
    return { base: Float64Array.from(base), h: Float64Array.from(hs) };
  });
}

/** Same doses as candidateDoses (one memory state), from the shared voiced states. */
function dosesFromStates(states, candidate) {
  const f = makeGeneralF(candidate.params ?? { c: 0, p: 1, K: Infinity, lambda: 1 });
  return states.map(({ base, h }) => {
    let d = 0;
    for (let k = 0; k < base.length; k++) d += base[k] * f(h[k]);
    return d;
  });
}

/** The doses the search uses for a candidate: from the voiced states of its β. */
export function sharedDoses(entries, candidate) {
  return dosesFromStates(voicedStates(entries, candidate.params?.beta1 ?? 0), candidate);
}

/** Log-loss of each entry, predicted by a logistic fit on the other folds (persons left out). */
function outOfFold(xs, ys, folds) {
  const k = Math.max(...folds) + 1;
  const loss = new Array(xs.length);
  for (let f = 0; f < k; f++) {
    const train = xs.map((_, i) => i).filter((i) => folds[i] !== f);
    const test = xs.map((_, i) => i).filter((i) => folds[i] === f);
    if (!test.length) continue;
    const fit = logisticRegression(train.map((i) => xs[i]), train.map((i) => ys[i]));
    const rate = train.reduce((s, i) => s + ys[i], 0) / train.length;
    for (const i of test) {
      const p = Math.min(1 - EPS, Math.max(EPS, fit ? sigmoid(fit.intercept + fit.slope * xs[i]) : rate));
      loss[i] = -(ys[i] * Math.log(p) + (1 - ys[i]) * Math.log(1 - p));
    }
  }
  return loss;
}

/**
 * Mean of d over a sample and its standard error clustered by person. A sample is a list of
 * { i, cluster }: the entry and its person (a person drawn twice by the bootstrap is two clusters).
 */
function clusteredMean(d, sample) {
  const n = sample.length;
  const m = sample.reduce((s, { i }) => s + d[i], 0) / n;
  const byPerson = new Map();
  for (const { i, cluster } of sample) byPerson.set(cluster, (byPerson.get(cluster) ?? 0) + d[i] - m);
  const g = byPerson.size;
  const ss = [...byPerson.values()].reduce((s, v) => s + v * v, 0);
  return { mean: m, se: g > 1 ? Math.sqrt((g / (g - 1)) * ss) / n : Infinity };
}

/**
 * The simplest candidate not clearly worse than the best (one standard error of the paired
 * loss difference, clustered by person); ties by the lower loss.
 */
export function choose(losses, candidates, sample) {
  const scores = losses.map((l) => sample.reduce((s, { i }) => s + l[i], 0) / sample.length);
  let best = 0;
  for (let j = 1; j < scores.length; j++) if (scores[j] < scores[best]) best = j;
  let chosen = null;
  for (let j = 0; j < candidates.length; j++) {
    const diff = losses[j].map((v, i) => v - losses[best][i]);
    const { mean: m, se } = clusteredMean(diff, sample);
    if (m > se) continue;
    if (chosen === null || candidates[j].complexity < candidates[chosen].complexity
      || (candidates[j].complexity === candidates[chosen].complexity && scores[j] < scores[chosen])) chosen = j;
  }
  return { chosen, best, scores };
}

export const percentile = (values, q) => {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  return v.length ? quantile(v, q, { sorted: true }) : null;
};

/**
 * Runs the search. `pause` is awaited between candidates so a page can stay responsive and
 * show the progress; the result does not depend on it.
 * @param {object[]} workdays
 * @param {{ threshold?: number, seed?: number, grid?: object, rules?: object, pause?: () => Promise<void>, onProgress?: (done: number, total: number) => void }} [options]
 */
export async function modelSearch(workdays, { threshold = 20, seed = 2026, grid = SEARCH_GRID, rules = SEARCH_RULES, pause = async () => {}, onProgress = () => {} } = {}) {
  const entries = searchEntries(workdays, threshold);
  const ys = entries.map((e) => e.y);
  const persons = entries.map((e) => e.person);
  const people = [...new Set(persons)].sort((a, b) => hash(a) - hash(b) || (a < b ? -1 : 1));
  const cases = ys.filter((y) => y === 1).length;
  const controls = ys.length - cases;
  const settings = { caseRule: CASE_FUNC.id, threshold, grid, folds: rules.folds, bootstrap: rules.bootstrap, seed, stage: 'p = 1, K = ∞, w = 1' };
  const base = { n: entries.length, persons: people.length, cases, controls, settings };
  const missing = {
    persons: Math.max(0, rules.minPersons - people.length),
    cases: Math.max(0, rules.minCases - cases),
    controls: Math.max(0, rules.minControls - controls),
  };
  if (missing.persons || missing.cases || missing.controls) return { status: 'insufficient', missing, ...base };

  const curvedAllowed = cases >= rules.curvedMinCases;
  const candidates = searchCandidates(grid).filter((c) => curvedAllowed || c.complexity < 3);
  const foldOf = new Map(people.map((p, i) => [p, i % rules.folds]));
  const folds = persons.map((p) => foldOf.get(p));
  const losses = [];
  const doses = [];
  const statesByBeta = new Map();
  for (let j = 0; j < candidates.length; j++) {
    const beta = candidates[j].params?.beta1 ?? 0;
    if (!statesByBeta.has(beta)) statesByBeta.set(beta, voicedStates(entries, beta));
    const d = dosesFromStates(statesByBeta.get(beta), candidates[j]);
    const scale = quantile([...d].sort((a, b) => a - b), 0.5, { sorted: true }) || 1;
    doses.push(d);
    losses.push(outOfFold(d.map((v) => Math.log1p(v / scale)), ys, folds));
    onProgress(j + 1, candidates.length);
    await pause();
  }

  const { chosen, scores } = choose(losses, candidates, entries.map((_, i) => ({ i, cluster: persons[i] })));
  const d0 = candidates.findIndex((c) => c.id === 'none');
  const auc = (j) => rocCurve(doses[j], ys);
  const summary = (j) => {
    const roc = auc(j);
    return { id: candidates[j].id, label: candidates[j].label, complexity: candidates[j].complexity, params: candidates[j].params, cvLoss: scores[j], auc: roc.auc, aucCi: roc.ci };
  };

  // Person bootstrap: the gain over D0, the stability of the choice and the CI of the cuts.
  const rand = mulberry32(seed);
  const byPerson = new Map();
  persons.forEach((p, i) => byPerson.set(p, [...(byPerson.get(p) ?? []), i]));
  // The cuts of D0 use the dose stored with each workday when every one has it, the same values
  // Niveles de acción uses; the memory doses come from the per-second series.
  const d0Doses = entries.every((e) => Number.isFinite(e.storedD0)) ? entries.map((e) => e.storedD0) : doses[d0];
  const cutDoses = { chosen: doses[chosen], d0: d0Doses };
  const gains = [];
  let same = 0;
  const cuts = { chosen: { c1: [], c2: [] }, d0: { c1: [], c2: [] } };
  for (let b = 0; b < rules.bootstrap; b++) {
    const sample = [];
    for (let k = 0; k < people.length; k++) {
      for (const i of byPerson.get(people[Math.floor(rand() * people.length)])) sample.push({ i, cluster: k });
    }
    const idx = sample.map(({ i }) => i);
    gains.push(idx.reduce((s, i) => s + losses[d0][i] - losses[chosen][i], 0) / idx.length);
    const pick = choose(losses, candidates, sample).chosen;
    const a = candidates[pick].params;
    const c = candidates[chosen].params;
    if ((a === null && c === null) || (a && c && a.lambda === c.lambda && a.beta1 === c.beta1)) same += 1;
    for (const which of ['chosen', 'd0']) {
      const levels = actionLevels(idx.map((i) => cutDoses[which][i]), idx.map((i) => ys[i]));
      cuts[which].c1.push(levels.c1);
      cuts[which].c2.push(levels.c2);
    }
  }
  const gain = { delta: scores[d0] - scores[chosen], ci: [percentile(gains, 0.025), percentile(gains, 0.975)] };
  const stability = { share: same / rules.bootstrap, bootstrap: rules.bootstrap };
  const noGain = chosen === d0 || !(gain.ci[0] > 0);
  // Without a gain over D0 the search keeps D0, so the cuts are those of D0.
  const which = noGain ? 'd0' : 'chosen';
  const levels = actionLevels(cutDoses[which], ys);
  const best = youden(rocCurve(cutDoses[which], ys));
  const cut = {
    model: noGain ? 'none' : candidates[chosen].id,
    c1: levels.c1, c1Ci: [percentile(cuts[which].c1, 0.025), percentile(cuts[which].c1, 0.975)],
    c2: levels.c2, c2Ci: [percentile(cuts[which].c2, 0.025), percentile(cuts[which].c2, 0.975)],
    sensitivity: best?.sensitivity ?? null, specificity: best?.specificity ?? null,
  };
  const status = noGain ? 'no-gain' : stability.share >= rules.stableShare ? 'stable' : 'candidate';
  const ranking = scores.map((s, j) => [s, j]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 5).map(([, j]) => summary(j));
  return { status, ...base, curvedAllowed, chosen: summary(chosen), d0: summary(d0), gain, stability, cut, ranking };
}
