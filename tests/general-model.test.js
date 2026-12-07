// General nested dose model (odd/tasks/busqueda-modelo.md, S1): one equation whose special
// cases are exactly the five models of the engine.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_MODEL_PARAMS as E, memoryFunctions } from '../src/math/dose-models.js';
import { anchoredStrength, generalDose, generalF } from '../src/math/general-model.js';
import { recomputeDoses } from '../src/stats/dose-recompute.js';

const H = [0, 0.5, 1, 7, 42, 120, 300, 900, 2400];
const close = (a, b, label) => assert.ok(Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b)), `${label}: ${a} vs ${b}`);

describe('general f(H): the five models are special cases', () => {
  it('D0: no memory strength gives f = 1 at any shape', () => {
    for (const lambda of [0, 0.5, 1]) for (const h of H) assert.equal(generalF(h, { c: 0, p: 2, K: 50, lambda }), 1);
  });

  it('D_L: λ = 1, p = 1, K = ∞, with c = α_L', () => {
    for (const h of H) close(generalF(h, { c: E.alphaL, p: 1, K: Infinity, lambda: 1 }), memoryFunctions.linear(h, E), `h=${h}`);
  });

  it('D_P: λ = 1, K = ∞, with c = a / H_ref^p', () => {
    for (const h of H) close(generalF(h, { c: E.a / E.hRef ** E.p, p: E.p, K: Infinity, lambda: 1 }), memoryFunctions.power(h, E), `h=${h}`);
  });

  it('D_E: λ = 0, p = 1, K = ∞, with c = α_E', () => {
    for (const h of H) close(generalF(h, { c: E.alphaE, p: 1, K: Infinity, lambda: 0 }), memoryFunctions.exponential(h, E), `h=${h}`);
  });

  it('D_S: λ = 1, p = 1, with c = A / K_H and K = K_H', () => {
    for (const h of H) close(generalF(h, { c: E.A / E.kH, p: 1, K: E.kH, lambda: 1 }), memoryFunctions.saturating(h, E), `h=${h}`);
  });

  it('f(0) = 1 always, and λ near 0 meets the exponential without a jump', () => {
    for (const lambda of [0, 1e-12, 0.3, 1, 2]) assert.equal(generalF(0, { c: 0.01, p: 1.5, K: 100, lambda }), 1);
    close(generalF(300, { c: 0.003, p: 1, K: Infinity, lambda: 1e-10 }), Math.exp(0.9), 'λ → 0');
  });

  it('refuses a negative λ, c or w outside 0-1, and a non-positive p or K', () => {
    assert.throws(() => generalF(1, { c: 0.01, p: 1, K: Infinity, lambda: -0.1 }), /lambda/);
    assert.throws(() => generalF(1, { c: -0.01, p: 1, K: Infinity, lambda: 1 }), /\bc\b/);
    assert.throws(() => generalF(1, { c: 0.01, p: 0, K: Infinity, lambda: 1 }), /\bp\b/);
    assert.throws(() => generalF(1, { c: 0.01, p: 1, K: 0, lambda: 1 }), /\bK\b/);
    assert.throws(() => generalDose({ phonation: [1], f0I: [1] }, { beta1: 0.01, w: 1.5, c: 0, p: 1, K: Infinity, lambda: 1 }), /\bw\b/);
  });
});

describe('the anchored strength c: f(1/β) = f*', () => {
  it('holds for every λ', () => {
    for (const lambda of [0, 0.5, 1]) {
      for (const beta of [1 / 60, 1 / 300, 1 / 3600]) {
        for (const fStar of [1.25, 2, 5]) {
          const c = anchoredStrength({ beta, lambda, fStar });
          close(generalF(1 / beta, { c, p: 1, K: Infinity, lambda }), fStar, `λ=${lambda} β=${beta} f*=${fStar}`);
        }
      }
    }
  });

  it('gives the engine anchors back: α_L and α_E at β = 1/300 and f* = 2', () => {
    close(anchoredStrength({ beta: E.beta, lambda: 1, fStar: 2 }), E.alphaL, 'α_L');
    close(anchoredStrength({ beta: E.beta, lambda: 0, fStar: 2 }), E.alphaE, 'α_E');
  });
});

describe('general dose from a per-second series', () => {
  const series = { phonation: [1, 1, 0.5, 0, 0, 1, 0.8, 0, 1, 1, 1, 0.2], f0I: [2, 3, 2.5, 0, 0, 4, 3, 0, 2, 2, 5, 1] };

  it('with one state (w = 1) it equals the engine recomputation of D_L and D_E', () => {
    const lin = generalDose(series, { beta1: E.beta, w: 1, c: E.alphaL, p: 1, K: Infinity, lambda: 1 });
    const exp = generalDose(series, { beta1: E.beta, w: 1, c: E.alphaE, p: 1, K: Infinity, lambda: 0 });
    const engine = recomputeDoses(series, {});
    close(lin, engine.linear, 'D_L');
    close(exp, engine.exponential, 'D_E');
    close(generalDose(series, { beta1: E.beta, w: 1, c: 0, p: 1, K: Infinity, lambda: 1 }), engine.none, 'D0');
  });

  it('two states: w = 0 uses only β₂, and equal rates give the single state', () => {
    const shape = { c: 0.01, p: 1, K: Infinity, lambda: 1 };
    close(generalDose(series, { ...shape, beta1: 0.5, beta2: 0.002, w: 0 }), generalDose(series, { ...shape, beta1: 0.002, w: 1 }), 'w = 0');
    close(generalDose(series, { ...shape, beta1: 0.01, beta2: 0.01, w: 0.3 }), generalDose(series, { ...shape, beta1: 0.01, w: 1 }), 'β₁ = β₂');
    const mixed = generalDose(series, { ...shape, beta1: 0.5, beta2: 0.002, w: 0.5 });
    const fast = generalDose(series, { ...shape, beta1: 0.5, w: 1 });
    const slow = generalDose(series, { ...shape, beta1: 0.002, w: 1 });
    assert.ok(mixed > fast && mixed < slow, 'between the fast and the slow memory');
  });
});
