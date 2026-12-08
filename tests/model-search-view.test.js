// Panel of the automatic model and cut search in Analítica (odd/tasks/busqueda-modelo.md, S4-S6).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { generateDemoWorkdays } from '../src/store/demo-data.js';
import { analyticsSample, modelSearchBody, renderAnalytics, reportFile, searchKey } from '../src/ui/boards/views.js';

const days = generateDemoWorkdays({ seed: 4 }).slice(0, 60);
const sample = analyticsSample(days, {}).workdays; // the search runs on the one-per-person sample
const render = (state) => { const root = { innerHTML: '' }; renderAnalytics(root, days, { dose: 'none', ...state }); return root.innerHTML; };
const settings = { caseRule: 'CASE_FUNC_v0.1', threshold: 20, folds: 5, bootstrap: 200, seed: 2026, stage: 'p = 1, K = ∞, w = 1' };
const model = (id, label, params, auc) => ({ id, label, complexity: params ? 2 : 0, params, cvLoss: 0.5, auc, aucCi: [auc - 0.05, auc + 0.05] });
const found = (status) => ({
  status, n: 120, persons: 24, cases: 40, controls: 80, settings, curvedAllowed: true,
  chosen: model('b120-l1-f3', 'β = 1/120 s⁻¹ · recta (como D_L) · f(1/β) = 3', { beta1: 1 / 120, w: 1, c: 2 / 120, p: 1, K: Infinity, lambda: 1, fStar: 3 }, 0.81),
  d0: model('none', 'D0 · sin memoria', null, 0.7),
  gain: { delta: 0.05, ci: [0.02, 0.08] }, stability: { share: status === 'stable' ? 0.82 : 0.4, bootstrap: 200 },
  cut: { model: status === 'no-gain' ? 'none' : 'b120-l1-f3', c1: 52000, c1Ci: [47000, 58000], c2: 71000, c2Ci: [64000, 80000], sensitivity: 0.7, specificity: 0.8 },
  ranking: [model('b120-l1-f3', 'β = 1/120 s⁻¹ · recta (como D_L) · f(1/β) = 3', { beta1: 1 / 120, lambda: 1, fStar: 3 }, 0.81)],
});

describe('model search panel', () => {
  it('is in Analítica, waiting for the search, and never changes the model in use', () => {
    const html = render({});
    assert.match(html, /Búsqueda automática del modelo y el corte \(exploratoria\)/);
    assert.match(html, /<div data-model-search><p class="hint">Preparando la búsqueda/);
  });

  it('shows a cached result only for the same data and threshold', () => {
    const key = searchKey(sample, 20);
    assert.match(render({ modelSearch: { key, result: found('stable') } }), /Candidato estable/);
    assert.doesNotMatch(render({ modelSearch: { key: 'other:20', result: found('stable') } }), /Candidato estable/);
    assert.notEqual(searchKey(sample, 25), key);
    assert.notEqual(searchKey(sample.slice(1), 20), key);
  });

  it('progress while it runs', () => {
    assert.match(modelSearchBody({ progress: [30, 121] }), /30 de 121 modelos/);
  });

  it('says what is missing when the data are not enough', () => {
    const html = modelSearchBody({ result: { status: 'insufficient', n: 12, persons: 4, cases: 3, controls: 9, settings, missing: { persons: 6, cases: 17, controls: 11 } } });
    assert.match(html, /Datos insuficientes/);
    assert.match(html, /faltan 6 personas, 17 casos y 11 controles/);
  });

  it('no gain over D0: a memory model that does not beat D0 is not called a proposal', () => {
    const d0 = modelSearchBody({ result: { ...found('no-gain'), chosen: model('none', 'D0 · sin memoria', null, 0.7) } });
    assert.match(d0, /Sin diferencia con D0/);
    assert.match(d0, /<th scope="row">Modelo elegido<\/th>/);
    const memory = modelSearchBody({ result: found('no-gain') });
    assert.match(memory, /<th scope="row">Mejor modelo con memoria \(no supera a D0\)<\/th>/);
    assert.doesNotMatch(memory, /Modelo propuesto/);
    assert.match(modelSearchBody({ result: found('candidate') }), /<th scope="row">Modelo propuesto<\/th>/);
    assert.match(memory, /Corte C1 \(Youden\) sobre D0/);
    assert.match(memory, /coinciden con Niveles de acción si elegís Dosis D0 y Desenlace «Caso funcional»/);
    assert.match(modelSearchBody({ result: found('candidate') }), /Corte C1 \(Youden\) sobre el modelo propuesto/);
  });

  it('a candidate: the model, its parameters, the gain, the stability and the cuts with their CI', () => {
    const html = modelSearchBody({ result: found('candidate') });
    assert.match(html, /<strong>Candidato<\/strong>/);
    for (const text of ['β = 1/120 s⁻¹', 'λ = 1', 'AUC', '0,81', '0,7', 'Estabilidad', '40 %', 'C1', 'C2', 'CASE_FUNC_v0.1']) assert.ok(html.includes(text), text);
    assert.match(html, /Propone, no aplica/);
    assert.match(html, /MODEL_DK_v1\.0/);
  });

  it('the report carries the search when it was run on the same data', () => {
    const key = searchKey(sample, 20);
    const withSearch = JSON.parse(reportFile(days, { dose: 'none', modelSearch: { key, result: found('stable') } }, new Date(0)).text);
    assert.equal(withSearch.results.modelSearch.status, 'stable');
    assert.ok(withSearch.methods.modelSearch);
    const stale = JSON.parse(reportFile(days, { dose: 'none', modelSearch: { key: 'x:20', result: found('stable') } }, new Date(0)).text);
    assert.equal(stale.results.modelSearch, undefined);
  });
});
