// Functional case rule CASE_FUNC_v0.1 (protocol decision 5): a case is a workday with relevant
// fatigue at the end (EVA post − pre ≥ threshold) that is not recovered the next morning (EVA
// next morning − pre ≥ half of that rise). It never uses the dose.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { CASE_FUNC, OUTCOMES, outcomeCase, outcomeValue } from '../src/stats/outcomes.js';

const day = (pre, post, next, extra = {}) => ({
  id: 'w1',
  fatigue: { pre, post, ...(next === undefined ? {} : { recovery: [{ slot: 'NEXT', at: '2026-12-08T07:00:00.000Z', minutes: 900, value: next }] }) },
  doses: { none: 1 },
  ...extra,
});

describe('CASE_FUNC_v0.1', () => {
  it('is versioned, provisional and a primary outcome with its own threshold', () => {
    assert.equal(CASE_FUNC.id, 'CASE_FUNC_v0.1');
    assert.equal(CASE_FUNC.status, 'provisional');
    assert.equal(CASE_FUNC.residualShare, 0.5);
    assert.equal(OUTCOMES.caseFunc.role, 'primary');
    assert.equal(OUTCOMES.caseFunc.thresholdKey, 'funcThreshold');
    assert.equal(OUTCOMES.caseFunc.defaultThreshold, 20);
  });

  it('the value is the fatigue left the next morning: EVA next morning − pre', () => {
    assert.equal(outcomeValue(day(10, 50, 35), 'caseFunc'), 25);
    assert.ok(Number.isNaN(outcomeValue(day(10, 50), 'caseFunc')), 'no next-morning point');
    assert.ok(Number.isNaN(outcomeValue(day(null, 50, 35), 'caseFunc')), 'no pre');
  });

  it('a case: rose by the threshold and kept at least half of the rise the next morning', () => {
    assert.equal(outcomeCase(day(10, 50, 35), 'caseFunc', 20), 1, 'rose 40, kept 25');
    assert.equal(outcomeCase(day(10, 50, 30), 'caseFunc', 20), 1, 'kept exactly half');
    assert.equal(outcomeCase(day(10, 30, 20), 'caseFunc', 20), 1, 'rose exactly the threshold');
  });

  it('a control: recovered the next morning, or did not rise by the threshold', () => {
    assert.equal(outcomeCase(day(10, 50, 15), 'caseFunc', 20), 0, 'recovered');
    assert.equal(outcomeCase(day(10, 29, 29), 'caseFunc', 20), 0, 'rose 19 < 20');
    assert.equal(outcomeCase(day(10, 25), 'caseFunc', 20), 0, 'no rise needs no next morning');
  });

  it('unknown: no pre or post, or a relevant rise without the next morning', () => {
    assert.equal(outcomeCase(day(null, 50, 40), 'caseFunc', 20), null);
    assert.equal(outcomeCase(day(10, null, 40), 'caseFunc', 20), null);
    assert.equal(outcomeCase(day(10, 50), 'caseFunc', 20), null);
  });

  it('only the next-morning point counts, not the earlier recovery times', () => {
    const w = day(10, 50, undefined);
    w.fatigue.recovery = [{ slot: 'R120', at: '2026-12-07T20:00:00.000Z', minutes: 120, value: 45 }];
    assert.equal(outcomeCase(w, 'caseFunc', 20), null);
  });

  it('does not depend on the dose', () => {
    assert.equal(outcomeCase(day(10, 50, 35, { doses: { none: 0 } }), 'caseFunc', 20), outcomeCase(day(10, 50, 35, { doses: { none: 1e9 } }), 'caseFunc', 20));
  });

  it('the threshold changes the rise required', () => {
    assert.equal(outcomeCase(day(10, 50, 35), 'caseFunc', 50), 0);
  });
});
