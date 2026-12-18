// Resumen of the design (odd/tasks/diseno-claro.md, T6): the session's load curve with its peak, and
// what the summary shows from the session's load and its acquisition counts.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createCurveBuffer } from '../src/ui/teacher/session-curve.js';
import { sessionSummary } from '../src/ui/teacher/teacher-model.js';

const load = {
  units: 'normalized',
  h: 35.46,
  params: { beta: 1 / 60 },
  metrics: {
    totalTime: 765,
    phonationTime: 291,
    nonPhonationTime: 474,
    timeByCategory: { attributed: 291, unattributed_voice: 42, noise: 18, silence: 414, uncertain: 0 },
  },
  doses: { none: 12.4, linear: 14.6, power: 13.5, exponential: 16.3, saturating: 14.1 },
};
const clean = { frames: 17930, dropped: 0, discontinuities: 0, overruns: 0 };

describe('session curve (Carga durante la sesión)', () => {
  it('keeps one point per step and the exact peak with its time', () => {
    const curve = createCurveBuffer({ step: 1 });
    [[0, 0], [0.4, 3], [1, 5], [1.5, 42.4], [2, 40], [3, 12]].forEach(([t, h]) => curve.push(t, h));
    assert.deepEqual(curve.points().map((p) => p.t), [0, 1, 2, 3]);
    assert.deepEqual(curve.peak(), { t: 1.5, h: 42.4 });
  });

  it('halves its points when it is full, so a long session still fits, and keeps the last one', () => {
    const curve = createCurveBuffer({ step: 1, maxPoints: 8 });
    for (let t = 0; t <= 20; t++) curve.push(t, t);
    const points = curve.points();
    assert.ok(points.length <= 8, `${points.length} points`);
    assert.equal(points.at(-1).t, 20);
    assert.deepEqual(curve.peak(), { t: 20, h: 20 });
  });

  it('starts over when cleared', () => {
    const curve = createCurveBuffer();
    curve.push(0, 5);
    curve.clear();
    assert.deepEqual(curve.points(), []);
    assert.equal(curve.peak(), null);
  });
});

describe('session summary (Resumen)', () => {
  it('the result: duration, final zone, phonation, final H and the principal dose', () => {
    const s = sessionSummary(load, { peak: { t: 238, h: 42.4 }, acquisition: clean });
    assert.equal(s.duration, '12:45');
    assert.equal(s.durationUnit, 'min de medición');
    assert.equal(s.zone, 'Moderada · provisional');
    assert.equal(s.phonation, '38% · 4:51');
    assert.equal(s.hFinal, '35.5 s');
    assert.equal(s.principalDose, '16.3 · 1.31×');
  });

  it('a session of an hour or more counts in hours', () => {
    const long = { ...load, metrics: { ...load.metrics, totalTime: 3765 } };
    const s = sessionSummary(long, { peak: null, acquisition: clean });
    assert.equal(s.duration, '1:02:45');
    assert.equal(s.durationUnit, 'h de medición');
  });

  it('the peak of the load with the minute it happened, or a dash without a curve', () => {
    assert.equal(sessionSummary(load, { peak: { t: 238, h: 42.4 }, acquisition: clean }).peak, 'Pico 42.4 s · min 3:58');
    assert.equal(sessionSummary(load, { peak: null, acquisition: clean }).peak, 'Pico —');
  });

  it('the rows: use of the voice, the five models and the acquisition quality', () => {
    const s = sessionSummary(load, { peak: null, acquisition: clean });
    assert.equal(s.usageLine, 'Voz no atribuida 0:42 · ruido 0:18 · silencio 6:54');
    assert.equal(s.modelsLine, 'Lineal, saturante, potencial y sin memoria');
    assert.equal(s.quality.line, 'Completa · 17\u202f930 tramas, sin caídas');
  });

  it('frames lost or audio cuts make the acquisition incomplete', () => {
    const s = sessionSummary(load, { peak: null, acquisition: { frames: 1200, dropped: 3, discontinuities: 1, overruns: 0 } });
    assert.equal(s.quality.line, 'Con caídas · 1\u202f200 tramas, 4 perdidas o cortadas');
    assert.deepEqual(s.quality.items, [
      { label: 'Tramas registradas', value: '1\u202f200' },
      { label: 'Tramas perdidas', value: '3' },
      { label: 'Cortes del audio', value: '1' },
      { label: 'Tramas procesadas tarde', value: '0' },
    ]);
  });

  it('the export note says whether the values are calibrated', () => {
    assert.equal(sessionSummary(load, { peak: null, acquisition: clean }).exportNote, 'CSV con una fila por trama · unidades relativas, sin calibrar');
    assert.equal(sessionSummary({ ...load, units: 'calibrated' }, { peak: null, acquisition: clean }).exportNote, 'CSV con una fila por trama · presión calibrada');
  });
});
