// Protocol decision 4: ΔF is the primary outcome; AUC_F, T90, ΔE (effort, Borg CR10) and ΔCPPS
// (acoustic change of the sustained /a/) are secondary. ΔE and ΔCPPS come from data each workday
// already has; their case thresholds are provisional, like the others.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { OUTCOMES, outcomeCase, outcomeValue } from '../src/stats/outcomes.js';

const w = (assessment) => ({ fatigue: { pre: 10, post: 40, recovery: [] }, assessment });
const results = (pre, post, extra = []) => [
  { timepoint: 'PRE', task: 'VOWEL', cpps: pre }, { timepoint: 'POST', task: 'VOWEL', cpps: post },
  { timepoint: 'PRE', task: 'SPEECH', cpps: 50 }, { timepoint: 'POST', task: 'SPEECH', cpps: 0 }, ...extra,
];

describe('secondary outcomes ΔE and ΔCPPS (decision 4)', () => {
  it('ΔF is the primary outcome and the others are secondary', () => {
    assert.equal(OUTCOMES.deltaF.role, 'primary');
    for (const k of ['aucF', 't90', 'deltaE', 'deltaCpps']) assert.equal(OUTCOMES[k].role, 'secondary', k);
  });

  it('ΔE is the Borg CR10 effort after minus before', () => {
    assert.equal(outcomeValue(w({ effortBorg: { pre: 1, post: 4 } }), 'deltaE'), 3);
    assert.ok(Number.isNaN(outcomeValue(w({ effortBorg: { pre: null, post: 4 } }), 'deltaE')));
    assert.ok(Number.isNaN(outcomeValue(w(null), 'deltaE')));
    assert.equal(outcomeCase(w({ effortBorg: { pre: 1, post: 3 } }), 'deltaE', 2), 1);
    assert.equal(outcomeCase(w({ effortBorg: { pre: 1, post: 2 } }), 'deltaE', 2), 0);
  });

  it('ΔCPPS is the CPPS of the sustained /a/ after minus before; a case is a drop of at least the threshold', () => {
    assert.ok(Math.abs(outcomeValue(w({ results: results(12.5, 10.9) }), 'deltaCpps') - -1.6) < 1e-12, 'the vowel, not the reading');
    assert.ok(Number.isNaN(outcomeValue(w({ results: results(12.5, null) }), 'deltaCpps')));
    assert.ok(Number.isNaN(outcomeValue(w({ results: [] }), 'deltaCpps')));
    assert.equal(outcomeCase(w({ results: results(12.5, 11.5) }), 'deltaCpps', 1), 1, '−1 dB');
    assert.equal(outcomeCase(w({ results: results(12.5, 11.6) }), 'deltaCpps', 1), 0);
    assert.equal(outcomeCase(w({ results: results(12.5, 14) }), 'deltaCpps', 1), 0, 'a rise is no case');
    assert.match(OUTCOMES.deltaCpps.caseText(1), /≤ −1/);
  });

  it('the earlier outcomes keep their values and rules', () => {
    assert.equal(outcomeValue(w(null), 'deltaF'), 30);
    assert.equal(outcomeCase(w(null), 'deltaF', 20), 1);
    assert.equal(OUTCOMES.deltaF.defaultThreshold, 20);
  });
});
