// Medición of the design (odd/tasks/diseno-claro.md, T5): what the live screen shows, from the
// session's load and its latest frame.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { liveSummary } from '../src/ui/teacher/teacher-model.js';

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
const analysis = { category: 'fonacion_atribuida', V: 1, f0: 181.6, levelDb: -24.2, snrDb: 23.8, speakerScore: 0.912 };
const level = { value: -24.2, unit: 'dBFS' };

describe('live summary (Medición)', () => {
  it('the live card: category, clock and the four readings', () => {
    const s = liveSummary(load, analysis, level);
    assert.equal(s.clock, '12:45');
    assert.deepEqual(s.category, { id: 'fonacion_atribuida', label: 'Fonación atribuida' });
    assert.deepEqual(s.readings, { f0: '182 Hz', level: '−24 dBFS', snr: '24 dB', score: '0.91' });
  });

  it('readings without a value show a dash, and F0 only for voiced frames', () => {
    const s = liveSummary(load, { category: 'silencio', V: 0, f0: 140, levelDb: -70, snrDb: NaN, speakerScore: null }, { value: -70, unit: 'dBFS' });
    assert.deepEqual(s.readings, { f0: '—', level: '−70 dBFS', snr: '—', score: '—' });
    assert.equal(s.category.label, 'Silencio');
    assert.deepEqual(liveSummary(load, undefined, { value: NaN, unit: 'dBFS' }).readings, { f0: '—', level: '—', snr: '—', score: '—' });
  });

  it('a clock past the hour shows the hours', () => {
    assert.equal(liveSummary({ ...load, metrics: { ...load.metrics, totalTime: 3725 } }, analysis, level).clock, '1:02:05');
  });

  it('recent load: H, out of 1/β possible, and its provisional zone', () => {
    assert.deepEqual(liveSummary(load, analysis, level).h, { value: '35.5 s', possible: 'H · de 60 s posibles', zone: 'Moderada · provisional' });
    assert.equal(liveSummary({ ...load, params: { beta: 0 } }, analysis, level).h.possible, 'H · sin recuperación');
  });

  it('use of the voice: share of attributed phonation, four categories and the time without phonation', () => {
    const { usage } = liveSummary(load, analysis, level);
    assert.equal(usage.pct, '38%');
    assert.deepEqual(usage.items.map((i) => [i.id, i.label, i.time]), [
      ['fonacion_atribuida', 'Fonación atribuida', '4:51'],
      ['voz_no_atribuida', 'Voz no atribuida', '0:42'],
      ['ruido_descartado', 'Ruido descartado', '0:18'],
      ['silencio', 'Silencio', '6:54'],
    ]);
    assert.ok(Math.abs(usage.items[0].share - 291 / 765) < 1e-9);
    assert.equal(usage.nonPhonation, '7:54');
  });

  it('doses: the principal model first, then by value, the memoryless reference last, with the ratio to it', () => {
    const { doses } = liveSummary(load, analysis, level);
    assert.equal(doses.units, 'unidades relativas');
    assert.deepEqual(doses.items.map((d) => [d.label, d.value, d.ratio, d.principal]), [
      ['Exponencial', '16.3', '1.31×', true],
      ['Lineal', '14.6', '1.18×', false],
      ['Saturante', '14.1', '1.14×', false],
      ['Potencial', '13.5', '1.09×', false],
      ['Sin memoria (referencia)', '12.4', '1.00×', false],
    ]);
    assert.equal(doses.items[0].share, 1);
    assert.ok(Math.abs(doses.items.at(-1).share - 12.4 / 16.3) < 1e-9);
  });

  it('calibrated sessions say so, and empty doses show dashes', () => {
    const s = liveSummary({ ...load, units: 'calibrated', doses: { none: 0, linear: 0, power: 0, exponential: 0, saturating: 0 } }, analysis, level);
    assert.equal(s.doses.units, 'presión calibrada');
    assert.deepEqual(s.doses.items.map((d) => d.ratio), ['—', '—', '—', '—', '—']);
    assert.equal(s.doses.items[0].share, 0);
  });
});
