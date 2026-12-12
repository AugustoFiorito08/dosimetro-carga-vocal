import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { VELOCITY_RULES, vocalVelocity, velocityComparison, withWorkTime, workTimeOf } from '../src/stats/vocal-velocity.js';

describe('workTimeOf', () => {
  it('is the time from start to end of the work schedule, pauses included', () => {
    assert.equal(workTimeOf({ start: '08:00', end: '12:30', breaks: [{ start: '10:00', end: '10:20' }] }), 4.5 * 3600);
  });
  it('is NaN for a day without work', () => {
    assert.ok(Number.isNaN(workTimeOf(null)));
  });
});

describe('withWorkTime', () => {
  const schedules = { 'P-1': [{ validFrom: '2026-11-01', days: { mon: { start: '08:00', end: '12:00', breaks: [] }, tue: null } }] };
  const w = (id, date, extra = {}) => ({ id, participantId: 'P-1', date, ...extra });

  it('attaches T_j from the schedule valid on the workday date, by its weekday', () => {
    const [mon, tue, other] = withWorkTime([w('a', '2026-11-02'), w('b', '2026-11-03'), { id: 'c', participantId: 'P-2', date: '2026-11-02' }], schedules);
    assert.equal(mon.workTimeS, 4 * 3600);
    assert.equal(tue.workTimeS, undefined, 'no work that day: no T_j');
    assert.equal(other.workTimeS, undefined, 'no schedule for that person');
  });

  it('keeps a T_j the workday already has and never mutates the input', () => {
    const input = [w('a', '2026-11-02', { workTimeS: 1000 }), w('b', '2026-11-09')];
    const out = withWorkTime(input, schedules);
    assert.equal(out[0].workTimeS, 1000);
    assert.equal(out[1].workTimeS, 4 * 3600);
    assert.equal(input[1].workTimeS, undefined);
  });
});

describe('vocalVelocity', () => {
  const day = { doses: { none: 7200, linear: 14400 }, durationS: 3240, workTimeS: 3600 };

  it('V_v = D / T_j for the chosen model, with the coverage of the measurement', () => {
    const v = vocalVelocity(day, 'linear');
    assert.equal(v.vv, 4);
    assert.equal(v.tj, 3600);
    assert.equal(v.coverage, 0.9);
    assert.equal(v.status, 'ok');
    assert.equal(vocalVelocity(day, 'none').vv, 2);
  });

  it('without a schedule there is no V_v', () => {
    const v = vocalVelocity({ ...day, workTimeS: undefined }, 'linear');
    assert.equal(v.status, 'no-schedule');
    assert.ok(Number.isNaN(v.vv));
  });

  it('a measurement that covers less than the minimum of the workday is marked and gives no V_v', () => {
    const v = vocalVelocity({ ...day, durationS: 3600 * (VELOCITY_RULES.minCoverage - 0.01) }, 'linear');
    assert.equal(v.status, 'low-coverage');
    assert.ok(Number.isNaN(v.vv));
    assert.ok(v.coverage < VELOCITY_RULES.minCoverage);
  });
});

describe('velocityComparison', () => {
  // 40 persons, one workday each; T_j varies (4 to 8 h) so V_v and D can be told apart.
  function data(caseOf) {
    return Array.from({ length: 40 }, (_, i) => {
      const tj = (4 + (i % 5)) * 3600;
      const d = 1000 * (1 + ((i * 7) % 11));
      return { id: `w${i}`, participantId: `P-${i}`, doses: { none: d }, durationS: tj, workTimeS: tj, fatigue: { pre: 10, post: caseOf(d, tj) ? 40 : 12 } };
    });
  }

  it('when the cases follow V_v, the velocity model has a lower out-of-fold loss than the dose', () => {
    const r = velocityComparison(data((d, tj) => d / tj > 0.3), { dose: 'none', outcome: 'deltaF', threshold: 20 });
    assert.equal(r.status, 'ok');
    assert.equal(r.n, 40);
    const loss = Object.fromEntries(r.models.map((m) => [m.id, m.loss]));
    assert.deepEqual(Object.keys(loss), ['dose', 'velocity', 'both']);
    assert.ok(loss.velocity < loss.dose, `${loss.velocity} < ${loss.dose}`);
    assert.ok(r.correlation < 0.95, 'D and V_v are distinguishable here');
  });

  it('when the cases follow D, the dose model wins', () => {
    const r = velocityComparison(data((d) => d > 6500), { dose: 'none', outcome: 'deltaF', threshold: 20 });
    const loss = Object.fromEntries(r.models.map((m) => [m.id, m.loss]));
    assert.ok(loss.dose < loss.velocity, `${loss.dose} < ${loss.velocity}`);
  });

  it('with T_j almost constant D and V_v cannot be told apart, and it says so', () => {
    const same = data((d) => d > 6500).map((w) => ({ ...w, durationS: 4 * 3600, workTimeS: 4 * 3600 }));
    const r = velocityComparison(same, { dose: 'none', outcome: 'deltaF', threshold: 20 });
    assert.equal(r.status, 'indistinguishable');
    assert.ok(r.correlation > 0.999);
  });

  it('needs enough workdays with V_v, cases and controls', () => {
    const r = velocityComparison(data((d) => d > 6500).slice(0, 5), { dose: 'none', outcome: 'deltaF', threshold: 20 });
    assert.equal(r.status, 'insufficient');
    assert.equal(r.n, 5);
  });
});
