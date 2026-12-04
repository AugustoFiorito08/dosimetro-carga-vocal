// Dose-response as the share of persons (user, 2026-12-04: "en el eje Y debe ir el %N", answered
// "% de personas, no jornadas"): in each dose band, the persons with at least one case workday in
// that band over the persons with a workday in it, with the Wilson 95 % interval.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { personCaseCurve } from '../src/stats/case-curve.js';
import { wilsonInterval } from '../src/stats/inference.js';

let n = 0;
const day = (participantId, dose, deltaF) => ({ id: `w${n++}`, participantId, doses: { none: dose }, fatigue: { pre: 10, post: 10 + deltaF, recovery: [] } });

describe('share of persons with a case, by dose band', () => {
  // low band (doses 1-5): A three days, B two (one case); high band (6-10): A and C, both with a case
  const days = [
    day('A', 1, 0), day('A', 2, 5), day('A', 3, 0), day('B', 4, 25), day('B', 5, 0),
    day('A', 6, 30), day('C', 7, 0), day('C', 8, 40), day('A', 9, 0), day('C', 10, 0),
  ];

  it('counts persons, not workdays, in each band of equal workdays', () => {
    const bands = personCaseCurve(days, { dose: 'none', outcome: 'deltaF', threshold: 20, bands: 2 });
    assert.equal(bands.length, 2);
    assert.deepEqual(bands.map((b) => [b.lo, b.hi, b.sessions, b.persons, b.casePersons]), [[1, 5, 5, 2, 1], [6, 10, 5, 2, 2]]);
    assert.equal(bands[0].pct, 0.5);
    assert.equal(bands[1].pct, 1);
    assert.deepEqual(bands[0].ci, wilsonInterval(1, 2));
    assert.equal(bands[0].xMid, 3, 'the median dose of the band');
  });

  it('does not depend on the order of the workdays', () => {
    const a = personCaseCurve(days, { dose: 'none', outcome: 'deltaF', threshold: 20, bands: 2 });
    const b = personCaseCurve([...days].reverse(), { dose: 'none', outcome: 'deltaF', threshold: 20, bands: 2 });
    assert.deepEqual(b, a);
  });

  it('leaves out workdays without the dose or the outcome, and needs two workdays per band', () => {
    const withGaps = [...days, { ...day('D', NaN, 30) }, { ...day('E', 3, 0), fatigue: { pre: null, post: null, recovery: [] } }];
    assert.equal(personCaseCurve(withGaps, { dose: 'none', outcome: 'deltaF', threshold: 20, bands: 2 }).reduce((s, b) => s + b.sessions, 0), 10);
    assert.deepEqual(personCaseCurve(days.slice(0, 3), { dose: 'none', outcome: 'deltaF', threshold: 20, bands: 2 }), []);
  });

  it('uses the case rule of the outcome (a fall for ΔCPPS)', () => {
    const cpps = (p, dose, change) => ({ ...day(p, dose, 0), assessment: { results: [{ timepoint: 'PRE', task: 'VOWEL', cpps: 12 }, { timepoint: 'POST', task: 'VOWEL', cpps: 12 + change }] } });
    const bands = personCaseCurve([cpps('A', 1, -2), cpps('B', 2, 0), cpps('A', 3, 0), cpps('B', 4, 0)], { dose: 'none', outcome: 'deltaCpps', threshold: 1, bands: 2 });
    assert.deepEqual(bands.map((b) => b.casePersons), [1, 0]);
  });
});
