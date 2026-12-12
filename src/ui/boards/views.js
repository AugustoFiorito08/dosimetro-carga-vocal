// The three dashboard tabs (Mi jornada, Dirección, Analítica) rendered from workday records.
// Rendering only: aggregation lives in aggregate.js, statistics in src/stats.
import { describe } from '../../stats/descriptive.js';
import { APP_VERSION } from '../../app-config.js';
import { sessionIcc } from '../../stats/icc.js';
import { caseCurve } from '../../stats/case-curve.js';
import { daySequence, weekGroup, weeklyProfile, withinBetween } from '../../stats/longitudinal.js';
import { MODEL, analysisReport, datasetFingerprint, modelFingerprint } from '../../stats/analysis-report.js';
import { caseLabels, confusionAt, histogram, linearRegression, rocCurve, spearman, youden } from '../../stats/inference.js';
import {
  MIN_GROUP,
  actionLevels,
  classroomDayHeatmap,
  classroomSummary,
  dailyPercentiles,
  kpis,
  monthlyCounts,
  teachersWithHighPre,
  weekDays,
  weekStart,
  workdaysOfWeek,
} from './aggregate.js';
import { CASE_FUNC, OUTCOMES, outcomeCase, outcomeValue } from '../../stats/outcomes.js';
import { recoveryIndices } from '../../stats/recovery.js';
import { BREAKDOWN_RULES, doseBreakdown } from '../../stats/dose-breakdown.js';
import { VELOCITY_RULES, velocityComparison, vocalVelocity } from '../../stats/vocal-velocity.js';
import { FIXED_H_REF, PARAM_RANGES, RECOMPUTED_MODELS, compareModels, recomputeWorkdays } from '../../stats/dose-recompute.js';
import { A0_FACTOR_RANGE, Q_RANGE } from '../../stats/exact-recompute.js';
import { recoverySchedule } from '../../store/recovery.js';
import { SEARCH_RULES } from '../../stats/model-search.js';
import { firstValidPerPerson } from '../../stats/analysis-sample.js';
import { WORK_ACTIVITIES } from '../../store/work-activity.js';
import { PAUSE_TYPES } from '../../store/schedule.js';
import { LAB_OUTCOMES, LAB_RULES, conditionComparison, isLabSession, labSessions, recoveryBeta } from '../../stats/lab-analysis.js';
import { LAB_CONDITIONS } from '../../lab/lab-protocol.js';
import { SERIES, barChart, compact, heatmapTable, histogramChart, lineChart, proportionChart, rocChart, scatterChart, timelineChart } from './charts.js';

export const DOSE_LABELS = Object.freeze({
  none: 'D0 · sin memoria (comparador)', // protocol decision 10
  linear: 'DL · lineal',
  power: 'DP · potencial',
  exponential: 'DE · exponencial',
  saturating: 'DS · saturante',
});
const MODEL_COLORS = { none: SERIES[0], linear: SERIES[1], power: SERIES[2], exponential: SERIES[3], saturating: SERIES[4] };
export const EVENT_LABELS = Object.freeze({
  llamado_atencion: 'Llamado de atención',
  explicacion: 'Explicación',
  actividad_grupal: 'Actividad grupal',
  recreo: 'Recreo',
  otro: 'Otro',
  fonacion_sostenida: 'Fonación sostenida',
  nivel_elevado: 'Nivel elevado',
  pausa: 'Pausa',
  fin_pausa: 'Vuelta al trabajo',
});
/** «Pausa: Almuerzo» for a pause marked live, else the label of the event. */
const eventText = (e) => (e.type === 'pausa' ? `Pausa: ${PAUSE_TYPES[e.note] ?? e.note ?? 'otra'}` : EVENT_LABELS[e.type] ?? e.type);
const EVENT_COLORS = {
  llamado_atencion: 'var(--status-critical)', explicacion: 'var(--status-serious)', actividad_grupal: 'var(--status-warning)',
  recreo: 'var(--status-good)', otro: 'var(--muted)', fonacion_sostenida: 'var(--score-dose)', nivel_elevado: 'var(--score-level)', pausa: 'var(--status-good)', fin_pausa: 'var(--muted)',
};
const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toLocaleString('es-AR', { maximumFractionDigits: d }) : '—');
const unitOf = () => 'u';
const clock = (iso) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
const dayLabel = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
const minutes = (s) => `${fmt(s / 60, 0)} min`;
const kpi = (label, value, sub = '') => `<article class="kpi"><h3>${esc(label)}</h3><p class="value">${value}</p>${sub ? `<p class="sub">${sub}</p>` : ''}</article>`;
const panel = (title, body, extra = '') => `<section class="panel board-panel ${extra}"><h2>${esc(title)}</h2>${body}</section>`;
const statsTable = (d, unit) => `<table class="stats"><tbody>${[
  ['n', fmt(d.n, 0)], ['Media', compact(d.mean)], ['Mediana', compact(d.p50)], ['DE', compact(d.sd)],
  ['P25', compact(d.p25)], ['P75', compact(d.p75)], ['P95', compact(d.p95)],
].map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}${k === 'n' ? '' : ` ${unit}`}</td></tr>`).join('')}</tbody></table>`;
const doseOptions = (selected) => Object.entries(DOSE_LABELS)
  .map(([k, v]) => `<option value="${k}"${k === selected ? ' selected' : ''}>${v}</option>`).join('');

const DISCLAIMER = '<p class="board-disclaimer">Valores provisionales · sin umbrales sanitarios validados. La carga acústica no identifica por sí sola la actividad ni diagnostica fatiga.</p>';

/** Status of a dose against the provisional action levels, always with icon and label. */
function zone(value, levels) {
  if (!Number.isFinite(value) || levels.c1 === null) return '<span class="zone">—</span>';
  if (levels.c2 !== null && value >= levels.c2) return '<span class="zone zone-critical">▲ Alta</span>';
  if (value >= levels.c1) return '<span class="zone zone-warning">● Media</span>';
  return '<span class="zone zone-good">▼ Baja</span>';
}

function eventMarks(events) {
  return events.map((e) => ({ t: e.t, label: `${eventText(e)}${e.detail ? ` (${e.detail})` : ''}`, color: EVENT_COLORS[e.type] ?? 'var(--muted)' }));
}

function rateBars(w, dose) {
  const values = w.timeline.doses[dose] ?? [];
  const rates = values.map((v, i) => v - (i ? values[i - 1] : 0));
  const step = Math.max(1, Math.ceil(rates.length / 48));
  const labels = [];
  const grouped = [];
  for (let i = 0; i < rates.length; i += step) {
    labels.push(i % (step * 8) === 0 ? clock(new Date(new Date(w.startedAt).getTime() + i * 60000).toISOString()) : '');
    grouped.push(rates.slice(i, i + step).reduce((a, b) => a + b, 0) / step);
  }
  return barChart({ labels, series: [{ name: `ΔD/Δt (${unitOf(dose)}/min)`, values: grouped, color: 'var(--score-rate)' }], height: 170, yLabel: `${unitOf(dose)}/min`, label: 'Tasa de dosis por minuto' });
}

const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const RECOVERY_STATUS = { done: 'Registrado', open: 'Ahora', upcoming: 'Pendiente', missed: 'No registrado' };

/** Fatigue the next morning, with R(t) and the functional case CASE_FUNC_v0.1 (protocol decision 5). */
function recoveryPanel(w, now, notificationPermission = 'unsupported') {
  const schedule = recoverySchedule(w, now);
  const r = recoveryIndices({ pre: w.fatigue.pre, post: w.fatigue.post, points: w.fatigue.recovery ?? [] });
  // Measured on this phone, or her own workday read from the database (an analyst sees others' read-only).
  const editable = (w.source === 'live' || (w.source === 'remote' && w.mine)) && w.checkpoint?.status !== 'in_progress';
  const open = editable ? schedule.find((s) => s.status === 'open') : null;
  const last = w.fatigue.recovery?.at(-1)?.value ?? w.fatigue.post ?? 50;
  const rOf = (p) => r.points.find((x) => x.minutes === p.minutes)?.r;
  const rows = schedule.map((s) => `<tr><td>${esc(s.label)}</td><td>${s.targetMin === null ? `${dayLabel(localDay(s.dueAt))}, ${clock(s.dueAt.toISOString())}–${clock(s.closesAt.toISOString())}` : clock(s.dueAt.toISOString())}</td><td>${s.point ? fmt(s.point.value, 0) : '—'}</td><td>${s.point && Number.isFinite(rOf(s.point)) ? `${fmt(100 * rOf(s.point), 0)} %` : '—'}</td><td>${RECOVERY_STATUS[s.status]}</td></tr>`).join('');
  const form = open
    ? `<div class="recovery-form"><label>Fatiga ahora (${esc(open.label)}) <input type="range" min="0" max="100" step="1" value="${fmt(last, 0)}" data-recovery-value /> <output>${fmt(last, 0)}</output>/100</label> <button type="button" data-action="recovery-save" data-slot="${open.id}">Registrar</button></div>`
    : `<p class="hint">${editable ? (w.protocol?.mode === 'lab' ? 'Todavía no es momento de registrar. Después de una sesión de laboratorio se registra a los +5, +15 y +30 min (cada toma se abre 5 min antes) y la mañana siguiente, de 05:00 a 12:00.' : 'Todavía no es momento de registrar. La fatiga de la mañana siguiente se registra de 05:00 a 12:00, al menos 8 h después de terminar; si esa mañana empezás otra jornada, la fatiga del inicio la completa sola.') : 'La recuperación solo se registra en jornadas medidas en este equipo.'}</p>`;
  const pending = editable && schedule.some((s) => s.status === 'upcoming' || s.status === 'open');
  const notifyState = {
    default: '<button type="button" class="btn" data-action="recovery-notify">Activar avisos del navegador</button>',
    granted: '<span class="hint">Avisos del navegador activados: llegan solo con la app abierta.</span>',
    denied: '<span class="hint">El navegador bloqueó los avisos: usá el calendario.</span>',
  }[notificationPermission] ?? '';
  const reminders = pending
    ? `<div class="recovery-form"><button type="button" class="btn" data-action="recovery-ics">Agregar los horarios al calendario (.ics)</button>${notifyState}</div>
    <p class="hint">El calendario del celular avisa en cada horario aunque la app esté cerrada.</p>`
    : '';
  const funcCase = outcomeCase(w, 'caseFunc', OUTCOMES.caseFunc.defaultThreshold);
  const kpis = `<section class="kpis board-kpis">
      ${kpi('ΔF', fmt(r.deltaF, 0), 'post − pre (0-100)')}
      ${kpi('A la mañana', fmt(outcomeValue(w, 'caseFunc'), 0), 'fatiga que queda: mañana − pre')}
      ${kpi('Caso funcional', funcCase === 1 ? 'Sí' : funcCase === 0 ? 'No' : '—', `${CASE_FUNC.id}, provisional: ΔF ≥ ${OUTCOMES.caseFunc.defaultThreshold} y a la mañana queda al menos la mitad`)}
    </section>`;
  return panel('Recuperación después de la jornada', `${form}
    ${reminders}
    <table class="board-table"><thead><tr><th>Momento</th><th>Hora prevista</th><th>Fatiga EVA</th><th>R(t)</th><th>Estado</th></tr></thead><tbody>${rows}</tbody></table>
    ${kpis}
    <p class="hint">R(t) es la parte del aumento de fatiga ya recuperada. Si la fatiga no subió durante la jornada, no hay nada que recuperar y T₅₀ y T₉₀ quedan vacíos.</p>`, 'span-2');
}

const FACTOR_VIEW = {
  time: { label: 'Tiempo de fonación', symbol: 'D<sub>t</sub> = Σ Φ·Δt', show: (v) => minutes(v) },
  f0: { label: 'Frecuencia media', symbol: 'F0̄ = D<sub>c</sub> / D<sub>t</sub>', show: (v) => `${fmt(v, 0)} Hz` },
  intensity: { label: 'Intensidad media', symbol: 'Ī = D₀ / D<sub>c</sub>', show: (v, units) => (units === 'normalized' ? `×${fmt(v, 2)} de tu voz normal (${v >= 1 ? '+' : ''}${fmt(10 * Math.log10(v), 1)} dB)` : units === 'calibrated' ? `${fmt(v, 3)} (P / 1 Pa)²` : `${fmt(v, 2)} (relativa)`) },
  memory: { label: 'Peso de la carga reciente', symbol: 'f̄ = D / D₀', show: (v) => `×${fmt(v, 2)}` },
};
const FACTOR_STATUS = {
  above: ['▲ Por encima de lo habitual', 'var(--status-warning)'],
  below: ['▼ Por debajo de lo habitual', 'var(--muted)'],
  within: ['= Dentro de lo habitual', 'var(--status-good)'],
  'no-history': [`Sin historial suficiente (hacen falta ${BREAKDOWN_RULES.minHistory} jornadas anteriores)`, 'var(--muted)'],
  'not-applicable': ['No aplica: D₀ no tiene memoria', 'var(--muted)'],
};

/** Breakdown of the workday dose into time × F0 × intensity × memory, against the person's habitual range. */
function breakdownPanel(w, workdays, dose) {
  const b = doseBreakdown(w, workdays, dose);
  const rows = b.factors.map((f) => {
    const view = FACTOR_VIEW[f.id];
    const [text, color] = FACTOR_STATUS[f.status];
    const range = Number.isFinite(f.p25) ? `${view.show(f.p25, b.units)} – ${view.show(f.p75, b.units)}` : '—';
    return `<tr data-factor="${f.id}" data-status="${f.status}"><td>${esc(view.label)}<br><small>${view.symbol}</small></td><td>${Number.isFinite(f.value) ? view.show(f.value, b.units) : '—'}</td><td>${range}</td><td><span class="dot-swatch" style="background:${color}"></span>${esc(text)}</td></tr>`;
  }).join('');
  return panel(`Desglose de la dosis ${DOSE_LABELS[dose]}`, `<table class="board-table"><thead><tr><th>Factor</th><th>Hoy</th><th>Tu habitual (P25–P75)</th><th>Comparación</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="hint">La dosis es el producto de los cuatro factores: D = D<sub>t</sub> × F0̄ × Ī × f̄. «Tu habitual» sale de tus ${b.history} jornadas anteriores${b.units === 'normalized' ? '; en la intensidad, 1 es tu voz normal de la referencia' : ''}. Un factor por encima de lo habitual indica un desvío respecto de tu voz cotidiana, no que sea la causa de la fatiga: esa relación se estudia en Analítica.</p>`, 'span-2');
}

/** V_v = D / T_j in u/min: the mean of the accumulation rate over the declared workday. */
const perMinute = (vv) => vv * 60;
const hoursText = (s) => `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')} min`;
function velocityKpi(w, dose) {
  const v = vocalVelocity(w, dose);
  const value = v.status === 'ok' ? `${compact(perMinute(v.vv))} <small>${unitOf(dose)}/min</small>` : '—';
  const sub = v.status === 'no-schedule' ? 'V<sub>v</sub> = D / T<sub>j</sub> · sin horario cargado para ese día'
    : v.status === 'low-coverage' ? `V<sub>v</sub> = D / T<sub>j</sub> · la medición cubre ${fmt(100 * v.coverage, 0)} % de la jornada de ${hoursText(v.tj)} (mínimo ${fmt(100 * VELOCITY_RULES.minCoverage, 0)} %)`
    : `V<sub>v</sub> = D / T<sub>j</sub> · jornada de ${hoursText(v.tj)}, medida en un ${fmt(100 * v.coverage, 0)} %`;
  return kpi('Velocidad vocal', value, sub);
}

// ---------------------------------------------------------------- Mi jornada
export function renderTeacher(root, workdays, state) {
  const teachers = [...new Set(workdays.map((w) => w.participantId))].sort();
  const participant = teachers.includes(state.participant) ? state.participant : teachers[0];
  const own = workdays.filter((w) => w.participantId === participant);
  const w = own.find((x) => x.id === state.workdayId) ?? own[0];
  if (!w) {
    root.innerHTML = panel('Mi jornada', '<p class="board-empty">Todavía no hay jornadas guardadas. Medí una sesión y usá «Guardar jornada», o elegí «Datos simulados».</p>');
    return;
  }
  state.participant = participant;
  state.workdayId = w.id;
  const dose = state.dose;
  const reference = describe(own.map((x) => x.doses[dose]));
  const events = [...w.events].sort((a, b) => a.t - b.t);
  root.innerHTML = `
    <div class="board-filters">
      <label>Participante <select data-filter="participant">${teachers.map((t) => `<option${t === participant ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label>Jornada <select data-filter="workdayId">${own.map((x) => `<option value="${esc(x.id)}"${x.id === w.id ? ' selected' : ''}>${dayLabel(x.date)} · ${clock(x.startedAt)}</option>`).join('')}</select></label>
      <label>Dosis <select data-filter="dose">${doseOptions(dose, own)}</select></label>
      ${w.source === 'live' || w.source === 'remote' ? '<button type="button" class="btn" data-action="score-open">Ver partitura</button>' : ''}
    </div>
    <section class="kpis board-kpis">
      ${kpi('Fonación', minutes(w.phonationS))}
      ${kpi('Tiempo observado', minutes(w.durationS))}
      ${kpi('Fonación', `${fmt((100 * w.phonationS) / w.durationS, 0)} %`)}
      ${kpi('Dosis de la jornada', `${compact(w.doses[dose])} <small>${unitOf(dose)}</small>`, `Tu mediana: ${compact(reference.p50)} ${unitOf(dose)}`)}
      ${velocityKpi(w, dose)}
      ${kpi('Dosis de tiempo', `${fmt(w.doses.time, 0)} <small>s</small>`, 'D<sub>t</sub> = Σ Φ·Δt: segundos de fonación')}
      ${kpi('Dosis de ciclos', `${compact(w.doses.cycle)} <small>ciclos</small>`, 'D<sub>c</sub> = Σ Φ·F0·Δt: vibraciones de los pliegues')}
      ${kpi('Fatiga EVA', `${fmt(w.fatigue.pre, 0)} → ${fmt(w.fatigue.post, 0)}`, 'pre → post (0-100)')}
    </section>
    <div class="board-grid">
      ${panel(`Dosis acumulada ${DOSE_LABELS[dose]}`, timelineChart({ minutes: w.timeline.minutes, values: w.timeline.doses[dose] ?? [], events: eventMarks(events), color: 'var(--score-dose)', startDate: new Date(w.startedAt), yLabel: unitOf(dose) }) + '<p class="hint">Los picos de la tasa no hacen bajar la dosis acumulada: en las pausas se mantiene.</p>')}
      ${panel('Tasa de acumulación (ΔD/Δt)', rateBars(w, dose))}
      ${breakdownPanel(w, own, dose)}
      ${recoveryPanel(w, (state.now ?? (() => new Date()))(), state.notificationPermission)}
      ${panel('Eventos de la jornada', events.length ? `<table class="board-table"><thead><tr><th>Hora</th><th>Evento</th><th>Duración</th><th>Origen</th></tr></thead><tbody>${events.map((e) => `<tr><td>${clock(new Date(new Date(w.startedAt).getTime() + e.t * 1000).toISOString())}</td><td><span class="dot-swatch" style="background:${EVENT_COLORS[e.type]}"></span>${esc(eventText(e))}${e.detail ? ` · ${esc(e.detail)}` : ''}</td><td>${e.durationS ? `${fmt(e.durationS, 0)} s` : '—'}</td><td>${e.source === 'docente' ? 'Docente' : 'Algoritmo'}</td></tr>`).join('')}</tbody></table>` : '<p class="board-empty">Sin eventos registrados.</p>')}
    </div>
    ${DISCLAIMER}`;
}

// ---------------------------------------------------------------- Dirección
/**
 * Dirección (odd/tasks/base-por-roles.md, T5, S2): draws a summary from src/stats/director-summary.js
 * or public.director_summary. Aggregates only: no teacher code, nothing from fewer than 3 teachers.
 */
export function renderDirector(root, summary, state) {
  if (!summary?.school) {
    root.innerHTML = panel('Tablero de Dirección', '<p class="board-empty">Sin jornadas para mostrar.</p>');
    return;
  }
  const s = summary;
  Object.assign(state, { school: s.school, week: s.week });
  const dose = s.dose;
  const unit = unitOf(dose);
  const days = s.week ? weekDays(s.week) : [];
  const delta = (now, before) => (Number.isFinite(now) && Number.isFinite(before) && before !== 0 ? `${now >= before ? '▲' : '▼'} ${fmt(Math.abs((100 * (now - before)) / before), 0)} % vs. semana anterior` : '');
  const zoneLabel = (z) => ({ high: '<span class="zone zone-critical">▲ Alta</span>', mid: '<span class="zone zone-warning">● Media</span>', low: '<span class="zone zone-good">▼ Baja</span>' })[z] ?? '<span class="zone">—</span>';
  const filters = `
    <div class="board-filters">
      <label>Lugar de trabajo <select data-filter="school">${s.schools.map((x) => `<option${x === s.school ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <label>Semana <select data-filter="week">${s.weeks.map((m) => `<option value="${m}"${m === s.week ? ' selected' : ''}>${dayLabel(m)} – ${dayLabel(weekDays(m)[4])}</option>`).join('')}</select></label>
      <label>Dosis <select data-filter="dose">${doseOptions(dose, [])}</select></label>
      <span class="board-badge">Vista preventiva · solo grupos de ${MIN_GROUP} participantes o más</span>
    </div>`;
  const counts = `
    <section class="kpis board-kpis">
      ${kpi('Participantes con jornadas', fmt(s.teachers, 0))}
      ${kpi('Jornadas registradas', fmt(s.workdays, 0), 'esta semana')}
      ${s.enough ? kpi('Carga vocal promedio', `${compact(s.meanDose)} <small>${unit}</small>`, delta(s.meanDose, s.meanDosePrev)) : ''}
      ${s.enough ? kpi('Fatiga post promedio', `${fmt(s.meanPost, 0)} <small>/100</small>`, delta(s.meanPost, s.meanPostPrev)) : ''}
      ${s.enough ? kpi('Participantes con EVA pre ≥ 30', fmt(s.highPre, 0), 'sin nombres') : ''}
    </section>`;
  if (!s.enough) {
    root.innerHTML = `${filters}${counts}<p class="board-empty">Esta semana hay menos de ${MIN_GROUP} participantes con jornadas: por privacidad no se muestran agregados.</p>${DISCLAIMER}`;
    return;
  }
  const heat = s.heat;
  root.innerHTML = `${filters}${counts}
    <div class="board-grid">
      ${panel(`Mapa de carga por sector y día · ${DOSE_LABELS[dose]}`, (heat.classrooms.length ? heatmapTable({ rows: heat.classrooms, cols: days.map((d, i) => `${WEEKDAYS[i]} ${dayLabel(d)}`), cells: heat.cells, caption: `Promedio de la jornada completa (${unit})` }) : '<p class="board-empty">Ningún sector alcanza el mínimo de participantes.</p>') + (heat.suppressed.length ? `<p class="hint">Sectores con menos de ${MIN_GROUP} participantes no se muestran: ${heat.suppressed.map(esc).join(', ')}.</p>` : ''), 'span-2')}
      ${panel('Carga vocal por sector', `<table class="board-table"><thead><tr><th>Sector</th><th>Participantes</th><th>Dosis prom.</th><th>Fatiga post</th><th>Estado</th></tr></thead><tbody>${s.rows.map((r) => `<tr><td>${esc(r.classroom)}</td><td class="num">${r.teachers}</td><td class="num">${r.suppressed ? 'oculto' : compact(r.meanDose)}</td><td class="num">${r.suppressed ? '—' : fmt(r.meanPost, 0)}</td><td>${r.suppressed ? '<span class="zone">grupo &lt; 3</span>' : zoneLabel(r.zone)}</td></tr>`).join('')}</tbody></table>`)}
      ${panel('Distribución de fatiga (EVA 0-100)', barChart({ labels: (s.histPre.edges.length ? s.histPre.edges : s.histPost.edges).slice(0, -1).map((e) => `${e}`), series: [{ name: 'Prejornada', values: s.histPre.counts, color: SERIES[0] }, { name: 'Postjornada', values: s.histPost.counts, color: SERIES[1] }], height: 190, yLabel: 'Jornadas', label: 'Distribución de fatiga pre y post' }) + '<p class="legend-inline"><span class="dot-swatch" style="background:var(--score-f0)"></span>Prejornada <span class="dot-swatch" style="background:var(--score-level)"></span>Postjornada</p>')}
      ${panel('Evolución semanal · fatiga prejornada', lineChart({ xs: days.map((d, i) => `${WEEKDAYS[i]} ${dayLabel(d)}`), series: [{ name: 'P90', values: s.daily.p90, color: SERIES[1] }, { name: 'Mediana', values: s.daily.p50, color: SERIES[3] }, { name: 'P10', values: s.daily.p10, color: SERIES[2] }], yLabel: 'EVA', label: 'Percentiles de fatiga prejornada por día' }) + `<p class="legend-inline"><span class="dot-swatch" style="background:var(--score-level)"></span>P90 <span class="dot-swatch" style="background:var(--score-rate)"></span>Mediana <span class="dot-swatch" style="background:var(--score-h)"></span>P10</p><p class="hint">Los días con menos de 5 participantes con dato quedan en blanco.</p>`)}
    </div>
    ${DISCLAIMER}`;
}

// ---------------------------------------------------------------- Analítica
export function renderAnalytics(root, received, state) {
  if (!received.length) {
    root.innerHTML = panel('Analítica', '<p class="board-empty">Sin jornadas para analizar.</p>');
    return;
  }
  const sample = analyticsSample(received, state);
  const { workdays } = sample;
  const samplingSelect = `<label>Muestra <select data-filter="sampling">${Object.entries(SAMPLING_LABELS).map(([v, l]) => `<option value="${v}"${v === sample.rule ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  const activities = Object.keys(WORK_ACTIVITIES).filter((a) => received.some((w) => w.work?.activity === a));
  const activitySelect = activities.length ? `<label>Trabajo <select data-filter="activity"><option value="">Todos</option>${activities.map((a) => `<option value="${a}"${a === state.activity ? ' selected' : ''}>${esc(WORK_ACTIVITIES[a])}</option>`).join('')}</select></label>` : '';
  const labButton = `<button type="button" class="btn" data-action="lab-toggle" aria-pressed="${state.lab ? 'true' : 'false'}">${state.lab ? 'Salir de Laboratorio' : 'Laboratorio'}</button>`;
  if (!workdays.length) {
    const empty = state.lab
      ? 'Todavía no hay sesiones de laboratorio. Se graban en la vista Computadora, activando «Laboratorio» en Preparación. Tocá «Salir de Laboratorio» para volver al análisis de campo.'
      : 'Ninguna persona tiene una jornada válida (al menos el 90 % del tiempo clasificado con certeza).';
    root.innerHTML = `<div class="board-filters">${labButton}${state.lab ? '' : samplingSelect + activitySelect}</div>${panel('Analítica', `<p class="board-empty">${empty}</p>`)}`;
    return;
  }
  const dose = state.dose;
  const unit = unitOf(dose);
  const axis = state.axis === 'velocity' ? 'velocity' : 'dose';
  const k = kpis(workdays);
  const months = monthlyCounts(received).slice(-12);
  const doses = workdays.map((w) => w.doses[dose]);
  const outcomeKey = OUTCOMES[state.outcome] ? state.outcome : 'deltaF';
  const outcome = OUTCOMES[outcomeKey];
  const threshold = state[outcome.thresholdKey] ?? outcome.defaultThreshold;
  const changes = workdays.map((w) => outcomeValue(w, outcomeKey));
  const dDose = describe(doses);
  const dChange = describe(changes);
  const hDose = histogram(doses, { bins: 24 });
  const hChange = histogram(changes, { bins: 20 });
  const labels = workdays.map((w) => outcomeCase(w, outcomeKey, threshold));
  const withRecovery = workdays.filter((w) => w.fatigue?.recovery?.length).length;
  const censored = outcomeKey === 't90' ? workdays.filter((w) => w.fatigue?.recovery?.length && outcomeCase(w, 't90', 0) === 1 && Number.isNaN(outcomeValue(w, 't90'))).length : 0;
  const withValue = changes.filter(Number.isFinite).length;
  const outcomeNote = outcomeKey === 'deltaF' ? ''
    : outcomeKey === 'deltaE' ? ` ${withValue} de ${workdays.length} jornadas tienen el esfuerzo (Borg CR10) antes y después.`
    : outcomeKey === 'caseFunc' ? ` ${withValue} de ${workdays.length} jornadas tienen la fatiga de la mañana siguiente; ${workdays.filter((w) => Number.isFinite(outcomeValue(w, 'deltaF')) && outcomeCase(w, 'caseFunc', threshold) === null).length} con un aumento que alcanza el umbral pero sin la mañana quedan sin dato. Regla ${CASE_FUNC.id} (provisional): no usa la dosis.`
    : outcomeKey === 'deltaCpps' ? ` ${withValue} de ${workdays.length} jornadas tienen la /a/ sostenida antes y después. Un caso es una caída de CPPS; el umbral es provisional.`
    : ` ${withRecovery} de ${workdays.length} jornadas tienen datos de recuperación.${outcomeKey === 'aucF' ? ' AUC_F se calcula de 0 a 4 h y necesita el registro de +4 h.' : ` ${censored} con T₉₀ censurado (90 % no alcanzado en el seguimiento) quedan fuera de la distribución y de la regresión; en la ROC cuentan como caso si se siguieron hasta el umbral.`}`;
  const fit = linearRegression(doses, changes);
  const rho = spearman(doses, changes);
  const models = Object.keys(DOSE_LABELS);
  const rocs = Object.fromEntries(models.map((m) => [m, rocCurve(workdays.map((w) => w.doses[m]), labels)]));
  const best = youden(rocs[dose]);
  const perf = best ? confusionAt(doses, labels, best.threshold) : null;
  const levels = actionLevels(doses, labels);
  const cases = labels.filter((l) => l === 1).length;
  const controls = labels.filter((l) => l === 0).length;
  const ci = (m) => `${fmt(m.value, 2)} <span class="ci">(${fmt(m.ci[0], 2)}–${fmt(m.ci[1], 2)})</span>`;
  const latest = [...received].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)).slice(0, 10);
  const scaleMax = Math.max(dDose.p95 * 1.2, levels.c2 ?? 0);
  const pos = (v) => `${Math.min(100, (100 * v) / scaleMax)}%`;
  root.innerHTML = `
    <div class="board-filters">
      ${labButton}
      ${state.lab ? '' : samplingSelect + activitySelect}
      <label>Dosis <select data-filter="dose">${doseOptions(dose, workdays)}</select></label>
      <label>Eje de la curva <select data-filter="axis">${[['dose', 'Dosis D'], ['velocity', 'Velocidad vocal V_v = D / T_j']].map(([v, t]) => `<option value="${v}"${v === axis ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label>Desenlace <select data-filter="outcome">${[['Primario', 'primary'], ['Secundarios', 'secondary']].map(([title, role]) => `<optgroup label="${title}">${Object.entries(OUTCOMES).filter(([, o]) => o.role === role).map(([k, o]) => `<option value="${k}"${k === outcomeKey ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</optgroup>`).join('')}</select></label>
      <label>${esc(outcome.thresholdText)} <input data-filter="${outcome.thresholdKey}" type="number" min="${outcome.min}" max="${outcome.max}" step="1" value="${threshold}"> ${esc(outcome.thresholdUnit)}</label>
      <button type="button" class="btn" data-action="export-csv">Exportar resúmenes (CSV)</button>
      <button type="button" class="btn" data-action="export-report">Exportar informe (JSON)</button>
    </div>
    <p class="hint board-provenance">Modelo ${esc(MODEL.id)} (${esc(MODEL.status === 'provisional' ? 'provisional' : MODEL.status)}, parámetros ${modelFingerprint()}) · datos ${datasetFingerprint(workdays)} (${fmt(workdays.length, 0)} jornadas) · versión ${esc(APP_VERSION)}. Con los mismos datos y el mismo modelo, los resultados se repiten; el informe guarda ambos, los métodos y las limitaciones.</p>
    <section class="kpis board-kpis">
      ${kpi('Personas (N)', fmt(k.participants, 0))}
      ${kpi('Sesiones (n)', fmt(k.workdays, 0), sample.rule === 'lab' ? `sesiones de laboratorio, todas las de cada persona (una por condición) · de ${fmt(received.length, 0)} recibidas` : sample.rule === 'first'
    ? `de ${fmt(received.length, 0)} recibidas: una por persona, la primera válida · quedan afuera ${fmt(sample.repeats, 0)} repetidas y ${fmt(sample.notValid, 0)} no válidas${sample.personsWithoutValid ? ` (${fmt(sample.personsWithoutValid, 0)} personas sin ninguna válida)` : ''}`
    : `todas las recibidas · mediana por persona: ${fmt(k.medianSessions, 1)} · válidas: ${fmt(k.valid, 0)} · pérdidas por calidad: ${fmt(k.qualityLosses, 0)}`)}
      ${kpi('Lugares de trabajo (J)', fmt(k.schools, 0))}
      ${kpi('Última recepción', k.lastReception ? new Date(k.lastReception).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '—')}
      ${kpi('Calidad global', `${fmt(100 * k.quality, 1)} %`, 'tiempo con clasificación cierta')}
    </section>
    <div class="board-grid">
      <section class="panel board-panel span-2 latest-panel"><details class="latest-workdays" data-distributions${state.distributionsOpen ? ' open' : ''}>
        <summary>Ver participación y distribuciones</summary><div class="board-grid">
        ${panel('Evolución de la participación', barChart({ labels: months.map((m) => new Date(`${m.month}-15T12:00:00`).toLocaleDateString('es-AR', { month: 'short' })), series: [{ name: 'Recibidas', values: months.map((m) => m.received), color: SERIES[0] }, { name: 'Válidas', values: months.map((m) => m.valid), color: SERIES[2] }], yLabel: 'Jornadas', label: 'Jornadas recibidas y válidas por mes' }) + '<p class="legend-inline"><span class="dot-swatch" style="background:var(--score-f0)"></span>Recibidas <span class="dot-swatch" style="background:var(--score-h)"></span>Válidas</p>')}
        ${panel(`Distribución de ${DOSE_LABELS[dose]}`, `<div class="with-stats">${histogramChart({ ...hDose, color: MODEL_COLORS[dose], xLabel: `${DOSE_LABELS[dose]} (${unit})`, marker: { x: dDose.p95, label: `P95 = ${compact(dDose.p95)}` } })}${statsTable(dDose, unit)}</div>`)}
        ${panel(`Distribución de ${outcome.label}`, `<div class="with-stats">${histogramChart({ ...hChange, color: SERIES[1], xLabel: `${outcome.short} (${outcome.unit})`, marker: { x: outcome.drop ? -threshold : threshold, label: `caso: ${outcome.caseText(threshold)}` } })}${statsTable(dChange, outcome.unit)}</div>${outcomeNote ? `<p class="hint">${esc(outcomeNote.trim())}</p>` : ''}`)}
      </div></details></section>
      <section class="panel board-panel span-2 latest-panel"><details class="latest-workdays" data-latest${state.latestOpen ? ' open' : ''}>
        <summary>Ver últimas jornadas recibidas</summary><div class="table-scroll"><table class="board-table"><thead><tr><th>Sesión</th><th>Participante</th><th>Fecha</th><th>Lugar de trabajo</th><th>Duración</th><th>Dosis</th><th>${esc(outcome.short)}</th><th>Calidad</th><th>Estado</th></tr></thead><tbody>${latest.map((w) => `<tr><td>${esc(w.id)}</td><td>${esc(w.participantId)}</td><td>${dayLabel(w.date)}</td><td>${esc(w.schoolId)}</td><td>${minutes(w.durationS)}</td><td class="num">${compact(w.doses[dose])}</td><td class="num">${fmt(outcomeValue(w, outcomeKey), 0)}</td><td class="num">${fmt(100 * w.validRatio, 1)} %</td><td>${w.validRatio >= 0.9 ? '<span class="zone zone-good">✓ Válida</span>' : '<span class="zone zone-warning">! Revisar</span>'}</td></tr>`).join('')}</tbody></table></div></details></section>
      ${panel(`Curva ${axis === 'velocity' ? 'velocidad vocal' : 'dosis'}-respuesta (% de casos: ${outcome.caseText(threshold)})`, curvePanel(workdays, { dose, unit, outcomeKey, threshold, axis }) + `<p class="hint">Respuesta continua (${esc(outcome.short)} sobre la dosis): regresión lineal (OLS) · n = ${fit.n} · R² = ${fmt(fit.r2, 2)} · Spearman ρ = ${fmt(rho, 2)}. Modelos mixtos y splines quedan para el análisis definitivo.</p>`)}
      ${velocityPanel(workdays, { dose, outcomeKey, threshold })}
      ${panel(`Curvas ROC (caso: ${outcome.caseText(threshold)})`, `<div class="with-stats">${rocChart({ curves: models.map((m) => ({ name: DOSE_LABELS[m], points: rocs[m].points, color: MODEL_COLORS[m] })) })}<table class="stats"><thead><tr><th>Modelo</th><th>AUC (IC 95 %)</th></tr></thead><tbody>${models.map((m) => `<tr><th scope="row"><span class="dot-swatch" style="background:${MODEL_COLORS[m]}"></span>${DOSE_LABELS[m].split(' ·')[0]}${m === 'none' ? ' (comparador)' : ''}</th><td>${fmt(rocs[m].auc, 2)} <span class="ci">(${fmt(rocs[m].ci[0], 2)}–${fmt(rocs[m].ci[1], 2)})</span></td></tr>`).join('')}</tbody></table></div><p class="hint">${cases} casos · ${controls} controles. Validación agrupada por participante pendiente: estas AUC son aparentes, sobre la misma muestra.</p>`)}
      ${panel(`Desempeño de ${DOSE_LABELS[dose]} en el corte de Youden`, perf ? `<table class="stats"><thead><tr><th>Métrica</th><th>Valor (IC 95 %)</th></tr></thead><tbody>
        <tr><th scope="row">Corte</th><td>${compact(best.threshold)} ${unit}</td></tr>
        <tr><th scope="row">AUC</th><td>${fmt(rocs[dose].auc, 2)} <span class="ci">(${fmt(rocs[dose].ci[0], 2)}–${fmt(rocs[dose].ci[1], 2)})</span></td></tr>
        <tr><th scope="row">Sensibilidad</th><td>${ci(perf.sensitivity)}</td></tr><tr><th scope="row">Especificidad</th><td>${ci(perf.specificity)}</td></tr>
        <tr><th scope="row">VPP</th><td>${ci(perf.ppv)}</td></tr><tr><th scope="row">VPN</th><td>${ci(perf.npv)}</td></tr>
        <tr><th scope="row">Índice de Youden</th><td>${fmt(best.j, 2)}</td></tr></tbody></table>` : '<p class="board-empty">Hacen falta casos y controles con el desenlace elegido.</p>')}
      <section class="panel board-panel span-2 latest-panel"><details class="latest-workdays" data-variability${state.variabilityOpen ? ' open' : ''}>
        <summary>Ver variabilidad, perfil semanal y efectos dentro y entre personas</summary>${sample.rule === 'first' ? '<p class="hint">Estos paneles necesitan varias jornadas de la misma persona: con una jornada por persona quedan vacíos. Para verlos, elegí «Todas las jornadas» en Muestra.</p>' : ''}<div class="board-grid">
        ${iccPanel(workdays, dose, unit)}
        ${weeklyPanel(workdays, dose, unit, state.weeklyBy === 'sequence' ? 'sequence' : 'weekday')}
        ${withinBetweenPanel(workdays, dose, unit, outcomeKey)}
      </div></details></section>
      ${referenceDriftPanel(workdays)}
      ${state.lab ? labPanels(workdays, state) : panel('Búsqueda automática del modelo y el corte (exploratoria)', `<div data-model-search>${modelSearchBody(state.modelSearch?.key === searchKey(workdays, funcThreshold(state)) ? state.modelSearch : null)}</div>`, 'span-2')}
      <section class="panel board-panel span-2 latest-panel"><details class="latest-workdays" data-recomputation${state.recomputationOpen ? ' open' : ''}>
        <summary>Ver recálculo desde la serie por segundo</summary><div class="board-grid">
        ${recomputePanel(workdays, state)}
      </div></details></section>
      ${panel('Niveles de acción (provisionales)', levels.c1 !== null ? `<div class="levels"><div class="levels-bar"><span class="lv lv-good" style="width:${pos(levels.c1)}"></span><span class="lv lv-warning" style="width:calc(${pos(levels.c2 ?? levels.c1)} - ${pos(levels.c1)})"></span><span class="lv lv-critical" style="flex:1"></span></div>
        <p class="levels-cuts">C1 = ${compact(levels.c1)} ${unit} (Youden) · C2 = ${levels.c2 === null ? '—' : `${compact(levels.c2)} ${unit}`} (especificidad ≥ 0,90)</p>
        <ul class="levels-list"><li><span class="zone zone-good">▼ Baja</span> ${DOSE_LABELS[dose].split(' ·')[0]} &lt; C1</li><li><span class="zone zone-warning">● Media</span> C1 ≤ dosis &lt; C2: vigilancia y medidas preventivas</li><li><span class="zone zone-critical">▲ Alta</span> dosis ≥ C2</li></ul></div>
        <p class="hint">Calculados con ${esc(DOSE_LABELS[dose])} y el caso «${esc(outcome.caseText(threshold))}», ${sample.rule === 'first' ? 'una jornada por persona' : 'todas las jornadas'}. Derivados de los datos en pantalla; deben validarse en una cohorte externa antes de usarse.</p>` : '<p class="board-empty">Sin casos y controles suficientes.</p>')}
    </div>
    ${DISCLAIMER}`;
}

// ------------------------------------------------------------------ sample of Analítica
const SAMPLING_LABELS = Object.freeze({ first: 'Una jornada por persona (la primera válida)', all: 'Todas las jornadas' });

/**
 * The workdays the statistics of Analítica use: by default one per person, the first valid one
 * (src/stats/analysis-sample.js); «all» keeps every workday received (repeated persons included,
 * which the ICC and the within-person panels need).
 */
export function analyticsSample(received, state) {
  // «Laboratorio»: every laboratory session (each person repeats on purpose, one per condition).
  if (state.lab) return { rule: 'lab', workdays: labSessions(received), repeats: 0, notValid: 0, personsWithoutValid: 0 };
  // The field analysis leaves the laboratory out, and keeps only the job activity chosen, if any.
  const field = received.filter((w) => !isLabSession(w) && (!state.activity || w.work?.activity === state.activity));
  if (state.sampling === 'all') return { rule: 'all', workdays: field, repeats: 0, notValid: 0, personsWithoutValid: 0 };
  return { rule: 'first', ...firstValidPerPerson(field) };
}

// ------------------------------------------------------------------ laboratory (odd/tasks/modo-laboratorio.md, S4)
/** The continuous outcome of the laboratory analysis: the one chosen if continuous, else ΔF. */
const labOutcome = (state) => (LAB_OUTCOMES.includes(state.outcome) ? state.outcome : 'deltaF');

/** The laboratory search is cached by its sessions and outcome. */
export const labSearchKey = (workdays, outcome) => `lab:${datasetFingerprint(labSessions(workdays))}:${outcome}`;

const betaText = (b) => `1/${fmt(1 / b, 0)} s⁻¹`;

function labPanels(sessions, state) {
  const outcome = labOutcome(state);
  const o = OUTCOMES[outcome];
  const res = conditionComparison(sessions, outcome);
  const dose = conditionComparison(sessions, 'dose');
  const ciOf = (m, d = 1) => (m ? `${fmt(m.mean, d)} <span class="ci">(${fmt(m.ci[0], d)}–${fmt(m.ci[1], d)})</span>` : '—');
  const rows = res.map((r, i) => `<tr><th scope="row">${r.condition}</th><td>${esc(LAB_CONDITIONS[r.condition].short)}</td><td class="num">${fmt(r.n, 0)}</td><td>${ciOf(r)}</td><td>${r.vsA ? ciOf(r.vsA) : 'referencia'}</td><td>${dose[i].vsA && Number.isFinite(dose[0].mean) ? `${fmt((100 * dose[i].vsA.mean) / dose[0].mean, 1)} %` : '—'}</td></tr>`).join('');
  const table = `<div class="table-scroll"><table class="stats"><thead><tr><th>Condición</th><th>Pausas</th><th>n</th><th>${esc(o.short)} (${esc(o.unit)}, IC 95 %)</th><th>Diferencia con A dentro de cada persona</th><th>D0 frente a A</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint">Cada persona se compara consigo misma: la diferencia con A es la media de sus diferencias. Como todas las condiciones leen lo mismo, D0 casi no cambia; si ${esc(o.short)} cambia entre condiciones, D0 no lo puede explicar y la memoria sí. El desenlace es el elegido arriba si es continuo (ΔF, ΔE o ΔCPPS); si no, ΔF.</p>`;
  const key = labSearchKey(sessions, outcome);
  const rb = recoveryBeta(sessions);
  const recovery = rb.beta === null
    ? `<p class="board-empty">Hacen falta al menos 6 tomas de recuperación (+5, +15 o +30 min) de 3 personas con aumento de fatiga: hay ${fmt(rb.points, 0)} de ${fmt(rb.persons, 0)} personas.</p>`
    : `<p><strong>β = ${rb.beta > 0 ? betaText(rb.beta) : '0'}</strong> (τ = ${fmt(rb.tauMin, 1)} min) · IC 95 %: ${rb.ci[0] > 0 ? betaText(rb.ci[0]) : '0'} a ${rb.ci[1] > 0 ? betaText(rb.ci[1]) : '0'}</p>
      <p class="hint">Con ${fmt(rb.points, 0)} tomas de ${fmt(rb.persons, 0)} personas: la parte del aumento de fatiga que queda a los +5, +15 y +30 min, r(t) = (F(t) − F_pre)/ΔF, ajustada a e^(−t/τ); β = 1/τ. Es una estimación independiente de la búsqueda: si las dos dan un β parecido, el resultado es más creíble.</p>`;
  return `${panel('Laboratorio: condiciones dentro de cada persona', table, 'span-2')}
    ${panel('Búsqueda del modelo en laboratorio (exploratoria)', `<div data-lab-search>${labSearchBody(state.labSearch?.key === key ? state.labSearch : null)}</div>`, 'span-2')}
    ${panel('β por la curva de recuperación', recovery, 'span-2')}`;
}

/**
 * Body of the laboratory search panel (src/stats/lab-analysis.js labModelSearch): waiting,
 * progress, or the result with the model, its β and how sure it is. It proposes, never applies.
 */
export function labSearchBody(search) {
  const footer = `<p class="hint">Exploratoria: compara a cada persona consigo misma, con validación dejando personas afuera y ${fmt(LAB_RULES.bootstrap, 0)} remuestreos por persona. Propone y no aplica: ${MODEL.id} no cambia. La confirmación se hace con un modelo mixto en R, desde los datos exportados.</p>`;
  if (!search) return `<p class="hint">Preparando la búsqueda…</p>${footer}`;
  if (search.error) return `<p class="board-empty">No se pudo hacer la búsqueda: ${esc(search.error)}</p>${footer}`;
  if (!search.result) {
    const [done, total] = search.progress ?? [0, 0];
    return `<p class="hint">Buscando el mejor modelo: ${fmt(done, 0)} de ${fmt(total, 0)} modelos probados…</p>${footer}`;
  }
  const r = search.result;
  const data = `${fmt(r.sessions, 0)} sesiones de ${fmt(r.persons, 0)} personas con al menos dos sesiones y serie por segundo · desenlace ${esc(OUTCOMES[r.outcome]?.short ?? r.outcome)}.`;
  if (r.status === 'insufficient') return `<p><span class="zone zone-warning">! Datos insuficientes</span> ${data} Hacen falta al menos ${LAB_RULES.minPersons} personas con dos sesiones o más: faltan ${r.missing.persons} personas.</p>${footer}`;
  const [zone, title, text] = SEARCH_STATUS[r.status];
  const beta = r.beta
    ? `<strong>β = ${betaText(r.beta.value)} (τ = ${fmt(1 / r.beta.value / 60, 1)} min)</strong> · IC 95 %: ${betaText(r.beta.ci[0])} a ${betaText(r.beta.ci[1])}`
    : 'sin memoria (D0)';
  const row = (m) => `<tr><th scope="row">${esc(m.label)}</th><td>${fmt(m.mse, 2)}</td></tr>`;
  return `<p><span class="zone ${zone}"><strong>${title}</strong></span> ${text.replace('en las personas dejadas afuera', 'dentro de cada persona')}</p>
    <p class="hint">${data}</p>
    <div class="table-scroll"><table class="stats"><thead><tr><th>Resultado</th><th>Valor (IC 95 %)</th></tr></thead><tbody>
      <tr><th scope="row">${r.status === 'no-gain' ? (r.chosen.params ? 'Mejor modelo con memoria (no supera a D0)' : 'Modelo elegido') : 'Modelo propuesto'}</th><td>${esc(r.chosen.label)}</td></tr>
      <tr><th scope="row">Velocidad de recuperación</th><td>${beta}</td></tr>
      <tr><th scope="row">Ganancia frente a D0 (error dentro de cada persona)</th><td>${ci2(r.gain.delta, r.gain.ci, 2)}</td></tr>
      <tr><th scope="row">Estabilidad</th><td>${fmt(100 * r.stability.share, 0)} % de ${fmt(r.stability.bootstrap, 0)} remuestreos eligen la misma memoria</td></tr>
    </tbody></table></div>
    <details class="latest-workdays"><summary>Ver los 5 mejores modelos</summary><table class="stats"><thead><tr><th>Modelo</th><th>Error (personas afuera)</th></tr></thead><tbody>${r.ranking.map(row).join('')}${r.ranking.some((m) => m.id === 'none') ? '' : row(r.d0)}</tbody></table></details>${footer}`;
}

// ------------------------------------------------------------------ automatic model search
/** Threshold of the functional case on screen (CASE_FUNC_v0.1). */
const funcThreshold = (state) => state.funcThreshold ?? OUTCOMES.caseFunc.defaultThreshold;

/** The search is cached by the data on screen and the case threshold. */
export const searchKey = (workdays, threshold) => `${datasetFingerprint(workdays)}:${threshold}`;

const SEARCH_METHOD = `Grilla del modelo general anidado (p = 1, K = ∞, w = 1): β, λ ∈ {1; 0,5; 0} y la fuerza de la memoria por f(1/β) = f*, más D0. Por cada uno, regresión logística del caso funcional (${CASE_FUNC.id}) sobre log(1 + dosis/mediana), evaluada en ${SEARCH_RULES.folds} grupos de personas dejadas afuera (pérdida logarítmica). Se elige el más simple a menos de un error estándar del mejor (agrupado por persona); ganancia frente a D0 y estabilidad con ${SEARCH_RULES.bootstrap} remuestreos por persona; cortes de Youden y C2 (especificidad ≥ 0,90) con IC 95 % por percentiles. λ ≠ 1 solo desde ${SEARCH_RULES.curvedMinCases} casos. En los parámetros, K = null significa sin saturación (∞).`;

const SEARCH_STATUS = Object.freeze({
  'no-gain': ['zone-neutral', 'Sin diferencia con D0', 'ninguna memoria predice el caso mejor que D0 en las personas dejadas afuera. Por ahora alcanza con D0.'],
  candidate: ['zone-warning', 'Candidato', 'un modelo con memoria predice mejor que D0, pero el resultado todavía cambia al remuestrear personas.'],
  stable: ['zone-good', 'Candidato estable', 'un modelo con memoria predice mejor que D0 y se repite al remuestrear personas.'],
});

const ci2 = (v, ci, d = 2) => `${fmt(v, d)} <span class="ci">(${fmt(ci?.[0], d)}–${fmt(ci?.[1], d)})</span>`;
const dose = (v) => (Number.isFinite(v) ? `${compact(v)} u` : '—');
const doseCi = (v, ci) => `${dose(v)} <span class="ci">(${ci?.[0] == null ? '—' : compact(ci[0])}–${ci?.[1] == null ? '—' : compact(ci[1])})</span>`;
const list = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}` : parts[0] ?? '');

function searchParams(m) {
  if (!m.params) return 'sin memoria (D0)';
  const { beta1, lambda, c, fStar } = m.params;
  return `β = 1/${fmt(1 / beta1, 0)} s⁻¹ · λ = ${fmt(lambda, 1)} · c = ${c?.toExponential?.(2) ?? '—'} · f(1/β) = ${fmt(fStar, 2)}`;
}

/**
 * Body of the search panel: waiting, progress, or the result with its state (S4). It proposes
 * and never applies (S6).
 * @param {{ progress?: [number, number], result?: object, error?: string } | null} search
 */
export function modelSearchBody(search) {
  const footer = `<p class="hint">Propone, no aplica: las dosis, los paneles y ${MODEL.id} no cambian. Para usar un candidato hay que congelarlo como versión nueva del modelo (decisión 10) y confirmarlo con el análisis definitivo (modelo mixto, en R o Python, desde el informe JSON). Usa las jornadas con serie por segundo y caso funcional ${CASE_FUNC.id} conocido; se vuelve a calcular solo cuando cambian los datos o el umbral del caso.</p>`;
  if (!search) return `<p class="hint">Preparando la búsqueda…</p>${footer}`;
  if (search.error) return `<p class="board-empty">No se pudo hacer la búsqueda: ${esc(search.error)}</p>${footer}`;
  if (!search.result) {
    const [done, total] = search.progress ?? [0, 0];
    return `<p class="hint">Buscando el mejor modelo: ${fmt(done, 0)} de ${fmt(total, 0)} modelos probados…</p>${footer}`;
  }
  const r = search.result;
  const data = `${fmt(r.n, 0)} jornadas de ${fmt(r.persons, 0)} personas con serie por segundo: ${fmt(r.cases, 0)} casos y ${fmt(r.controls, 0)} controles (umbral ${fmt(r.settings.threshold, 0)}).`;
  if (r.status === 'insufficient') {
    const m = r.missing;
    const lack = list([m.persons ? `${m.persons} personas` : '', m.cases ? `${m.cases} casos` : '', m.controls ? `${m.controls} controles` : ''].filter(Boolean));
    return `<p><span class="zone zone-warning">! Datos insuficientes</span> ${data} Para buscar hacen falta al menos ${SEARCH_RULES.minPersons} personas, ${SEARCH_RULES.minCases} casos y ${SEARCH_RULES.minControls} controles: faltan ${lack}.</p>${footer}`;
  }
  const [zone, title, text] = SEARCH_STATUS[r.status];
  const row = (m) => `<tr><th scope="row">${esc(m.label)}</th><td>${fmt(m.cvLoss, 3)}</td><td>${ci2(m.auc, m.aucCi)}</td></tr>`;
  const onD0 = r.cut.model === 'none';
  const cutOf = onD0 ? 'sobre D0' : 'sobre el modelo propuesto';
  return `<p><span class="zone ${zone}"><strong>${title}</strong></span> ${text}</p>
    <p class="hint">${data}${r.curvedAllowed ? '' : ` Con menos de ${SEARCH_RULES.curvedMinCases} casos solo se prueban las memorias en recta (λ = 1).`}</p>
    <table class="stats"><thead><tr><th>Resultado</th><th>Valor (IC 95 %)</th></tr></thead><tbody>
      <tr><th scope="row">${r.status !== 'no-gain' ? 'Modelo propuesto' : r.chosen.params ? 'Mejor modelo con memoria (no supera a D0)' : 'Modelo elegido'}</th><td>${esc(r.chosen.label)}<br><span class="ci">${esc(searchParams(r.chosen))}</span></td></tr>
      <tr><th scope="row">AUC del propuesto · de D0</th><td>${ci2(r.chosen.auc, r.chosen.aucCi)} · ${ci2(r.d0.auc, r.d0.aucCi)}</td></tr>
      <tr><th scope="row">Ganancia frente a D0 (pérdida logarítmica, personas afuera)</th><td>${ci2(r.gain.delta, r.gain.ci, 3)}</td></tr>
      <tr><th scope="row">Estabilidad</th><td>${fmt(100 * r.stability.share, 0)} % de ${fmt(r.stability.bootstrap, 0)} remuestreos eligen la misma memoria (estable desde ${fmt(100 * SEARCH_RULES.stableShare, 0)} %)</td></tr>
      <tr><th scope="row">Corte C1 (Youden) ${cutOf}</th><td>${doseCi(r.cut.c1, r.cut.c1Ci)} · sensibilidad ${fmt(r.cut.sensitivity, 2)}, especificidad ${fmt(r.cut.specificity, 2)}</td></tr>
      <tr><th scope="row">Corte C2 (especificidad ≥ 0,90) ${cutOf}</th><td>${doseCi(r.cut.c2, r.cut.c2Ci)}</td></tr>
    </tbody></table>
    <details class="latest-workdays"><summary>Ver los 5 mejores modelos</summary><table class="stats"><thead><tr><th>Modelo</th><th>Pérdida (personas afuera)</th><th>AUC (IC 95 %)</th></tr></thead><tbody>${r.ranking.map(row).join('')}${r.ranking.some((m) => m.id === 'none') ? '' : row(r.d0)}</tbody></table></details>
    <p class="hint">Caso ${esc(r.settings.caseRule)}. Etapa ${esc(r.settings.stage)}; ${fmt(r.settings.folds, 0)} grupos de personas; el más simple a menos de un error estándar del mejor. ${onD0 ? 'Como no supera a D0, los cortes son los de D0, con la dosis guardada de cada jornada: coinciden con Niveles de acción si elegís Dosis D0 y Desenlace «Caso funcional».' : 'Los cortes están en la escala de la dosis del modelo propuesto (u de la serie por segundo), que no es la de D0.'}</p>${footer}`;
}

/** The reproducible report of the Analítica results on screen, as a JSON file (FR-ICC-10). */
export function reportFile(received, state, now = new Date()) {
  const sample = analyticsSample(received, state);
  const { workdays } = sample;
  const outcome = OUTCOMES[state.outcome] ? state.outcome : 'deltaF';
  const threshold = state[OUTCOMES[outcome].thresholdKey] ?? OUTCOMES[outcome].defaultThreshold;
  const report = analysisReport(workdays, { dose: state.dose, outcome, threshold, generatedAt: now.toISOString() });
  const weekly = weeklyData(workdays, state.dose, state.weeklyBy === 'sequence' ? 'sequence' : 'weekday');
  report.results.weeklyProfile = { by: weekly.by, groups: weekly.groups, sessions: weekly.sessions, indicators: weekly.indicators };
  report.results.withinBetween = withinBetweenData(workdays, state.dose, outcome);
  report.methods.weeklyProfile = 'Por día de la semana (o por día medido de cada semana): n, media y media de la diferencia con el promedio propio de cada persona, con IC 95 % t.';
  if (sample.rule === 'first') {
    report.limitations = report.limitations.map((l) => (l.startsWith('La regresión y las ROC') ? 'Se analiza una jornada por persona, la primera válida: cada persona cuenta una sola vez. Las jornadas siguientes y las no válidas quedan afuera.' : l));
  }
  report.dataset.sampling = sample.rule === 'first'
    ? { rule: 'first-valid-per-person', received: received.length, repeats: sample.repeats, notValid: sample.notValid, personsWithoutValid: sample.personsWithoutValid }
    : { rule: sample.rule, received: received.length };
  report.dataset.sampling.activity = state.lab ? null : state.activity || null;
  const search = state.modelSearch;
  if (search?.result && search.key === searchKey(workdays, funcThreshold(state))) {
    report.results.modelSearch = search.result;
    report.methods.modelSearch = SEARCH_METHOD;
  }
  report.methods.withinBetween = 'Pendiente dentro de persona: OLS de (y − ȳᵢ) sobre (x − x̄ᵢ) con n − N − 1 gl; entre personas: OLS de ȳᵢ sobre x̄ᵢ con N − 2 gl (Wang y Maxwell, 2015). No es el modelo mixto completo.';
  return { text: JSON.stringify(report, null, 2), name: `informe_analitica_${report.dataset.fingerprint}.json` };
}

const WEEKDAY_NAMES = Object.freeze({ mon: 'Lunes', tue: 'Martes', wed: 'Miércoles', thu: 'Jueves', fri: 'Viernes' });

/** Indicators of the longitudinal panels: the chosen dose, PRE fatigue, ΔF, T90 and AUC_F. */
function weeklyIndicators(dose, unit) {
  return [
    { key: 'dk', label: 'Dₖ', unit, value: (w) => w.doses[dose], format: compact },
    { key: 'pre', label: 'PRE', unit: 'pts', value: (w) => w.fatigue?.pre ?? NaN, format: (v) => fmt(v, 1) },
    { key: 'deltaF', label: 'ΔF', unit: 'pts', value: (w) => outcomeValue(w, 'deltaF'), format: (v) => fmt(v, 1) },
    { key: 't90', label: 'T₉₀', unit: 'min', value: (w) => outcomeValue(w, 't90'), format: (v) => fmt(v, 0) },
    { key: 'aucF', label: 'AUC_F', unit: 'EVA·h', value: (w) => outcomeValue(w, 'aucF'), format: (v) => fmt(v, 1) },
  ];
}

/** % of cases along the dose (src/stats/case-curve.js): logistic curve, its band and the observed bands. */
function curvePanel(workdays, { dose, unit, outcomeKey, threshold, axis = 'dose' }) {
  const outcome = OUTCOMES[outcomeKey];
  const velocity = axis === 'velocity';
  const value = velocity ? (w) => perMinute(vocalVelocity(w, dose).vv) : (w) => w.doses?.[dose];
  const what = velocity ? 'la velocidad vocal' : 'la dosis';
  const xUnit = velocity ? `${unit}/min` : unit;
  const { fit, bins } = caseCurve(workdays, { dose, outcome: outcomeKey, threshold, value });
  const excluded = velocity ? workdays.filter((w) => vocalVelocity(w, dose).status !== 'ok').length : 0;
  const excludedNote = excluded ? ` Quedan afuera ${excluded} jornadas sin horario para ese día o con una medición que cubre menos del ${fmt(100 * VELOCITY_RULES.minCoverage, 0)} % de la jornada.` : '';
  if (!fit && !bins.length) return `<p class="board-empty">Hacen falta jornadas con ${what} y el desenlace, con casos y controles.${excludedNote}</p>`;
  const points = bins.map((b) => ({ x: b.xMid, y: b.pct, lo: b.ci[0], hi: b.ci[1], size: b.n,
    title: `${compact(b.lo)}–${compact(b.hi)} ${xUnit}: ${b.cases} casos de ${b.n} jornadas (${fmt(100 * b.pct, 0)} %)` }));
  const xMax = Math.max(0, ...workdays.map(value).filter(Number.isFinite));
  const xLabel = velocity ? `V_v de ${DOSE_LABELS[dose].split(' ·')[0]} (${xUnit})` : `${DOSE_LABELS[dose]} (${unit})`;
  const chart = proportionChart({ points, fit, xMax, color: MODEL_COLORS[dose], xLabel, yLabel: '% de casos', label: `Casos (${outcome.caseText(threshold)}) a lo largo de ${what}` });
  const about = fit ? `Curva: regresión logística del caso (${esc(outcome.caseText(threshold))}) sobre ${what}, con banda de confianza al 95 % · ${fmt(fit.n, 0)} jornadas, ${fmt(fit.cases, 0)} casos.` : `Sin curva: hacen falta casos y controles con valores distintos de ${what}.`;
  const velocityNote = velocity ? ' V_v = D / T_j: la dosis dividida por el tiempo de la jornada del horario (inicio a fin, pausas incluidas), en unidades por minuto.' : '';
  return `${chart}<p class="hint">${about} Puntos: % de jornadas caso en ${bins.length} tramos de igual cantidad de jornadas según ${what}, con IC 95 % de Wilson; cada punto está en la mediana de su tramo y su tamaño es la cantidad de jornadas. Cada jornada cuenta como independiente aunque una persona aporte varias.${velocityNote}${excludedNote}</p>`;
}

/** Does the case follow the dose D or its velocity V_v = D / T_j? (spec §12.5) */
function velocityPanel(workdays, { dose, outcomeKey, threshold }) {
  const r = velocityComparison(workdays, { dose, outcome: outcomeKey, threshold });
  const title = `¿Dosis o velocidad vocal? (${DOSE_LABELS[dose].split(' ·')[0]})`;
  const counts = `${fmt(r.n, 0)} jornadas con V_v (${fmt(r.cases, 0)} casos, ${fmt(r.controls, 0)} controles) · sin horario: ${fmt(r.excluded.noSchedule, 0)} · cobertura menor al ${fmt(100 * VELOCITY_RULES.minCoverage, 0)} %: ${fmt(r.excluded.lowCoverage, 0)}.`;
  if (r.status === 'insufficient') return panel(title, `<p class="board-empty">Hacen falta al menos ${VELOCITY_RULES.minWorkdays} jornadas con horario y buena cobertura, con ${VELOCITY_RULES.minCases} casos y ${VELOCITY_RULES.minControls} controles.</p><p class="hint">${counts}</p>`);
  const best = r.models.find((m) => m.id === r.best);
  const rows = r.models.map((m) => `<tr data-velocity-model="${m.id}"><th scope="row">${esc(m.label)}${m.id === r.best ? ' ✓' : ''}</th><td>${fmt(m.loss, 3)}</td></tr>`).join('');
  const d = r.velocityMinusDose;
  const verdict = r.status === 'indistinguishable'
    ? `<p class="board-empty">No se pueden distinguir: log D y log V_v tienen una correlación de ${fmt(r.correlation, 3)} porque el tiempo de jornada casi no varía. Hacen falta jornadas de distinta duración (turnos simples y dobles, medio tiempo, horas extra).</p>`
    : `<p>Menor pérdida: <strong>${esc(best.label)}</strong>. Velocidad − dosis: ${fmt(d.mean, 3)} (EE ${fmt(d.se, 3)}); ${Math.abs(d.mean) > d.se ? (d.mean < 0 ? 'la velocidad predice mejor que la dosis' : 'la dosis predice mejor que la velocidad') : 'la diferencia es menor que su error: no hay evidencia de que una supere a la otra'}.</p>`;
  return panel(title, `${verdict}<table class="stats"><thead><tr><th>Modelo del caso</th><th>Log-loss fuera de muestra</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="hint">Regresión logística del caso (${esc(OUTCOMES[outcomeKey].caseText(threshold))}) sobre log D, sobre log V_v y sobre log D más log T_j, con validación cruzada en ${VELOCITY_RULES.folds} grupos de personas; menor pérdida es mejor. Correlación entre log D y log V_v: ${fmt(r.correlation, 3)}. ${counts} Exploratorio y provisional.</p>`);
}

/** Daily reading minus the stable reference, in dB, of the workdays that have both (decision 2). */
export function referenceDrift(workdays) {
  return workdays
    .map((w) => (w.ownVoiceRef?.p50Dbfs ?? NaN) - (w.ownVoiceBaseline?.levelDbfs ?? NaN))
    .filter(Number.isFinite);
}

function referenceDriftPanel(workdays) {
  const diffs = referenceDrift(workdays);
  if (!diffs.length) return panel('Referencia diaria y estable', '<p class="board-empty">Ninguna jornada tiene referencia estable todavía: se toma con tres lecturas la primera vez que una persona usa un celular y una diadema.</p>');
  const d = describe(diffs);
  const over = diffs.filter((v) => Math.abs(v) > 3).length;
  return panel('Referencia diaria y estable', `<table class="stats"><tbody>
      <tr><th scope="row">Jornadas con las dos</th><td>${fmt(diffs.length, 0)} jornadas</td></tr>
      <tr><th scope="row">Diaria − estable, mediana</th><td>${fmt(d.p50, 1)} dB</td></tr>
      <tr><th scope="row">P10–P90</th><td>${fmt(d.p10, 1)} a ${fmt(d.p90, 1)} dB</td></tr>
      <tr><th scope="row">Diferencia de más de 3 dB: ${fmt(over, 0)}</th><td>${fmt((100 * over) / diffs.length, 0)} %</td></tr></tbody></table>
    <p class="hint">Las dosis usan la referencia estable (tres lecturas al empezar con un celular y una diadema); la lectura de cada día queda como covariable. Una diferencia grande puede ser la diadema más cerca o más lejos de la boca, o una voz que llega ya cansada: 3 dB duplican o reducen a la mitad la dosis de ese día. Para ver cuánto cambian los resultados, el recálculo exacto puede usar la referencia diaria.</p>`);
}

/** Weekly profile of each indicator, by weekday or by day sequence (document 09, FR-ICC-05). */
export function weeklyData(workdays, dose, by) {
  const sequences = by === 'sequence' ? daySequence(workdays) : null;
  const groups = by === 'sequence' ? Array.from({ length: Math.min(7, Math.max(0, ...sequences.values())) }, (_, i) => i + 1) : Object.keys(WEEKDAY_NAMES);
  const groupOf = new Map(workdays.map((w) => [w.id, weekGroup(w, by, sequences)]));
  const indicators = Object.fromEntries(weeklyIndicators(dose, '').map((ind) => [ind.key, weeklyProfile(workdays.map((w) => ({ person: w.participantId, group: groupOf.get(w.id), value: ind.value(w) })), groups)]));
  const sessions = groups.map((g) => workdays.filter((w) => groupOf.get(w.id) === g).length);
  return { by, groups, sessions, indicators };
}

function weeklyPanel(workdays, dose, unit, by) {
  const data = weeklyData(workdays, dose, by);
  const indicators = weeklyIndicators(dose, unit);
  const name = (g) => (by === 'sequence' ? `${g}.º día` : WEEKDAY_NAMES[g]);
  const signed = (ind, v) => {
    const text = ind.format(Math.abs(v));
    return /^[0,.]+$/.test(text) ? '0' : `${v > 0 ? '+' : '−'}${text}`;
  };
  const cell = (ind, row) => (row.mean === null ? '—' : `${ind.format(row.mean)} <span class="ci">(intra ${signed(ind, row.within)})</span>`);
  const rows = data.groups.map((g, i) => `<tr class="week-row"><th scope="row">${name(g)}</th><td class="num">${fmt(data.sessions[i], 0)}</td>${indicators.map((ind) => `<td class="num">${cell(ind, data.indicators[ind.key][i])}</td>`).join('')}</tr>`).join('');
  const select = `<label>Agrupar por <select data-filter="weeklyBy"><option value="weekday"${by === 'weekday' ? ' selected' : ''}>día de la semana</option><option value="sequence"${by === 'sequence' ? ' selected' : ''}>día medido de cada semana (1.º, 2.º…)</option></select></label>`;
  return panel('Perfil semanal', `<div class="board-filters">${select}</div><div class="table-scroll"><table class="board-table"><thead><tr><th>${by === 'sequence' ? 'Día medido' : 'Día'}</th><th>n</th>${indicators.map((ind) => `<th>${esc(ind.label)} (${esc(ind.unit)})</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint">Media de las jornadas de cada día y, entre paréntesis, «intra»: cuánto se aparta ese día, en promedio, del propio promedio de cada persona. La media puede cambiar solo porque ese día midieron otras personas; «intra» no. PRE muestra si la fatiga de inicio se acumula a lo largo de la semana. ${by === 'sequence' ? 'El 1.º día es el primero medido de cada persona en cada semana.' : 'Sábados y domingos no entran.'}</p>`, 'span-2');
}

/** Dose-response split into within-person and between-person slopes (document 09, FR-ICC-04). */
export function withinBetweenData(workdays, dose, outcome) {
  return withinBetween(workdays.map((w) => ({ person: w.participantId, x: w.doses[dose], y: outcomeValue(w, outcome) })));
}

function withinBetweenPanel(workdays, dose, unit, outcomeKey) {
  const outcome = OUTCOMES[outcomeKey];
  const r = withinBetweenData(workdays, dose, outcomeKey);
  const doses = workdays.map((w) => w.doses[dose]).filter(Number.isFinite);
  const sd = describe(doses).sd;
  const step = Number.isFinite(sd) && sd > 0 ? 10 ** Math.floor(Math.log10(sd)) : 1;
  const per = `por cada ${compact(step)} ${unit} de dosis`;
  const line = (label, question, e, count) => `<tr><th scope="row">${label}</th><td>${e === null ? '—' : `${fmt(e.slope * step, 2)} ${esc(outcome.unit)} <span class="ci">(${e.ci ? `${fmt(e.ci[0] * step, 2)}–${fmt(e.ci[1] * step, 2)}` : 'sin IC'})</span>`}</td><td>${count}</td><td>${question}</td></tr>`;
  const table = `<table class="board-table"><thead><tr><th>Efecto</th><th>Pendiente ${esc(per)} (IC 95 %)</th><th>Datos</th><th>Pregunta</th></tr></thead><tbody>
    ${line('Dentro de cada persona', 'Los días con más dosis que su propio promedio, ¿traen más respuesta que su propio promedio?', r.within, r.within ? `${fmt(r.within.sessions, 0)} jornadas de ${fmt(r.within.persons, 0)} personas` : '—')}
    ${line('Entre personas', 'Las personas más expuestas en promedio, ¿responden más en promedio?', r.between, r.between ? `${fmt(r.between.persons, 0)} personas (sus promedios)` : '—')}</tbody></table>`;
  const own = new Map();
  for (const w of workdays) {
    const x = w.doses[dose];
    const y = outcomeValue(w, outcomeKey);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (!own.has(w.participantId)) own.set(w.participantId, []);
    own.get(w.participantId).push([x, y]);
  }
  const points = [...own.values()].flatMap((g) => {
    const mx = g.reduce((s, p) => s + p[0], 0) / g.length;
    const my = g.reduce((s, p) => s + p[1], 0) / g.length;
    return g.map(([x, y]) => [x - mx, y - my]);
  });
  const chart = scatterChart({ points, fit: linearRegression(points.map((p) => p[0]), points.map((p) => p[1])), color: MODEL_COLORS[dose], xLabel: `Dosis − su promedio (${unit})`, yLabel: `${outcome.short} − su promedio`, label: 'Dosis y respuesta dentro de cada persona' });
  return panel('Dentro de cada persona y entre personas', `<div class="table-scroll">${table}</div>${chart}
    <p class="hint">${esc(outcome.short)} sobre ${esc(DOSE_LABELS[dose].split(' ·')[0])}. Cada jornada se separa en el promedio de su persona y su diferencia con ese promedio. Dentro: pendiente de las diferencias juntando a todas las personas (grados de libertad n − N − 1). Entre: pendiente de los promedios por persona (N − 2). Las dos pueden diferir, y la de arriba (OLS sobre todas las jornadas) las mezcla. El gráfico muestra las diferencias de cada jornada con el promedio de su persona. Estimadores directos, no el modelo mixto completo; describen asociación, no causa.</p>`, 'span-2');
}

/** ICC of Dk (the chosen dose), ΔF, T90 and AUC_F: where the variability lies (document 09). */
function iccPanel(workdays, dose, unit) {
  const indicators = [
    { label: `Dₖ · ${DOSE_LABELS[dose].split(' ·')[0]}`, unit, value: (w) => w.doses[dose] },
    { label: 'ΔF · cambio de fatiga', unit: 'pts', value: (w) => outcomeValue(w, 'deltaF') },
    { label: 'T₉₀ · recuperación del 90 %', unit: 'min', value: (w) => outcomeValue(w, 't90') },
    { label: 'AUC_F · fatiga residual 0-4 h', unit: 'EVA·h', value: (w) => outcomeValue(w, 'aucF') },
  ];
  const results = indicators.map((ind) => ({ ...ind, r: sessionIcc(workdays.map((w) => ({ person: w.participantId, value: ind.value(w) }))) }));
  const variance = (v, u) => (v === null ? '—' : `${compact(v)} ${esc(u)}²`);
  const rows = results.map(({ label, unit: u, r }) => `<tr class="icc-row"><th scope="row">${esc(label)}</th><td>${r.icc === null ? '—' : `${fmt(r.icc, 2)} <span class="ci">(${fmt(r.ci[0], 2)}–${fmt(r.ci[1], 2)})</span>`}</td><td class="num">${variance(r.varBetween, u)}</td><td class="num">${variance(r.varWithin, u)}</td><td class="num">${fmt(r.persons, 0)} · ${fmt(r.sessions, 0)}</td></tr>`).join('');
  const fewPersons = results.some(({ r }) => r.icc !== null && r.persons < 10);
  const missing = results.some(({ r }) => r.icc === null);
  return panel('Dónde está la variabilidad (ICC)', `<div class="table-scroll"><table class="board-table"><thead><tr><th>Indicador</th><th>ICC (IC 95 %)</th><th>σ² entre personas</th><th>σ² intra persona</th><th>N · n</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint">ICC = σ²entre / (σ²entre + σ²intra): la parte de la variabilidad que separa a las personas frente a la que cambia entre jornadas de la misma persona. Alto: las jornadas de cada persona se parecen; bajo: pesa más lo que cambia de un día a otro. Describe dónde se concentra la variabilidad; no es un indicador de riesgo ni prueba una causa, y no se usa para etiquetar a nadie.${fewPersons ? ' Con menos de 10 personas el intervalo es muy ancho.' : ''}${missing ? ' «—»: hacen falta al menos 2 personas y alguna con más de una jornada con ese dato.' : ''}</p>
    <p class="hint">Modelo de intercepto aleatorio por persona (ANOVA de un factor, IC de Searle; con distinta cantidad de jornadas por persona, tamaño medio n₀). Sin nivel lugar de trabajo ni covariables: el modelo mixto completo queda pendiente.</p>`, 'span-2');
}

/** Adjustable parameters of the recomputation panel by model family, with their units. */
export const RECOMPUTE_GROUPS = Object.freeze([
  { title: 'Memoria', params: [['beta', 'β', 's⁻¹']] },
  { title: 'Lineal', params: [['alphaL', 'α_L', 's⁻¹']] },
  { title: 'Potencial', params: [['a', 'a', ''], ['p', 'p', '']], note: `H_ref = ${FIXED_H_REF} s, fijo` },
  { title: 'Exponencial', params: [['alphaE', 'α_E', 's⁻¹']] },
  { title: 'Saturante', params: [['A', 'A', ''], ['kH', 'K_H', 's']] },
]);
const paramKey = (name) => `recompute:${name}`;

/** Every adjustable parameter of the recomputation panel, inside its search range. */
export function recomputeState(state) {
  const values = {};
  for (const [name, r] of Object.entries(PARAM_RANGES)) {
    const v = Number(state[paramKey(name)]);
    values[name] = state[paramKey(name)] !== undefined && Number.isFinite(v) ? Math.min(r.max, Math.max(r.min, v)) : r.initial;
  }
  return values;
}

/** A parameter value as shown next to its slider: decimal comma, as many decimals as its step. */
export function paramText(name, v) {
  const step = String(PARAM_RANGES[name].step);
  const decimals = step.includes('.') ? step.split('.')[1].length : 0;
  return v.toFixed(decimals).replace('.', ',');
}

const slider = (name, label, unit, value) => {
  const r = PARAM_RANGES[name];
  return `<label class="recompute-param">${label} <input type="range" data-param="${paramKey(name)}" min="${r.min}" max="${r.max}" step="${r.step}" value="${value}" aria-label="${label}"> <output data-param-out="${name}">${paramText(name, value)}</output>${unit ? ` ${unit}` : ''}</label>`;
};

/** Panel of Analítica: models recomputed from the per-second series with adjustable parameters. */
function recomputePanel(workdays, state) {
  const values = recomputeState(state);
  const withSeries = workdays.filter((w) => w.perSecond?.phonation?.length);
  const groups = RECOMPUTE_GROUPS.map((g) => `<fieldset class="recompute-group"><legend>${g.title}</legend>${g.params.map(([name, label, unit]) => slider(name, label, unit, values[name])).join('')}${g.note ? `<span class="hint">${g.note}</span>` : ''}</fieldset>`).join('');
  const controls = withSeries.length
    ? `<div class="recompute-controls">${groups}</div>
      <div class="board-filters"><label>Modelo de la curva <select data-param="recomputeModel">${RECOMPUTED_MODELS.map((m) => `<option value="${m}"${m === curveModel(state) ? ' selected' : ''}>${DOSE_LABELS[m]}</option>`).join('')}</select></label>
      <label>Jornada <select data-param="recomputeWorkday">${withSeries.map((w) => `<option value="${esc(w.id)}"${w.id === state.recomputeWorkday ? ' selected' : ''}>${esc(w.participantId)} · ${dayLabel(w.date)} · ${clock(w.startedAt)}</option>`).join('')}</select></label>
      <button type="button" class="btn" data-action="recompute-reset">Volver a los valores del motor</button></div>`
    : '';
  const exact = `<fieldset class="recompute-group recompute-exact"><legend>Recálculo exacto desde las tramas · Exploración fuera de MODEL_DK_v1.0</legend>
      <label class="recompute-param">q <input type="number" data-exact="q" min="${Q_RANGE.min}" max="${Q_RANGE.max}" step="${Q_RANGE.step}" value="${state.exactQ ?? Q_RANGE.initial}"></label>
      <label class="recompute-param">A₀ × <input type="number" data-exact="a0Factor" min="${A0_FACTOR_RANGE.min}" max="${A0_FACTOR_RANGE.max}" step="${A0_FACTOR_RANGE.step}" value="${state.exactA0 ?? A0_FACTOR_RANGE.initial}"></label>
      <label class="recompute-param">Referencia <select data-exact="reference"><option value="stable"${state.exactReference === 'daily' ? '' : ' selected'}>estable (la de las dosis)</option><option value="daily"${state.exactReference === 'daily' ? ' selected' : ''}>diaria (sensibilidad)</option></select></label>
      <button type="button" class="btn" data-action="exact-recompute">Recalcular desde las tramas</button>
      <p class="hint">Recorre trama por trama cada jornada con los parámetros de arriba, el exponente q de I = (P/P₀)^q y la referencia A₀ de la voz propia multiplicada por el factor (las jornadas calibradas conservan su calibración). El cálculo tarda alrededor de 1 segundo por cada jornada de 6 h: con 100 jornadas, cerca de 2 minutos. Por eso corre solo al tocar el botón. El modelo MODEL_DK_v1.0 fija q = 2 y A₀ sin factor (decisión 3 del protocolo): otros valores son exploración para la versión siguiente y no cambian las dosis ni los paneles de arriba.</p>
      <div data-exact-body></div></fieldset>`;
  return panel('Recálculo desde la serie por segundo', `${controls}<div data-recompute-body>${recomputeBody(workdays, state)}</div>${exact}`, 'span-2');
}

/** Model drawn in the exploratory dose-response curve (linear by default). */
const curveModel = (state) => (RECOMPUTED_MODELS.includes(state.recomputeModel) ? state.recomputeModel : 'linear');

/** Body of the recomputation panel, re-rendered alone while a parameter moves. */
export function recomputeBody(workdays, state) {
  const values = recomputeState(state);
  const { entries, withoutSeries } = recomputeWorkdays(workdays, values);
  const old = withoutSeries.length
    ? `<p class="hint">${withoutSeries.length} de ${workdays.length} jornadas no tienen serie por segundo (grabadas antes de que existiera, importadas sin ella o de demostración): no admiten recálculo y quedan fuera de esta comparación.</p>`
    : '';
  if (!entries.length) {
    return `<p class="board-empty">Ninguna jornada tiene serie por segundo, así que no se puede recalcular. Las jornadas que se graben con esta versión la guardan y van a aparecer acá.</p>${old}`;
  }
  const outcomeKey = OUTCOMES[state.outcome] ? state.outcome : 'deltaF';
  const outcome = OUTCOMES[outcomeKey];
  const threshold = state[outcome.thresholdKey] ?? outcome.defaultThreshold;
  const c = compareModels(entries, outcomeKey, threshold);
  const name = (m) => `<span class="dot-swatch" style="background:${MODEL_COLORS[m]}"></span>${DOSE_LABELS[m].split(' ·')[0]}`;
  const signed = (v) => (Number.isFinite(v) ? `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt(Math.abs(v), 2)}` : '—');
  const table = `<table class="stats"><thead><tr><th>Modelo</th><th>ρ con ${esc(outcome.short)}</th><th>AUC (IC 95 %)</th><th>AUC − AUC de D0</th></tr></thead><tbody>${RECOMPUTED_MODELS.map((m) => {
    const r = c.models[m];
    return `<tr><th scope="row">${name(m)}</th><td class="num">${fmt(r.rho, 2)}</td><td>${fmt(r.auc, 2)} <span class="ci">(${fmt(r.ci[0], 2)}–${fmt(r.ci[1], 2)})</span></td><td class="num">${m === 'none' ? 'referencia' : signed(r.deltaAuc)}</td></tr>`;
  }).join('')}</tbody></table>`;
  const selected = entries.find((e) => e.workday.id === state.recomputeWorkday) ?? entries[0];
  const w = selected.workday;
  const d0 = selected.doses.none;
  const day = `<table class="stats"><thead><tr><th>Modelo</th><th>Dosis recalculada</th><th>× D0</th></tr></thead><tbody>${RECOMPUTED_MODELS.map((m) => `<tr><th scope="row">${name(m)}</th><td class="num">${compact(selected.doses[m])} u</td><td class="num">${d0 > 0 ? fmt(selected.doses[m] / d0, 2) : '—'}</td></tr>`).join('')}</tbody></table>
    <p class="hint">${esc(w.participantId)} · ${dayLabel(w.date)}: ΔF = ${fmt(outcomeValue(w, 'deltaF'), 0)} pts · AUC_F = ${fmt(outcomeValue(w, 'aucF'), 1)} EVA·h · T₉₀ = ${fmt(outcomeValue(w, 't90'), 0)} min.</p>`;
  const model = curveModel(state);
  const pairs = entries.map((e) => [e.doses[model], outcomeValue(e.workday, outcomeKey)]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  const fit = linearRegression(pairs.map(([a]) => a), pairs.map(([, b]) => b));
  const curves = `<div class="board-grid recompute-grid">
    <div><h3>Curva dosis-respuesta exploratoria (${esc(DOSE_LABELS[model])})</h3>${scatterChart({ points: pairs, fit, color: MODEL_COLORS[model], xLabel: `${DOSE_LABELS[model]} recalculada (u)`, yLabel: outcome.short, label: `Dosis recalculada contra ${outcome.short}` })}<p class="hint">Regresión lineal (OLS) con banda de confianza al 95 % · n = ${fit.n} · R² = ${fmt(fit.r2, 2)} · Spearman ρ = ${fmt(c.models[model].rho, 2)}.</p></div>
    <div><h3>Curvas ROC exploratorias (caso: ${esc(outcome.caseText(threshold))})</h3>${rocChart({ curves: RECOMPUTED_MODELS.map((m) => ({ name: DOSE_LABELS[m], points: c.models[m].points, color: MODEL_COLORS[m] })), label: 'Curvas ROC de las dosis recalculadas' })}</div>
  </div>
  <p class="hint">Exploratorias: solo jornadas con serie y dosis recalculadas con los valores de arriba. Mover los parámetros no cambia las curvas, el corte de Youden ni los niveles de acción de arriba, que usan las dosis guardadas. Ajustar mirando estas curvas da AUC optimistas: los valores elegidos se congelan y se validan en jornadas nuevas.</p>`;
  return `${curves}<div class="board-grid recompute-grid"><div><h3>${entries.length} jornadas con serie · ${esc(outcome.caseText(threshold))}</h3>${table}<p class="hint">${c.cases} casos · ${c.controls} controles. AUC aparentes, sobre la misma muestra. Un modelo con memoria solo aporta si supera a D0 de forma reproducible.</p></div><div><h3>Jornada elegida</h3>${day}</div></div>
    <p class="hint">β = ${fmt(values.beta, 4)} s⁻¹ (τ = ${fmt(1 / values.beta, 0)} s) · α_L = ${fmt(values.alphaL, 4)} s⁻¹ · a = ${fmt(values.a, 2)}, p = ${fmt(values.p, 2)}, H_ref = ${FIXED_H_REF} s (fijo) · α_E = ${fmt(values.alphaE, 4)} s⁻¹ · A = ${fmt(values.A, 2)}, K_H = ${fmt(values.kH, 0)} s. Cada parámetro de forma mueve solo su modelo, y β solo la memoria. Los valores iniciales son los del motor que midió las jornadas, así que de entrada reproducen las dosis guardadas (a 1 Hz difieren del cálculo por trama en torno al 0,1 %; con β = 0,03, en torno al 1 %). Las dosis guardadas en cada jornada no cambian.</p>${old}`;
}

/** Result table of the exact recomputation, as the 1 Hz one: each model against D0 for the outcome in view. */
export function exactBody(result, state) {
  if (!result.entries.length) return `<p class="board-empty">Ninguna jornada tiene datos por trama para recalcular${result.skipped ? ` (${result.skipped} sin datos por trama)` : ''}.</p>`;
  const outcomeKey = OUTCOMES[state.outcome] ? state.outcome : 'deltaF';
  const outcome = OUTCOMES[outcomeKey];
  const threshold = state[outcome.thresholdKey] ?? outcome.defaultThreshold;
  const c = compareModels(result.entries, outcomeKey, threshold);
  const signed = (v) => (Number.isFinite(v) ? `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt(Math.abs(v), 2)}` : '—');
  return `<table class="stats"><thead><tr><th>Modelo</th><th>ρ con ${esc(outcome.short)}</th><th>AUC (IC 95 %)</th><th>AUC − AUC de D0</th></tr></thead><tbody>${RECOMPUTED_MODELS.map((m) => {
    const r = c.models[m];
    return `<tr><th scope="row">${esc(DOSE_LABELS[m].split(' ·')[0])}</th><td class="num">${fmt(r.rho, 2)}</td><td>${fmt(r.auc, 2)} <span class="ci">(${fmt(r.ci[0], 2)}–${fmt(r.ci[1], 2)})</span></td><td class="num">${m === 'none' ? 'referencia' : signed(r.deltaAuc)}</td></tr>`;
  }).join('')}</tbody></table>
  <p class="hint">${c.n} jornadas desde sus tramas · q = ${fmt(result.q, 1)} · A₀ × ${fmt(result.a0Factor, 2)} · referencia ${result.reference === 'daily' ? 'diaria (las jornadas sin referencia estable usan la única que tienen)' : 'estable'} · ${c.cases} casos, ${c.controls} controles${result.skipped ? ` · ${result.skipped} sin datos por trama, fuera del cálculo` : ''}. AUC aparentes, sobre la misma muestra.</p>`;
}

/** CSV of the workday summaries (one row per workday, no audio, codes only). */
export function summariesCsv(workdays) {
  const cols = ['id', 'participantId', 'schoolId', 'classroom', 'date', 'durationS', 'phonationS', 'validRatio',
    'd_0', 'd_l', 'd_p', 'd_e', 'd_s', 'd_t', 'd_c', 'hMax', 'f0_p50', 'level_p50', 'units', 'fatigue_pre', 'fatigue_post', 'source', 'algorithmVersion', 'own_voice_ref_dbfs',
    'recovery_points', 'recovery_t50_min', 'recovery_t90_min', 'recovery_auc_f', 'recovery_horizon_min',
    'effort_borg_pre', 'effort_borg_post', 'dryness_pre', 'dryness_post', 'discomfort_pre', 'discomfort_post',
    'own_voice_daily_dbfs', 'own_voice_baseline_dbfs', 'own_voice_daily_minus_baseline_db',
    'work_activity', 'work_other', 'protocol_mode', 'lab_condition'];
  const cell = (v) => (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? '' : /[",\r\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const rows = workdays.map((w) => [w, recoveryIndices({ pre: w.fatigue.pre, post: w.fatigue.post, points: w.fatigue.recovery ?? [] })]).map(([w, r]) => [w.id, w.participantId, w.schoolId, w.classroom, w.date, w.durationS, w.phonationS, w.validRatio,
    w.doses.none, w.doses.linear, w.doses.power, w.doses.exponential, w.doses.saturating, w.doses.time, w.doses.cycle,
    w.hMax, w.f0?.p50, w.level?.p50, w.units, w.fatigue.pre, w.fatigue.post, w.source, w.algorithmVersion, w.ownVoiceRefDbfs,
    (w.fatigue.recovery ?? []).length, r.t50Min, r.t90Min, r.aucF, r.horizonMin,
    w.assessment?.effortBorg?.pre, w.assessment?.effortBorg?.post, w.assessment?.vas?.dryness?.pre, w.assessment?.vas?.dryness?.post,
    w.assessment?.vas?.discomfort?.pre, w.assessment?.vas?.discomfort?.post,
    w.ownVoiceRef?.p50Dbfs, w.ownVoiceBaseline?.levelDbfs, (w.ownVoiceRef?.p50Dbfs ?? NaN) - (w.ownVoiceBaseline?.levelDbfs ?? NaN),
    w.work?.activity, w.work?.other, w.protocol?.mode ?? 'field', w.protocol?.condition].map(cell).join(','));
  return [cols.join(','), ...rows].join('\r\n') + '\r\n';
}
