// Dose-response with the response as the % of cases (user, 2026-12-04: "necesito que sea dosis -
// respuesta como era antes, pero la respuesta en % de casos"): a logistic regression of the case
// (0/1, per workday) on the dose gives a curve from 0 to 100 % with its 95 % band, and the
// observed % of cases by dose band is drawn over it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { caseCurve, logisticRegression } from '../src/stats/case-curve.js';
import { wilsonInterval } from '../src/stats/inference.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const logit = (p) => Math.log(p / (1 - p));

describe('logistic regression', () => {
  // Two doses only: the fit is saturated, so it gives back each group's share exactly, and the
  // standard error of the logit at a group is 1 / √(n p (1 − p)).
  const x = [...Array(40).fill(0), ...Array(50).fill(1)];
  const y = [...Array(10).fill(1), ...Array(30).fill(0), ...Array(35).fill(1), ...Array(15).fill(0)];

  it('gives back the share of each group when there are two doses', () => {
    const f = logisticRegression(x, y);
    close(f.band(0).fit, 10 / 40, 1e-9);
    close(f.band(1).fit, 35 / 50, 1e-9);
    close(f.slope, logit(0.7) - logit(0.25), 1e-9);
    assert.deepEqual([f.n, f.cases], [90, 45]);
  });

  it('its 95 % band is the Wald interval of the logit, back on the % scale', () => {
    const f = logisticRegression(x, y);
    const se = 1 / Math.sqrt(40 * 0.25 * 0.75);
    const inv = (v) => 1 / (1 + Math.exp(-v));
    close(f.band(0).lo, inv(logit(0.25) - 1.959963984540054 * se), 1e-9);
    close(f.band(0).hi, inv(logit(0.25) + 1.959963984540054 * se), 1e-9);
  });

  it('works with large doses (scaled inside) and gives no fit without cases or controls', () => {
    const big = logisticRegression(x.map((v) => 1e5 + 2e5 * v), y);
    close(big.band(3e5).fit, 0.7, 1e-9);
    assert.equal(logisticRegression([1, 2, 3], [0, 0, 0]), null);
    assert.equal(logisticRegression([2, 2, 2, 2], [0, 1, 0, 1]), null, 'one dose only');
  });
});

describe('% of cases along the dose', () => {
  let n = 0;
  const day = (dose, deltaF) => ({ id: `w${n++}`, participantId: `P${n % 4}`, doses: { none: dose }, fatigue: { pre: 10, post: 10 + deltaF, recovery: [] } });
  const days = [day(1, 0), day(2, 0), day(3, 25), day(4, 0), day(5, 30), day(6, 25), day(7, 40), day(8, 0), day(NaN, 30), { ...day(9, 0), fatigue: { pre: null, post: null, recovery: [] } }];

  it('observed % of cases in bands of equal workdays, with the Wilson interval', () => {
    const { bins, fit } = caseCurve(days, { dose: 'none', outcome: 'deltaF', threshold: 20, bands: 2 });
    assert.deepEqual(bins.map((b) => [b.lo, b.hi, b.n, b.cases]), [[1, 4, 4, 1], [5, 8, 4, 3]]);
    assert.equal(bins[1].pct, 0.75);
    assert.deepEqual(bins[1].ci, wilsonInterval(3, 4));
    assert.equal(fit.n, 8, 'workdays without dose or outcome are left out');
  });

  it('can draw the % of cases along another value of the workday, such as V_v = D / T_j', () => {
    const withTj = days.map((w) => ({ ...w, workTimeS: 2 }));
    const { bins } = caseCurve(withTj, { dose: 'none', outcome: 'deltaF', threshold: 20, bands: 2, value: (w) => w.doses.none / w.workTimeS });
    assert.deepEqual(bins.map((b) => [b.lo, b.hi, b.n, b.cases]), [[0.5, 2, 4, 1], [2.5, 4, 4, 3]]);
  });

  it('does not depend on the order of the workdays', () => {
    const a = caseCurve(days, { dose: 'none', outcome: 'deltaF', threshold: 20, bands: 2 });
    const b = caseCurve([...days].reverse(), { dose: 'none', outcome: 'deltaF', threshold: 20, bands: 2 });
    assert.deepEqual(b.bins, a.bins);
    assert.equal(b.fit.slope, a.fit.slope);
  });
});
