// Longitudinal layer of Analítica (document 09): the weekly profile Monday-Friday and by day
// sequence (FR-ICC-05, AC-ICC-06), and the split of an exposure-response slope into its
// within-person and between-person parts (FR-ICC-04, AC-ICC-03; Wang & Maxwell, 2015).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { daySequence, weekGroup, weeklyProfile, withinBetween } from '../src/stats/longitudinal.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

describe('day of the week and day sequence', () => {
  it('weekGroup gives the weekday of the date, and null on weekends', () => {
    assert.equal(weekGroup({ date: '2026-11-30' }, 'weekday'), 'mon');
    assert.equal(weekGroup({ date: '2026-12-04' }, 'weekday'), 'fri');
    assert.equal(weekGroup({ date: '2026-12-05' }, 'weekday'), null);
  });

  it('the sequence counts the measured days of each person within each week', () => {
    const days = [
      { id: 'a3', participantId: 'A', date: '2026-12-04' }, { id: 'a1', participantId: 'A', date: '2026-12-01' },
      { id: 'a2', participantId: 'A', date: '2026-12-02' }, { id: 'a4', participantId: 'A', date: '2026-12-07' },
      { id: 'b1', participantId: 'B', date: '2026-12-02' },
    ];
    assert.deepEqual(Object.fromEntries(daySequence(days)), { a1: 1, a2: 2, a3: 3, a4: 1, b1: 1 });
  });
});

describe('weekly profile', () => {
  const row = (person, group, value) => ({ person, group, value });

  it('per group: sessions, mean, and the mean difference from each person\'s own mean', () => {
    const p = weeklyProfile([row('A', 'mon', 10), row('A', 'tue', 20), row('B', 'mon', 30), row('B', 'tue', 40)], ['mon', 'tue', 'wed']);
    assert.deepEqual(p.map((g) => [g.group, g.n, g.mean, g.within]), [['mon', 2, 20, -5], ['tue', 2, 30, 5], ['wed', 0, null, null]]);
    assert.deepEqual(p[0].withinCi, [-5, -5]);
  });

  it('the within-person difference is not moved by who was measured that day', () => {
    const p = weeklyProfile([row('A', 'mon', 10), row('A', 'tue', 20), row('B', 'mon', 30), row('B', 'tue', 40), row('C', 'mon', 100)], ['mon', 'tue']);
    assert.equal(p[0].mean, (10 + 30 + 100) / 3, 'the plain mean is pulled up by C');
    assert.equal(p[0].within, (-5 - 5 + 0) / 3, 'C, measured only on Monday, adds 0');
  });

  it('ignores missing values and rows without a group', () => {
    const p = weeklyProfile([row('A', 'mon', NaN), row('A', null, 3), row('A', 'mon', 4)], ['mon']);
    assert.equal(p[0].n, 1);
  });
});

describe('within-person and between-person slopes', () => {
  const pairs = (person, xs, ys) => xs.map((x, i) => ({ person, x, y: ys[i] }));
  const A = pairs('A', [1, 2, 3], [1, 3, 2]);
  const B = pairs('B', [4, 5, 6], [8, 8, 11]);
  const C = pairs('C', [7, 8, 9], [10, 12, 11]);

  it('within: pooled slope of the deviations from each person\'s means, t with n - N - 1 df', () => {
    // dx = (-1, 0, 1) for both; Σdx·dy = 1 + 3, Σdx² = 4 -> slope 1; SSE = 4, df = 3,
    // se = √(4/3/4); t(3) at 0.975 = 3.182446.
    const r = withinBetween([...A, ...B]);
    close(r.within.slope, 1, 1e-12);
    assert.equal(r.within.df, 3);
    const half = 3.182446 * Math.sqrt(1 / 3);
    close(r.within.ci[0], 1 - half, 1e-5);
    close(r.within.ci[1], 1 + half, 1e-5);
    assert.deepEqual([r.within.sessions, r.within.persons], [6, 2]);
  });

  it('between: slope of the person means, t with N - 2 df; no interval with two persons', () => {
    // means (2, 2), (5, 9), (8, 11): slope 27/18 = 1.5, SSE = 4.1667, df = 1, t(1) = 12.7062
    const r = withinBetween([...A, ...B, ...C]);
    close(r.between.slope, 1.5, 1e-12);
    const half = 12.7062 * Math.sqrt(4.1666667 / 18);
    close(r.between.ci[0], 1.5 - half, 1e-3);
    close(r.between.ci[1], 1.5 + half, 1e-3);
    assert.equal(r.between.persons, 3);
    const two = withinBetween([...A, ...B]);
    close(two.between.slope, 7 / 3, 1e-12);
    assert.equal(two.between.ci, null);
  });

  it('separates two different effects: within 2, between 5', () => {
    const rows = [];
    for (const [i, m] of [1, 2, 3, 4].entries()) for (const d of [-1, 0, 1]) rows.push({ person: `P${i}`, x: m + d, y: 5 * m + 2 * d });
    const r = withinBetween(rows);
    close(r.within.slope, 2, 1e-12);
    close(r.between.slope, 5, 1e-12);
  });

  it('gives no within slope when no person changes exposure', () => {
    const r = withinBetween([{ person: 'A', x: 1, y: 1 }, { person: 'A', x: 1, y: 2 }, { person: 'B', x: 3, y: 1 }]);
    assert.equal(r.within, null);
    assert.equal(withinBetween([]).between, null);
  });
});
