// Intraclass correlation of sessions within persons (document 09, FR-ICC-01..03): one-way
// random-intercept ICC with its 95 % confidence interval and both variance components,
// checked against a published example, exact properties of the F distribution, and the
// coverage of its interval on simulated data with a known ICC.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { fCdf, fQuantile, tQuantile975 } from '../src/stats/inference.js';
import { sessionIcc } from '../src/stats/icc.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

describe('F distribution', () => {
  it('matches the closed form of F(2, d2)', () => {
    for (const [x, d2] of [[0.5, 7], [3, 12], [10, 30]]) close(fCdf(x, 2, d2), 1 - (1 + (2 * x) / d2) ** (-d2 / 2), 1e-12);
  });

  it('F(1, d) at 0.95 is the square of t(d) at 0.975', () => {
    for (const d of [5, 10, 40]) close(fQuantile(0.95, 1, d), tQuantile975(d) ** 2, 1e-7);
    close(fQuantile(0.95, 1, 10), 2.228139 ** 2, 1e-4, 'table value of t(10)');
  });

  it('quantiles invert the CDF and satisfy F_p(a, b) = 1 / F_(1-p)(b, a)', () => {
    for (const [p, a, b] of [[0.975, 5, 18], [0.025, 11, 108], [0.975, 18, 5]]) {
      close(fCdf(fQuantile(p, a, b), a, b), p, 1e-10);
      close(fQuantile(p, a, b), 1 / fQuantile(1 - p, b, a), 1e-8);
    }
  });
});

describe('ICC of sessions within persons', () => {
  // Shrout & Fleiss (1979), Table 2: 6 targets rated 4 times. Their Table 3 gives
  // BMS = 11.24, WMS = 6.26 and ICC(1,1) = .17.
  const sf = [[9, 2, 5, 8], [6, 1, 3, 2], [8, 4, 6, 8], [7, 1, 2, 6], [10, 5, 6, 9], [6, 2, 4, 7]];
  const rows = sf.flatMap((values, i) => values.map((value) => ({ person: `T${i}`, value })));

  it('reproduces the published mean squares and ICC(1,1)', () => {
    const r = sessionIcc(rows);
    close(r.msBetween, 11.24, 0.005);
    close(r.msWithin, 6.26, 0.005);
    close(r.icc, 0.17, 0.005);
    assert.deepEqual([r.persons, r.sessions, r.df1, r.df2], [6, 24, 5, 18]);
    close(r.varWithin, r.msWithin, 1e-12);
    close(r.varBetween, (r.msBetween - r.msWithin) / 4, 1e-12);
    close(r.icc, r.varBetween / (r.varBetween + r.varWithin), 1e-12);
  });

  it('builds the interval from the F quantiles (Searle)', () => {
    const r = sessionIcc(rows);
    const f = r.msBetween / r.msWithin;
    const lo = f / fQuantile(0.975, 5, 18);
    const hi = f * fQuantile(0.975, 18, 5);
    close(r.ci[0], Math.max(0, (lo - 1) / (lo + 3)), 1e-12);
    close(r.ci[1], Math.min(1, (hi - 1) / (hi + 3)), 1e-12);
    assert.ok(r.ci[0] <= r.icc && r.icc <= r.ci[1]);
  });

  it('a person measured five days counts as N = 1 and n = 5', () => {
    const r = sessionIcc([1, 2, 3, 4, 5].map((value) => ({ person: 'P1', value })));
    assert.equal(r.persons, 1);
    assert.equal(r.sessions, 5);
    assert.equal(r.icc, null, 'one person has no between-person variance to estimate');
  });

  it('ignores missing values and needs repeated sessions', () => {
    assert.equal(sessionIcc([{ person: 'A', value: 1 }, { person: 'B', value: 2 }]).icc, null, 'one session per person');
    const r = sessionIcc([{ person: 'A', value: 1 }, { person: 'A', value: NaN }, { person: 'A', value: 2 }, { person: 'B', value: 5 }, { person: 'B', value: 6 }]);
    assert.equal(r.sessions, 4);
  });

  it('gives the same result, bit for bit, whatever the order of the rows', () => {
    const reversed = [...rows].reverse();
    assert.deepEqual(sessionIcc(reversed), sessionIcc(rows));
  });

  it('is never negative: no between-person variance gives ICC = 0', () => {
    const r = sessionIcc([['A', 1], ['A', 9], ['B', 2], ['B', 8], ['C', 3], ['C', 7]].map(([person, value]) => ({ person, value })));
    assert.equal(r.varBetween, 0);
    assert.equal(r.icc, 0);
    assert.equal(r.ci[0], 0);
  });

  it('handles unbalanced designs with the average group size n0', () => {
    const sizes = [2, 3, 5, 5];
    const r = sessionIcc(sizes.flatMap((n, i) => Array.from({ length: n }, (_, j) => ({ person: `P${i}`, value: 10 * i + j }))));
    const total = 15;
    close(r.n0, (total - sizes.reduce((s, n) => s + n * n, 0) / total) / 3, 1e-12);
  });

  it('its 95 % interval covers the true ICC about 95 % of the time', () => {
    let seed = 20261202;
    const uniform = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const normal = () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
    const truth = 0.4; // sigma_b^2 = 0.4, sigma_w^2 = 0.6
    const runs = 600;
    let covered = 0;
    for (let k = 0; k < runs; k++) {
      const data = [];
      for (let p = 0; p < 20; p++) {
        const b = Math.sqrt(truth) * normal();
        for (let s = 0; s < 5; s++) data.push({ person: `P${p}`, value: b + Math.sqrt(1 - truth) * normal() });
      }
      const { ci } = sessionIcc(data);
      if (ci[0] <= truth && truth <= ci[1]) covered++;
    }
    // Binomial(600, 0.95) stays within ±3 SD = ±2.7 % essentially always.
    close(covered / runs, 0.95, 0.027, 'coverage');
  });
});
