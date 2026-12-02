// Exact recomputation from the frames in Analítica (odd/tasks/base-por-roles.md, T6, S7): every
// workday replayed with the chosen parameters, another own-voice reference A_0 and another q.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { CATEGORIES } from '../src/dsp/frame-classifier.js';
import { createFrameLog, decodeFrames } from '../src/store/frame-record.js';
import { exactRecompute } from '../src/stats/exact-recompute.js';
import { recomputeFromFrames } from '../src/stats/frame-recompute.js';
import { recomputeParams } from '../src/stats/dose-recompute.js';

const DT = 2048 / 48000;
function item(id, pressureScale, units) {
  const log = createFrameLog({ sampleRate: 48000, frameSize: 2048, pressureScale, referencePressure: units === 'calibrated' ? 2e-5 : 1, units, algorithmVersion: 'test' });
  for (let i = 0; i < 2000; i++) log.push({ dt: DT, rms: 0.02 + (i % 7) / 1000, f0: 180, snrDb: 30, V: 1, W: 1, Q: 1, phi: i % 4 ? 1 : 0, category: i % 4 ? CATEGORIES.ATTRIBUTED : CATEGORIES.SILENCE }, i * DT);
  const { header, bytes } = log.encode();
  return { workday: { id }, header, frames: decodeFrames(header, bytes) };
}
const near = (a, b, rel = 1e-9) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${a} vs ${b}`);

describe('exact recomputation from the frames', () => {
  const own = item('A', { mode: 'own_voice', a0Rms: 0.04 }, 'normalized');
  const cal = item('B', { mode: 'calibrated', coefficient: 2 }, 'calibrated');
  const params = recomputeParams({ beta: 0.01 });

  it('with q = 2 and the recorded A_0 it gives the engine doses with the chosen parameters', () => {
    const [r] = exactRecompute([own], { params, q: 2, a0Factor: 1 });
    near(r.doses.linear, recomputeFromFrames(own.header, own.frames, { params }).doses.linear);
    assert.equal(r.workday.id, 'A');
  });

  it('another A_0 rescales an own-voice record; a calibrated one keeps its coefficient', () => {
    const [a1, b1] = exactRecompute([own, cal], { params, q: 2, a0Factor: 1 });
    const [a2, b2] = exactRecompute([own, cal], { params, q: 2, a0Factor: 2 });
    near(a2.doses.none, a1.doses.none / 4);
    near(b2.doses.none, b1.doses.none);
  });

  it('another q changes the intensity exponent', () => {
    const [q2] = exactRecompute([own], { params, q: 2, a0Factor: 1 });
    const [q3] = exactRecompute([own], { params, q: 3, a0Factor: 1 });
    near(q3.doses.none, recomputeFromFrames(own.header, own.frames, { params, q: 3 }).doses.none);
    assert.notEqual(q3.doses.none, q2.doses.none);
  });

  it('refuses a q or an A_0 factor out of range', () => {
    assert.throws(() => exactRecompute([own], { params, q: 0, a0Factor: 1 }), RangeError);
    assert.throws(() => exactRecompute([own], { params, q: 2, a0Factor: 0 }), RangeError);
  });
});

describe('sensitivity to the reference: stable or daily (decision 2)', () => {
  const both = item('S', { mode: 'own_voice', a0Rms: 0.04, a0DailyRms: 0.08 }, 'normalized');
  const legacy = item('L', { mode: 'own_voice', a0Rms: 0.04 }, 'normalized');
  const params = recomputeParams({ beta: 0.01 });

  it('the stable reference by default; the daily one on request, here 6 dB above, so I is 4 times lower', () => {
    const [stable] = exactRecompute([both], { params, q: 2, a0Factor: 1 });
    const [daily] = exactRecompute([both], { params, q: 2, a0Factor: 1, reference: 'daily' });
    near(stable.doses.none, recomputeFromFrames(both.header, both.frames, { params }).doses.none);
    near(daily.doses.none, stable.doses.none / 4, 1e-6);
  });

  it('a workday with one reference only (before decision 2) gives the same doses either way', () => {
    const [a] = exactRecompute([legacy], { params, q: 2, a0Factor: 1 });
    const [b] = exactRecompute([legacy], { params, q: 2, a0Factor: 1, reference: 'daily' });
    near(b.doses.none, a.doses.none);
    assert.throws(() => exactRecompute([both], { params, q: 2, a0Factor: 1, reference: 'other' }), /reference/);
  });
});
