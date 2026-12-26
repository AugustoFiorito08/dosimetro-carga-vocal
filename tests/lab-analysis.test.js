// Analysis of the laboratory reading study (odd/tasks/modo-laboratorio.md, S4): within each person,
// conditions with the same reading time differ only in their pauses, so D0 cannot explain why the
// fatigue differs and a dose with the right memory can.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { generalDose } from '../src/math/general-model.js';
import { labSchedule } from '../src/lab/lab-protocol.js';
import { LAB_RULES, conditionComparison, labModelSearch, labSessions, recoveryBeta } from '../src/stats/lab-analysis.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TRUTH = { beta1: 1 / 120, w: 1, c: 4 / 120, p: 1, K: Infinity, lambda: 1 };

/** Persons reading under A-D; the fatigue rise follows the memory dose (or D0) plus her own level. */
function study({ persons = 12, driver = 'memory', seed = 3, tauMin = 12 } = {}) {
  const rand = rng(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const out = [];
  for (let p = 0; p < persons; p++) {
    const own = 8 + 6 * normal(); // her own level of fatigue rise
    const voice = 0.7 + 0.6 * rand(); // her F0·I scale
    for (const condition of ['A', 'B', 'C', 'D']) {
      const phonation = new Array(3600).fill(0);
      for (const s of labSchedule(condition)) if (s.phase === 'read') for (let k = s.fromS; k < s.toS; k++) phonation[k] = rand() < 0.85 ? 1 : 0;
      const perSecond = { phonation, f0I: phonation.map((v) => v * voice) };
      const d0 = generalDose(perSecond, { beta1: 0, w: 1, c: 0, p: 1, K: Infinity, lambda: 1 });
      const drive = driver === 'memory' ? Math.log(generalDose(perSecond, TRUTH) / d0) : 0;
      const rise = own + 25 * drive + 1.5 * normal();
      const pre = 10;
      const post = Math.round(pre + Math.max(0, rise));
      const recovery = [['L5', 5], ['L15', 15], ['R30', 30]].map(([slot, minutes]) => ({ slot, at: '2026-12-08T10:00:00.000Z', minutes, value: Math.round(pre + (post - pre) * Math.exp(-minutes / tauMin)) }));
      out.push({
        id: `L-${p}-${condition}`, participantId: `P-${p}`, protocol: { mode: 'lab', condition }, perSecond,
        doses: { none: d0 }, fatigue: { pre, post, recovery }, assessment: null,
      });
    }
  }
  return out;
}

const fast = { ...LAB_RULES, bootstrap: 60 };

describe('laboratory sessions', () => {
  it('only the workdays marked as laboratory, with a known condition', () => {
    const days = [...study({ persons: 1 }), { id: 'F-1', participantId: 'P-9', protocol: undefined }, { id: 'F-2', participantId: 'P-9', protocol: { mode: 'lab', condition: 'Z' } }];
    assert.deepEqual(labSessions(days).map((w) => w.protocol.condition).sort(), ['A', 'B', 'C', 'D']);
  });

  it('compares each condition with A within each person; D0 is about the same in all of them', () => {
    const days = study();
    const dose = conditionComparison(days, 'dose');
    for (const row of dose.filter((r) => r.condition !== 'A')) assert.ok(Math.abs(row.vsA.mean) < 0.02 * dose[0].mean, `D0 ${row.condition}`);
    const fatigue = conditionComparison(days, 'deltaF');
    assert.equal(fatigue[0].vsA, null);
    assert.ok(fatigue.find((r) => r.condition === 'D').vsA.mean < -3, 'short blocks tire less than one long block');
    assert.ok(fatigue.find((r) => r.condition === 'D').vsA.ci[1] < 0, 'and the CI says so');
  });
});

describe('within-person model search', () => {
  it('finds the memory that drives the fatigue, with its β and a gain over D0', async () => {
    const r = await labModelSearch(study(), { rules: fast });
    assert.ok(['candidate', 'stable'].includes(r.status), r.status);
    assert.ok(r.chosen.params, 'a memory model');
    assert.ok(r.gain.ci[0] > 0);
    assert.ok(r.beta.value >= 1 / 600 && r.beta.value <= 1 / 30, `β = 1/${Math.round(1 / r.beta.value)}`);
    assert.ok(r.beta.ci[0] <= r.beta.value && r.beta.value <= r.beta.ci[1]);
    assert.equal(r.persons, 12);
    assert.equal(r.sessions, 48);
  });

  it('without a memory effect there is no gain over D0', async () => {
    const r = await labModelSearch(study({ driver: 'none', seed: 5 }), { rules: fast });
    assert.equal(r.status, 'no-gain');
  });

  it('needs several persons with at least two sessions', async () => {
    const r = await labModelSearch(study({ persons: 3 }), { rules: fast });
    assert.equal(r.status, 'insufficient');
    assert.equal(r.missing.persons, 3);
  });
});

describe('β from the short recovery', () => {
  it('recovers the time constant of the simulated recovery', () => {
    const r = recoveryBeta(study({ tauMin: 12 }), { bootstrap: 50 });
    assert.ok(Math.abs(r.tauMin - 12) < 2.5, `τ = ${r.tauMin} min`);
    assert.ok(Math.abs(r.beta - 1 / 720) < 0.0004);
    assert.ok(r.ci[0] <= r.beta && r.beta <= r.ci[1]);
  });

  it('says nothing without enough points', () => {
    assert.equal(recoveryBeta(study({ persons: 1 })).beta, null);
  });
});

describe('condition E (test) stays out of the analysis', () => {
  it('neither the sessions, the comparison nor β count it', () => {
    const days = study({ persons: 1 });
    const test = { ...days[0], id: 'L-T-E', protocol: { mode: 'lab', condition: 'E' } };
    assert.ok(!labSessions([...days, test]).some((w) => w.protocol.condition === 'E'));
    assert.deepEqual(conditionComparison([...days, test], 'dose').map((r) => r.condition), ['A', 'B', 'C', 'D']);
    assert.deepEqual(recoveryBeta([...days, test], { bootstrap: 20 }), recoveryBeta(days, { bootstrap: 20 }));
  });
});
