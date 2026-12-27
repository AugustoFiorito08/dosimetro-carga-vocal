// Pure models of the teacher view (odd/tasks/vista-docente-movil.md): the next screen of the
// guided flow, and today's load against the teacher's own history. There are no validated
// thresholds yet, so the load is never put in green / yellow / red zones (S2).
import { MODES } from '../../audio/session-controller.js';
import { phonationPercentage } from '../../math/usage-metrics.js';
import { zoneTag } from '../load-chart.js';
import { describe } from '../../stats/descriptive.js';
import { workLabel } from '../../store/work-activity.js';

/** Earlier workdays needed before comparing with the teacher's own history. */
export const MIN_HISTORY = 5;

/** A preparation task running keeps its own screen, even before it is done. */
const TASK_SCREEN = { [MODES.CALIBRATING]: 'ambient', [MODES.ENROLLING]: 'enrol', [MODES.CHECKING]: 'check', [MODES.REFERENCING]: 'reference', [MODES.RECORDING]: 'pre' };

/**
 * Screen the teacher should be on: the first missing preparation step, then the live panel,
 * POST (finished, not saved) and the summary (saved).
 * @param {{ codesOk: boolean, planOk: boolean, connected: boolean, ambientDone: boolean, enrolled: boolean,
 *   referenceDone: boolean, calibrated: boolean, preDone: boolean, mode: string | null,
 *   recordCount: number, saved: boolean, prepConfirmed?: boolean, profileChecked?: boolean, enrolConfirmed?: boolean }} s
 * @param {{ studyScreens?: boolean, fatigueScreens?: boolean }} [options] `studyScreens: false` skips the
 *   study screens (plan, PRE and POST) without removing them (odd/tasks/diseno-claro.md, S11). The codes and
 *   the voice reference stay: measuring needs the reference, and the reference belongs to a participant.
 *   `fatigueScreens: true` keeps the minimal PRE, POST and next-morning screens the functional case needs
 *   (odd/tasks/fatiga-pre-post.md, S1-S3) even with the study screens hidden.
 * @returns {'morning' | 'codes' | 'plan' | 'microphone' | 'ambient' | 'enrol' | 'reference' | 'pre' | 'ready' | 'live' | 'post' | 'summary'}
 */
export function nextTeacherStep(s, { studyScreens = true, fatigueScreens = false } = {}) {
  const prePost = studyScreens || fatigueScreens;
  if (s.mode === MODES.MEASURING || s.mode === MODES.PAUSED) return 'live';
  // A voice take after the measurement is the POST one: it keeps the POST screen (S5).
  if (s.mode === MODES.RECORDING && s.recordCount > 0) return 'post';
  if (TASK_SCREEN[s.mode]) return TASK_SCREEN[s.mode];
  if (s.recordCount > 0) return s.saved || !prePost ? 'summary' : 'post';
  // The next-morning fatigue of the last workday, first: at the start, before «Tus datos» is confirmed.
  if (prePost && s.morningDue && !s.codesOk) return 'morning';
  if (!s.codesOk) return 'codes';
  if (studyScreens && !s.planOk) return 'plan'; // today's work plan (odd/tasks/pantallas-voz-laboral.md, S4); not in the laboratory
  if (!s.connected) return 'microphone';
  // Preparación ends with «Continuar» (design): the silence screen stays, done, until it is tapped.
  if (!s.ambientDone || s.prepConfirmed === false) return 'ambient';
  if (!s.enrolled) return 'enrol';
  if (s.profileChecked === false) return 'check'; // «Probá tu perfil» (design)
  // Enrolamiento ends with «Empezar a medir» (design): the reading stays, done, until it is tapped.
  if ((!s.referenceDone && !s.calibrated) || s.enrolConfirmed === false) return 'reference';
  if (prePost && !s.preDone) return 'pre';
  return 'ready';
}

/** The four stages of the design (odd/tasks/diseno-claro.md, S3) and the screens each one groups. */
const STAGES = [
  { label: 'Preparación', screens: ['morning', 'codes', 'plan', 'microphone', 'ambient'] },
  { label: 'Enrolamiento', screens: ['enrol', 'check', 'reference'] },
  { label: 'Medición', screens: ['pre', 'ready', 'live'] },
  { label: 'Resumen', screens: ['post', 'summary'] },
];
export const STAGE_LABELS = Object.freeze(STAGES.map((s) => s.label));

/**
 * Stage of a screen of the flow, 1 to 4, with its name and the next stage's (null on the last).
 * @param {ReturnType<typeof nextTeacherStep>} step
 */
export function flowStage(step) {
  const i = Math.max(0, STAGES.findIndex((s) => s.screens.includes(step)));
  return { index: i + 1, label: STAGES[i].label, next: STAGES[i + 1]?.label ?? null };
}

/**
 * Cards of the Preparación and Enrolamiento screens (design: one screen per stage, the active step as
 * the main card, the others as compact rows), or null for the other stages.
 * @returns {{ screen: string, mode: 'full' | 'row', done: boolean }[] | null}
 */
export function stageCards(step, { studyScreens, doneScreens = [] }) {
  const stage = STAGES.slice(0, 2).find((s) => s.screens.includes(step));
  if (!stage) return null;
  const screens = stage.screens.filter((name) => name !== 'morning' && (studyScreens || name !== 'plan'));
  const active = screens.indexOf(step);
  if (active < 0) return null;
  return screens.map((screen, i) => ({
    screen,
    mode: i === active ? 'full' : 'row',
    done: i < active || doneScreens.includes(screen),
  }));
}

const TASK_BADGES = {
  [MODES.CALIBRATING]: 'Midiendo silencio',
  [MODES.ACOUSTIC_CALIBRATING]: 'Calibrando',
  [MODES.ENROLLING]: 'Grabando tu voz',
  [MODES.CHECKING]: 'Probando tu perfil',
  [MODES.REFERENCING]: 'Grabando tu voz habitual',
  [MODES.RECORDING]: 'Grabando la prueba',
};

/**
 * Session state shown in the header, derived from the session itself (no new states).
 * @param {{ mode: string | null, enrolled: boolean, recordCount: number }} s
 * @returns {{ text: string, tone: 'idle' | 'ready' | 'busy' | 'live' | 'paused' | 'done' }}
 */
export function sessionBadge({ mode, enrolled, recordCount }) {
  if (mode === MODES.MEASURING) return { text: 'Midiendo', tone: 'live' };
  if (mode === MODES.PAUSED) return { text: 'En pausa', tone: 'paused' };
  if (TASK_BADGES[mode]) return { text: TASK_BADGES[mode], tone: 'busy' };
  if (recordCount > 0) return { text: 'Sesión finalizada', tone: 'done' };
  if (enrolled) return { text: 'Perfil listo', tone: 'ready' };
  return { text: 'Sin sesión', tone: 'idle' };
}

/**
 * Today's cumulative dose against the same teacher's earlier workdays (same units, since
 * normalized and calibrated doses are on different scales), each read at the same elapsed
 * minute; only workdays that lasted that long count.
 * @returns {{ status: 'insufficient' | 'usual' | 'above_median' | 'above', n: number,
 *   median?: number, p75?: number, ratio?: number }}
 */
export function personalComparison(workdays, { participantId, units, elapsedMin, dose, doseKey = 'none', excludeId = null }) {
  const minute = Math.max(1, Math.round(elapsedMin));
  const past = workdays
    .filter((w) => w.participantId === participantId && w.units === units && w.id !== excludeId)
    .map((w) => {
      const values = w.timeline?.doses?.[doseKey] ?? [];
      return values.length >= minute ? values[minute - 1] : NaN;
    })
    .filter(Number.isFinite);
  if (past.length < MIN_HISTORY) return { status: 'insufficient', n: past.length };
  const { p50: median, p75 } = describe(past);
  const status = dose > p75 ? 'above' : dose > median ? 'above_median' : 'usual';
  return { status, n: past.length, median, p75, ratio: median > 0 ? dose / median : NaN };
}

/**
 * The comparison in plain words for the teacher: during the workday (`now`, at the same
 * elapsed time) or for the whole workday (`day`).
 */
export function comparisonText(c, { scope = 'now' } = {}) {
  if (c.status === 'insufficient') {
    const missing = MIN_HISTORY - c.n;
    return `Con ${missing} ${missing === 1 ? 'jornada más' : 'jornadas más'} vas a poder comparar con tu jornada habitual.`;
  }
  const day = scope === 'day';
  if (c.status === 'above') return day ? 'Esta jornada estuvo por encima de tu jornada habitual.' : 'Hoy vas por encima de tu jornada habitual a esta hora.';
  if (c.status === 'above_median') {
    return day ? 'Esta jornada estuvo algo por encima de tu mediana, dentro de lo que te suele pasar.' : 'Hoy vas algo por encima de tu mediana, dentro de lo que te suele pasar.';
  }
  return day ? 'Esta jornada estuvo dentro de tu jornada habitual.' : 'Hoy vas dentro de tu jornada habitual a esta hora.';
}

/** The saved data of the phone as one line, for the summary of «Tus datos». */
export function codesSummary({ name, classroom, work, lab }) {
  return [name, classroom, work ? workLabel(work) : '', lab ? `Laboratorio, condición ${lab}` : 'Campo'].filter(Boolean).join(' · ');
}

/**
 * The warning of «Tus datos» for the fields still wrong (technical-view ids). Without a participant code,
 * signed in means an account of another role (the study lead, analysis): only a participant measures.
 */
export function codesErrorText(bad, { signedIn = false } = {}) {
  if (!bad.length) return '';
  if (bad.includes('jr-participant')) {
    return signedIn
      ? 'Esta cuenta no es de participante y no puede medir. Para medir, cerrá la sesión (arriba a la derecha) y entrá con una cuenta de participante.'
      : 'Entrá con tu cuenta para seguir.';
  }
  if (bad.includes('jr-work-other') && bad.length === 1) return 'Escribí cuál es tu puesto.';
  return 'Escribí el sector y elegí tu puesto de trabajo.';
}

/** Marker of «Tu horario de hoy» saved on this phone: `participant|date`. */
export const planMarker = (participant, date) => `${participant}|${date}`;

/** Whether today's plan was already saved on this phone by the same participant. */
export const planDoneToday = (marker, participant, date) => marker === planMarker(participant, date);

// ---------- Medición (design, odd/tasks/diseno-claro.md, T5) ----------

const CATEGORY_LABELS = Object.freeze({
  fonacion_atribuida: 'Fonación atribuida',
  voz_no_atribuida: 'Voz no atribuida',
  ruido_descartado: 'Ruido descartado',
  silencio: 'Silencio',
  senal_incierta: 'Señal incierta',
});
/** The four categories of «Uso de la voz», with the metrics' engine names. */
const USAGE = Object.freeze([
  ['fonacion_atribuida', 'attributed'],
  ['voz_no_atribuida', 'unattributed_voice'],
  ['ruido_descartado', 'noise'],
  ['silencio', 'silence'],
]);
const DOSE_LABELS = Object.freeze({
  exponential: 'Exponencial',
  linear: 'Lineal',
  power: 'Potencial',
  saturating: 'Saturante',
  none: 'Sin memoria (referencia)',
});
/** The principal model of the specification (v0.3, §11.4), shown first. */
const PRINCIPAL_DOSE = 'exponential';

const MINUS = '−';
const fixedOrDash = (v, digits, suffix = '') => (Number.isFinite(v) ? `${v < 0 ? MINUS : ''}${Math.abs(v).toFixed(digits)}${suffix}` : '—');
const pad = (n) => String(n).padStart(2, '0');
/** m:ss, or h:mm:ss from the hour. */
function clockText(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/**
 * Text of the «Seguimiento» card of the Resumen (odd/tasks/seguimiento-laboratorio.md, S1-S2): the open
 * question with the time left, the countdown to the next one, or the follow-up complete; plus the missed.
 * @param {ReturnType<typeof import('../../store/recovery.js').labFollowUp>} f
 */
export function followUpText(f, now = new Date()) {
  const missed = f.missed.length ? ` Se pasó: ${f.missed.map((s) => s.label).join(', ')}.` : '';
  const left = (at) => clockText((at - now) / 1000);
  const text = f.open
    ? `Ahora: ¿cuánta fatiga sentís en tu voz a los ${f.open.label} de terminar? Cierra en ${left(f.open.closesAt)}.`
    : f.upcoming
      ? `Próxima pregunta: a los ${f.upcoming.label} de terminar, en ${left(f.upcoming.opensAt)}. Dejá la app abierta: la pregunta aparece sola.`
      : f.test ? 'Prueba completa: se registraron los seguimientos y la mañana simulada.'
        : 'Seguimiento completo. Mañana, entre las 05:00 y las 12:00, la app te pregunta cómo amaneció tu voz.';
  return text + missed;
}

/**
 * Text of the live screen: the live card (category, clock, F0, level, SNR, score), the recent load H
 * with its provisional zone, the use of the voice and the dose of each model.
 * @param {object} load the session's load (metrics, doses, h, params.beta, units)
 * @param {object | undefined} analysis the latest frame
 * @param {{ value: number, unit: string }} level the frame's level, in dBFS or dB SPL
 */
export function liveSummary(load, analysis, level) {
  const m = load.metrics;
  const beta = load.params?.beta ?? 0;
  const byCategory = m.timeByCategory ?? {};
  const doseValues = Object.keys(DOSE_LABELS).map((model) => ({ model, v: load.doses?.[model] }));
  const top = Math.max(0, ...doseValues.map((d) => d.v).filter(Number.isFinite));
  const base = load.doses?.none;
  const order = (d) => (d.model === PRINCIPAL_DOSE ? -Infinity : d.model === 'none' ? Infinity : -d.v);
  return {
    clock: clockText(m.totalTime),
    category: { id: analysis?.category ?? null, label: CATEGORY_LABELS[analysis?.category] ?? '—' },
    readings: {
      f0: analysis?.V === 1 && Number.isFinite(analysis.f0) ? `${Math.round(analysis.f0)} Hz` : '—',
      level: fixedOrDash(level?.value, 0, ` ${level?.unit ?? 'dBFS'}`),
      snr: fixedOrDash(analysis?.snrDb, 0, ' dB'),
      score: fixedOrDash(analysis?.speakerScore ?? NaN, 2),
    },
    h: {
      value: `${(load.h ?? 0).toFixed(1)} s`,
      possible: beta > 0 ? `H · de ${Math.round(1 / beta)} s posibles` : 'H · sin recuperación',
      zone: zoneTag(load.h ?? 0, beta),
    },
    usage: {
      pct: `${Math.round(phonationPercentage(m))}%`,
      items: USAGE.map(([id, engine]) => ({
        id,
        label: CATEGORY_LABELS[id],
        time: clockText(byCategory[engine] ?? 0),
        share: m.totalTime > 0 ? (byCategory[engine] ?? 0) / m.totalTime : 0,
      })),
      nonPhonation: clockText(m.nonPhonationTime),
    },
    doses: {
      units: load.units === 'calibrated' ? 'presión calibrada' : 'unidades relativas',
      items: doseValues.toSorted((a, b) => order(a) - order(b)).map(({ model, v }) => ({
        model,
        label: DOSE_LABELS[model],
        principal: model === PRINCIPAL_DOSE,
        value: fixedOrDash(v, 1),
        ratio: base > 0 && Number.isFinite(v) ? `${(v / base).toFixed(2)}×` : '—',
        share: top > 0 && Number.isFinite(v) ? v / top : 0,
      })),
    },
  };
}

/** Groups of three digits with a narrow space (design: «17 930 tramas»). */
const grouped = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');

/**
 * Text of the Resumen of the design: the session's result, its peak load, the three detail rows
 * (use of the voice, the five models, the acquisition quality) and the export note.
 * @param {object} load the session's load at its end
 * @param {{ peak: { t: number, h: number } | null,
 *   acquisition: { frames: number, dropped: number, discontinuities: number, overruns: number } }} session
 */
export function sessionSummary(load, { peak, acquisition }) {
  const live = liveSummary(load, undefined, undefined);
  const m = load.metrics;
  const principal = live.doses.items.find((d) => d.principal);
  const time = (id) => live.usage.items.find((i) => i.id === id).time;
  const lost = acquisition.dropped + acquisition.discontinuities;
  return {
    duration: live.clock,
    durationUnit: m.totalTime >= 3600 ? 'h de medición' : 'min de medición',
    zone: live.h.zone,
    phonation: `${live.usage.pct} · ${clockText(m.phonationTime)}`,
    hFinal: live.h.value,
    principalDose: `${principal.value} · ${principal.ratio}`,
    peak: peak ? `Pico ${peak.h.toFixed(1)} s · min ${clockText(peak.t)}` : 'Pico —',
    usageLine: `Voz no atribuida ${time('voz_no_atribuida')} · ruido ${time('ruido_descartado')} · silencio ${time('silencio')}`,
    modelsLine: 'Lineal, saturante, potencial y sin memoria',
    quality: {
      line: lost === 0
        ? `Completa · ${grouped(acquisition.frames)} tramas, sin caídas`
        : `Con caídas · ${grouped(acquisition.frames)} tramas, ${grouped(lost)} perdidas o cortadas`,
      items: [
        { label: 'Tramas registradas', value: grouped(acquisition.frames) },
        { label: 'Tramas perdidas', value: grouped(acquisition.dropped) },
        { label: 'Cortes del audio', value: grouped(acquisition.discontinuities) },
        { label: 'Tramas procesadas tarde', value: grouped(acquisition.overruns) },
      ],
    },
    usage: live.usage,
    doses: live.doses,
    exportNote: `CSV con una fila por trama · ${load.units === 'calibrated' ? 'presión calibrada' : 'unidades relativas, sin calibrar'}`,
  };
}
