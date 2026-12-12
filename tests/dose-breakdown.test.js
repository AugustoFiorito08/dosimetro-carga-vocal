import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { BREAKDOWN_RULES, doseBreakdown, doseFactors } from '../src/stats/dose-breakdown.js';

const day = (id, startedAt, doses, extra = {}) => ({ id, participantId: 'P-1', startedAt, units: 'normalized', doses, ...extra });
// time 1000 s, mean F0 200 Hz (D_c = 200 000), mean I 1.5 (D0 = 300 000), memory ×1.2 in D_L (360 000)
const today = day('d5', '2026-11-05T08:00:00Z', { time: 1000, cycle: 200000, none: 300000, linear: 360000 });

describe('doseFactors', () => {
  it('splits the dose into time × F0 × intensity × memory, and their product is the dose', () => {
    const f = doseFactors(today, 'linear');
    assert.equal(f.time, 1000);
    assert.equal(f.f0, 200);
    assert.equal(f.intensity, 1.5);
    assert.ok(Math.abs(f.memory - 1.2) < 1e-12);
    assert.ok(Math.abs(f.time * f.f0 * f.intensity * f.memory - today.doses.linear) < 1e-6);
  });

  it('D0 has no memory: the memory factor is exactly 1', () => {
    assert.equal(doseFactors(today, 'none').memory, 1);
  });

  it('without phonation the ratios are not defined (NaN), never Infinity', () => {
    const f = doseFactors(day('x', '2026-11-05T08:00:00Z', { time: 0, cycle: 0, none: 0, linear: 0 }), 'linear');
    assert.equal(f.time, 0);
    for (const k of ['f0', 'intensity', 'memory']) assert.ok(Number.isNaN(f[k]), k);
  });
});

describe('doseBreakdown', () => {
  const earlier = [1, 2, 3, 4].map((n) => day(`d${n}`, `2026-11-0${n}T08:00:00Z`, { time: 600 + 50 * n, cycle: (600 + 50 * n) * 200, none: (600 + 50 * n) * 200, linear: (600 + 50 * n) * 220 }));
  const later = day('d6', '2026-11-06T08:00:00Z', { time: 9000, cycle: 9000 * 400, none: 9000 * 400 * 3, linear: 9000 * 400 * 3 * 2 });
  const other = { ...earlier[0], id: 'o1', participantId: 'P-2' };

  it('compares each factor with the same person\'s earlier workdays (P25-P75) and marks the deviation', () => {
    const b = doseBreakdown(today, [...earlier, today, later, other], 'linear');
    assert.equal(b.history, 4, 'only earlier workdays of the same person');
    const by = Object.fromEntries(b.factors.map((f) => [f.id, f]));
    assert.deepEqual(Object.keys(by), ['time', 'f0', 'intensity', 'memory']);
    assert.equal(by.time.status, 'above'); // 1000 s vs 650-800 s
    assert.equal(by.f0.status, 'within'); // 200 Hz, always 200 Hz
    assert.equal(by.intensity.status, 'above'); // 1.5 vs 1
    assert.equal(by.memory.status, 'above'); // 1.2 vs 1.1 every earlier day
    assert.deepEqual([by.time.p25, by.time.p50, by.time.p75], [687.5, 725, 762.5]);
    assert.equal(by.time.n, 4);
  });

  it('a value below P25 is "below"', () => {
    const low = day('d5', '2026-11-05T08:00:00Z', { time: 100, cycle: 20000, none: 20000, linear: 22000 });
    const by = Object.fromEntries(doseBreakdown(low, [...earlier, low], 'linear').factors.map((f) => [f.id, f]));
    assert.equal(by.time.status, 'below');
    assert.equal(by.intensity.status, 'within');
  });

  it('with fewer than 3 earlier workdays there is no habitual range yet', () => {
    const b = doseBreakdown(today, [earlier[0], earlier[1], today], 'linear');
    assert.equal(b.history, 2);
    for (const f of b.factors) assert.equal(f.status, 'no-history', f.id);
    assert.ok(Number.isNaN(b.factors[0].p50));
  });

  it('intensity is compared only with workdays in the same units', () => {
    const calibrated = earlier.map((w) => ({ ...w, units: 'calibrated' }));
    const by = Object.fromEntries(doseBreakdown(today, [...calibrated, today], 'linear').factors.map((f) => [f.id, f]));
    assert.equal(by.time.status, 'above');
    assert.equal(by.intensity.status, 'no-history');
    assert.equal(by.intensity.n, 0);
  });

  it('with D0 the memory factor does not apply', () => {
    const by = Object.fromEntries(doseBreakdown(today, [...earlier, today], 'none').factors.map((f) => [f.id, f]));
    assert.equal(by.memory.value, 1);
    assert.equal(by.memory.status, 'not-applicable');
  });
});

describe('BREAKDOWN_RULES', () => {
  it('needs at least 3 earlier workdays to call a habitual range', () => {
    assert.equal(BREAKDOWN_RULES.minHistory, 3);
  });
});
