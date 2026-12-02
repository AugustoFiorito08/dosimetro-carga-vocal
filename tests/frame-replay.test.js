// A past workday replayed frame by frame from its primary frames (odd/tasks/base-por-roles.md,
// T4, S1, S4): the boards compute on read what the live session computed, with the same rules.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { CATEGORIES } from '../src/dsp/frame-classifier.js';
import { createFrameLog, decodeFrames } from '../src/store/frame-record.js';
import { recomputeFromFrames, replayFrames } from '../src/stats/frame-recompute.js';
import { createVocalLoadState, stepVocalLoad } from '../src/vocal-load.js';
import { createScoreSeries } from '../src/ui/score-series.js';
import { minuteTimeline } from '../src/store/workday.js';
import { createSecondSeries } from '../src/store/second-series.js';

const DT = 2048 / 48000;
const A0 = 0.04;
const near = (a, b, rel) => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(b), 1e-12), `${a} vs ${b}`);

/** A live session as the dashboard records it: engine, score series and frame log side by side. */
function liveSession(frames = 9000) {
  let load = createVocalLoadState();
  const live = createScoreSeries();
  const log = createFrameLog({ sampleRate: 48000, frameSize: 2048, pressureScale: { mode: 'own_voice', a0Rms: A0 }, referencePressure: 1, units: 'normalized', algorithmVersion: 'test' });
  const seconds = createSecondSeries();
  let t = 100;
  for (let i = 0; i < frames; i++) {
    if (i === 4000) t += 45; // a pause
    const voiced = i % 40 < 26;
    const rms = 0.02 + ((i * 7) % 23) / 1000;
    const f0 = 170 + (i % 35);
    const frame = { dt: DT, voiced, identityMatch: i % 13 !== 0, qualityOk: i % 97 !== 0, f0, pressure: rms / A0 };
    load = stepVocalLoad(load, frame);
    const phi = load.lastFrame.phi;
    const category = phi ? CATEGORIES.ATTRIBUTED : i % 97 === 0 ? CATEGORIES.UNCERTAIN : CATEGORIES.SILENCE;
    live.push({ t, dt: DT, phi, f0: phi ? f0 : null, level: phi ? 20 * Math.log10(rms) : null, h: load.h, doses: load.doses });
    seconds.push({ dt: DT, phi, f0, intensity: load.lastFrame.intensity });
    log.push({ dt: DT, rms, f0: voiced ? f0 : null, snrDb: 30, V: voiced ? 1 : 0, W: frame.identityMatch ? 1 : 0, Q: frame.qualityOk ? 1 : 0, phi, category }, t);
    t += DT;
  }
  const { header, bytes } = log.encode();
  return { load, live, seconds: seconds.toJSON(), header, frames: decodeFrames(header, bytes) };
}

describe('replaying a workday from its frames', () => {
  it('gives the totals of the exact recomputation and of the live engine', () => {
    const s = liveSession();
    const r = replayFrames(s.header, s.frames);
    const totals = recomputeFromFrames(s.header, s.frames);
    for (const m of ['none', 'linear', 'power', 'exponential', 'saturating']) near(r.doses[m], totals.doses[m], 1e-12);
    near(r.doses.none, s.load.doses.none, 6e-4);
    near(r.phonationS, s.load.metrics.phonationTime, 1e-9);
    near(r.doses.time, s.load.metrics.phonationTime, 1e-9);
    near(r.durationS, s.load.metrics.totalTime, 1e-9);
    near(r.hFinal, s.load.h, 1e-9);
    assert.ok(r.hMax >= r.hFinal);
  });

  it('rebuilds the score series: same frames, times and cumulative doses as the live one', () => {
    const s = liveSession();
    const { series } = replayFrames(s.header, s.frames);
    assert.equal(series.length, s.live.length);
    near(series.startTime, s.live.startTime, 1e-9);
    near(series.endTime, s.live.endTime, 1e-9);
    assert.equal(series.gaps().length, s.live.gaps().length, 'the pause is kept');
    const a = minuteTimeline(series);
    const b = minuteTimeline(s.live);
    assert.deepEqual(a.minutes, b.minutes);
    for (let i = 0; i < a.minutes.length; i++) near(a.doses.linear[i], b.doses.linear[i], 6e-4);
  });

  it('gives the voiced F0 and level values, the valid share and the cycle dose', () => {
    const s = liveSession();
    const r = replayFrames(s.header, s.frames);
    const voiced = Array.from(s.frames.phi).filter((p) => p === 1).length;
    assert.equal(r.f0Values.length, voiced);
    assert.equal(r.levelValues.length, voiced);
    const uncertain = Array.from(s.frames.category).filter((c) => c === CATEGORIES.UNCERTAIN).length;
    near(r.validRatio, 1 - uncertain / s.frames.phi.length, 1e-9);
    const cycle = Array.from(s.frames.phi).reduce((sum, p, i) => sum + (p ? s.frames.f0[i] * DT : 0), 0);
    near(r.doses.cycle, cycle, 1e-9);
  });

  it('rebuilds the per-second series the live session kept, for the recomputation in Analítica', () => {
    const s = liveSession();
    const { perSecond } = replayFrames(s.header, s.frames);
    assert.equal(perSecond.phonation.length, s.seconds.phonation.length);
    perSecond.phonation.forEach((v, k) => near(v, s.seconds.phonation[k], 1e-9));
    perSecond.f0I.forEach((v, k) => near(v, s.seconds.f0I[k], 6e-4));
  });

  it('shows the level in dB SPL for a calibrated record', () => {
    const log = createFrameLog({ sampleRate: 48000, frameSize: 2048, pressureScale: { mode: 'calibrated', coefficient: 2 }, referencePressure: 2e-5, units: 'calibrated', algorithmVersion: 'test' });
    log.push({ dt: DT, rms: 0.01, f0: 200, snrDb: 30, V: 1, W: 1, Q: 1, phi: 1, category: CATEGORIES.ATTRIBUTED }, 0);
    const { header, bytes } = log.encode();
    const r = replayFrames(header, decodeFrames(header, bytes));
    near(r.levelValues[0], 20 * Math.log10((0.01 * 2) / 2e-5), 1e-3);
  });
});
