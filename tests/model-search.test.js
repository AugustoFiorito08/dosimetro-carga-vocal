// Automatic model and cut search (odd/tasks/busqueda-modelo.md, S2-S4), on simulated workdays
// whose functional case is driven by a known dose: the search has to find it, or say that there
// is no gain over D0, or that the data are not enough.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { generalDose } from '../src/math/general-model.js';
import { SEARCH_RULES, modelSearch, searchCandidates } from '../src/stats/model-search.js';
import { actionLevels } from '../src/ui/boards/aggregate.js';
import { outcomeCase } from '../src/stats/outcomes.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TRUE_MEMORY = { beta1: 1 / 120, w: 1, c: (5 - 1) / 120, p: 1, K: Infinity, lambda: 1 };

/** One hour of talk in blocks of a given length, with pauses so that about `share` is voiced. */
function series(rand, blockS, share) {
  const phonation = [];
  while (phonation.length < 3600) {
    for (let k = 0; k < blockS; k++) phonation.push(1);
    const pause = Math.max(1, Math.round((blockS * (1 - share)) / share * (0.6 + 0.8 * rand())));
    for (let k = 0; k < pause; k++) phonation.push(0);
  }
  phonation.length = 3600;
  return { phonation, f0I: phonation.map((v) => v) };
}

/** Workdays of `persons` × `days`; the case follows `driver` ('memory' or 'none'). */
function study({ persons = 30, days = 6, driver = 'memory', seed = 7, strength = 4 } = {}) {
  const rand = rng(seed);
  const raw = [];
  for (let p = 0; p < persons; p++) {
    for (let d = 0; d < days; d++) {
      const blockS = [5, 15, 40, 120, 400][Math.floor(rand() * 5)];
      const share = 0.25 + 0.3 * rand();
      const s = series(rand, blockS, share);
      const d0 = s.phonation.reduce((a, v) => a + v, 0);
      raw.push({ p, d, s, d0, mem: generalDose(s, TRUE_MEMORY) });
    }
  }
  const z = (xs) => { const m = xs.reduce((a, v) => a + v, 0) / xs.length; const sd = Math.sqrt(xs.reduce((a, v) => a + (v - m) ** 2, 0) / xs.length); return xs.map((v) => (v - m) / sd); };
  const signal = driver === 'memory' ? z(raw.map((r) => Math.log(r.mem / r.d0))) : z(raw.map((r) => Math.log(r.d0)));
  return raw.map((r, i) => {
    const y = rand() < 1 / (1 + Math.exp(-(-0.6 + strength * signal[i]))) ? 1 : 0;
    return {
      id: `S-${String(r.p).padStart(3, '0')}-${r.d}`, participantId: `P-${String(r.p).padStart(3, '0')}`,
      perSecond: r.s,
      doses: { none: r.d0 }, // the engine dose D0 stored with the workday
      fatigue: y ? { pre: 10, post: 40, recovery: [{ slot: 'NEXT', at: '2026-12-08T07:00:00.000Z', minutes: 900, value: 30 }] } : { pre: 10, post: 15 },
    };
  });
}

const fast = { ...SEARCH_RULES, bootstrap: 60 };

describe('candidates', () => {
  it('D0 first, then β × λ × f*; curved models count one parameter more', () => {
    const c = searchCandidates();
    assert.equal(c[0].id, 'none');
    assert.equal(c.length, 1 + 8 * 3 * 5);
    assert.ok(c.filter((x) => x.params?.lambda === 1).every((x) => x.complexity === 2));
    assert.ok(c.filter((x) => x.params && x.params.lambda !== 1).every((x) => x.complexity === 3));
  });
});

describe('model search', () => {
  it('finds the memory that drives the case, with a gain over D0 and its cut', async () => {
    const r = await modelSearch(study(), { rules: fast });
    assert.ok(['candidate', 'stable'].includes(r.status), r.status);
    assert.ok(r.chosen.params, 'a model with memory');
    assert.ok(r.gain.delta > 0 && r.gain.ci[0] > 0, 'better than D0 on persons left out');
    assert.ok(r.chosen.auc > r.d0.auc);
    assert.ok(Number.isFinite(r.cut.c1) && r.cut.c1Ci[0] <= r.cut.c1Ci[1]);
    assert.equal(r.cut.model, r.chosen.id, 'a candidate gives the cuts of its own dose');
    assert.ok(r.stability.share >= 0 && r.stability.share <= 1);
    assert.equal(r.settings.caseRule, 'CASE_FUNC_v0.1');
    assert.equal(r.ranking.length, 5);
  });

  it('when D0 drives the case, there is no gain from memory, and the cuts are those of D0', async () => {
    const days = study({ driver: 'none', seed: 11 });
    const r = await modelSearch(days, { rules: fast });
    assert.equal(r.status, 'no-gain');
    assert.equal(r.cut.model, 'none');
    // The same cuts as Niveles de acción with the stored D0 and the functional case.
    const levels = actionLevels(days.map((w) => w.doses.none), days.map((w) => outcomeCase(w, 'caseFunc', 20)));
    assert.equal(r.cut.c1, levels.c1);
    assert.equal(r.cut.c2, levels.c2);
  });

  it('says how much is missing when the data are not enough', async () => {
    const r = await modelSearch(study({ persons: 6, days: 3 }), { rules: fast });
    assert.equal(r.status, 'insufficient');
    assert.equal(r.missing.persons, 4);
    assert.ok(r.missing.cases > 0 || r.missing.controls > 0);
  });

  it('curved models only from 30 cases (10 per parameter)', async () => {
    const days = study({ persons: 30, days: 6 });
    const cases = days.filter((w) => w.fatigue.post === 40).length;
    assert.ok(cases >= 30, `${cases} cases in the simulation`);
    const few = await modelSearch(days, { rules: { ...fast, curvedMinCases: cases + 1 } });
    assert.equal(few.curvedAllowed, false);
    assert.ok(few.chosen.complexity <= 2);
  });

  it('ignores workdays without a series or a case, and does not depend on their order', async () => {
    const days = study({ persons: 12, days: 5, seed: 3 });
    const extra = [{ id: 'X-1', participantId: 'P-999', fatigue: { pre: 10, post: 40 } }, { ...days[0], id: 'X-2', fatigue: { pre: 10, post: 40 } }];
    const a = await modelSearch([...days, ...extra], { rules: { ...fast, bootstrap: 20 } });
    const b = await modelSearch([...days].reverse(), { rules: { ...fast, bootstrap: 20 } });
    assert.deepEqual(a, b);
  });

  it('reports progress and waits on the pause between candidates', async () => {
    let pauses = 0;
    const seen = [];
    await modelSearch(study({ persons: 12, days: 5, seed: 3 }), { rules: { ...fast, bootstrap: 10 }, pause: async () => { pauses++; }, onProgress: (done, total) => seen.push([done, total]) });
    assert.ok(pauses > 0 && pauses === seen.length);
    assert.deepEqual(seen.at(-1), [seen.at(-1)[1], seen.at(-1)[1]]);
  });
});

describe('the shared memory states give the same doses as the general model', () => {
  it('for every candidate', async () => {
    const { candidateDoses, sharedDoses } = await import('../src/stats/model-search.js');
    const entries = study({ persons: 2, days: 2, seed: 5 }).map((w) => ({ id: w.id, person: w.participantId, series: w.perSecond, y: 0 }));
    for (const c of searchCandidates()) {
      const direct = candidateDoses(entries, c);
      sharedDoses(entries, c).forEach((d, i) => assert.ok(Math.abs(d - direct[i]) <= 1e-9 * Math.max(1, direct[i]), c.id));
    }
  });
});
