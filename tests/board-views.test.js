import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_MODEL_PARAMS } from '../src/math/dose-models.js';
import { generateDemoWorkdays, withDemoWorkTime } from '../src/store/demo-data.js';
import { directorSummary } from '../src/stats/director-summary.js';
import { RECOMPUTE_GROUPS, paramText, recomputeBody, recomputeState, renderAnalytics, renderDirector, renderTeacher, reportFile, summariesCsv } from '../src/ui/boards/views.js';
import { MODEL, datasetFingerprint, modelFingerprint } from '../src/stats/analysis-report.js';

const days = withDemoWorkTime(generateDemoWorkdays({ seed: 3 }));
// These tests check the Analítica panels over every workday received (repeated persons included,
// which the ICC and the within-person panels need): the default sample of one workday per person
// is covered in analysis-sample.test.js.
const render = (fn, data, state) => { const root = { innerHTML: '' }; fn(root, data, fn === renderAnalytics ? { sampling: 'all', ...state } : state); return root.innerHTML; };
const clean = (html) => {
  for (const bad of ['NaN', 'undefined', '[object']) assert.ok(!html.includes(bad), `found "${bad}"`);
};

describe('dashboard views', () => {
  it('Mi jornada shows KPIs, timeline, rate and events of the selected teacher', () => {
    const state = { dose: 'none' };
    const html = render(renderTeacher, days, state);
    for (const text of ['Fonación', 'Tiempo observado', 'Dosis acumulada', 'Tasa de acumulación', 'Valores provisionales']) assert.ok(html.includes(text), text);
    for (const gone of ['Eventos de la jornada', 'Sin eventos registrados']) assert.ok(!html.includes(gone), `${gone} was removed`);
    const w = days.find((x) => x.id === state.workdayId);
    assert.ok(w.events.length > 0, 'the workday has events');
    for (const label of ['Fonación sostenida', 'Llamado de atención', 'Actividad grupal', 'Explicación']) assert.ok(!html.includes(label), `no event mark: ${label}`);
    assert.ok(state.participant && state.workdayId);
    clean(html);
  });

  it('Mi jornada shows the conventional doses D_t (s) and D_c (cycles) of the selected workday', () => {
    const state = { dose: 'none' };
    const html = render(renderTeacher, days, state);
    const w = days.find((x) => x.id === state.workdayId);
    assert.ok(w.doses.time > 0 && w.doses.cycle > 0);
    assert.ok(html.includes(`<h3>Dosis de tiempo</h3><p class="value">${w.doses.time.toLocaleString('es-AR', { maximumFractionDigits: 0 })} <small>s</small></p>`), 'D_t card');
    assert.ok(html.includes('D<sub>t</sub> = Σ Φ·Δt') && html.includes('D<sub>c</sub> = Σ Φ·F0·Δt'), 'formulas');
    assert.match(html, /<h3>Dosis de ciclos<\/h3><p class="value">[^<]+ <small>ciclos<\/small><\/p>/);
    clean(html);
  });

  it('Mi jornada breaks the dose into time, F0, intensity and memory against the habitual range', () => {
    const state = { dose: 'linear' };
    const html = render(renderTeacher, days, state);
    for (const text of ['Desglose de la dosis', 'Tiempo de fonación', 'Frecuencia media', 'Intensidad media', 'Peso de la carga reciente', 'Tu habitual (P25–P75)', 'no que sea la causa de la fatiga']) assert.ok(html.includes(text), text);
    assert.equal((html.match(/data-factor="/g) ?? []).length, 4);
    clean(html);
    const own = days.filter((w) => w.participantId === state.participant).map((w) => ({ ...w, units: 'normalized' }));
    assert.match(render(renderTeacher, own, { ...state }), /×[\d,]+ de tu voz normal \([+−-]?[\d,]+ dB\)/);
    const d0 = render(renderTeacher, days, { dose: 'none' });
    assert.match(d0, /data-factor="memory" data-status="not-applicable"/);
  });

  it('Mi jornada shows the vocal velocity V_v = D / T_j in u/min with the work time and coverage', () => {
    const state = { dose: 'linear' };
    const html = render(renderTeacher, days, state);
    const w = days.find((x) => x.id === state.workdayId);
    assert.ok(html.includes('<h3>Velocidad vocal</h3>'));
    const ok = w.durationS / w.workTimeS >= 0.8;
    assert.ok(ok ? /u\/min<\/small>/.test(html) && html.includes('medida en un') : html.includes('la medición cubre'));
    const noSchedule = render(renderTeacher, days.map(({ workTimeS, ...x }) => x), { dose: 'linear' });
    assert.ok(noSchedule.includes('sin horario cargado para ese día'));
    clean(html);
  });

  it('Analítica draws the % of cases along V_v and compares the dose with the velocity', () => {
    const dose = render(renderAnalytics, days, { dose: 'none' });
    assert.ok(dose.includes('Curva dosis-respuesta'));
    const html = render(renderAnalytics, days, { dose: 'none', axis: 'velocity' });
    for (const text of ['Curva velocidad vocal-respuesta', 'Eje de la curva', '¿Dosis o velocidad vocal?', 'Log-loss fuera de muestra', 'Quedan afuera']) assert.ok(html.includes(text), text);
    assert.equal((html.match(/data-velocity-model="/g) ?? []).length, 3);
    clean(html);
  });

  it('Dirección shows aggregates only: the heat map, classroom table and no teacher code', () => {
    const state = { dose: 'exponential', caseThreshold: 20 };
    const html = render(renderDirector, directorSummary(days, state), state);
    for (const text of ['Mapa de carga por sector', 'Carga vocal por sector', 'Distribución de fatiga', 'Evolución semanal', 'solo grupos de 3 participantes o más']) assert.ok(html.includes(text), text);
    assert.ok(!/P-\d{4}/.test(html), 'no teacher code');
    for (const gone of ['Jornada de un docente', 'Docentes con fatiga prejornada elevada']) assert.ok(!html.includes(gone), gone);
    clean(html);
  });

  it('Dirección withholds aggregates when fewer than 3 teachers are in view', () => {
    const one = days.filter((w) => w.participantId === days[0].participantId);
    const html = render(renderDirector, directorSummary(one, { dose: 'none', caseThreshold: 20 }), { dose: 'none', caseThreshold: 20 });
    assert.match(html, /por privacidad no se muestran agregados/);
    assert.ok(!html.includes('Mapa de carga por sector'));
  });

  it('Analítica shows KPIs, distributions, dose-response, ROC with AUC table, Youden metrics and action levels', () => {
    const html = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    for (const text of ['Personas (N)', 'Sesiones (n)', 'Lugares de trabajo (J)', 'mediana por persona', 'Dónde está la variabilidad', 'σ² entre personas', 'σ² intra persona', 'no es un indicador de riesgo', 'Distribución de', 'Curva dosis-respuesta', 'Curvas ROC', 'AUC (IC 95 %)', 'corte de Youden', 'Niveles de acción', 'Sensibilidad']) assert.ok(html.includes(text), text);
    clean(html);
  });

  it('Analítica shows one ICC row per indicator: the chosen dose, ΔF, T90 and AUC_F', () => {
    const html = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    const table = html.match(/<h2>Dónde está la variabilidad[\s\S]*?<\/section>/)[0];
    assert.equal((table.match(/<tr class="icc-row">/g) ?? []).length, 4);
    for (const text of ['ΔF', 'T₉₀', 'AUC_F']) assert.ok(table.includes(text), text);
    assert.match(table, /\d,\d+ <span class="ci">\(\d,\d+–\d,\d+\)<\/span>/, 'an ICC with its interval');
  });

  it('Analítica names the model and the dataset of its results and exports them (FR-ICC-09/10)', () => {
    const html = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    for (const text of [MODEL.id, modelFingerprint(), datasetFingerprint(days), 'data-action="export-report"', 'Exportar informe (JSON)']) assert.ok(html.includes(text), text);
    const file = reportFile(days, { sampling: 'all', dose: 'none', outcome: 'aucF', aucThreshold: 30 }, new Date('2026-12-02T12:00:00Z'));
    const report = JSON.parse(file.text);
    assert.deepEqual(report.analysis, { dose: 'none', outcome: 'aucF', threshold: 30 });
    assert.equal(report.generatedAt, '2026-12-02T12:00:00.000Z');
    assert.equal(file.name, `informe_analitica_${datasetFingerprint(days)}.json`);
    assert.deepEqual(JSON.parse(reportFile(days, { sampling: 'all', dose: 'none' }, new Date(0)).text).analysis, { dose: 'none', outcome: 'deltaF', threshold: 20 }, 'defaults as on screen');
  });

  it('Analítica shows the weekly profile by weekday or by day sequence (FR-ICC-05, AC-ICC-06)', () => {
    const html = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    const panel = html.match(/<h2>Perfil semanal[\s\S]*?<\/section>/)[0];
    for (const text of ['Lunes', 'Viernes', 'PRE', 'ΔF', 'T₉₀', 'AUC_F', 'intra', 'data-filter="weeklyBy"']) assert.ok(panel.includes(text), text);
    assert.equal((panel.match(/<tr class="week-row">/g) ?? []).length, 5);
    const bySequence = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20, weeklyBy: 'sequence' }).match(/<h2>Perfil semanal[\s\S]*?<\/section>/)[0];
    assert.ok(bySequence.includes('1.º día') && !bySequence.includes('Lunes'));
    assert.ok(!/intra [−+]0\)/.test(panel + bySequence), 'a difference that rounds to zero reads 0, without sign');
    clean(bySequence);
  });

  it('Analítica splits the dose-response into within-person and between-person (FR-ICC-04, AC-ICC-03)', () => {
    const html = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    const panel = html.match(/<h2>Dentro de cada persona y entre personas[\s\S]*?<\/section>/)[0];
    for (const text of ['Dentro de cada persona', 'Entre personas', 'IC 95 %', 'por cada', '<svg']) assert.ok(panel.includes(text), text);
    assert.equal((panel.match(/<span class="ci">/g) ?? []).length, 2);
    const report = JSON.parse(reportFile(days, { sampling: 'all', dose: 'none' }, new Date(0)).text);
    assert.ok(Number.isFinite(report.results.withinBetween.within.slope) && Number.isFinite(report.results.withinBetween.between.slope));
    assert.deepEqual(report.results.weeklyProfile.groups, ['mon', 'tue', 'wed', 'thu', 'fri']);
    assert.deepEqual(Object.keys(report.results.weeklyProfile.indicators), ['dk', 'pre', 'deltaF', 't90', 'aucF']);
  });

  it('the exported report is the same whatever the order of the workdays (AC-ICC-08)', () => {
    for (const weeklyBy of ['weekday', 'sequence']) {
      const state = { dose: 'none', outcome: 'deltaF', weeklyBy };
      assert.equal(reportFile([...days].reverse(), state, new Date(0)).text, reportFile(days, state, new Date(0)).text, weeklyBy);
    }
  });

  it('Analítica compares the daily reading with the stable reference (decision 2)', () => {
    const withBaseline = days.slice(0, 6).map((w, i) => ({ ...w, ownVoiceRef: { p50Dbfs: -30 + i }, ownVoiceBaseline: { levelDbfs: -31, cvPct: 3, spreadDb: 0.5, createdAt: '2026-11-01T12:00:00.000Z' } }));
    const html = render(renderAnalytics, [...withBaseline, ...days.slice(6)], { dose: 'none', caseThreshold: 20 });
    const panel = html.match(/<h2>Referencia diaria y estable[\s\S]*?<\/section>/)[0];
    assert.match(panel, /6 jornadas/);
    assert.match(panel, /más de 3 dB: 3/, 'differences +1..+6 dB: +4, +5 and +6 are over 3 dB');
    assert.ok(render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 }).includes('Ninguna jornada tiene referencia estable todavía'));
    assert.ok(html.includes('data-exact="reference"'), 'the exact recomputation can use the daily reference');
    const [head, row] = summariesCsv([withBaseline[2]]).trimEnd().split('\r\n');
    assert.match(head, /,own_voice_daily_dbfs,own_voice_baseline_dbfs,own_voice_daily_minus_baseline_db,work_activity,work_other,work_ciuo,protocol_mode,lab_condition$/);
    assert.match(row, /,-28,-31,3,,,,field,$/);
  });

  it('protocol decisions 3, 4 and 10 are visible in Analítica', () => {
    const html = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    assert.match(html, /Exploración fuera de MODEL_DK_v1\.0/, 'decision 3: q and A0 are exploration');
    assert.match(html, /<optgroup label="Primario"><option value="caseFunc">[^<]*<\/option><option value="deltaF" selected>/, 'decisions 4 and 5: the functional case and ΔF are primary, ΔF by default');
    assert.match(html, /<optgroup label="Secundarios">.*value="deltaE".*value="deltaCpps"/s);
    assert.match(html, /D0 \(comparador\)/, 'decision 10: D0 is the comparator');
    const report = JSON.parse(reportFile(days, { sampling: 'all', dose: 'none' }, new Date(0)).text);
    assert.equal(report.model.comparator, 'none');
    for (const outcome of ['deltaE', 'deltaCpps', 'caseFunc']) clean(render(renderAnalytics, days, { dose: 'none', outcome }));
    const funcHtml = render(renderAnalytics, days, { dose: 'none', outcome: 'caseFunc' });
    assert.match(funcHtml, /<option value="caseFunc" selected>/);
    assert.match(funcHtml, /tienen la fatiga de la mañana siguiente/);
    assert.match(funcHtml, /CASE_FUNC_v0\.1/);
  });

  it('the dose-response shows the % of cases along the dose: logistic curve, band and observed bands', () => {
    const html = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    const panel = html.match(/<h2>Curva dosis-respuesta[\s\S]*?<\/section>/)[0];
    assert.match(panel, /% de casos/);
    assert.match(panel, /class="band"/);
    assert.match(panel, /class="fit"/);
    assert.equal((panel.match(/<circle /g) ?? []).length, 10, 'ten bands of observed %');
    assert.match(panel, /regresión logística/);
    assert.match(panel, /R² = /, 'the continuous fit stays as a line of text');
  });

  it('the latest workdays are hidden by default behind a link, and stay open once opened', () => {
    const closed = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    assert.match(closed, /<details class="latest-workdays" data-latest>\s*<summary>Ver últimas jornadas recibidas<\/summary>/);
    assert.match(closed, /<details class="latest-workdays" data-latest>[\s\S]*<th>Sesión<\/th>[\s\S]*<\/details>/, 'the table is inside');
    assert.match(render(renderAnalytics, days, { dose: 'none', caseThreshold: 20, latestOpen: true }), /<details class="latest-workdays" data-latest open>/);
  });

  it('participation and the dose and outcome distributions are hidden by default behind a link', () => {
    const closed = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    assert.match(closed, /<details class="latest-workdays" data-distributions>\s*<summary>Ver participación y distribuciones<\/summary>/);
    const inside = closed.match(/<details class="latest-workdays" data-distributions>([\s\S]*?)<\/details>/)[1];
    for (const title of ['Evolución de la participación', 'Distribución de D0', 'Distribución de ΔF']) assert.ok(inside.includes(title), title);
    assert.match(render(renderAnalytics, days, { dose: 'none', caseThreshold: 20, distributionsOpen: true }), /<details class="latest-workdays" data-distributions open>/);
  });

  it('the ICC, the weekly profile and the within/between effects are hidden by default behind a link', () => {
    const closed = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    assert.match(closed, /<details class="latest-workdays" data-variability>\s*<summary>Ver variabilidad, perfil semanal y efectos dentro y entre personas<\/summary>/);
    const inside = closed.match(/<details class="latest-workdays" data-variability>([\s\S]*?)<\/details>/)[1];
    for (const title of ['Dónde está la variabilidad (ICC)', 'Perfil semanal', 'Dentro de cada persona y entre personas']) assert.ok(inside.includes(title), title);
    assert.match(render(renderAnalytics, days, { dose: 'none', caseThreshold: 20, variabilityOpen: true }), /<details class="latest-workdays" data-variability open>/);
  });

  it('the recomputation from the per-second series is hidden by default behind a link', () => {
    const closed = render(renderAnalytics, days, { dose: 'none', caseThreshold: 20 });
    assert.match(closed, /<details class="latest-workdays" data-recomputation>\s*<summary>Ver recálculo desde la serie por segundo<\/summary>/);
    const inside = closed.slice(closed.indexOf('data-recomputation>'));
    assert.ok(inside.indexOf('Recálculo desde la serie por segundo</h2>') > 0 && inside.indexOf('data-recompute-body') > 0, 'the panel and its body are inside');
    assert.match(render(renderAnalytics, days, { dose: 'none', caseThreshold: 20, recomputationOpen: true }), /<details class="latest-workdays" data-recomputation open>/);
  });

  it('empty datasets explain what to do', () => {
    assert.match(render(renderTeacher, [], { dose: 'none' }), /Guardar jornada/);
    assert.match(render(renderAnalytics, [], { dose: 'none', caseThreshold: 20 }), /Sin jornadas/);
  });

  it('summary CSV has one row per workday and no audio', () => {
    const csv = summariesCsv(days.slice(0, 5)).trimEnd().split('\r\n');
    assert.equal(csv.length, 6);
    assert.match(csv[0], /^id,participantId,schoolId,classroom,date/);
    assert.match(csv[0], /,units,.*,own_voice_ref_dbfs(,|$)/, 'units and the own-voice reference travel with each workday');
    const [row] = summariesCsv([{ ...days[0], units: 'normalized', ownVoiceRefDbfs: -31.5 }]).trimEnd().split('\r\n').slice(1);
    assert.match(row, /,normalized,.*,-31\.5(,|$)/);
  });
});

describe('summaries CSV: Borg effort and throat VAS', () => {
  it('adds effort (Borg CR10), dryness and discomfort PRE and POST', () => {
    const [w] = generateDemoWorkdays({ seed: 7 });
    const withScales = { ...w, assessment: { textId: 'x', vas: { dryness: { pre: 10, post: 30 }, discomfort: { pre: 0, post: 15 } }, effortBorg: { pre: 2, post: 7 }, results: [] } };
    const [head, row] = summariesCsv([withScales]).trim().split('\r\n');
    const cols = head.split(',');
    const cell = (c) => row.split(',')[cols.indexOf(c)];
    assert.deepEqual(['effort_borg_pre', 'effort_borg_post', 'dryness_pre', 'dryness_post', 'discomfort_pre', 'discomfort_post'].map(cell), ['2', '7', '10', '30', '0', '15']);
    const [, plain] = summariesCsv([{ ...w, assessment: null }]).trim().split('\r\n');
    assert.equal(plain.split(',')[cols.indexOf('effort_borg_pre')], '');
  });
});

describe('recomputation from the per-second series (Analítica)', () => {
  const demo = generateDemoWorkdays({ seed: 7 }).slice(0, 12);
  const series = (block) => {
    const phonation = Array.from({ length: 600 }, (_, k) => (k % (2 * block) < block ? 1 : 0));
    return { phonation, f0I: phonation.map((p) => (p ? 220 : 0)) };
  };

  it('workdays without a series get a clear message instead of a table', () => {
    const html = recomputeBody(demo, {});
    assert.match(html, /Ninguna jornada tiene serie por segundo/);
    assert.match(html, /12 de 12 jornadas no tienen serie por segundo/);
    assert.doesNotMatch(html, /<table/);
  });

  it('recomputes the workdays with a series, compares each model with D0 and keeps the records', () => {
    const days = demo.map((w, i) => (i < 8 ? { ...w, perSecond: series(10 + 20 * i) } : w));
    const before = structuredClone(days);
    const html = recomputeBody(days, { 'recompute:beta': '0.02', 'recompute:alphaL': '0.08', 'recompute:kH': '60', outcome: 'deltaF' });
    assert.match(html, /8 jornadas con serie/);
    assert.match(html, /4 de 12 jornadas no tienen serie por segundo/);
    assert.match(html, /AUC − AUC de D0/);
    assert.match(html, /β = 0,02 s⁻¹/);
    assert.match(html, /α_L = 0,08 s⁻¹/);
    assert.match(html, /K_H = 60 s/);
    assert.match(html, /H_ref = 300 s \(fijo\)/);
    assert.deepEqual(days, before);
  });

  it('draws exploratory dose-response and ROC curves from the recomputed doses, apart from the main ones', () => {
    const days = demo.map((w, i) => (i < 8 ? { ...w, perSecond: series(10 + 20 * i) } : w));
    const html = recomputeBody(days, { outcome: 'deltaF', recomputeModel: 'saturating' });
    assert.match(html, /Curva dosis-respuesta exploratoria \(DS · saturante\)/);
    assert.match(html, /Curvas ROC exploratorias/);
    assert.match(html, /n = \d+ · R² = /);
    assert.equal((html.match(/<svg/g) ?? []).length, 2);
    assert.match(html, /no cambia las curvas, el corte de Youden ni los niveles de acción de arriba/);
    assert.match(recomputeBody(days, { outcome: 'deltaF' }), /exploratoria \(DL · lineal\)/, 'the linear model by default');
  });

  it('leaves the main curves on the stored doses whatever the sliders say', () => {
    const days = demo.map((w, i) => (i < 8 ? { ...w, perSecond: series(10 + 20 * i) } : w));
    const root = (state) => {
      const node = { innerHTML: '' };
      renderAnalytics(node, days, { dose: 'linear', outcome: 'deltaF', caseThreshold: 20, ...state });
      return node.innerHTML.replace(/<section class="panel board-panel span-2"><h2>Recálculo desde la serie por segundo[\s\S]*?<\/section>/, '');
    };
    assert.equal(root({}), root({ 'recompute:beta': '0.1', 'recompute:alphaL': '0.1' }));
  });

  it('keeps every parameter inside its range, with the initial values by default', () => {
    const e = DEFAULT_MODEL_PARAMS;
    assert.deepEqual(recomputeState({}), { beta: e.beta, alphaL: e.alphaL, a: 1, p: 2, alphaE: e.alphaE, A: 2, kH: 300 });
    const clamped = recomputeState({ 'recompute:beta': '9', 'recompute:alphaL': '-1', 'recompute:kH': '900', 'recompute:a': 'x' });
    assert.deepEqual([clamped.beta, clamped.alphaL, clamped.kH, clamped.a], [0.1, 0.001, 600, 1]);
  });

  it('shows each value with its step precision and a decimal comma', () => {
    assert.equal(paramText('beta', 1 / 300), '0,0033');
    assert.equal(paramText('alphaE', 0.025), '0,0250');
    assert.equal(paramText('A', 3), '3,00');
    assert.equal(paramText('kH', 300), '300');
  });

  it('groups one slider per parameter by model family, with H_ref fixed', () => {
    const names = RECOMPUTE_GROUPS.flatMap((g) => g.params.map(([n]) => n));
    assert.deepEqual(names, ['beta', 'alphaL', 'a', 'p', 'alphaE', 'A', 'kH']);
    assert.match(RECOMPUTE_GROUPS.find((g) => g.title === 'Potencial').note, /H_ref = 300 s, fijo/);
  });
});
