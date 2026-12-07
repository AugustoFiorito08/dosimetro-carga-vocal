// Reproducible analysis report (document 09, FR-ICC-09/10, AC-ICC-08): every result carries
// the model version, the dataset fingerprint, the quality criteria and the methods, and the
// same dataset with the same model gives the same outputs.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { APP_VERSION } from '../src/app-config.js';
import { DEFAULT_MODEL_PARAMS } from '../src/math/dose-models.js';
import { generateDemoWorkdays } from '../src/store/demo-data.js';
import { MODEL, analysisReport, datasetFingerprint, modelFingerprint } from '../src/stats/analysis-report.js';
import { sessionIcc } from '../src/stats/icc.js';
import { CASE_FUNC, outcomeValue } from '../src/stats/outcomes.js';

const days = generateDemoWorkdays({ seed: 5 }).slice(0, 120);
const options = { dose: 'none', outcome: 'deltaF', threshold: 20, generatedAt: '2026-12-02T12:00:00.000Z' };
const shuffled = (list) => list.map((w, i) => [(i * 7919) % list.length, w]).sort((a, b) => a[0] - b[0]).map(([, w]) => w);

describe('dataset and model fingerprints', () => {
  it('the dataset fingerprint does not depend on the order of the workdays', () => {
    assert.match(datasetFingerprint(days), /^[0-9a-f]{16}$/);
    assert.equal(datasetFingerprint(shuffled(days)), datasetFingerprint(days));
  });

  it('changes when a measured or declared value changes, or a workday is added or removed', () => {
    const base = datasetFingerprint(days);
    const edited = days.map((w, i) => (i === 3 ? { ...w, fatigue: { ...w.fatigue, post: w.fatigue.post + 1 } } : w));
    assert.notEqual(datasetFingerprint(edited), base);
    assert.notEqual(datasetFingerprint(days.slice(1)), base);
  });

  it('the model fingerprint follows its parameters and the exponent q', () => {
    assert.equal(modelFingerprint(), modelFingerprint({ params: DEFAULT_MODEL_PARAMS, q: 2 }));
    assert.notEqual(modelFingerprint({ params: { ...DEFAULT_MODEL_PARAMS, beta: 0.004 } }), modelFingerprint());
    assert.notEqual(modelFingerprint({ q: 3 }), modelFingerprint());
    assert.equal(MODEL.q, 2);
  });
});

describe('analysis report', () => {
  it('records the versions, dataset, quality criteria, methods and limitations', () => {
    const r = analysisReport(days, options);
    assert.equal(r.format, 'vd-analytics-report/1');
    assert.equal(r.generatedAt, options.generatedAt);
    assert.equal(r.app.version, APP_VERSION);
    assert.equal(r.model.id, MODEL.id);
    assert.equal(r.model.fingerprint, modelFingerprint());
    assert.deepEqual(r.model.params, { ...DEFAULT_MODEL_PARAMS });
    assert.equal(r.dataset.fingerprint, datasetFingerprint(days));
    assert.equal(r.dataset.sessions, days.length);
    assert.equal(r.dataset.persons, new Set(days.map((w) => w.participantId)).size);
    assert.deepEqual(r.dataset.workdayIds, days.map((w) => w.id).sort());
    assert.match(r.quality.validRule, /0,9|90 %/);
    assert.ok(r.methods.icc && r.methods.doseResponse && r.methods.roc);
    assert.ok(r.limitations.length >= 3);
    assert.deepEqual(r.analysis, { dose: 'none', outcome: 'deltaF', threshold: 20 });
  });

  it('records the versioned functional case rule', () => {
    const r = analysisReport(days, { ...options, outcome: 'caseFunc' });
    assert.deepEqual(r.caseRule, { id: CASE_FUNC.id, status: 'provisional', residualShare: 0.5, rule: CASE_FUNC.rule });
    assert.equal(r.analysis.outcome, 'caseFunc');
    assert.ok(r.results.caseCurve.n > 0, 'the demo workdays have next-morning points');
  });

  it('carries the four ICC with their interval and variance components, as on screen', () => {
    const r = analysisReport(days, options);
    assert.deepEqual(Object.keys(r.results.icc), ['dk', 'deltaF', 't90', 'aucF']);
    const expected = sessionIcc(days.map((w) => ({ person: w.participantId, value: outcomeValue(w, 'deltaF') })));
    const got = r.results.icc.deltaF;
    for (const key of ['icc', 'ci', 'varBetween', 'varWithin', 'persons', 'sessions']) assert.deepEqual(got[key], expected[key], key);
  });

  it('carries the dose-response, ROC and Youden results', () => {
    const { doseResponse, roc, youden } = analysisReport(days, options).results;
    assert.ok(Number.isFinite(doseResponse.slope) && Number.isFinite(doseResponse.spearman));
    assert.equal(typeof doseResponse.band, 'undefined', 'only data, no functions');
    assert.ok(roc.none.auc > 0 && roc.none.ci.length === 2);
    assert.equal('points' in roc.none, false, 'the curve points stay out of the report');
    assert.ok(youden === null || Number.isFinite(youden.threshold));
    const curve = analysisReport(days, options).results.caseCurve;
    assert.ok(Number.isFinite(curve.slope) && Number.isFinite(curve.intercept) && curve.n > 0);
    assert.equal(curve.bins.length, 10);
    assert.ok(curve.bins.every((b) => b.n >= b.cases && b.pct >= 0 && b.pct <= 1));
    assert.equal('band' in curve, false, 'only data, no functions');
  });

  it('the same dataset and model reproduce the same results, in any order (AC-ICC-08)', () => {
    const a = analysisReport(days, options);
    const b = analysisReport(shuffled(days), { ...options, generatedAt: '2027-01-01T00:00:00.000Z' });
    assert.deepEqual({ ...b, generatedAt: a.generatedAt }, a);
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(a)));
  });

  it('never includes names, audio or frames', () => {
    const text = JSON.stringify(analysisReport(days, options));
    for (const bad of ['"name"', 'audio', 'frames', 'perSecond']) assert.ok(!text.includes(bad), bad);
  });
});
