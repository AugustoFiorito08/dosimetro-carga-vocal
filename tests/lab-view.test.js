// Analítica with the «Laboratorio» button (odd/tasks/modo-laboratorio.md, S4-S5).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { generateDemoWorkdays } from '../src/store/demo-data.js';
import { analyticsSample, labSearchBody, labSearchKey, renderAnalytics, reportFile } from '../src/ui/boards/views.js';

// Demo workdays, the first four of eight persons tagged as laboratory sessions A-D.
const demo = generateDemoWorkdays({ seed: 6 });
const persons = [...new Set(demo.map((w) => w.participantId))].slice(0, 8);
const labIds = new Set();
const days = demo.map((w) => {
  if (!persons.includes(w.participantId)) return w;
  const done = demo.filter((x) => x.participantId === w.participantId && labIds.has(x.id)).length;
  if (done >= 4) return w;
  labIds.add(w.id);
  return { ...w, protocol: { mode: 'lab', condition: 'ABCD'[done] } };
});
const render = (state) => { const root = { innerHTML: '' }; renderAnalytics(root, days, { dose: 'none', caseThreshold: 20, ...state }); return root.innerHTML; };

describe('laboratory sample', () => {
  it('with the button on: every laboratory session and nothing else; off: the field without them', () => {
    const lab = analyticsSample(days, { lab: true });
    assert.equal(lab.rule, 'lab');
    assert.equal(lab.workdays.length, 32);
    assert.ok(lab.workdays.every((w) => w.protocol?.mode === 'lab'));
    assert.ok(analyticsSample(days, { sampling: 'all' }).workdays.every((w) => !w.protocol), 'the field analysis leaves the laboratory out');
  });
});

describe('Analítica «Laboratorio»', () => {
  it('a button turns it on and off', () => {
    assert.match(render({}), /<button type="button" class="btn" data-action="lab-toggle" aria-pressed="false">Laboratorio<\/button>/);
    assert.match(render({ lab: true }), /data-action="lab-toggle" aria-pressed="true">Salir de Laboratorio<\/button>/);
  });

  it('without laboratory sessions: says so and keeps the button to go back to the field', () => {
    const field = days.filter((w) => !w.protocol);
    const root = { innerHTML: '' };
    renderAnalytics(root, field, { dose: 'none', lab: true });
    assert.match(root.innerHTML, /data-action="lab-toggle" aria-pressed="true">Salir de Laboratorio<\/button>/);
    assert.match(root.innerHTML, /Todavía no hay sesiones de laboratorio/);
    assert.doesNotMatch(root.innerHTML, /Ninguna persona tiene una jornada válida/);
    const invalid = { innerHTML: '' };
    renderAnalytics(invalid, field.map((w) => ({ ...w, validRatio: 0.5 })), { dose: 'none' });
    assert.match(invalid.innerHTML, /Ninguna persona tiene una jornada válida/);
    assert.match(invalid.innerHTML, /data-action="lab-toggle" aria-pressed="false">Laboratorio<\/button>/, 'the button is there too');
  });

  it('shows the conditions within each person, the within-person model search and β from the recovery', () => {
    const html = render({ lab: true });
    for (const text of ['Laboratorio: condiciones dentro de cada persona', 'Búsqueda del modelo en laboratorio (exploratoria)', 'β por la curva de recuperación', 'data-lab-search', 'Sesiones (n)']) assert.ok(html.includes(text), text);
    assert.match(html, /<th scope="row">B<\/th>/);
    assert.doesNotMatch(html, /data-model-search/, 'the field search is for the field');
    assert.doesNotMatch(render({}), /data-lab-search|condiciones dentro de cada persona/);
  });

  it('the lab search panel: waiting, insufficient, and a model with its β', () => {
    assert.match(labSearchBody(null), /Preparando la búsqueda/);
    assert.match(labSearchBody({ result: { status: 'insufficient', outcome: 'deltaF', sessions: 4, persons: 1, missing: { persons: 5 }, settings: {} } }), /faltan 5 personas/);
    const chosen = { id: 'b120-l1-f5', label: 'β = 1/120 s⁻¹ · recta (como D_L) · f(1/β) = 5', complexity: 2, params: { beta1: 1 / 120, lambda: 1, c: 4 / 120, fStar: 5 }, mse: 2, slope: 25 };
    const html = labSearchBody({ result: { status: 'stable', outcome: 'deltaF', sessions: 48, persons: 12, settings: { bootstrap: 200, stage: 'p = 1, K = ∞, w = 1' }, chosen, d0: { ...chosen, id: 'none', label: 'D0 · sin memoria', params: null, mse: 20 }, gain: { delta: 18, ci: [15, 29] }, stability: { share: 0.85, bootstrap: 200 }, beta: { value: 1 / 120, ci: [1 / 300, 1 / 60], resamplesWithMemory: 200 }, ranking: [chosen] } });
    assert.match(html, /Candidato estable/);
    assert.match(html, /β = 1\/120 s⁻¹ \(τ = 2 min\)/);
    assert.match(html, /IC 95 %: 1\/300 s⁻¹ a 1\/60 s⁻¹/);
    assert.notEqual(labSearchKey(days, 'deltaF'), labSearchKey(days, 'deltaE'));
  });

  it('the report records the laboratory sample', () => {
    const report = JSON.parse(reportFile(days, { dose: 'none', lab: true }, new Date(0)).text);
    assert.equal(report.dataset.sampling.rule, 'lab');
    assert.equal(report.dataset.sessions, 32);
  });
});
