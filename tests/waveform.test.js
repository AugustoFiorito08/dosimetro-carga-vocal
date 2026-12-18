// Live waveform of the design (Probá tu perfil, Medición): each bar is the loudest frame of a short
// slice of the latest audio, measured over the noise floor, so it moves with the voice.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { MIN_BAR, createWaveBuffer, waveHeights } from '../src/ui/teacher/waveform.js';

describe('waveform heights', () => {
  it('a loud voice keeps its shape: the loudest bar on screen is full, the rest relative to it', () => {
    assert.deepEqual(waveHeights([-30, -45], { floorDb: -60 }), [1, MIN_BAR + (1 - MIN_BAR) * 0.5]);
  });

  it('a quiet window is not stretched: full height is at least 20 dB over the floor', () => {
    assert.deepEqual(waveHeights([-55, null], { floorDb: -60 }), [MIN_BAR + (1 - MIN_BAR) * 0.25, MIN_BAR]);
  });

  it('silence at the noise floor is the minimum bar; the loudest bar is full height', () => {
    assert.deepEqual(waveHeights([-60, -20, -40], { floorDb: -60 }), [MIN_BAR, 1, MIN_BAR + (1 - MIN_BAR) * 0.5]);
  });

  it('clamps above and below, and treats missing levels as silence', () => {
    assert.deepEqual(waveHeights([0, -90, null, NaN], { floorDb: -60 }), [1, MIN_BAR, MIN_BAR, MIN_BAR]);
  });

  it('without a known noise floor uses -60 dBFS', () => {
    assert.deepEqual(waveHeights([-20], { floorDb: null }), [1]);
  });
});

describe('wave buffer', () => {
  it('starts as silence, one bar per slice of frames, oldest first', () => {
    const wave = createWaveBuffer({ bars: 3, framesPerBar: 2 });
    assert.deepEqual(wave.levels(), [null, null, null]);
    wave.push(1, -50);
    wave.push(2, -30); // the loudest of the slice wins
    wave.push(3, -40);
    assert.deepEqual(wave.levels(), [null, -30, -40]);
  });

  it('ignores a frame it already has (the same analysis read twice)', () => {
    const wave = createWaveBuffer({ bars: 2, framesPerBar: 1 });
    wave.push(1, -30);
    wave.push(1, -30);
    assert.deepEqual(wave.levels(), [null, -30]);
  });

  it('keeps only the latest bars and can be cleared', () => {
    const wave = createWaveBuffer({ bars: 2, framesPerBar: 1 });
    for (let t = 1; t <= 5; t++) wave.push(t, -60 + t);
    assert.deepEqual(wave.levels(), [-56, -55]);
    wave.clear();
    assert.deepEqual(wave.levels(), [null, null]);
    wave.push(1, -30); // after clearing, an earlier timestamp counts again
    assert.deepEqual(wave.levels(), [null, -30]);
  });
});
