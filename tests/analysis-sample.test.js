// One workday per person in Analítica: the first valid one (validRatio ≥ 0,9), so nobody counts
// more than once in the statistics.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { firstValidPerPerson } from '../src/stats/analysis-sample.js';
import { generateDemoWorkdays } from '../src/store/demo-data.js';
import { analyticsSample, renderAnalytics, reportFile, searchKey } from '../src/ui/boards/views.js';

const w = (id, person, startedAt, validRatio = 0.95) => ({ id, participantId: person, startedAt, validRatio });

describe('first valid workday per person', () => {
  const days = [
    w('b2', 'P-2', '2026-11-10T08:00:00.000Z'),
    w('a2', 'P-1', '2026-12-02T08:00:00.000Z'),
    w('a1', 'P-1', '2026-11-03T08:00:00.000Z'),
    w('c1', 'P-3', '2026-11-04T08:00:00.000Z', 0.5),
    w('c2', 'P-3', '2026-11-05T08:00:00.000Z'),
    w('d1', 'P-4', '2026-11-06T08:00:00.000Z', 0.7),
  ];

  it('keeps the earliest valid workday of each person, whatever the input order', () => {
    const r = firstValidPerPerson(days);
    assert.deepEqual(r.workdays.map((x) => x.id), ['a1', 'c2', 'b2']);
    assert.deepEqual(firstValidPerPerson([...days].reverse()).workdays.map((x) => x.id), ['a1', 'c2', 'b2']);
  });

  it('an earlier workday that is not valid is skipped, and a person without a valid one is left out', () => {
    const r = firstValidPerPerson(days);
    assert.equal(r.workdays.find((x) => x.participantId === 'P-3').id, 'c2');
    assert.ok(!r.workdays.some((x) => x.participantId === 'P-4'));
    assert.deepEqual({ repeats: r.repeats, notValid: r.notValid, personsWithoutValid: r.personsWithoutValid }, { repeats: 1, notValid: 2, personsWithoutValid: 1 });
  });

  it('ties at the same start are broken by the workday id', () => {
    const r = firstValidPerPerson([w('z', 'P-1', '2026-11-03T08:00:00.000Z'), w('y', 'P-1', '2026-11-03T08:00:00.000Z')]);
    assert.deepEqual(r.workdays.map((x) => x.id), ['y']);
  });
});

describe('Analítica uses one workday per person by default', () => {
  const all = generateDemoWorkdays({ seed: 4 }).slice(0, 200);
  const persons = new Set(all.filter((x) => x.validRatio >= 0.9).map((x) => x.participantId)).size;
  const render = (state) => { const root = { innerHTML: '' }; renderAnalytics(root, all, { dose: 'none', ...state }); return root.innerHTML; };

  it('the sample is the first valid workday per person unless «all» is chosen', () => {
    assert.equal(analyticsSample(all, {}).workdays.length, persons);
    assert.equal(analyticsSample(all, { sampling: 'all' }).workdays.length, all.length);
  });

  it('the screen counts one session per person and says what was left out', () => {
    const html = render({});
    assert.match(html, /<select data-filter="sampling"><option value="first" selected>Una jornada por persona \(la primera válida\)<\/option><option value="all">Todas las jornadas<\/option><\/select>/);
    assert.match(html, new RegExp(`<h3>Sesiones \\(n\\)</h3><p class="value">${persons}</p>`));
    assert.match(html, /de 200 recibidas/);
    assert.match(render({ sampling: 'all' }), /<h3>Sesiones \(n\)<\/h3><p class="value">200<\/p>/);
    assert.match(html, /con una jornada por persona quedan vacíos/, 'the ICC and within-person panels say why they are empty');
    assert.match(html, /Calculados con D0 · sin memoria \(comparador\) y el caso «ΔEVA ≥ 20», una jornada por persona\./, 'Niveles de acción say their dose, case and sample');
    assert.doesNotMatch(render({ sampling: 'all' }), /con una jornada por persona quedan vacíos/);
  });

  it('the report and the automatic search use the same sample', () => {
    const report = JSON.parse(reportFile(all, { dose: 'none' }, new Date(0)).text);
    assert.equal(report.dataset.sessions, persons);
    assert.equal(report.dataset.sampling.rule, 'first-valid-per-person');
    assert.equal(report.dataset.sampling.received, 200);
    assert.equal(JSON.parse(reportFile(all, { dose: 'none', sampling: 'all' }, new Date(0)).text).dataset.sampling.rule, 'all');
    assert.ok(report.limitations.some((l) => l.includes('una jornada por persona')));
    assert.ok(!report.limitations.some((l) => l.startsWith('La regresión y las ROC')), 'no longer treated as independent repeats');
    assert.notEqual(searchKey(analyticsSample(all, {}).workdays, 20), searchKey(all, 20));
  });
});
