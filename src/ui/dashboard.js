// Final dashboard (spec §12). Audio events only store data; every DOM and canvas
// update runs inside requestAnimationFrame, decoupled from the worklet messages.
import { createAudioManager } from '../audio/audio-manager.js';
import { MODES } from '../audio/session-controller.js';
import { hasUnsavedWork } from '../audio/session-lifecycle.js';
import { splFromPressure } from '../dsp/acoustic-calibration.js';
import { toDb } from '../dsp/signal-quality.js';
import { ALGORITHM_VERSION, csvFileName, downloadCsv, downloadCsvGzip, supportsGzip } from '../export/csv-exporter.js';
import { detectEvents } from '../store/auto-events.js';
import { buildWorkday, validateCode, workdaySector } from '../store/workday.js';
import { STANDARD_TEXT_ID } from '../store/voice-assessment.js';
import { createIndexedDbRepository } from '../store/workday-repository.js';
import { createIndexedDbOutbox } from '../store/outbox.js';
import { createSyncingRepository, enqueueFrames } from '../store/sync-service.js';
import { syncKey } from '../store/workday-sync.js';
import { createOptInRepository, forgetLegacySyncSettings } from '../store/sync-settings.js';
import { bindAutosaveTriggers, createWorkdayAutosaver, recoverCheckpoints } from '../store/workday-autosave.js';
import { createBoards } from './boards/boards.js';
import { carryMorningFatigue, preserveRecovery } from '../store/recovery.js';
import { createRecoveryNotifier } from '../store/recovery-reminders.js';
import { DEFAULT_MODEL_PARAMS, meanDuration, phonationPercentage } from '../vocal-load.js';
import { createLoadChart, zoneTag } from './load-chart.js';
import { createScoreChart } from './score-chart.js';
import { createScoreSeries } from './score-series.js';
import { createSecondSeries } from '../store/second-series.js';
import { createFrameLog } from '../store/frame-record.js';
import { frameSizeFor } from '../audio/frame-accumulator.js';
import { createIndexedDbFrameStore, withFrameDeletion } from '../store/frame-store.js';
import { createSyncPanel } from './sync-panel.js';
import { createVoiceAssessmentPanel } from './voice-assessment-panel.js';
import { createTeacherApp } from './teacher/teacher-app.js';
import { createAccountPanel } from './account-panel.js';
import { createAccountGate } from './account-gate.js';
import { createSchedulePanel } from './schedule-panel.js';
import { createScheduleStore } from '../store/schedule-store.js';
import { BASELINE_READINGS, buildBaseline, createBaselineStore, installationId } from '../store/voice-baseline.js';
import { previewDay, scheduleFor, segmentsOf } from '../store/schedule.js';
import { createAuthClient } from '../auth/supabase-auth.js';
import { allowedBoards } from '../auth/access.js';
import { createAltasPanel } from './altas-panel.js';
import { APP_CONFIG } from '../app-config.js';
import { createRemoteSource } from '../store/remote-workdays.js';
import { replayFrames } from '../stats/frame-recompute.js';
import { exactRecompute } from '../stats/exact-recompute.js';
import { decodeFrames } from '../store/frame-record.js';
import { LAB_CONDITIONS, labTimerText } from '../lab/lab-protocol.js';
import { WORK_ACTIVITIES, workFromForm } from '../store/work-activity.js';
import { attachCiuoSearch } from './ciuo-search.js';
import { digitsOnly } from '../identity/cuit.js';
import { createCuilLink, LINKED_PATTERN } from './cuil-link.js';
import { openPause } from '../store/work-pauses.js';

const CATEGORY_LABELS = {
  fonacion_atribuida: 'Fonación atribuida',
  voz_no_atribuida: 'Voz no atribuida',
  ruido_descartado: 'Ruido descartado',
  silencio: 'Silencio',
  senal_incierta: 'Señal incierta',
};
const ENGINE_TO_CATEGORY = {
  attributed: 'fonacion_atribuida',
  unattributed_voice: 'voz_no_atribuida',
  noise: 'ruido_descartado',
  silence: 'silencio',
  uncertain: 'senal_incierta',
};
const REASON_LABELS = {
  below_gate: 'Por debajo de la puerta de ruido',
  impulsive: 'Transitorio impulsivo',
  aperiodic: 'Señal aperiódica',
  out_of_band: 'Energía fuera de la banda vocal',
  weak_periodicity: 'Periodicidad insuficiente',
  low_snr: 'SNR insuficiente',
  speaker_mismatch: 'No coincide con el perfil',
  f0_out_of_range: 'Tono fuera del rango enrolado',
  no_profile: 'Sin perfil enrolado',
};
const MODE_LABELS = {
  [MODES.IDLE]: 'Listo',
  [MODES.CALIBRATING]: 'Calibrando ambiente',
  [MODES.ACOUSTIC_CALIBRATING]: 'Calibrando nivel',
  [MODES.ENROLLING]: 'Enrolando hablante',
  [MODES.REFERENCING]: 'Tomando referencia vocal',
  [MODES.CHECKING]: 'Probando el perfil',
  [MODES.RECORDING]: 'Grabando muestra (solo en memoria)',
  [MODES.MEASURING]: 'Midiendo',
  [MODES.PAUSED]: 'En pausa',
};
const DOSE_MODELS = ['none', 'linear', 'power', 'exponential', 'saturating'];
const DOSE_UNITS_TEXT = {
  calibrated: () => 'Presión calibrada en Pa.',
  normalized: (load) => `Intensidad relativa a tu voz normal (I = 1 a ${fixed(load.ownVoiceReferenceDbfs, 1)} dBFS): ciclos equivalentes a voz normal.`,
  relative: () => 'Unidades relativas (sin calibración de presión).',
};
const START_ERRORS = {
  stable_reference_required:
    'No se inició la sesión: falta la referencia estable de tu voz en este celular y esta diadema. Tomá las tres lecturas del texto.',
};
const INTERRUPTION_LABELS = {
  track_ended: 'el micrófono se desconectó o se revocó el permiso',
  context_suspended: 'el navegador suspendió el audio',
  context_interrupted: 'el sistema interrumpió el audio (llamada u otra app)',
  context_closed: 'el navegador cerró el audio',
};
const INTERRUPTION_ACTIONS = {
  paused: 'La sesión quedó en pausa y el hueco quedó marcado en la jornada.',
  cancelled: 'La tarea en curso se canceló; repetila cuando vuelva el audio.',
  none: '',
};
/** Hidden for less than this is not worth a notice when capture went on. */
const HIDDEN_NOTICE_MS = 5000;
const CALIBRATION_REASONS = {
  too_short: 'el tono fue demasiado corto',
  clipping: 'el tono satura la entrada; bajá la ganancia',
  silent: 'no se detectó el tono de referencia',
  unstable: 'el nivel del tono no fue estable',
};

const $ = (id) => document.getElementById(id);
const el = Object.fromEntries(
  [
    'device', 'connect', 'device-info', 'cal-ref', 'cal-pre', 'cal-post', 'cal-status', 'cal-drift', 'step-acoustic',
    'calibrate', 'enroll', 'reference', 'reference-status', 'step-reference', 'threshold', 'threshold-value',
    'noise-floor', 'enrolment', 'step-calibrate', 'step-enroll', 'progress', 'progress-label',
    'progress-value', 'progress-bar', 'message', 'start', 'pause', 'resume', 'finish', 'export',
    'mode-dot', 'mode-label', 'session-clock', 'status-card', 'kpi-category', 'kpi-reason', 'kpi-f0',
    'kpi-snr', 'kpi-score', 'kpi-level', 'kpi-level-unit', 'kpi-phonation-pct', 'kpi-phonation-time',
    'kpi-nonphonation-time', 'kpi-dose-time', 'kpi-dose-cycle', 'kpi-total-time', 'kpi-episodes', 'kpi-pause', 'kpi-h', 'kpi-zone', 'dose-units',
    'd-received', 'd-processed', 'd-dropped', 'd-discontinuities', 'd-overruns', 'd-max-ms', 'd-format',
  ].map((id) => [id, $(id)]),
);
const doseRows = Object.fromEntries(
  DOSE_MODELS.map((m) => {
    const row = document.querySelector(`tr[data-model="${m}"]`);
    return [m, { dose: row.querySelector('[data-dose]'), ratio: row.querySelector('[data-ratio]') }];
  }),
);
const categoryTimes = Object.fromEntries(Object.keys(CATEGORY_LABELS).map((c) => [c, $(`t-${c}`)]));

const manager = createAudioManager();
// The chart is shown only in the design's Medición (the technical view stays hidden): its minimal form.
const chart = createLoadChart($('load-chart'), { beta: DEFAULT_MODEL_PARAMS.beta, minimal: true });
let progress = null;
let busy = false;
let sessionStartedAt = null;
/** Random id of the session: the upload key, so it never carries the teacher code (spec §14). */
let sessionUuid = null;
let microphoneLabel = '';
let teacher = null; // teacher view (src/ui/teacher), created once every action exists

// ---------- formatting ----------
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const fixed = (v, d = 1) => (isNum(v) ? v.toFixed(d) : '—');
const percent = (v) => `${Math.round(100 * v)} %`;
/** Below this estimated own-voice acceptance the enrolment is worth repeating (provisional). */
const LOW_PROFILE_QUALITY = 0.6;
function duration(seconds) {
  if (!isNum(seconds)) return '—';
  const s = Math.floor(seconds);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
const dose = (v) => (!isNum(v) ? '—' : v < 1e6 ? v.toFixed(1) : v.toExponential(3));

/** textContent writes only when the value changed, to keep rAF frames cheap. */
function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}
function setAttr(node, name, value) {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

function say(text, tone = 'info') {
  el.message.textContent = text;
  el.message.dataset.tone = tone;
  teacher?.toast(text, tone);
}

// ---------- device & setup ----------
async function populateDevices() {
  const selected = el.device.value;
  const devices = await manager.listInputDevices();
  el.device.replaceChildren(
    new Option('Predeterminado del sistema', ''),
    ...devices.map((d) => new Option(d.label, d.deviceId, false, d.deviceId === selected)),
  );
}

// ---------- vocal-load score tab ----------
const SCORE_DOSE_NAMES = {
  none: 'D<sub>0</sub>', linear: 'D<sub>L</sub>', power: 'D<sub>P</sub>',
  exponential: 'D<sub>E</sub>', saturating: 'D<sub>S</sub>',
};
const scoreSeries = createScoreSeries();
/** Per-second phonated time and F0·I of the session, kept in the workday (perSecond). */
const secondSeries = createSecondSeries();
/** Primary frames of the session (level, F0, V/W/Q/Φ, category, SNR), kept with the saved workday. */
let frameLog = null;
const score = createScoreChart($('tab-score'), { series: scoreSeries });
const scoreDose = $('score-dose');

function applyScoreDose() {
  const dose = scoreDose.value;
  const unit = 'u';
  $('score-dose-name').innerHTML = SCORE_DOSE_NAMES[dose];
  setText($('score-dose-unit'), unit);
  setText($('score-rate-unit'), `${unit}/min`);
  score.configure({ dose, doseUnit: unit });
}
scoreDose.addEventListener('change', applyScoreDose);

function resetScore(load, startDate) {
  scoreSeries.reset();
  secondSeries.reset();
  const levelUnit = load.units === 'calibrated' ? 'dB SPL' : 'dBFS';
  setText($('score-level-unit'), levelUnit);
  $('score-empty').hidden = false;
  score.configure({ beta: load.params.beta, startDate, levelUnit });
  applyScoreDose();
}

function recordScoreFrame({ analysis: a, load, timestamp }) {
  const level = load.units === 'calibrated' && a.pressure > 0 ? splFromPressure(a.pressure) : a.levelDb;
  scoreSeries.push({
    t: timestamp, dt: a.dt, phi: a.phi, f0: a.phi ? a.f0 : null, level: a.phi ? level : null,
    h: load.h, doses: load.doses,
  });
  secondSeries.push({ dt: a.dt, phi: load.lastFrame?.phi ?? a.phi, f0: a.f0, intensity: load.lastFrame?.intensity ?? 0 });
  frameLog?.push(a, timestamp);
  if (scoreSeries.length === 1) $('score-empty').hidden = true;
  score.invalidate();
}

/**
 * Loads a past workday into the score (Partitura), replayed from its frames on this phone or in the
 * database. Not while a session is running or unsaved, so its live score is never lost.
 */
async function openPastScore(w) {
  if (manager.session && manager.session.mode !== MODES.IDLE) return say('Terminá la sesión en curso para ver la partitura de otra jornada.', 'error');
  if (hasUnsavedWork({ session: manager.session, workdaySaved })) return say('Guardá la jornada de esta sesión antes de ver la partitura de otra.', 'error');
  try {
    const got = await framesOfWorkday(w);
    if (!got) return say('Esta jornada no tiene datos por trama: no se puede dibujar su partitura.', 'error');
    resetScore({ units: got.header.units, params: { beta: DEFAULT_MODEL_PARAMS.beta } }, new Date(w.startedAt));
    showScoreSchedule(w.participantId, new Date(w.startedAt), w.date);
    replayFrames(got.header, got.frames, { series: scoreSeries });
    $('score-empty').hidden = scoreSeries.length > 0;
    score.invalidate();
    selectTab(tabIndex('score'));
    say(`Partitura de la jornada del ${new Date(w.startedAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}.`);
  } catch (error) {
    say(`No se pudo cargar la partitura: ${error.code === 'network' ? 'sin conexión' : error.message}`, 'error');
  }
}

// ---------- dashboards (Mi jornada, Dirección, Analítica) ----------
function downloadText(text, fileName, type) {
  const href = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement('a'), { href, download: fileName });
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 0);
}
// Local workdays, plus the opt-in sync of their summaries (spec §14.1): saves are queued in
// the outbox only while the sync panel has it enabled.
const localWorkdays = createIndexedDbRepository();
const outbox = createIndexedDbOutbox();
// Primary frames of each saved workday (vd-des-frames/1): deleted with their workday, sent
// after it while the sync is enabled.
const frameStore = createIndexedDbFrameStore();
// Signed-in account (odd/tasks/base-por-roles.md, T2-T3): roles and, for a teacher, the upload.
const auth = createAuthClient({ url: APP_CONFIG.supabaseUrl, anonKey: APP_CONFIG.supabaseAnonKey });
// The 0.9.0 settings kept the school's upload token on the device: it is no longer used.
forgetLegacySyncSettings();
/** Roles of the signed-in person (src/auth/access.js), null when signed out or unknown. */
let currentAccess = null;
/** Name (or email) of the signed-in account, for «Tus datos». */
let signedInName = '';
// Her workdays in the database, rebuilt from their frames for Mi jornada (odd/tasks/base-por-roles.md, T4).
// An analyst also reads the workdays of her schools, for Mi jornada and Analítica (T6); RLS decides.
const remoteWorkdays = createRemoteSource({
  auth,
  frames: frameStore,
  canRead: () => Boolean(currentAccess?.teacher || currentAccess?.analyst),
  myParticipant: () => currentAccess?.teacher?.participantId ?? null,
});
/** Header and decoded frames of a workday: kept on this phone, or downloaded once from the database. */
async function framesOfWorkday(w) {
  const kept = await frameStore.get(w.id);
  if (kept) return { header: kept.header, frames: decodeFrames(kept.header, kept.bytes) };
  return w.source === 'remote' ? remoteWorkdays.loadFrames(w) : null;
}
// Weekly schedule of the teacher (odd/tasks/horario-semanal.md): on this phone and, signed in, in the
// database; the score draws the declared workday above its tracks.
const scheduleStore = createScheduleStore({
  auth,
  signedInAs: () => currentAccess?.teacher?.participantId ?? null,
  signedIn: () => Boolean(currentAccess),
});
// Stable own-voice reference (odd/tasks/linea-base-a0.md, T4; protocol decision 2): three readings
// the first time a teacher uses this phone and headset; the doses use it, the daily reading stays
// as a covariate. On the phone by teacher code and, signed in, in the database.
const baselineStore = createBaselineStore({ auth, signedInAs: () => currentAccess?.teacher?.participantId ?? null });
let baselineReadings = []; // readings toward the stable reference in this session
const baselineWhere = () => ({ participantId: $('jr-participant').value.trim(), deviceId: installationId(), microphone: microphoneLabel });
/** The stable reference that applies now (null when calibrated or not taken yet), set on the session. */
function applyStableReference() {
  const session = manager.session;
  if (!session) return null;
  const stable = session.acousticCalibration ? null : baselineStore.current(baselineWhere());
  session.setStableReference(stable);
  return stable;
}
/** How many readings the reference step needs now: 3 without a stable reference here, else 1. */
function referenceStatus() {
  if (manager.session?.acousticCalibration) return { needed: 0, taken: 0 };
  return baselineStore.current(baselineWhere()) ? { needed: 1, taken: 0 } : { needed: BASELINE_READINGS, taken: baselineReadings.length };
}
const pad2 = (n) => String(n).padStart(2, '0');
const localDay = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
let scoreSchedule = null; // { participantId, date, startDate } of the score on screen
const WEEKDAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const setScheduleLabel = (text) => { $('tab-score').querySelector('[data-schedule-day]').textContent = text; };

/**
 * Before a session: the declared workday of today, or of the next day with classes, over the empty
 * score, so the teacher sees her schedule before she starts (odd/tasks/horario-semanal.md).
 */
async function showScorePreview() {
  if (scoreSeries.length > 0) return;
  const code = $('jr-participant').value.trim();
  if (!code) {
    scoreSchedule = null;
    setScheduleLabel('');
    return score.configure({ schedule: [] });
  }
  let preview = null;
  try {
    preview = previewDay(await scheduleStore.list(code), localDay(new Date()));
  } catch {
    preview = null;
  }
  if (scoreSeries.length > 0) return; // a session started meanwhile
  if (!preview) {
    scoreSchedule = null;
    setScheduleLabel('');
    return score.configure({ schedule: [] });
  }
  const [y, m, d] = preview.date.split('-').map(Number);
  const midnight = new Date(y, m - 1, d);
  scoreSchedule = { participantId: code, date: preview.date, startDate: midnight, preview: true };
  setScheduleLabel(preview.today ? 'Vista previa de hoy.' : `Vista previa: ${WEEKDAY_NAMES[midnight.getDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}.`);
  score.configure({ startDate: midnight, schedule: segmentsOf(preview.day, preview.date, midnight) });
}

/** Draws the workday bar of a teacher code on a date over the score that started at startDate. */
async function showScoreSchedule(participantId, startDate, date = localDay(startDate)) {
  scoreSchedule = { participantId, date, startDate };
  setScheduleLabel('');
  score.configure({ schedule: [] }); // never the bar of the previous score while this one loads
  if (!participantId) return;
  try {
    const day = scheduleFor(await scheduleStore.list(participantId), date);
    if (scoreSchedule?.startDate === startDate) score.configure({ schedule: segmentsOf(day, date, startDate) });
  } catch {
    // no schedule: the row stays hidden
  }
}
const syncPanel = createSyncPanel({ $, outbox, repository: localWorkdays, auth, frames: frameStore, onPurged: () => boards.refresh() });
// A rebuilt record of a saved workday keeps the recovery points recorded after it (hito 10).
const workdayRepository = withFrameDeletion(preserveRecovery(createOptInRepository({
  repository: localWorkdays,
  syncingRepository: createSyncingRepository(localWorkdays, outbox, {
    onEnqueued: () => syncPanel.flush(),
    onError: (error) => say(`La jornada quedó guardada en este equipo, pero no se pudo encolar su envío: ${error.message}`, 'error'),
  }),
  isEnabled: syncPanel.isQueueing,
})), frameStore);
// Recovery reminders (hito 10): a notification while the app is open, the in-app message
// otherwise; the calendar file covers the app being closed.
const recoveryNotifier = createRecoveryNotifier({
  list: () => workdayRepository.list(),
  notify: (r) => {
    const until = r.closesAt.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const body = `Abrí la app para registrar tu fatiga (${r.label}). Se puede hasta las ${until}.`;
    say(`Recuperación: ${body}`);
    try {
      if (globalThis.Notification?.permission === 'granted') new Notification('VocalDose · fatiga vocal', { body, tag: `${r.workdayId}:${r.slot}` });
    } catch {
      // Some mobile browsers only notify through a service worker; the in-app message stays.
    }
  },
});
const refreshReminders = () => recoveryNotifier.refresh().catch(() => {});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshReminders();
});
refreshReminders();

const boards = createBoards({
  roots: { teacher: $('tab-teacher'), director: $('tab-director'), analytics: $('tab-analytics') },
  bar: $('board-bar'),
  repository: workdayRepository,
  download: downloadText,
  say,
  remote: remoteWorkdays,
  onOpenScore: (w) => openPastScore(w),
  framesOf: framesOfWorkday,
  exact: exactRecompute,
  schedules: (code) => scheduleStore.list(code),
  // Dirección from the database for a signed-in director or analyst (T5): aggregates only.
  director: () => (currentAccess?.directorSchools.length || currentAccess?.analyst
    ? { summary: (p) => auth.rest('rpc/director_summary', { method: 'POST', body: { p_school: p.school ?? null, p_week: p.week ?? null, p_units: p.units ?? null, p_dose: p.dose, p_case_threshold: p.caseThreshold } }) }
    : null),
  reminders: {
    async enable() {
      if (!globalThis.Notification) return 'unsupported';
      const permission = await Notification.requestPermission();
      refreshReminders();
      return permission;
    },
    refresh: refreshReminders,
  },
});

const tabs = [
  { key: 'prep', button: $('tab-btn-prep'), panel: $('tab-prep') },
  { key: 'live', button: $('tab-btn-live'), panel: $('tab-live') },
  { key: 'close', button: $('tab-btn-close'), panel: $('tab-close') },
  { key: 'score', button: $('tab-btn-score'), panel: $('tab-score') },
  { key: 'teacher', button: $('tab-btn-teacher'), panel: $('tab-teacher'), board: 'teacher' },
  { key: 'director', button: $('tab-btn-director'), panel: $('tab-director'), board: 'director' },
  { key: 'analytics', button: $('tab-btn-analytics'), panel: $('tab-analytics'), board: 'analytics' },
  { key: 'altas', button: $('tab-btn-altas'), panel: $('tab-altas') },
];
// «Altas» (odd/tasks/altas-responsable.md): the study lead creates accounts; the tab shows only for her.
createAltasPanel({
  root: $('tab-altas'),
  auth,
  download: (blob, name) => downloadText(blob, name, blob.type),
  redirectTo: () => `${location.origin}${location.pathname}`,
});
/** Tabs the signed-in role may open (src/auth/access.js); preparing and closing a workday, always. */
const withSession = (boards) => new Set([...boards, 'prep', 'close']);
let allowed = withSession(allowedBoards(null));
function applyAccess(access) {
  allowed = withSession(allowedBoards(access));
  tabs.forEach(({ key, button }) => { button.hidden = !allowed.has(key); });
  if (!allowed.has(tabs[currentTab].key)) selectTab(0);
}
const tabIndex = (key) => tabs.findIndex((t) => t.key === key);
let currentTab = 0;
function selectTab(index) {
  currentTab = index;
  tabs.forEach(({ button, panel }, i) => {
    const selected = i === index;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    panel.hidden = !selected;
  });
  if (tabs[index].key === 'score') score.refresh();
  boards.show(tabs[index].board ?? null);
  // «Medir» or «Resultados» (odd/tasks/pantallas-voz-laboral.md, S6): the session buttons belong to measuring.
  document.body.dataset.tabGroup = ['prep', 'live', 'close'].includes(tabs[index].key) ? 'measure' : 'results';
}

// ---------- workday form (codes, VAS, context events, save) ----------
// Job (odd/tasks/pantallas-voz-laboral.md, S3): a closed list, and its CIUO-88 code from the list,
// grouped by major group; only the code is stored (odd/tasks/cuil-seudonimo-ciuo.md, S2).
$('jr-activity').append(new Option('Elegí tu puesto…', ''), ...Object.entries(WORK_ACTIVITIES).map(([id, label]) => new Option(label, id)));
// The CIUO is found by number or text in the box above the select (odd/tasks/codes-input-rules.md, S3).
attachCiuoSearch({ input: $('jr-ciuo-search'), select: $('jr-ciuo') });
// CUIL and CUIT fields (data-digits) keep only digits, at most 11, while typing or pasting
// (odd/tasks/codes-input-rules.md, S1). Capture phase: the field is clean before its own listeners
// (the CUIL link, the phone view's mirror) read it.
document.addEventListener('input', (e) => {
  const field = e.target;
  if (!(field instanceof HTMLInputElement) || !field.hasAttribute('data-digits')) return;
  const clean = digitsOnly(field.value);
  if (clean !== field.value) field.value = clean;
}, true);
// The CUIL is not in this list: only its pseudonym (jr-participant) is remembered.
const WORKDAY_FIELDS = ['jr-participant', 'jr-school', 'jr-classroom', 'jr-activity', 'jr-work-other', 'jr-ciuo'];
/** The job and its CIUO code, or null until both are chosen. */
function currentWork() {
  return workFromForm({ activity: $('jr-activity').value, ciuo: $('jr-ciuo').value, other: $('jr-work-other').value, lab: Boolean(labProtocol()) });
}
// «CUIL Trabajador» (odd/tasks/cuil-seudonimo-ciuo.md, S3): the server turns it into her pseudonym.
createCuilLink({
  input: $('jr-cuil'),
  target: $('jr-participant'),
  status: $('jr-cuil-status'),
  requestPseudonym: async (cuil) => (await auth.fn('seudonimo', { cuil })).participantId,
});
/** The worker's pseudonym; throws until her CUIL is linked. */
function linkedParticipant() {
  const code = $('jr-participant').value.trim();
  if (!LINKED_PATTERN.test(code)) throw new RangeError('Vinculá el CUIL del trabajador antes de guardar la jornada.');
  return code;
}
let workdayEvents = [];
let workdaySaved = false;
for (const id of WORKDAY_FIELDS) {
  try { $(id).value = localStorage.getItem(`dosimetro.${id}`) ?? ''; } catch { /* storage unavailable */ }
  $(id).addEventListener('change', () => {
    try { localStorage.setItem(`dosimetro.${id}`, $(id).value.trim()); } catch { /* storage unavailable */ }
  });
}
const vasValue = (id) => {
  const raw = $(id).value.trim();
  if (raw === '') return null;
  const v = Number(raw);
  if (!(v >= 0 && v <= 100)) throw new RangeError('La EVA debe estar entre 0 y 100.');
  return v;
};
const assessment = createVoiceAssessmentPanel({
  $,
  say,
  getSession: () => manager.session,
  getMicrophone: () => microphoneLabel,
  getParticipant: () => validateCode('Participante', $('jr-participant').value.trim()),
  downloadCsv,
  csvFileName,
});
/**
 * Workday of the current session. A checkpoint (lenient) skips an invalid VAS instead of
 * failing; the codes are always required, since they make the record id.
 */
function currentWorkday({ lenient = false } = {}) {
  const vas = (id) => {
    try { return vasValue(id); } catch (error) { if (lenient) return null; throw error; }
  };
  let work;
  try { work = currentWork(); } catch (error) { if (!lenient) throw error; work = null; } // the autosave never stops on it
  const meta = {
    participantId: linkedParticipant(),
    schoolId: $('jr-school').value.trim() || undefined, // from her account; none without institution
    classroom: workdaySector($('jr-classroom').value, Boolean(labProtocol())),
    fatiguePre: vas('jr-pre'),
    fatiguePost: vas('jr-post'),
    ...(labProtocol() ? { protocol: labProtocol() } : {}),
    ...(work ? { work } : {}),
    events: [...workdayEvents, ...detectEvents(scoreSeries)].sort((a, b) => a.t - b.t),
    assessment: assessment.forWorkday(),
  };
  return buildWorkday({ meta, load: manager.session.load, series: scoreSeries, seconds: secondSeries, startedAt: sessionStartedAt, sessionUuid: sessionUuid ?? undefined, algorithmVersion: ALGORITHM_VERSION, source: 'live' });
}
/** Frame log of a session: how its P_k is built (calibration or own-voice A_0), P_0 and units. */
function newFrameLog(session, load) {
  const calibration = session.sessionCalibration;
  const pressureScale = calibration
    ? { mode: 'calibrated', coefficient: calibration.coefficient }
    : session.stableReference?.a0Rms > 0 && session.voiceReference?.rms > 0
      ? { mode: 'own_voice', a0Rms: session.stableReference.a0Rms, a0DailyRms: session.voiceReference.rms } // decision 2
      : session.voiceReference?.rms > 0 ? { mode: 'own_voice', a0Rms: session.voiceReference.rms } : { mode: 'relative' };
  return createFrameLog({
    sampleRate: session.sampleRate,
    frameSize: frameSizeFor(session.sampleRate),
    pressureScale,
    referencePressure: load.referencePressure,
    units: load.units,
    algorithmVersion: ALGORITHM_VERSION,
  });
}
/** Keeps the primary frames of a saved workday; the workday stays saved if this fails. */
async function saveFrames(workday) {
  const encoded = frameLog?.encode();
  if (!encoded) return;
  try {
    await frameStore.put({ workdayId: workday.id, ...encoded });
    if (syncPanel.isQueueing()) {
      await enqueueFrames(outbox, { workdayId: workday.id, syncKey: syncKey(workday) });
      syncPanel.flush();
    }
  } catch (error) {
    say(`La jornada quedó guardada, pero no sus datos por trama: ${error.message}`, 'error');
  }
}
// Pauses marked live from the phone (odd/tasks/pantallas-voz-laboral.md, S4-S5): events only; the
// session keeps measuring, so the dose counts the voice of the pauses too.
const pauseTime = () => manager.session?.latest?.timestamp ?? 0; // the score clock, like the other events
function markPause(type) {
  if (openPause(workdayEvents)) endPause();
  workdayEvents.push({ t: pauseTime(), type: 'pausa', source: 'docente', note: type });
}
function endPause() {
  if (openPause(workdayEvents)) workdayEvents.push({ t: pauseTime(), type: 'fin_pausa', source: 'docente' });
}

/** The starting fatigue of this workday completes the next morning of her previous one, if open. */
async function carryMorning(workday) {
  try {
    const earlier = carryMorningFatigue(await workdayRepository.list(), workday);
    for (const w of earlier) await workdayRepository.save(w);
    if (earlier.length) boards.refresh();
  } catch (error) {
    say(`La jornada quedó guardada, pero no se pudo completar la mañana siguiente de la anterior: ${error.message}`, 'error');
  }
}
/** Saves the workday of the last session; resolves to it, or null when it could not be saved. */
async function saveWorkday() {
  try {
    const workday = currentWorkday();
    if (autosave) {
      await autosave.finalize(workday); // waits for a checkpoint in flight, then writes the clean record
      boards.refresh();
    } else {
      await boards.save(workday);
    }
    await saveFrames(workday);
    await carryMorning(workday);
    workdaySaved = true;
    refreshReminders();
    setText($('jr-status'), `Guardada ${workday.id}`);
    say(workday.protocol
      ? workday.protocol.condition === 'E'
        ? 'Prueba guardada (condición E). Quedate con la app abierta: te pregunta la fatiga a los +5, +15 y +30 s y la mañana simulada a los +60 s.'
        : `Sesión de laboratorio guardada (condición ${workday.protocol.condition}). Quedate con la app abierta: te pregunta la fatiga a los +5, +15 y +30 min de terminar, y mañana entre las 05:00 y las 12:00.`
      : `Jornada guardada (${workday.events.length} eventos). Ya aparece en Mi jornada, Dirección y Analítica. Mañana, entre las 05:00 y las 12:00, registrá tu fatiga en «Mi jornada» (si empezás otra jornada, la fatiga del inicio la completa sola); ahí podés agregar el aviso a tu calendario.`);
    return workday;
  } catch (error) {
    say(`No se pudo guardar la jornada: ${error.message.includes('code of') || error.message.includes('hasta 32 letras') ? 'revisá los códigos: CUIT de 11 dígitos y sector con hasta 32 letras, números o espacios (por ejemplo «Box Clientes»).' : error.message}`, 'error');
    return null;
  }
}
/**
 * The technical view warns when the acoustic voice takes or the Borg effort of a timepoint are
 * missing, but lets the user go on (testing and calibration sessions); the teacher view requires them.
 */
function confirmMissingSamples(timepoint) {
  const missing = [
    ...(assessment.samplesDone(timepoint) ? [] : ['las pruebas de voz (vocal /a/ y lectura del texto)']),
    ...($(`va-${timepoint.toLowerCase()}-borg`).value !== '' ? [] : ['el esfuerzo (Borg CR10)']),
  ];
  if (!missing.length) return true;
  const when = timepoint === 'PRE' ? 'antes de empezar' : 'al terminar';
  // eslint-disable-next-line no-alert
  return window.confirm(`Faltan ${missing.join(' y ')} ${when}. ¿Seguir de todos modos?`);
}
$('jr-save').addEventListener('click', () => (confirmMissingSamples('POST') ? saveWorkday() : null));
tabs.forEach(({ button }, i) => {
  button.addEventListener('click', () => selectTab(i));
  button.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const step = event.key === 'ArrowRight' ? 1 : tabs.length - 1;
    let next = (i + step) % tabs.length;
    while (!allowed.has(tabs[next].key)) next = (next + step) % tabs.length;
    selectTab(next);
    tabs[next].button.focus();
  });
});

function onSessionEvent(event) {
  if (event.type === 'progress') progress = event;
  else if (event.type === 'frame') {
    const category = event.analysis.category;
    chart.push(event.timestamp, event.load.h, category);
    recordScoreFrame(event);
  }
}

/** Opens the chosen microphone; resolves true when connected. */
async function connectMicrophone() {
  busy = true;
  try {
    const info = await manager.open({ deviceId: el.device.value || undefined });
    info.session.subscribe(onSessionEvent);
    info.session.setCaptureSettings(info.trackSettings); // recorded with each session (AGC, spec §10.1)
    info.session.setSimilarityThreshold(Number(el.threshold.value));
    const s = info.trackSettings;
    microphoneLabel = info.deviceLabel || '';
    baselineReadings = []; // another microphone: its own stable reference
    const processed = ['echoCancellation', 'noiseSuppression', 'autoGainControl'].filter((k) => s[k] === true);
    setText(
      el['device-info'],
      processed.length
        ? `${info.deviceLabel} · el navegador mantiene activo: ${processed.join(', ')}`
        : `${info.deviceLabel || 'Micrófono'} · captura sin procesar`,
    );
    setText(el['d-format'], `${info.sampleRate} Hz · tramas de ${info.frameSize} muestras (${fixed((1000 * info.frameSize) / info.sampleRate, 1)} ms)`);
    await populateDevices();
    say('Micrófono conectado. Calibrá el ambiente en silencio.');
    return true;
  } catch (error) {
    say(`No se pudo conectar el micrófono: ${error.message}`, 'error');
    return false;
  } finally {
    busy = false;
  }
}
el.connect.addEventListener('click', connectMicrophone);

el.threshold.addEventListener('input', () => {
  setText(el['threshold-value'], Number(el.threshold.value).toFixed(2));
  manager.session?.setSimilarityThreshold(Number(el.threshold.value));
});

async function runTask(label, fn, done) {
  try {
    say(`${label} en curso…`);
    const result = await fn();
    say(done(result));
    return true;
  } catch (error) {
    // Cancelled from the flow («Cancelar»): no error, just say so.
    if (/ cancelled$/.test(error.message)) say(`${label} cancelada.`);
    else say(`${label}: ${error.message}`, 'error');
    return false;
  } finally {
    progress = null;
  }
}

const calibrationMessage = (error) => CALIBRATION_REASONS[error.reason] ?? error.message;

async function runCalibration(phase) {
  const referenceDbSpl = Number(el['cal-ref'].value);
  if (!(referenceDbSpl >= 60 && referenceDbSpl <= 140)) return say('Ingresá un nivel de referencia entre 60 y 140 dB SPL.', 'error');
  try {
    say(phase === 'pre' ? 'Calibración acústica en curso…' : 'Verificación de calibración en curso…');
    const cal = await manager.session.calibrateAcoustic({ referenceDbSpl, phase });
    if (phase === 'pre') {
      say(`Calibración aplicada: C = ${fixed(cal.coefficient, 3)} Pa por unidad digital. Se usa desde la próxima sesión.`);
    } else {
      const d = manager.session.calibrationDrift;
      say(d.withinTolerance ? 'Deriva dentro de la tolerancia. Exportá el CSV para incluirla.' : 'Deriva fuera de tolerancia: la sesión puede no ser válida.', d.withinTolerance ? 'info' : 'error');
    }
  } catch (error) {
    say(`Calibración acústica: ${calibrationMessage(error)}`, 'error');
  } finally {
    progress = null;
  }
}

el['cal-pre'].addEventListener('click', () => runCalibration('pre'));
el['cal-post'].addEventListener('click', () => runCalibration('post'));

const calibrateAmbient = () =>
  runTask('Calibración', () => manager.session.calibrate(), (rms) => `Ambiente calibrado: ${fixed(toDb(rms), 1)} dBFS. Ahora enrolá la voz.`);
el.calibrate.addEventListener('click', calibrateAmbient);
const enrollSpeaker = () =>
  runTask('Enrolamiento', () => manager.session.enroll(), () => {
    const quality = manager.session.profileQuality;
    if (quality !== null && quality < LOW_PROFILE_QUALITY) {
      return `Perfil creado, pero reconoce solo el ${percent(quality)} de tu voz de prueba. Conviene repetir el enrolamiento: 15 s continuos, primero voz normal y después en voz alta.`;
    }
    const range = manager.session.profile?.f0Range;
    const f0 = range ? ` Tu tono: ${Math.round(range.low)}-${Math.round(range.high)} Hz.` : '';
    const next = manager.session.acousticCalibration ? 'Ya podés iniciar.' : 'Ahora tomá la referencia vocal.';
    return `Perfil creado${quality === null ? '' : `: reconoce el ${percent(quality)} de tu voz de prueba`}.${f0} ${next}`;
  });
el.enroll.addEventListener('click', enrollSpeaker);

/** «Probá tu perfil» (design, Enrolamiento): the test phrase's score against the threshold, or false. */
async function checkProfile() {
  let result = null;
  const ok = await runTask('Prueba del perfil', async () => (result = await manager.session.checkProfile()),
    (r) => (r.recognized ? 'Te reconoce.' : 'No te reconoce con esta exigencia.'));
  return ok ? result : false;
}

/** P90 - P10 of the reference reading: how steady the habitual voice was (spec §10.1). */
const referenceSpread = (ref) => ref.p90Dbfs - ref.p10Dbfs;

/**
 * Standardised habitual-voice reading (spec §10.1). Without a stable reference for this teacher,
 * phone and headset, it is one of the three enrolment readings (decision 2); the last one is also
 * the day's reading. Resolves to { done, taken, needed }, or false when the reading failed.
 */
async function takeReference() {
  const where = baselineWhere();
  if (!where.participantId && !manager.session.acousticCalibration) {
    say('Completá el código de participante antes de la referencia vocal: la referencia estable es de cada participante.', 'error');
    return false;
  }
  const enrolling = !manager.session.acousticCalibration && !baselineStore.current(where);
  try {
    say(enrolling
      ? `Referencia estable, lectura ${baselineReadings.length + 1} de ${BASELINE_READINGS}: leé el texto con tu voz habitual…`
      : 'Referencia vocal en curso: leé el texto con tu voz habitual…');
    const ref = await manager.session.captureVoiceReference({ textId: STANDARD_TEXT_ID });
    const taken = `${fixed(ref.levelDbfs, 1)} dBFS (P10–P90: ${fixed(referenceSpread(ref), 1)} dB, ${fixed(ref.validS, 1)} s de tu voz)`;
    if (enrolling) {
      baselineReadings.push(ref);
      if (baselineReadings.length < BASELINE_READINGS) {
        say(`Lectura ${baselineReadings.length} de ${BASELINE_READINGS} tomada: ${taken}. Descansá unos segundos y tomá la siguiente.`);
        return { done: false, taken: baselineReadings.length, needed: BASELINE_READINGS };
      }
      const baseline = buildBaseline({ ...where, readings: baselineReadings, createdAt: new Date().toISOString() });
      baselineReadings = [];
      const saved = await baselineStore.save(baseline);
      applyStableReference();
      say(`Referencia estable lista: ${fixed(baseline.levelDbfs, 1)} dBFS, las tres lecturas varían un ${fixed(baseline.cvPct, 1)} %${saved.remote === 'pending' ? ' (se envía a la base cuando haya conexión)' : ''}. La última lectura es también la de hoy. Ya podés iniciar.`);
      return { done: true, taken: BASELINE_READINGS, needed: BASELINE_READINGS };
    }
    const stable = applyStableReference();
    const diff = stable ? ` · ${ref.levelDbfs - stable.levelDbfs >= 0 ? '+' : '−'}${fixed(Math.abs(ref.levelDbfs - stable.levelDbfs), 1)} dB respecto de tu referencia estable` : '';
    say(`Referencia tomada: ${taken}${diff}. Ya podés iniciar.`);
    return { done: true, taken: 1, needed: 1 };
  } catch (error) {
    say(error.code === 'reference_too_short'
      ? 'Referencia vocal: se reconoció muy poco de tu voz. Repetila leyendo el texto de corrido durante los 30 s.'
      : `Referencia vocal: ${error.message}`, 'error');
    return false;
  } finally {
    progress = null;
  }
}
el.reference.addEventListener('click', takeReference);
$('jr-participant').addEventListener('input', () => { baselineReadings = []; }); // another teacher: her own readings

// ---------- capture lifecycle (microphone, AudioContext, visibility, exit) ----------
let openGap = null; // workday event of the interruption in course, closed when audio returns
function onLifecycleEvent(event) {
  if (event.type === 'interrupted') {
    if (event.action === 'paused') {
      openGap = { t: event.timestamp ?? 0, type: 'otro', source: 'algoritmo', note: `interrupcion:${event.reason}` };
      workdayEvents.push(openGap);
    }
    const next = event.reason === 'track_ended'
      ? ' Finalizá y guardá la jornada; reconectar el micrófono inicia una sesión nueva.'
      : event.action === 'paused' ? ' Cuando vuelva el audio, tocá Continuar.' : '';
    say(`Captura interrumpida: ${INTERRUPTION_LABELS[event.reason]}. ${INTERRUPTION_ACTIONS[event.action]}${next}`, 'error');
  } else if (event.type === 'restored') {
    if (openGap) openGap.durationS = event.interruptedMs / 1000;
    openGap = null;
    const paused = manager.session?.mode === MODES.PAUSED;
    say(`El audio volvió tras ${duration(event.interruptedMs / 1000)} sin captura.${paused ? ' La sesión sigue en pausa: tocá Continuar.' : ''}`);
  } else if (event.type === 'visible' && !manager.interruption && event.hiddenMs >= HIDDEN_NOTICE_MS) {
    const measuring = manager.session?.mode === MODES.MEASURING;
    if (measuring && event.capturing) say(`La página estuvo ${duration(event.hiddenMs / 1000)} en segundo plano; la captura siguió.`);
  } else if (event.type === 'visible' && manager.interruption) {
    say(`La captura sigue detenida: ${INTERRUPTION_LABELS[manager.interruption.reason]}.`, 'error');
  }
}
manager.onLifecycle(onLifecycleEvent);
// Checkpoint before the browser may freeze or kill the page.
bindAutosaveTriggers({ onLifecycle: manager.onLifecycle, page: window, getAutosave: () => autosave });

// ---------- workday autosave (checkpoints in IndexedDB, spec §12.2) ----------
let autosave = null; // autosaver of the current / last session
let autosaveWarned = false;
function startAutosave() {
  autosaveWarned = false;
  autosave = createWorkdayAutosaver({
    // A checkpoint also keeps the frames so far, so a session closed without saving keeps them.
    repository: {
      ...workdayRepository,
      async save(workday) {
        const saved = await workdayRepository.save(workday);
        const encoded = workday.checkpoint?.status === 'in_progress' ? frameLog?.encode() : null;
        if (encoded) await frameStore.put({ workdayId: workday.id, ...encoded }).catch(() => {});
        return saved;
      },
    },
    snapshot: () => currentWorkday({ lenient: true }),
    onError(error) {
      if (autosaveWarned) return;
      autosaveWarned = true;
      const codes = error.message.includes('code of');
      say(codes
        ? 'Autoguardado inactivo: completá participante, lugar de trabajo y sector con códigos para que la jornada se guarde sola.'
        : `No se pudo autoguardar la jornada: ${error.message}`, 'error');
    },
  });
  autosave.start();
}
/** Recovered sessions are re-saved as 'recovered'; once the account is known, so they are queued when it uploads. */
const recoverLostSessions = () => recoverCheckpoints(workdayRepository)
  .then(async (lost) => {
    if (lost.length === 0) return;
    if (syncPanel.isQueueing()) {
      for (const w of lost) {
        if (await frameStore.get(w.id)) await enqueueFrames(outbox, { workdayId: w.id, syncKey: syncKey(w) });
      }
      syncPanel.flush();
    }
    const at = (w) => new Date(w.checkpoint.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    say(`Se recuperó${lost.length > 1 ? 'n' : ''} ${lost.map((w) => `${w.id} (autoguardada ${at(w)})`).join(', ')}: la sesión se cerró sin guardar. Ya aparece en los tableros.`);
    boards.refresh();
  })
  .catch((error) => say(`No se pudieron revisar las jornadas autoguardadas: ${error.message}`, 'error'));

window.addEventListener('beforeunload', (event) => {
  if (!hasUnsavedWork({ session: manager.session, workdaySaved })) return;
  event.preventDefault();
  event.returnValue = ''; // older browsers need it to show the standard prompt
});

// ---------- session controls ----------
/** Starts a measuring session; resolves true when it started. */
async function startSession() {
  if (hasUnsavedWork({ session: manager.session, workdaySaved })) {
    if (!window.confirm('La sesión anterior no se guardó como jornada. ¿Descartarla e iniciar una nueva?')) return false;
    try {
      await autosave?.discard();
    } catch (error) {
      say(`No se pudo descartar el autoguardado anterior: ${error.message}`, 'error');
      return false;
    }
  }
  try {
    const stable = applyStableReference();
    if (!stable && !manager.session.acousticCalibration) throw Object.assign(new Error('stable reference required'), { code: 'stable_reference_required' });
    baselineStore.flush(baselineWhere().participantId).catch(() => {}); // a reference still waiting to go up
    const load = manager.session.start();
    frameLog = newFrameLog(manager.session, load);
    chart.reset({ beta: load.params.beta });
    sessionStartedAt = new Date();
    sessionUuid = globalThis.crypto?.randomUUID?.();
    resetScore(load, sessionStartedAt);
    showScoreSchedule($('jr-participant').value.trim(), sessionStartedAt);
    workdayEvents = [];
    openGap = null;
    workdaySaved = false;
    manager.keepAwake(true);
    startAutosave();
    setText($('jr-status'), 'Midiendo…');
    selectTab(tabIndex('live')); // preparation done: the live panel
    setText(el['dose-units'], DOSE_UNITS_TEXT[load.units](load));
    say('Sesión en curso.');
    return true;
  } catch (error) {
    say(START_ERRORS[error.code] ?? error.message, 'error');
    return false;
  }
}
el.start.addEventListener('click', () => (confirmMissingSamples('PRE') ? startSession() : null));
function pauseSession() {
  manager.session.pause();
  manager.keepAwake(false);
  autosave?.checkpoint();
  say('Sesión en pausa. Podés continuar o exportar lo registrado hasta ahora.');
}
el.pause.addEventListener('click', pauseSession);
/** Must run from a user gesture, so a suspended audio context can be resumed. */
async function resumeSession() {
  if (manager.interruption && !(await manager.resumeContext())) {
    say(`No se puede continuar: ${INTERRUPTION_LABELS[manager.interruption.reason]}.`, 'error');
    return false;
  }
  manager.session.resume();
  manager.keepAwake(true);
  say('Sesión en curso.');
  return true;
}
el.resume.addEventListener('click', resumeSession);
function finishSession() {
  manager.session.stop();
  manager.keepAwake(false);
  autosave?.stop();
  autosave?.checkpoint(); // kept until the manual save replaces it or the session is discarded
  say(`Sesión finalizada: ${manager.session.recordCount} tramas registradas.`); // the closing tests are hidden for now (S11)
  selectTab(tabIndex('close')); // POST, the PRE-POST change and saving
}
el.finish.addEventListener('click', finishSession);
// Optional .csv.gz: the plain .csv stays the default; without CompressionStream the option is off.
const gzipOption = $('export-gzip');
if (!supportsGzip()) {
  gzipOption.disabled = true;
  gzipOption.parentElement.title = 'Este navegador no puede comprimir: se exporta el .csv sin comprimir.';
}
let exporting = false;
/** Downloads the session's frames as CSV (one row per frame), compressed when the option is on. */
async function exportCsv() {
  const chunks = manager.session?.exportCsvChunks(); // pieces of ~10 000 rows, never one huge string
  if (!chunks) return say('No hay tramas registradas para exportar.', 'error');
  const fileName = csvFileName(sessionStartedAt ?? new Date());
  if (!gzipOption.checked) return say(`CSV exportado: ${downloadCsv(chunks, { fileName })}`);
  exporting = true;
  say('Comprimiendo el CSV…');
  try {
    const result = await downloadCsvGzip(chunks, { fileName });
    if (result.compressed) say(`CSV comprimido exportado: ${result.fileName}`);
    else say(`No se pudo comprimir (${result.reason === 'unsupported' ? 'el navegador no lo permite' : result.error.message}); se exportó sin comprimir: ${result.fileName}`, 'error');
  } finally {
    exporting = false;
  }
}
el.export.addEventListener('click', exportCsv);

// ---------- render loop ----------
function renderControls(session) {
  const mode = session?.mode ?? null;
  const idle = mode === MODES.IDLE;
  el.connect.disabled = busy || (mode !== null && !idle);
  el.device.disabled = el.connect.disabled;
  el.calibrate.disabled = !idle;
  el['cal-ref'].disabled = !idle;
  el['cal-pre'].disabled = !idle;
  el['cal-post'].disabled = !idle || !session?.sessionCalibration || !session.recordCount;
  el.enroll.disabled = !idle || session.noiseFloorRms === null;
  el.threshold.disabled = mode === MODES.MEASURING || mode === MODES.PAUSED;
  el.reference.disabled = !idle || session.profile === null;
  el.start.disabled = !idle || session.profile === null || (session.acousticCalibration === null && session.voiceReference === null);
  // While a session runs, its buttons stay at hand in every tab.
  document.body.toggleAttribute('data-measuring', mode === MODES.MEASURING || mode === MODES.PAUSED);
  el.pause.disabled = mode !== MODES.MEASURING;
  el.resume.disabled = mode !== MODES.PAUSED;
  el.finish.disabled = mode !== MODES.MEASURING && mode !== MODES.PAUSED;
  el.export.disabled = exporting || !(idle || mode === MODES.PAUSED) || !session?.recordCount;
  const measuring = mode === MODES.MEASURING || mode === MODES.PAUSED;
  $('jr-save').disabled = !idle || !session?.recordCount || workdaySaved || !sessionStartedAt;
  if (measuring && autosave?.lastSavedAt) {
    setText($('jr-status'), `Midiendo… · autoguardada ${autosave.lastSavedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  }
  assessment.renderControls(session);

  setAttr(el['mode-dot'], 'data-mode', mode ?? 'none');
  const interrupted = mode !== null && manager.interruption !== null;
  setText(el['mode-label'], mode ? `${MODE_LABELS[mode]}${interrupted ? ' · captura interrumpida' : ''}` : 'Sin audio');

  if (session) {
    const cal = session.acousticCalibration;
    setText(el['cal-status'], cal ? `${fixed(cal.referenceDbSpl, 1)} dB SPL · C = ${fixed(cal.coefficient, 3)}` : 'Sin calibrar');
    setAttr(el['step-acoustic'], 'data-done', String(cal !== null));
    const drift = session.calibrationDrift;
    if (drift) {
      setText(el['cal-drift'], `Deriva post: ${fixed(drift.db, 2)} dB (${fixed(drift.percent, 1)} %) · tolerancia ±${drift.toleranceDb} dB`);
      setAttr(el['cal-drift'], 'data-alert', String(!drift.withinTolerance));
    }
    setText(el['noise-floor'], session.noiseFloorRms === null ? 'Sin medir' : `${fixed(toDb(session.noiseFloorRms), 1)} dBFS`);
    setAttr(el['step-calibrate'], 'data-done', String(session.noiseFloorRms !== null));
    setAttr($('step-mic'), 'data-done', 'true');
    const quality = session.profileQuality;
    setText(el.enrolment, !session.profile ? 'Sin perfil' : quality === null ? `${session.profile.prototypes.length} prototipos` : `Reconoce ${percent(quality)} de tu voz`);
    setAttr(el['step-enroll'], 'data-done', String(session.profile !== null));
    const ref = session.voiceReference;
    const status = referenceStatus();
    const stable = session.acousticCalibration ? null : baselineStore.current(baselineWhere());
    const daily = ref ? `${fixed(ref.levelDbfs, 1)} dBFS · P10–P90 ${fixed(referenceSpread(ref), 1)} dB` : 'Sin tomar';
    setText(el['reference-status'], session.acousticCalibration ? 'No hace falta (calibrado)'
      : stable ? `Hoy: ${daily} · estable ${fixed(stable.levelDbfs, 1)} dBFS`
        : `Estable: lectura ${status.taken} de ${status.needed}${ref ? ` · última ${daily}` : ''}`);
    setText(el.reference, stable || session.acousticCalibration ? 'Tomar referencia (30 s)' : `Lectura ${status.taken + 1} de ${status.needed} (30 s)`);
    setAttr(el['step-reference'], 'data-done', String(ref !== null && (stable !== null || Boolean(session.acousticCalibration))));
  }

  if (progress?.mode === MODES.RECORDING && session?.mode !== MODES.RECORDING) progress = null; // take finished or cancelled
  el.progress.hidden = !progress;
  if (progress) {
    const enrolling = progress.mode === MODES.ENROLLING;
    const done = enrolling || progress.mode === MODES.CHECKING ? progress.validTime : progress.elapsed;
    // Guided enrolment: the profile must cover the raised classroom voice too (spec §6.1).
    const enrolPhase = done < progress.target / 2 ? 'Voz normal' : 'Ahora en voz alta';
    const recordingPhase = done < progress.leadInSeconds ? 'Silencio' : 'Grabando (solo en memoria)';
    const label = enrolling
      ? enrolPhase
      : progress.mode === MODES.REFERENCING
        ? 'Leé el texto con tu voz habitual'
        : progress.mode === MODES.CHECKING
        ? 'Hablá con tu voz de siempre'
        : progress.mode === MODES.RECORDING
        ? recordingPhase
        : progress.mode === MODES.ACOUSTIC_CALIBRATING ? 'Tono de referencia' : 'Ambiente';
    setText(el['progress-label'], label);
    setText(el['progress-value'], `${fixed(done, 1)} / ${progress.target} s`);
    el['progress-bar'].style.width = `${Math.min(100, (100 * done) / progress.target)}%`;
  }
}

function renderLive(session) {
  const load = session?.load;
  const enrolling = session?.mode === MODES.ENROLLING;
  // Outside enrolment, only frames of a measuring session are shown: the last
  // enrolment frame (classified without a profile) must not linger as "voz no atribuida".
  const a = enrolling || load || session?.mode === MODES.REFERENCING ? session.latest?.analysis : undefined;
  const validForProfile = enrolling && a?.V === 1 && a?.Q === 1;
  const category = validForProfile ? 'fonacion_atribuida' : a?.category ?? 'none';
  setAttr(el['status-card'], 'data-category', category);
  setText(el['kpi-category'], validForProfile ? 'Voz válida para el perfil' : CATEGORY_LABELS[category] ?? '—');
  const reason = enrolling ? (validForProfile ? null : a?.rejectionReason === 'no_profile' ? null : a?.rejectionReason) : a?.rejectionReason;
  setText(el['kpi-reason'], enrolling && !reason ? 'Enrolando…' : reason ? REASON_LABELS[reason] ?? reason : ' ');
  setText(el['kpi-f0'], fixed(a?.f0, 1));
  setText(el['kpi-snr'], fixed(a?.snrDb, 1));
  setText(el['kpi-score'], fixed(a?.speakerScore, 2));
  const calibrated = load?.units === 'calibrated';
  setText(el['kpi-level'], fixed(calibrated && a?.pressure > 0 ? splFromPressure(a.pressure) : a?.levelDb, 1));
  setText(el['kpi-level-unit'], calibrated ? 'dB SPL' : 'dBFS');

  if (!load) return;
  const m = load.metrics;
  setText(el['session-clock'], duration(m.totalTime));
  setText(el['kpi-phonation-pct'], fixed(phonationPercentage(m), 1));
  setText(el['kpi-phonation-time'], duration(m.phonationTime));
  setText(el['kpi-nonphonation-time'], duration(m.nonPhonationTime));
  setText(el['kpi-dose-time'], fixed(load.conventionalDoses?.time, 0));
  setText(el['kpi-dose-cycle'], isNum(load.conventionalDoses?.cycle) ? Math.round(load.conventionalDoses.cycle).toLocaleString('es-AR') : '—');
  setText(el['kpi-total-time'], duration(m.totalTime));
  setText(el['kpi-episodes'], String(m.episodes.count));
  setText(el['kpi-pause'], m.pauses.count ? fixed(meanDuration(m.pauses), 1) : '—');
  setText(el['kpi-h'], fixed(load.h, 1));
  setText(el['kpi-zone'], zoneTag(load.h, load.params.beta));
  for (const [engineName, seconds] of Object.entries(m.timeByCategory)) {
    setText(categoryTimes[ENGINE_TO_CATEGORY[engineName]], `${fixed(seconds, 0)} s`);
  }
  const base = load.doses.none;
  for (const model of DOSE_MODELS) {
    setText(doseRows[model].dose, dose(load.doses[model]));
    setText(doseRows[model].ratio, base > 0 ? `× ${load.doses[model] / base >= 100 ? (load.doses[model] / base).toExponential(2) : (load.doses[model] / base).toFixed(3)}` : '—');
  }
}

function renderDiagnostics(session) {
  if (!session) return;
  const s = session.stats;
  setText(el['d-received'], String(s.framesReceived));
  setText(el['d-processed'], String(s.framesProcessed));
  setText(el['d-dropped'], String(s.droppedFrames));
  setText(el['d-discontinuities'], String(s.discontinuities));
  setText(el['d-overruns'], String(s.overruns));
  setText(el['d-max-ms'], fixed(s.maxProcessingMs, 1));
  setAttr(el['d-dropped'], 'data-alert', String(s.droppedFrames > 0));
  setAttr(el['d-discontinuities'], 'data-alert', String(s.discontinuities > 0));
  setAttr(el['d-overruns'], 'data-alert', String(s.overruns > 0));
}

// Laboratory mode (odd/tasks/modo-laboratorio.md, S1-S2): the condition of the session and the
// block timer of the live panel, with a sound when it changes between reading and resting.
for (const [id, c] of Object.entries(LAB_CONDITIONS)) $('lab-condition').append(new Option(c.label, id));
/** The protocol of the session being prepared or measured, or null outside laboratory mode. */
function labProtocol() {
  return $('lab-mode').checked ? { mode: 'lab', condition: $('lab-condition').value } : null;
}
function refreshLabCard() {
  const lab = labProtocol();
  $('lab-status').textContent = lab ? `Condición ${lab.condition}` : 'Desactivado';
  $('lab-timer').hidden = !lab;
}
$('lab-mode').addEventListener('change', refreshLabCard);
$('lab-condition').addEventListener('change', refreshLabCard);
let labAudio = null;
let labLastPhase = null;
/** A short tone: higher to read, lower to rest, two to finish. */
function labBeep(phase) {
  try {
    labAudio ??= new AudioContext();
    const tones = phase === 'read' ? [880] : phase === 'rest' ? [440] : [660, 660];
    tones.forEach((hz, i) => {
      const osc = labAudio.createOscillator();
      const gain = labAudio.createGain();
      const t0 = labAudio.currentTime + i * 0.35;
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
      osc.connect(gain).connect(labAudio.destination);
      osc.start(t0);
      osc.stop(t0 + 0.32);
    });
  } catch {
    // no sound available: the screen still says it
  }
}
function renderLab(session) {
  const measuring = session?.mode === MODES.MEASURING || session?.mode === MODES.PAUSED;
  $('lab-timer').hidden = !$('lab-mode').checked; // also when the phone view holds it
  $('lab-mode').disabled = measuring; // the condition is fixed while the session runs
  $('lab-condition').disabled = measuring || !$('lab-mode').checked;
  const lab = labProtocol();
  if (!lab) return;
  const elapsed = sessionStartedAt ? session?.load?.metrics?.totalTime ?? 0 : -1;
  const t = labTimerText(lab.condition, elapsed);
  $('lab-timer').dataset.phase = t.phase;
  setText($('lab-timer-condition'), `Laboratorio · ${LAB_CONDITIONS[lab.condition].label}`);
  setText($('lab-timer-instruction'), t.instruction);
  setText($('lab-timer-detail'), t.detail);
  if (t.phase !== labLastPhase) {
    if (labLastPhase !== null && t.phase !== 'waiting') labBeep(t.phase);
    labLastPhase = t.phase;
  }
}

function render() {
  const session = manager.session;
  renderControls(session);
  renderLive(session);
  renderLab(session);
  renderDiagnostics(session);
  teacher?.render();
  requestAnimationFrame(render);
}

// ---------- teacher view (odd/tasks/vista-docente-movil.md) ----------
teacher = createTeacherApp({
  root: $('teacher-app'),
  $,
  openPause: () => openPause(workdayEvents),
  schedules: {
    list: (code) => scheduleStore.list(code),
    save: (code, schedule) => scheduleStore.save(code, schedule),
    onSaved: () => showScorePreview(),
  },
  actions: {
    connectMicrophone, calibrateAmbient, enrollSpeaker, checkProfile, takeReference, startSession,
    pauseSession, resumeSession, finishSession, saveWorkday, markPause, endPause, exportCsv,
  },
  getSession: () => manager.session,
  getMicrophone: () => microphoneLabel,
  referenceStatus,
  getProgress: () => progress,
  isSaved: () => workdaySaved,
  samplesDone: (timepoint) => assessment.samplesDone(timepoint),
  vowelDone: (timepoint) => assessment.vowelDone(timepoint),
  startOverAssessment: () => assessment.startOver(),
  getInterruption: () => manager.interruption,
  scoreSeries,
  adopt: { 'teacher-board': $('tab-teacher'), schedule: $('schedule-panel'), 'lab-timer': $('lab-timer'), 'load-chart': $('load-chart') },
  boards,
  repository: workdayRepository,
  outbox,
  isSyncEnabled: syncPanel.isQueueing,
  onView: (view) => { if (view === 'technical') selectTab(currentTab); },
  accountName: () => signedInName,
  signedIn: () => Boolean(currentAccess),
});

// ---------- weekly schedule editor (odd/tasks/horario-semanal.md, T3) ----------
const schedulePanel = createSchedulePanel({
  root: $('schedule-panel'),
  store: scheduleStore,
  getParticipant: () => $('jr-participant').value.trim(),
  onSaved: () => (scoreSchedule && !scoreSchedule.preview
    ? showScoreSchedule(scoreSchedule.participantId, scoreSchedule.startDate, scoreSchedule.date)
    : showScorePreview()),
});
// The teacher view copies the code on every key: wait until typing stops.
let scheduleTimer = null;
$('jr-participant').addEventListener('change', () => {
  clearTimeout(scheduleTimer);
  scheduleTimer = setTimeout(() => {
    schedulePanel.refresh();
    showScorePreview();
  }, 400);
});
$('schedule-panel').addEventListener('toggle', () => { if ($('schedule-panel').open) schedulePanel.refresh(); });

// ---------- account and role (odd/tasks/base-por-roles.md, T2) ----------
/** Sets a technical-view field the way typing does: saved on the phone and shown in the teacher view. */
function setTechnicalField(id, value) {
  if ($(id).value === value) return;
  $(id).value = value;
  $(id).dispatchEvent(new Event('input')); // another person: her own baseline readings
  $(id).dispatchEvent(new Event('change'));
  $(id).dispatchEvent(new Event('mirror-refresh'));
}
applyAccess(null);
const account = createAccountPanel({
  auth,
  $,
  buttons: [$('account-btn'), $('t-account-btn')],
  onAccess: (access) => {
    currentAccess = access;
    const s = access ? account.session() : null;
    signedInName = s ? s.name ?? s.email ?? '' : '';
    // Signed out, the app opens on the account screens (odd/tasks/cuenta-email.md, S7). A session kept
    // on the phone stays in, also offline.
    if (auth.configured && !auth.hasSession()) gate.open();
    else gate.close();
    // The person is her account (odd/tasks/cuenta-email.md, S2): her code and, if she has one, her school.
    // Another role, or a session that ended on its own, keeps no code of a previous person; offline
    // with a kept session (access unknown) the code stays.
    if (access || !auth.hasSession()) {
      setTechnicalField('jr-participant', access?.teacher?.participantId ?? '');
      setTechnicalField('jr-school', access?.teacher?.schoolId ?? '');
    }
    applyAccess(access);
    boards.refresh();
    schedulePanel.refresh();
    showScorePreview();
    return syncPanel.setAccess(access);
  },
  onSignOut: async () => {
    setTechnicalField('jr-participant', '');
    setTechnicalField('jr-school', '');
    await remoteWorkdays.forget(); // frames of the database do not stay on a device after sign-out
    await syncPanel.signedOut();
  },
});
const gate = createAccountGate({ auth, root: $('account-gate'), onSignedIn: () => account.refresh() });
// Lost sessions are recovered once the account is known (so they are queued when she uploads),
// or after 10 s if the start hangs, never later.
const ACCOUNT_WAIT_MS = 10 * 1000;
Promise.race([
  account.start().catch((error) => say(error.message, 'error')),
  new Promise((resolve) => { setTimeout(resolve, ACCOUNT_WAIT_MS); }),
]).finally(recoverLostSessions);
// The page is the design's flow; the technical markup stays hidden because the flow reads its values.
teacher.setView('teacher');

populateDevices().catch((error) => say(error.message, 'error'));
chart.start();
requestAnimationFrame(render);
