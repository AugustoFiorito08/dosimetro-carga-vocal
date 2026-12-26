// Teacher view (odd/tasks/vista-docente-movil.md): a guided phone flow over the same measuring
// session as the technical view. It never measures on its own: every step calls the named
// session actions of dashboard.js, and the VAS and codes are written into the same form fields
// the technical view reads, so both views always agree.
import { MODES } from '../../audio/session-controller.js';
import { splFromPressure } from '../../dsp/acoustic-calibration.js';
import { describe } from '../../stats/descriptive.js';
import { BORG_SCALE } from '../../store/voice-assessment.js';
import { normalizeSector, validateSector } from '../../store/workday.js';
import { attachCiuoSearch } from '../ciuo-search.js';
import { LINKED_PATTERN } from '../cuil-link.js';
import { createWaveBuffer, waveHeights } from './waveform.js';
import { createCurveBuffer } from './session-curve.js';
import { createLoadChart } from '../load-chart.js';
import { STAGE_LABELS, codesSummary, comparisonText, flowStage, followUpText, liveSummary, nextTeacherStep, sessionSummary, personalComparison, planDoneToday, planMarker, sessionBadge, stageCards } from './teacher-model.js';
import { planForToday, planFormHtml, readPlanForm, scheduleWithToday } from './day-plan.js';
import { PAUSE_TYPES } from '../../store/schedule.js';
import { addRecoveryPoint, labFollowUp, openRecovery } from '../../store/recovery.js';

const PREP_STEPS = [
  ['codes', 'Datos'], ['plan', 'Horario'], ['microphone', 'Micrófono'], ['ambient', 'Silencio'],
  ['enrol', 'Tu voz'], ['reference', 'Voz habitual'], ['pre', 'Antes'],
];
/** What each preparation step is for, in one line (shown under the screen title). */
const STEP_PURPOSE = {
  codes: 'Tus códigos identifican la jornada sin usar tu nombre.',
  plan: 'Tu horario ubica la jornada y las pausas que tenés previstas.',
  microphone: 'El micrófono capta tu voz durante toda la jornada.',
  ambient: 'Medir el silencio ayuda a separar tu voz del ruido de fondo.',
  enrol: 'Así la app reconoce tu voz entre otras.',
  reference: 'Tu voz habitual es el punto de partida para comparar el volumen.',
  pre: 'Registrás cómo está tu voz antes de empezar.',
  ready: 'Revisá que todo esté listo y empezá a medir.',
};
/** VAS of the protocol with the words of each end of the line (response sheet). */
const VAS_ITEMS = {
  fatigue: { label: 'Fatiga vocal', low: 'Sin fatiga vocal', high: 'Máxima fatiga vocal imaginable' },
  dryness: { label: 'Sequedad de la garganta', low: 'Garganta nada seca / bien hidratada', high: 'Máxima sequedad imaginable' },
  discomfort: { label: 'Molestia o irritación en la garganta', low: 'Ninguna molestia / Nada en absoluto', high: 'Máxima molestia imaginable' },
};
/** Set once the teacher has read the three effort examples (familiarization before the first PRE). */
const FAMILIARIZED_KEY = 'dosimetro.borg-familiarized';
const vasInputId = (timepoint, item) => (item === 'fatigue' ? `jr-${timepoint}` : `va-${timepoint}-${item}`);
const TASK_LABELS = { [MODES.CALIBRATING]: 'Silencio…', [MODES.CHECKING]: 'Hablá con tu voz de siempre', [MODES.REFERENCING]: 'Leé con tu voz habitual' };
/**
 * The study screens (Horario, PRE and POST tests) and «Mi jornada» are hidden for now, not removed:
 * set this to true to bring them back (odd/tasks/diseno-claro.md, S11). «Tus datos» stays, because the
 * voice reference that measuring needs is stored per participant.
 */
const STUDY_SCREENS = false;
/**
 * The minimum the functional case needs, kept with the study screens hidden (odd/tasks/fatiga-pre-post.md):
 * PRE and POST with only the sustained /a/ and the fatigue VAS, the saved workday, and the next-morning fatigue.
 */
const FATIGUE_SCREENS = true;
const PRE_POST = STUDY_SCREENS || FATIGUE_SCREENS;
const FLOW_OPTIONS = Object.freeze({ studyScreens: STUDY_SCREENS, fatigueScreens: FATIGUE_SCREENS });
const RENDER_EVERY_MS = 250;
const WINDOW_S = 10;

const pad = (n) => String(n).padStart(2, '0');
const clock = (seconds) => {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};
const span = (seconds) => {
  const s = Math.round(seconds || 0);
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
};
const num = (v, d = 0) => (Number.isFinite(v) ? v.toLocaleString('es-AR', { maximumFractionDigits: d, minimumFractionDigits: d }) : '—');
const millions = (v) => (!Number.isFinite(v) ? '—' : v >= 1e6 ? `${num(v / 1e6, 1)} M` : v >= 1e3 ? `${num(v / 1e3, 1)} mil` : num(v, 0));

function setText(node, text) {
  if (node && node.textContent !== text) node.textContent = text;
}


/**
 * @param {object} deps
 * @param {HTMLElement} deps.root
 * @param {(id: string) => HTMLElement} deps.$
 * @param {Record<string, Function>} deps.actions named session actions of dashboard.js
 * @param {() => object | null} deps.getSession
 * @param {() => object | null} deps.getProgress
 * @param {() => boolean} deps.isSaved
 * @param {(timepoint: 'PRE' | 'POST') => boolean} deps.samplesDone both acoustic voice takes accepted
 * @param {() => object | null} deps.getInterruption
 * @param {{ voicedValues(key: string): number[] }} deps.scoreSeries
 * @param {Record<string, HTMLElement>} deps.adopt nodes of the technical view shown inside the teacher view, by slot
 * @param {{ show(tab: string | null): void }} deps.boards
 * @param {{ list(): Promise<object[]> }} deps.repository
 * @param {{ list(): Promise<object[]> }} deps.outbox
 * @param {() => boolean} deps.isSyncEnabled
 * @param {(view: string) => void} deps.onView
 */
export function createTeacherApp(deps) {
  const { root, $, actions } = deps;
  const q = (selector) => root.querySelector(selector);
  const screens = Object.fromEntries([...root.querySelectorAll('[data-screen]')].map((s) => [s.dataset.screen, s]));
  const navButtons = [...root.querySelectorAll('[data-tab]')];
  root.querySelector('.t-nav').hidden = !STUDY_SCREENS; // «Mi jornada» lists saved workdays, which need POST
  // Minimal PRE and POST: only the /a/ and the fatigue VAS (the reading, Borg and the other VAS stay hidden).
  for (const node of root.querySelectorAll('[data-full-study]')) node.hidden = !STUDY_SCREENS;
  if (!STUDY_SCREENS) for (const node of root.querySelectorAll('[data-minimal-text]')) node.textContent = node.dataset.minimalText;
  for (const node of root.querySelectorAll('[data-minimal-only]')) node.hidden = STUDY_SCREENS;
  const toastNode = $('t-toast');
  const ui = {
    view: 'technical', tab: 'flow', codesConfirmed: false, planConfirmed: false, prepConfirmed: false, preConfirmed: false, enrolAccepted: false, busy: false,
    check: null, checkedProfile: null, enrolConfirmed: false, // «Probá tu perfil»: { profile, score } of the last test phrase
    history: [], lastSaved: null, lastRender: 0, lastVoicedAt: null, windows: [], f0Median: NaN, f0At: 0,
  };
  const placeholders = new Map();
  const wave = createWaveBuffer(); // levels of the test phrase and of the measurement, for [data-wave]
  const curve = createCurveBuffer(); // H of the whole measurement, for the Resumen's chart and peak
  let curveDrawn = '';
  let sessionChart = null; // created when the Resumen is first shown, so it measures a visible canvas
  let waveDrawn = '';
  let toastTimer = null;

  // ---------- codes and VAS mirror the technical view's fields ----------
  for (const input of root.querySelectorAll('[data-mirror]')) {
    const original = $(input.dataset.mirror);
    if (input.tagName === 'SELECT') input.replaceChildren(...[...original.children].map((node) => node.cloneNode(true)));
    input.value = original.value;
    // The technical field changed on its own (the CUIL cleared once linked): show it here too.
    original.addEventListener('mirror-refresh', () => { input.value = original.value; });
    input.addEventListener('input', () => {
      original.value = input.value.trim();
      original.dispatchEvent(new Event('change'));
    });
  }
  // CIUO found by number or text (odd/tasks/codes-input-rules.md, S3); the choice reaches the
  // technical select through the mirror's input listener.
  const ciuoSearch = q('[data-ciuo-search]');
  if (ciuoSearch) attachCiuoSearch({ input: ciuoSearch, select: q('[data-mirror="jr-ciuo"]') });
  // Campo or Laboratorio (odd/tasks/pantallas-voz-laboral.md, S2): the phone drives the lab mode of the
  // technical view, and shows the condition only for the laboratory.
  const modeRadios = [...root.querySelectorAll('input[name="t-mode"]')];
  const syncMode = () => {
    const lab = $('lab-mode').checked;
    for (const r of modeRadios) r.checked = r.value === (lab ? 'lab' : 'field');
    q('[data-lab-only]').hidden = !lab;
    for (const node of root.querySelectorAll('[data-field-only]')) node.hidden = lab; // sector and job, only in Campo
    q('[data-other-only]').hidden = lab || $('jr-activity').value !== 'otra';
  };
  for (const r of modeRadios) {
    r.addEventListener('change', () => {
      $('lab-mode').checked = r.value === 'lab';
      $('lab-mode').dispatchEvent(new Event('change'));
      syncMode();
    });
  }
  q('[data-mirror="jr-activity"]').addEventListener('input', syncMode);
  // «Exigencia» drives the similarity threshold of the technical view, which the session uses (spec §12).
  $('t-threshold').addEventListener('input', (event) => {
    const threshold = $('threshold');
    threshold.value = event.target.value;
    threshold.dispatchEvent(new Event('input'));
    render(true);
  });
  syncMode();
  // Today's work plan (odd/tasks/pantallas-voz-laboral.md, S4): from the saved schedule, saved back.
  const planBody = q('[data-plan-body]');
  const plan = { draft: null, loading: false };
  const localToday = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  function showPlan(day) {
    plan.draft = day;
    planBody.innerHTML = planFormHtml(day);
  }
  async function loadPlan() {
    plan.loading = true;
    try {
      showPlan(planForToday(await deps.schedules.list($('jr-participant').value.trim()).catch(() => []), localToday()));
    } finally {
      plan.loading = false;
    }
  }
  const pauseSheet = $('t-pause-sheet');
  pauseSheet.querySelector('[data-pause-types]').innerHTML = Object.entries(PAUSE_TYPES)
    .map(([id, label]) => `<button type="button" class="t-btn secondary" data-pause-type="${id}">${label}</button>`).join('');
  pauseSheet.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.pauseType) {
      actions.markPause(button.dataset.pauseType);
      toast(`Pausa marcada: ${PAUSE_TYPES[button.dataset.pauseType]}. La medición sigue.`);
    }
    pauseSheet.close();
    render(true);
  });
  const PLAN_KEY = 'dosimetro.plan-today';
  const storedPlanMarker = () => {
    try { return localStorage.getItem(PLAN_KEY); } catch { return null; }
  };
  /** «Tus datos»: a summary with «Seguir» when they are already filled in, else the form. */
  function renderCodes() {
    const editing = ui.codesEditing || !codesValid();
    q('[data-codes-summary]').hidden = editing;
    q('[data-codes-form]').hidden = !editing;
    if (!editing) {
      const activity = $('jr-activity').value;
      setText(q('[data-codes-line]'), codesSummary({
        name: deps.accountName?.() ?? '', classroom: $('lab-mode').checked ? '' : $('jr-classroom').value.trim(),
        work: $('lab-mode').checked || !activity ? null : { activity, ciuo: $('jr-ciuo').value || undefined, other: $('jr-work-other').value.trim() || undefined },
        lab: $('lab-mode').checked ? $('lab-condition').value : null,
      }));
    }
  }
  /** The fields of «Tus datos» that are missing or not a valid code, by technical-view id. */
  const invalidCodes = () => {
    const bad = [];
    // The person is her account (odd/tasks/cuenta-email.md, S1-S2): no CUIL, CUIT or CIUO to fill in.
    if (!LINKED_PATTERN.test($('jr-participant').value.trim())) bad.push('jr-participant');
    // Laboratorio asks no sector: a reading session has no work sector (the workday stores «Laboratorio»).
    if (!$('lab-mode').checked) {
      try {
        validateSector('Sector', normalizeSector($('jr-classroom').value));
      } catch {
        bad.push('jr-classroom');
      }
    }
    // Laboratorio asks no job either; in Campo «Otra» is named in a few words (no CIUO since the own account).
    if (!$('lab-mode').checked) {
      if (!$('jr-activity').value) bad.push('jr-activity');
      else if ($('jr-activity').value === 'otra' && !$('jr-ciuo').value && !$('jr-work-other').value.trim()) bad.push('jr-work-other');
    }
    return bad;
  };
  const codesValid = () => invalidCodes().length === 0;
  const codesError = $('t-codes-error');
  /** Marks the wrong fields next to them (aria-invalid) and says what to fix; empty clears it. */
  function markCodes(bad) {
    for (const input of root.querySelectorAll('[data-codes-form] [data-mirror]')) {
      if (bad.includes(input.dataset.mirror)) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
    setText(codesError, !bad.length ? ''
      : bad.includes('jr-participant') ? 'Entrá con tu cuenta para seguir (botón «Entrar», arriba).'
        : bad.includes('jr-work-other') && bad.length === 1 ? 'Escribí cuál es tu puesto.'
          : 'Escribí el sector y elegí tu puesto de trabajo.');
  }
  for (const input of root.querySelectorAll('[data-codes-form] [data-mirror]')) {
    input.addEventListener('input', () => { if (input.hasAttribute('aria-invalid')) markCodes(invalidCodes()); });
  }
  // The data are confirmed every time, with one tap when they are already saved: the mode (Campo or
  // Laboratorio) is chosen for each measurement.
  ui.codesConfirmed = false;
  ui.codesEditing = !codesValid();

  for (const list of root.querySelectorAll('.t-vas-list')) {
    const timepoint = list.dataset.timepoint;
    for (const item of list.dataset.items.split(',')) {
      const { label, low, high } = VAS_ITEMS[item];
      const original = $(vasInputId(timepoint, item));
      const row = document.createElement('label');
      row.className = 't-vas';
      row.innerHTML = `<span class="t-vas-head"><span>${label}</span><output>—</output></span>
        <input type="range" min="0" max="100" step="1" value="0" aria-label="${label}" />
        <span class="t-vas-scale"><span>${low}</span><span>${high}</span></span>`;
      const range = row.querySelector('input');
      const output = row.querySelector('output');
      const sync = () => {
        const empty = original.value.trim() === '';
        range.dataset.empty = String(empty);
        if (!empty) range.value = original.value;
        output.textContent = empty ? 'sin marcar' : original.value;
      };
      range.addEventListener('input', () => {
        original.value = range.value;
        original.dispatchEvent(new Event('change'));
        sync();
      });
      original.addEventListener('change', sync);
      sync();
      list.append(row);
    }
  }
  // Vocal effort: the ten phrases, no numbers; the choice goes to the technical view's select,
  // which holds the value of the protocol key (single source of truth, like the VAS).
  for (const box of root.querySelectorAll('.t-borg')) {
    const timepoint = box.dataset.borg;
    const original = $(`va-${timepoint}-borg`);
    for (const option of BORG_SCALE) {
      const row = document.createElement('label');
      row.className = 't-borg-option';
      row.innerHTML = `<input type="radio" name="t-borg-${timepoint}" value="${option.value}" /><span>${option.label}</span>`;
      row.querySelector('input').addEventListener('change', () => {
        original.value = String(option.value);
        original.dispatchEvent(new Event('change'));
      });
      box.append(row);
    }
    const sync = () => {
      for (const radio of box.querySelectorAll('input')) radio.checked = radio.value === original.value;
    };
    original.addEventListener('change', sync);
    sync();
  }
  const familiarization = q('[data-familiarization]');
  const familiarized = () => {
    try { return globalThis.localStorage?.getItem(FAMILIARIZED_KEY) === '1'; } catch { return ui.familiarized === true; }
  };
  familiarization.hidden = !STUDY_SCREENS || familiarized();

  const fatigueSet = (timepoint) => $(`jr-${timepoint}`).value.trim() !== '';
  const effortSet = (timepoint) => $(`va-${timepoint}-borg`).value !== '';
  // Minimal PRE/POST: the /a/ alone, and no Borg (odd/tasks/fatiga-pre-post.md, S1-S2).
  const effortOk = (timepoint) => !STUDY_SCREENS || effortSet(timepoint);
  const testsDone = (timepoint) => (STUDY_SCREENS ? deps.samplesDone(timepoint) : deps.vowelDone(timepoint));
  const testsMissing = STUDY_SCREENS ? 'la vocal /a/ y la lectura del texto' : 'la vocal /a/ sostenida';

  // ---------- toast ----------
  // While a teacher action runs, the technical view's info messages (levels in dBFS, P10-P90)
  // are not shown: the action says its own result in plain words. Errors always pass.
  function toast(text, tone = 'info') {
    if (ui.view !== 'teacher' || !text) return;
    if (ui.busy && tone !== 'error') return;
    show(text, tone);
  }
  function show(text, tone = 'info') {
    // Errors interrupt (role=alert); everything else is announced politely (role=status).
    const role = tone === 'error' ? 'alert' : 'status';
    if (toastNode.getAttribute('role') !== role) toastNode.setAttribute('role', role);
    toastNode.setAttribute('aria-live', tone === 'error' ? 'assertive' : 'polite');
    toastNode.textContent = text;
    toastNode.dataset.tone = tone;
    toastNode.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastNode.hidden = true; }, tone === 'error' ? 10000 : 6000);
  }

  // ---------- actions ----------
  /** Runs an action; on success shows `done` (a text, or a function of the result). */
  async function run(fn, done) {
    if (ui.busy) return undefined;
    ui.busy = true;
    let result;
    try {
      result = await fn();
    } finally {
      ui.busy = false;
      render(true);
    }
    const text = result && (typeof done === 'function' ? done(result) : done);
    if (text) show(text);
    return result;
  }
  /** A new voice sample: the profile changes, so its test and the «Seguir de todos modos» go too. */
  function enrolAgain() {
    ui.enrolAccepted = false;
    ui.check = null;
    ui.checkedProfile = null;
    return run(actions.enrollSpeaker, enrolResult);
  }
  async function checkProfile() {
    wave.clear(); // the wave shows this phrase only
    waveDrawn = '';
    const result = await run(actions.checkProfile);
    if (result) ui.check = { profile: deps.getSession()?.profile, score: result.score };
    render(true);
  }
  const enrolResult = () => {
    const quality = deps.getSession()?.profileQuality;
    return quality !== null && quality !== undefined && quality < 0.6
      ? 'La app reconoció poco tu voz. Repetilo hablando 15 s de corrido, o seguí de todos modos.'
      : 'Listo: la app ya reconoce tu voz.';
  };
  const handlers = {
    codes: () => {
      const bad = invalidCodes();
      markCodes(bad);
      if (bad.length) {
        root.querySelector(`[data-codes-form] [data-mirror="${bad[0]}"]`)?.focus();
        return undefined;
      }
      ui.codesConfirmed = true;
      ui.codesEditing = false;
      plan.draft = null; // reload the plan of this participant
      // «Tu horario de hoy» already saved today on this phone by this participant: skip it.
      ui.planConfirmed = planDoneToday(storedPlanMarker(), $('jr-participant').value.trim(), localToday());
    },
    'codes-edit': () => { ui.codesEditing = true; },
    // «Volver» only where the step is the teacher's own choice (data and plan): from the microphone
    // on, the step follows the audio session, which going back would have to discard.
    back: () => {
      const step = nextTeacherStep(flowState(deps.getSession()), FLOW_OPTIONS);
      if (step === 'plan') ui.codesConfirmed = false;
      else if (step === 'microphone') {
        if ($('lab-mode').checked || !STUDY_SCREENS) ui.codesConfirmed = false;
        else ui.planConfirmed = false; // the form keeps what was typed (plan.draft)
      }
    },
    'plan-add': () => {
      const day = readPlanForm(planBody);
      const from = day.breaks.at(-1)?.end ?? day.start;
      day.breaks.push({ start: from, end: from, type: 'recreo' });
      showPlan(day);
    },
    'plan-remove': (target) => {
      const day = readPlanForm(planBody);
      day.breaks.splice(Number(target.dataset.index), 1);
      showPlan(day);
    },
    plan: () => run(async () => {
      const day = readPlanForm(planBody);
      const code = $('jr-participant').value.trim();
      try {
        await deps.schedules.save(code, scheduleWithToday(await deps.schedules.list(code), localToday(), day));
      } catch (error) {
        toast(error instanceof RangeError
          ? 'Revisá el horario: el trabajo y cada pausa tienen que terminar después de empezar, y las pausas ir dentro del horario, en orden y sin superponerse.'
          : `No se pudo guardar el horario: ${error.message}`, 'error');
        return false;
      }
      plan.draft = day;
      ui.planConfirmed = true;
      try { localStorage.setItem(PLAN_KEY, planMarker(code, localToday())); } catch { /* storage unavailable */ }
      deps.schedules.onSaved?.();
      return true;
    }, 'Horario guardado.'),
    connect: () => run(async () => {
      ui.prepConfirmed = false; // a new microphone: Preparación ends again with «Continuar»
      const ok = await actions.connectMicrophone();
      $('t-mic-alert').hidden = Boolean(ok); // denied permission or no device: say what to check
      return ok;
    }, 'Micrófono conectado.'),
    ambient: () => run(actions.calibrateAmbient, 'Listo: silencio medido.'),
    'cancel-task': () => { // cancels the running silence measurement; info toasts are muted while busy
      deps.getSession()?.stop();
      show('Medición del silencio cancelada.');
    },
    'prep-continue': () => { ui.prepConfirmed = true; },
    enrol: () => enrolAgain(),
    'enrol-again': () => enrolAgain(),
    check: () => checkProfile(),
    'check-again': () => checkProfile(),
    'check-done': () => { ui.checkedProfile = deps.getSession()?.profile ?? null; },
    // «Empezar a medir» (design): with the study screens the PRE tests come first.
    'enrol-continue': () => (PRE_POST ? (ui.enrolConfirmed = true) : handlers.start()),
    'enrol-accept': () => { ui.enrolAccepted = true; },
    reference: () => run(actions.takeReference, (r) => (r.done
      ? 'Listo: tu voz habitual quedó registrada.'
      : `Lectura ${r.taken} de ${r.needed} lista. Descansá unos segundos y leé de nuevo.`)),
    familiarized: () => {
      ui.familiarized = true;
      try { globalThis.localStorage?.setItem(FAMILIARIZED_KEY, '1'); } catch { /* storage unavailable */ }
      familiarization.hidden = true;
    },
    pre: () => {
      if (STUDY_SCREENS && !familiarized() && !ui.familiarized) return toast('Leé los tres ejemplos de esfuerzo y tocá «Entendido».', 'error');
      if (!testsDone('PRE')) return toast(`Grabá ${testsMissing} antes de empezar.`, 'error');
      if (!effortOk('pre')) return toast('Elegí la frase que describe el esfuerzo para producir la voz.', 'error');
      if (!fatigueSet('pre')) return toast(STUDY_SCREENS ? 'Marcá al menos la fatiga vocal antes de empezar.' : 'Marcá tu fatiga vocal antes de empezar.', 'error');
      ui.preConfirmed = true;
      return STUDY_SCREENS ? undefined : handlers.start(); // minimal PRE: «Empezar a medir»
    },
    start: () => run(async () => {
      ui.history = await deps.repository.list().catch(() => []);
      ui.lastVoicedAt = null;
      ui.windows = [];
      wave.clear();
      const before = deps.getSession()?.stats; // the Resumen counts only this measurement's frames
      const started = await actions.startSession();
      if (started) {
        curve.clear();
        curveDrawn = '';
        ui.statsAtStart = before ?? null;
      }
      return started;
    }, 'La jornada empezó. Dejá el celular con la pantalla encendida.'),
    // Pauses marked live (odd/tasks/pantallas-voz-laboral.md, S4-S5): they only mark the pause, the
    // measurement goes on. «Continuar la medición» is for a capture paused by the phone itself.
    'pause-start': () => pauseSheet.showModal(),
    'pause-end': () => {
      actions.endPause();
      toast('Volviste al trabajo.');
    },
    resume: () => run(actions.resumeSession),
    // «Pausar» / «Continuar» of the design: pauses the measurement itself (and resumes a capture the phone paused).
    'live-pause': () => (deps.getSession()?.mode === MODES.PAUSED ? run(actions.resumeSession) : run(actions.pauseSession)),
    finish: () => {
      // eslint-disable-next-line no-alert
      const question = PRE_POST ? '¿Finalizar la jornada? Después vas a registrar cómo quedó tu voz.' : '¿Finalizar la sesión?';
      if (globalThis.confirm(question)) actions.finishSession();
    },
    save: () => {
      if (!testsDone('POST')) return toast(`Grabá ${testsMissing} para guardar la jornada.`, 'error');
      if (!effortOk('post')) return toast('Elegí la frase que describe el esfuerzo para producir la voz.', 'error');
      if (!fatigueSet('post')) return toast(STUDY_SCREENS ? 'Marcá al menos la fatiga vocal para guardar la jornada.' : 'Marcá tu fatiga vocal para guardar la jornada.', 'error');
      return run(async () => {
        const workday = await actions.saveWorkday();
        if (workday) {
          ui.lastSaved = workday;
          if (!STUDY_SCREENS) deps.startOverAssessment(); // the next workday asks its own PRE and POST
          ui.history = await deps.repository.list().catch(() => ui.history);
          renderSummary();
        }
        return workday;
      }, 'Jornada guardada.');
    },
    'new-day': () => globalThis.location.reload(),
    // A recovery point asked when the app opens: the next morning (odd/tasks/fatiga-pre-post.md, S3) or a
    // laboratory follow-up still open (odd/tasks/seguimiento-laboratorio.md, S3), on the workday it belongs to.
    'morning-save': () => saveRecovery(q('[data-morning-value]'), ui.recovery?.workday, ui.recovery?.slot, () => {
      ui.recovery = null;
      checkMorning(true); // a laboratory follow-up may have the next one open
    }),
    // «Seguimiento» card of the Resumen after a laboratory session (odd/tasks/seguimiento-laboratorio.md, S1).
    'followup-save': () => {
      const open = ui.lastSaved && labFollowUp(ui.lastSaved, new Date())?.open;
      if (!open) return toast('Esa pregunta ya cerró: esperá la próxima.', 'error');
      return saveRecovery(q('[data-followup-value]'), ui.lastSaved, open, async (saved) => {
        ui.lastSaved = saved;
        ui.recovery = null; // an opening question read before this answer is stale
        ui.history = await deps.repository.list().catch(() => ui.history);
      });
    },
    'morning-later': () => { ui.morningLater = true; },
    // Resumen of the design: «Nueva sesión» measures again with the same profile and reading (the
    // session asks first, since this one is not saved); «Exportar CSV» downloads its frames.
    // With PRE and POST, a new workday starts from the beginning (Preparación, then PRE).
    'new-session': () => {
      const pending = ui.lastSaved && labFollowUp(ui.lastSaved, new Date());
      // eslint-disable-next-line no-alert
      if (pending && !pending.complete && !globalThis.confirm('Todavía faltan preguntas del seguimiento. Si empezás otra sesión, aparecen cuando vuelvas a abrir la app, mientras sigan abiertas. ¿Seguir?')) return undefined;
      return PRE_POST ? globalThis.location.reload() : handlers.start();
    },
    'export-csv': () => actions.exportCsv(),
    // «Ver» of a Resumen row: opens or closes its detail in place.
    'sum-detail': (button) => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(open));
      setText(button, open ? 'Ocultar' : 'Ver');
      $(button.getAttribute('aria-controls')).hidden = !open;
    },
  };
  root.addEventListener('click', (event) => {
    const target = event.target.closest('button');
    if (!target || !root.contains(target)) return;
    if (target.dataset.action) {
      const pending = handlers[target.dataset.action]?.(target);
      // A button waiting for an operation says so (spinner + aria-busy) until it ends.
      if (pending instanceof Promise) {
        target.setAttribute('aria-busy', 'true');
        pending.finally(() => target.removeAttribute('aria-busy'));
      }
    }
    else if (target.dataset.click) $(target.dataset.click).click();
    else if (target.dataset.go) selectTab(target.dataset.go);
    else if (target.dataset.tab) selectTab(target.dataset.tab);
    render(true);
  });
  // Connection lost: a banner, because the measurement itself goes on without internet.
  const offline = $('t-offline');
  const syncOnline = () => { offline.hidden = globalThis.navigator?.onLine !== false; };
  globalThis.addEventListener?.('online', syncOnline);
  globalThis.addEventListener?.('offline', syncOnline);
  syncOnline();

  // ---------- tabs and adopted panels ----------
  function selectTab(tab) {
    ui.tab = tab;
    for (const b of navButtons) {
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
    if (tab === 'journal') {
      deps.boards.show('teacher');
      renderHistory();
    } else {
      deps.boards.show(null);
    }
    root.querySelector('.t-main').scrollTop = 0;
    globalThis.scrollTo?.(0, 0);
  }

  function adopt() {
    for (const [slot, node] of Object.entries(deps.adopt)) {
      if (!placeholders.has(slot)) {
        const marker = document.createComment(`teacher-slot:${slot}`);
        node.before(marker);
        placeholders.set(slot, { marker, hidden: node.hidden });
      }
      placeholders.get(slot).hidden = node.hidden;
      q(`[data-slot="${slot}"]`).append(node);
      node.hidden = false;
    }
  }
  function release() {
    for (const [slot, node] of Object.entries(deps.adopt)) {
      const place = placeholders.get(slot);
      if (!place) continue;
      place.marker.after(node);
      node.hidden = place.hidden;
    }
  }

  function setView(view) {
    ui.view = view;
    document.body.dataset.view = view;
    root.hidden = view !== 'teacher';
    if (view === 'teacher') {
      adopt();
      selectTab(ui.tab);
    } else {
      release();
      toastNode.hidden = true;
    }
    deps.onView(view);
    render(true);
  }

  // ---------- render ----------
  /** Below this estimated own-voice acceptance the enrolment is worth repeating (provisional). */
  const lowProfile = (session) => Number.isFinite(session?.profileQuality) && session.profileQuality < 0.6;

  /** Records a recovery point from a VAS range (0-100) that must have been moved first. */
  function saveRecovery(range, workday, slot, onSaved) {
    if (!workday || !slot) return toast('Esa pregunta ya no está abierta.', 'error');
    if (range.dataset.empty !== 'false') return toast('Marcá tu fatiga vocal en la línea.', 'error');
    const value = Number(range.value);
    const when = slot.id === 'NEXT' ? 'de esta mañana' : `a los ${slot.label} de terminar`;
    return run(async () => {
      let saved;
      try {
        saved = addRecoveryPoint(workday, { slot: slot.id, value, at: new Date() });
        await deps.repository.save(saved);
      } catch (error) {
        toast(`No se pudo registrar la fatiga ${when}: ${/not open|already/.test(error.message) ? 'ese momento ya pasó o ya tiene un registro.' : error.message}`, 'error');
        return false;
      }
      range.dataset.empty = 'true';
      await onSaved(saved);
      return true;
    }, `Listo: registramos tu fatiga ${when} (${value}/100).`);
  }

  /**
   * Looks for a recovery point due (the next morning or a laboratory follow-up) when the app opens,
   * comes back to the front or the signed-in person changes; the screen shows it first until it is
   * recorded or put off.
   */
  function checkMorning(force = false) {
    if (!FATIGUE_SCREENS || ui.morningLoading) return;
    const who = $('jr-participant').value.trim();
    if (!force && who === ui.morningFor) return;
    ui.morningFor = who;
    if (!who) { ui.recovery = null; return; }
    ui.morningLoading = true;
    deps.repository.list().catch(() => [])
      .then((list) => { ui.recovery = openRecovery(list, who, new Date()); })
      .finally(() => { ui.morningLoading = false; render(true); });
  }

  /** The question asked on opening: the next morning, or a laboratory follow-up with its time. */
  function renderMorning() {
    const slot = ui.recovery?.slot;
    if (!slot) return;
    const morning = slot.id === 'NEXT';
    setText($('t-morning-title'), morning ? '¿Cómo está tu voz hoy?' : '¿Cómo está tu voz ahora?');
    const simulated = morning && ui.recovery.workday?.protocol?.condition === 'E';
    setText(q('[data-morning-lead]'), simulated
      ? 'Prueba de funcionamiento (condición E): esta es la mañana siguiente simulada, a los +60 s de terminar.'
      : morning
      ? 'Es la mañana siguiente a tu última jornada medida. Es una sola pregunta, y conviene responderla antes de hablar mucho.'
      : `Seguimiento de tu sesión de laboratorio: la fatiga a los ${slot.label} de terminar. Se puede responder hasta las ${slot.closesAt.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}.`);
  }

  /** «Seguimiento» card of the Resumen: the open question, or the countdown to the next one. */
  function renderFollowUp() {
    const card = q('[data-followup]');
    const now = new Date();
    const f = ui.lastSaved ? labFollowUp(ui.lastSaved, now) : null;
    card.hidden = !f;
    if (!f) return;
    const form = q('[data-followup-form]');
    const range = q('[data-followup-value]');
    if (ui.followupSlot !== f.open?.id) { // a new question: a fresh, unmarked line
      ui.followupSlot = f.open?.id ?? null;
      range.dataset.empty = 'true';
      range.value = '0';
      setText(q('[data-followup-output]'), 'sin marcar');
    }
    form.hidden = !f.open;
    setText(q('[data-followup-text]'), followUpText(f, now));
  }
  globalThis.document?.addEventListener('visibilitychange', () => {
    if (globalThis.document.visibilityState !== 'visible') return;
    ui.morningLater = false; // «Más tarde» lasts for that opening
    checkMorning(true);
  });
  // A VAS line counts once moved: until then it reads «sin marcar».
  for (const node of root.querySelectorAll('[data-recovery-range]')) {
    node.dataset.empty = 'true';
    node.addEventListener('input', () => {
      node.dataset.empty = 'false';
      setText(q(`[data-${node.dataset.recoveryRange}-output]`), node.value);
    });
  }

  function flowState(session) {
    return {
      codesOk: ui.codesConfirmed,
      planOk: ui.planConfirmed || $('lab-mode').checked, // the laboratory session has its own timing
      connected: Boolean(session),
      ambientDone: session?.noiseFloorRms != null,
      prepConfirmed: ui.prepConfirmed,
      profileChecked: Boolean(session?.profile) && ui.checkedProfile === session.profile,
      enrolConfirmed: ui.enrolConfirmed,
      enrolled: Boolean(session?.profile) && (!lowProfile(session) || ui.enrolAccepted),
      // With the stable reference of decision 2: the day's reading and, on this phone and headset, the three enrolment readings.
      referenceDone: Boolean(session?.voiceReference) && (Boolean(session?.acousticCalibration) || deps.referenceStatus?.().needed === 1),
      calibrated: Boolean(session?.acousticCalibration),
      preDone: ui.preConfirmed && effortOk('pre') && fatigueSet('pre') && testsDone('PRE'),
      morningDue: Boolean(ui.recovery) && !ui.morningLater,
      mode: session?.mode ?? null,
      recordCount: session?.recordCount ?? 0,
      saved: deps.isSaved(),
    };
  }

  /** The band: session state, «Paso N de 4», the next stage and the four segments (design, S3). */
  function renderBand(step, session) {
    const badge = sessionBadge({ mode: session?.mode ?? null, enrolled: Boolean(session?.profile), recordCount: session?.recordCount ?? 0 });
    const state = $('t-state');
    if (state.dataset.tone !== badge.tone) state.dataset.tone = badge.tone;
    setText($('t-state-text'), badge.text);
    const flow = $('t-flow');
    flow.hidden = ui.tab !== 'flow';
    if (flow.hidden) return;
    const stage = flowStage(step);
    setText($('t-flow-count'), `Paso ${stage.index} de ${STAGE_LABELS.length}`);
    setText($('t-flow-next'), stage.next ? `Sigue: ${stage.next}` : 'Listo');
    for (const li of flow.querySelectorAll('[data-stage]')) {
      const n = Number(li.dataset.stage);
      const value = n < stage.index ? 'done' : n === stage.index ? 'current' : 'pending';
      if (li.dataset.state !== value) li.dataset.state = value;
      if (n === stage.index) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    }
  }

  /** «Volver» where it applies, and what the step is for under its title. */
  function renderSteps(step) {
    const box = $('t-stepper');
    const inPrep = PREP_STEPS.some(([id]) => id === step) || step === 'ready';
    setText(screens[step]?.querySelector('[data-purpose]'), STEP_PURPOSE[step] ?? '');
    const back = q('[data-action="back"]');
    back.hidden = !(step === 'plan' || step === 'microphone') || ui.busy;
    box.hidden = !inPrep || ui.tab !== 'flow' || back.hidden;
  }

  function renderProgress(session) {
    const progress = deps.getProgress();
    for (const box of root.querySelectorAll('[data-progress]')) {
      const screen = box.closest('[data-screen]').dataset.screen;
      const active = progress && nextTeacherStep({ ...flowState(session), mode: progress.mode }, FLOW_OPTIONS) === screen
        && [MODES.CALIBRATING, MODES.ENROLLING, MODES.CHECKING, MODES.REFERENCING].includes(progress.mode);
      box.hidden = !active;
      if (!active) continue;
      const done = progress.mode === MODES.ENROLLING || progress.mode === MODES.CHECKING ? progress.validTime : progress.elapsed;
      const label = progress.mode === MODES.ENROLLING
        ? (done < progress.target / 2 ? 'Voz normal' : 'Ahora en voz alta, como en el trabajo')
        : TASK_LABELS[progress.mode];
      setText(box.querySelector('.t-progress-label'), `${label} · ${num(done, 0)} de ${progress.target} s`);
      box.querySelector('.t-progress-bar').style.width = `${Math.min(100, (100 * done) / progress.target)}%`;
    }
    const idle = session?.mode === MODES.IDLE;
    for (const name of ['ambient', 'enrol', 'check', 'reference']) {
      const button = q(`[data-screen="${name}"] [data-action="${name}"]`);
      button.disabled = ui.busy || !idle;
    }
    q('[data-action="connect"]').disabled = ui.busy || Boolean(session);
    const retry = lowProfile(session) && !ui.enrolAccepted;
    q('[data-action="enrol-accept"]').hidden = !retry;
    setText(q('[data-action="enrol"]'), retry ? 'Repetir (15 s)' : 'Empezar a hablar (15 s)');
    const reading = deps.referenceStatus?.() ?? { needed: 1, taken: 0 };
    const first = reading.needed > 1;
    setText(q('[data-action="reference"]'), first ? `Lectura ${reading.taken + 1} de ${reading.needed} (30 s)` : 'Empezar la lectura (30 s)');
    q('[data-reference-first]').hidden = !first;
    q('[data-action="start"]').disabled = ui.busy || !idle;
    q('[data-action="save"]').disabled = ui.busy || deps.isSaved() || session?.mode === MODES.RECORDING;
  }

  /** Preparación: the rows' marks and one-line summaries, the silence ring and «Continuar». */
  function renderPrep(step, cards, session) {
    const sub = {
      codes: (done) => (done ? [deps.accountName?.(), $('jr-classroom').value.trim()].filter(Boolean).join(' · ') : 'Sector y puesto de trabajo'),
      plan: (done) => (done ? 'Tu horario de hoy' : 'Tus horas y pausas de hoy'),
      microphone: (done) => (done ? deps.getMicrophone?.() || 'Conectado' : 'Diadema cerca de la boca'),
      ambient: (done) => (done ? 'Listo' : '5 segundos sin hablar'),
    };
    cards.forEach((card, i) => {
      const node = screens[card.screen];
      setText(node.querySelector('[data-row-mark]'), card.done ? '' : String(i + 1));
      setText(node.querySelector('[data-row-sub]'), sub[card.screen](card.done));
    });
    const extra = q('[data-stage-extra="calibration"]');
    setText(extra.querySelector('[data-row-mark]'), String(cards.length + 1));
    setText(extra.querySelector('[data-row-sub]'), session?.acousticCalibration ? 'Calibrado' : 'Sin calibrar: valores relativos');
    q('#t-stage-prep [data-row-change]').hidden = step !== 'microphone' || ui.busy;
    renderRing(session);
    const ambientDone = session?.noiseFloorRms != null;
    q('[data-action="prep-continue"]').disabled = ui.busy || !(step === 'ambient' && ambientDone);
    q('#t-stage-prep .t-stage-foot').hidden = step === 'codes' || step === 'plan'; // those cards have their own «Continuar»
  }

  /** Enrolamiento: the rows, the test of the profile against «Exigencia» and «Empezar a medir». */
  function renderEnrol(step, cards, session) {
    const check = ui.check?.profile === session?.profile ? ui.check : null;
    const threshold = Number($('threshold').value);
    const recognized = check ? check.score >= threshold : false;
    const sub = {
      enrol: (done) => (done ? `Perfil creado · ${lowProfile(session) ? 'calidad baja' : 'buena calidad'}` : 'Hablá de 10 a 20 s'),
      check: (done) => (done ? (recognized ? 'Te reconoce' : 'No te reconoce') : 'Una frase con tu voz de siempre'),
      reference: (done) => (done ? (session?.acousticCalibration ? 'No hace falta: micrófono calibrado' : 'Lista') : 'Lectura de 30 s'),
    };
    cards.forEach((card, i) => {
      const node = screens[card.screen];
      setText(node.querySelector('[data-row-mark]'), card.done ? '' : String(i + 1));
      setText(node.querySelector('[data-row-sub]'), sub[card.screen](card.done));
    });
    q('[data-action="enrol-again"]').hidden = step === 'enrol' || ui.busy;

    const checking = deps.getProgress()?.mode === MODES.CHECKING;
    const card = screens.check;
    card.querySelector('[data-check-intro]').hidden = Boolean(check) || checking;
    card.querySelector('[data-wave]').hidden = !check && !checking; // live while speaking, the phrase after
    const verdict = card.querySelector('[data-check-verdict]');
    verdict.hidden = !check || checking;
    verdict.dataset.ok = String(recognized);
    setText(card.querySelector('[data-check-text]'), recognized ? 'Te reconoce' : 'No te reconoce');
    const hint = card.querySelector('[data-check-hint]');
    hint.hidden = !check || checking;
    setText(hint, recognized ? 'Decí una frase más con tu voz de siempre.' : 'Repetí la muestra de voz o bajá la exigencia.');
    card.querySelector('[data-exigencia]').hidden = !check || checking;
    const slider = $('t-threshold');
    if (document.activeElement !== slider) slider.value = $('threshold').value;
    slider.style.setProperty('--pos', String((threshold - Number(slider.min)) / (Number(slider.max) - Number(slider.min))));
    setText(card.querySelector('[data-threshold-value]'), `Exigencia ${threshold.toFixed(2)}`);
    if (check) {
      const [min, max] = [Number(slider.min), Number(slider.max)];
      const at = Math.min(1, Math.max(0, (check.score - min) / (max - min)));
      card.querySelector('[data-voice-mark]').style.setProperty('--at', String(at));
    }
    card.querySelector('[data-action="check"]').hidden = Boolean(check) || checking;
    card.querySelector('[data-action="check-done"]').hidden = !check || checking || step !== 'check';
    card.querySelector('[data-action="check-again"]').hidden = !check || checking;
    card.querySelector('[data-action="check-again"]').disabled = ui.busy;

    const foot = $('t-stage-enrol').querySelector('[data-action="enrol-continue"]');
    const { referenceDone, calibrated } = flowState(session);
    foot.disabled = ui.busy || !(step === 'reference' && (referenceDone || calibrated));
    setText(foot, PRE_POST ? 'Continuar' : 'Empezar a medir');
  }

  /** Countdown ring of the silence: seconds left while measuring, full and «Listo» once measured. */
  function renderRing(session) {
    const progress = deps.getProgress();
    const running = progress?.mode === MODES.CALIBRATING;
    const done = !running && session?.noiseFloorRms != null;
    const box = q('[data-ring]');
    box.hidden = !running && !done;
    box.dataset.state = running ? 'running' : 'done';
    q('[data-ring-intro]').hidden = running || done;
    q('[data-ring-hint]').hidden = !running;
    q('[data-action="cancel-task"]').hidden = !running;
    q('[data-screen="ambient"] [data-action="ambient"]').hidden = running || done;
    const fraction = running ? Math.min(1, progress.elapsed / progress.target) : 1;
    q('[data-ring-arc]').style.strokeDashoffset = String(100 * (1 - fraction));
    setText(q('[data-ring-value]'), running ? String(Math.max(0, Math.ceil(progress.target - progress.elapsed))) : 'Listo');
    setText(q('[data-ring-unit]'), running ? 'segundos' : '');
  }

  function renderReady(session) {
    const items = [
      ['Micrófono conectado', Boolean(session)],
      ['Silencio medido', session?.noiseFloorRms != null],
      ['Tu voz reconocida', Boolean(session?.profile)],
      [session?.acousticCalibration ? 'Micrófono calibrado' : 'Voz habitual registrada', Boolean(session?.voiceReference || session?.acousticCalibration)],
      ...(STUDY_SCREENS ? [
        ['Cómo estás antes de empezar', fatigueSet('pre')],
        ['Pruebas de voz antes de empezar', deps.samplesDone('PRE')],
        ['Esfuerzo para producir la voz', effortSet('pre')],
      ] : PRE_POST ? [
        ['Vocal /a/ antes de empezar', testsDone('PRE')],
        ['Cómo está tu voz antes de empezar', fatigueSet('pre')],
      ] : []),
    ];
    const html = items.map(([label, ok]) => `<li data-ok="${ok}">${label}</li>`).join('');
    const list = $('t-ready-list');
    if (list.innerHTML !== html) list.innerHTML = html;
  }

  /** Share of the last seconds by frame category, from the running totals of the load. */
  function recentShares(load, now) {
    const totals = { ...load.metrics.timeByCategory };
    ui.windows.push({ now, totals });
    while (ui.windows.length > 1 && now - ui.windows[0].now > WINDOW_S) ui.windows.shift();
    const first = ui.windows[0].totals;
    const delta = (k) => (totals[k] ?? 0) - (first[k] ?? 0);
    const all = Object.keys(totals).reduce((s, k) => s + delta(k), 0);
    return { all, attributed: delta('attributed'), bad: delta('noise') + delta('uncertain') };
  }

  function chip(id, state, text) {
    const node = $(id);
    node.dataset.state = state;
    setText(node, text);
  }

  /** Medición of the design: live card, recent load, use of the voice and doses (S13). */
  /** «Uso de la voz»: share, bar, the four categories and the time without phonation (Medición, Resumen). */
  function fillUsage(scope, usage) {
    setText(scope.querySelector('[data-usage-pct]'), usage.pct);
    for (const item of usage.items) {
      scope.querySelector(`[data-usage-seg="${item.id}"]`).style.flexGrow = String(item.share);
      setText(scope.querySelector(`.t-usage-list [data-category="${item.id}"] [data-usage-time]`), item.time);
    }
    setText(scope.querySelector('[data-usage-nonphonation]'), usage.nonPhonation);
  }

  /** The dose of each model, the principal first, with its ratio to the memoryless one (Medición, Resumen). */
  function fillDoses(scope, doses) {
    setText(scope.querySelector('[data-dose-units]'), doses.units);
    const list = scope.querySelector('[data-dose-list]');
    if (list.children.length !== doses.items.length) {
      list.innerHTML = doses.items.map(() => '<li><p class="t-dose-row"><span data-dose-name></span><span class="t-num" data-dose-value></span></p><span class="t-dose-bar" aria-hidden="true"><span></span></span></li>').join('');
    }
    doses.items.forEach((d, i) => {
      const li = list.children[i];
      li.dataset.principal = String(d.principal);
      setText(li.querySelector('[data-dose-name]'), d.principal ? `${d.label} · principal` : d.label);
      setText(li.querySelector('[data-dose-value]'), `${d.value} · ${d.ratio}`);
      li.querySelector('.t-dose-bar span').style.width = `${(100 * d.share).toFixed(1)}%`;
    });
  }

  /** Resumen of the design (S14): the result, the load of the whole session and the three detail rows. */
  function renderSessionSummary(session) {
    const load = session.load;
    if (!load) return;
    const now = session.stats;
    const before = ui.statsAtStart ?? { droppedFrames: 0, discontinuities: 0, overruns: 0 };
    const s = sessionSummary(load, {
      peak: curve.peak(),
      acquisition: {
        frames: session.recordCount,
        dropped: Math.max(0, now.droppedFrames - before.droppedFrames),
        discontinuities: Math.max(0, now.discontinuities - before.discontinuities),
        overruns: Math.max(0, now.overruns - before.overruns),
      },
    });
    const scope = screens.summary;
    for (const node of scope.querySelectorAll('[data-sum]')) {
      const value = node.dataset.sum === 'quality' ? s.quality.line : s[node.dataset.sum];
      if (typeof value === 'string') setText(node, value);
    }
    fillUsage(scope, s.usage);
    fillDoses(scope, s.doses);
    const quality = scope.querySelector('[data-sum-quality]');
    const qualityHtml = s.quality.items.map((i) => `<div><dt>${i.label}</dt><dd class="t-num">${i.value}</dd></div>`).join('');
    if (quality.innerHTML !== qualityHtml) quality.innerHTML = qualityHtml;
    const points = curve.points();
    const key = `${points.length}:${points.at(-1)?.t}`;
    if (key === curveDrawn) return;
    curveDrawn = key;
    sessionChart ??= createLoadChart($('t-session-chart'), { beta: load.params.beta, minimal: true, fit: true });
    sessionChart.reset({ beta: load.params.beta });
    for (const p of points) sessionChart.push(p.t, p.h);
    sessionChart.start();
  }

  function renderMeasurement(session, load, a, paused) {
    const calibrated = load.units === 'calibrated';
    const level = calibrated
      ? { value: a?.pressure > 0 ? splFromPressure(a.pressure) : NaN, unit: 'dB SPL' }
      : { value: a?.levelDb ?? NaN, unit: 'dBFS' };
    const s = liveSummary(load, a, level);
    const chip = q('[data-live-category]');
    const category = paused ? '' : s.category.id ?? ''; // paused: a neutral dot, not the last frame's colour
    if (chip.dataset.category !== category) chip.dataset.category = category;
    setText(q('[data-live-category-text]'), paused ? 'En pausa' : s.category.label);
    setText(q('[data-live-clock]'), s.clock);
    for (const [key, text] of Object.entries(s.readings)) setText(q(`[data-reading="${key}"]`), text);
    setText(q('[data-live-h]'), s.h.value);
    setText(q('[data-live-h-possible]'), s.h.possible);
    setText(q('[data-live-zone]'), s.h.zone);
    fillUsage(screens.live, s.usage);
    fillDoses(screens.live, s.doses);
    setText(q('[data-action="live-pause"]'), paused ? 'Continuar' : 'Pausar');
    q('[data-action="live-pause"]').disabled = ui.busy;
  }

  function renderLive(session) {
    const load = session.load;
    if (!load) return;
    const m = load.metrics;
    const a = session.latest?.analysis;
    const t = session.latest?.timestamp ?? 0;
    const paused = session.mode === MODES.PAUSED;
    const interruption = deps.getInterruption();
    renderMeasurement(session, load, a, paused || Boolean(interruption));
    setText($('t-live-clock'), clock(m.totalTime));
    // The state in words and shape (recording dot, pause bars, warning triangle), not only color.
    const liveState = interruption ? 'interrupted' : paused ? 'paused' : 'measuring';
    if ($('t-hero').dataset.state !== liveState) $('t-hero').dataset.state = liveState;
    setText($('t-live-state'), interruption ? 'Captura interrumpida' : paused ? 'En pausa' : 'Midiendo tu jornada');
    const pause = deps.openPause();
    q('[data-action="pause-start"]').hidden = Boolean(pause);
    q('[data-action="pause-end"]').hidden = !pause;
    q('[data-action="resume"]').hidden = !paused;
    setText($('t-pause-state'), pause ? `En pausa: ${PAUSE_TYPES[pause.type] ?? pause.type}, desde hace ${clock(Math.max(0, t - pause.t))}. La medición sigue.` : '');

    const shares = recentShares(load, t);
    chip('t-chip-mic', interruption ? 'bad' : 'ok', interruption ? 'Micrófono: sin captura' : 'Micrófono conectado');
    const noisy = shares.all > 2 && shares.bad / shares.all > 0.5;
    chip('t-chip-signal', noisy ? 'warn' : 'ok', noisy ? 'Mucho ruido' : 'Señal correcta');
    chip('t-chip-voice', shares.attributed > 0 ? 'ok' : 'idle', shares.attributed > 0 ? 'Tu voz reconocida' : 'Sin tu voz reciente');

    if (a?.phi === 1) ui.lastVoicedAt = t;
    // The share spoken first, the time behind it.
    setText($('t-phonation'), m.totalTime > 0 ? `${num((100 * m.phonationTime) / m.totalTime, 0)} %` : '—');
    setText($('t-phonation-pct'), m.totalTime > 0 ? `del tiempo · ${span(m.phonationTime)}` : '');
    setText($('t-pause'), a?.phi === 1 || ui.lastVoicedAt === null ? '—' : span(t - ui.lastVoicedAt));
    setText($('t-f0'), a?.phi === 1 && Number.isFinite(a.f0) ? `${num(a.f0, 0)} Hz` : '—');
    if (t - ui.f0At >= 2) {
      ui.f0Median = describe(deps.scoreSeries.voicedValues('f0')).p50;
      ui.f0At = t;
    }
    setText($('t-f0-mean'), Number.isFinite(ui.f0Median) ? `mediana del día ${num(ui.f0Median, 0)} Hz` : 'mediana del día —');

    if (load.units === 'calibrated') {
      setText($('t-level'), a?.phi === 1 && a.pressure > 0 ? `${num(splFromPressure(a.pressure), 0)} dB` : '—');
      setText($('t-level-note'), 'dB SPL');
    } else {
      const above = a?.phi === 1 && Number.isFinite(load.ownVoiceReferenceDbfs) ? a.levelDb - load.ownVoiceReferenceDbfs : NaN;
      setText($('t-level'), Number.isFinite(above) ? `${above >= 0 ? '+' : '−'}${num(Math.abs(above), 0)} dB` : '—');
      setText($('t-level-note'), 'respecto de tu voz habitual');
    }

    setText($('t-dose'), `${millions(load.doses.none)} vibraciones`);
    const participantId = $('jr-participant').value.trim();
    const c = personalComparison(ui.history, { participantId, units: load.units, elapsedMin: m.totalTime / 60, dose: load.doses.none });
    setText($('t-compare'), comparisonText(c));
  }

  /** Summary in three blocks: time measured, tests completed and (below) the sending state. */
  function renderSummary() {
    const w = ui.lastSaved;
    if (!w) return;
    const deltaF = w.fatigue.pre !== null && w.fatigue.post !== null ? w.fatigue.post - w.fatigue.pre : null;
    const row = (label, value) => `<div class="t-kv"><dt>${label}</dt><dd>${value}</dd></div>`;
    $('t-summary-cards').innerHTML = `
      <article class="t-card t-wide"><h3>Tiempo medido</h3><p class="t-value">${span(w.durationS)}</p>
        <dl class="t-kvs">${row('Hablaste', `${span(w.phonationS)}${w.durationS > 0 ? ` · ${num((100 * w.phonationS) / w.durationS, 0)} % del tiempo` : ''}`)}${row('Tono (mediana)', Number.isFinite(w.f0?.p50) ? `${num(w.f0.p50, 0)} Hz` : '—')}</dl>
        <div class="t-compare-box"><p class="t-compare" id="t-summary-compare">—</p></div></article>
      <article class="t-card t-wide"><h3>Pruebas completadas</h3><p class="t-value">Antes y después</p>
        <dl class="t-kvs">${row('Pruebas de voz y preguntas', '✓ completas')}${row('Fatiga vocal', deltaF === null ? '—' : `de ${num(w.fatigue.pre ?? NaN, 0)} a ${num(w.fatigue.post ?? NaN, 0)} (${deltaF > 0 ? '+' : ''}${num(deltaF, 0)})`)}</dl></article>`;
    const c = personalComparison(ui.history, { participantId: w.participantId, units: w.units, elapsedMin: w.durationS / 60, dose: w.doses.none, excludeId: w.id });
    setText($('t-summary-compare'), comparisonText(c, { scope: 'day' }));
    renderSync(w);
  }

  /** «Te quedan N pruebas» of the PRE or POST screen: voice tests, effort and fatigue. */
  function renderRemaining(timepoint) {
    const parts = [testsDone(timepoint.toUpperCase()), ...(STUDY_SCREENS ? [effortSet(timepoint)] : []), fatigueSet(timepoint)];
    const left = parts.filter((done) => !done).length;
    const node = $(`t-${timepoint}-remaining`);
    node.dataset.left = String(left);
    setText(node, left === 0
      ? (timepoint === 'pre' ? 'Completaste todo: ya podés continuar.' : 'Completaste todo: ya podés guardar la jornada.')
      : left === 1 ? 'Te queda 1 prueba' : `Te quedan ${left} pruebas`);
  }

  /** Short state of a saved workday's sending, as [tone, label] (the badges of the list). */
  function syncState(w, items) {
    if (!deps.isSyncEnabled()) return ['local', 'En este celular'];
    const item = items.find((i) => i.workdayId === w.id);
    if (!item) return ['ok', 'Enviada'];
    return item.state === 'rejected' ? ['bad', 'Rechazada'] : ['pending', 'Pendiente'];
  }
  async function syncText(w) {
    if (!deps.isSyncEnabled()) return 'Guardada solo en este celular. El envío a la base del estudio lo activa el equipo de investigación.';
    const items = await deps.outbox.list().catch(() => []);
    const item = items.find((i) => i.workdayId === w.id);
    if (!item) return 'Enviada a la base del estudio.';
    if (item.state === 'rejected') return 'La base del estudio no la aceptó. Avisale al equipo de investigación.';
    return 'Pendiente de envío: se manda sola cuando haya conexión, por conexión segura (HTTPS), el resumen y los datos por trama (nivel y F0), sin audio.';
  }
  async function renderSync(w) {
    const items = deps.isSyncEnabled() ? await deps.outbox.list().catch(() => []) : [];
    const [tone, label] = syncState(w, items);
    const badge = $('t-summary-sync-badge');
    badge.dataset.tone = tone;
    setText(badge, label);
    badge.hidden = false;
    setText($('t-summary-sync'), await syncText(w));
  }

  async function renderHistory() {
    const all = await deps.repository.list().catch(() => []);
    const items = deps.isSyncEnabled() ? await deps.outbox.list().catch(() => []) : [];
    const state = (w) => syncState(w, items);
    $('t-history').innerHTML = all.filter((w) => w.source === 'live').length
      ? all.filter((w) => w.source === 'live').map((w) => {
        const [tone, label] = state(w);
        const date = new Date(w.startedAt).toLocaleDateString('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit' });
        return `<li><span>${date} · ${span(w.durationS)}</span><span class="t-badge" data-tone="${tone}">${label}</span></li>`;
      }).join('')
      : '<li class="t-empty"><span>Todavía no hay jornadas guardadas en este celular.</span><button type="button" class="t-btn secondary" data-tab="flow">Empezar una jornada</button></li>';
  }

  /**
   * The waveform follows the voice on every animation frame: it takes the frames of the test phrase
   * and of the measurement, and stays as it was when they end (the test phrase's voice).
   */
  /** The load of the whole session, for the Resumen: one point per second of measured time. */
  function trackCurve(session) {
    const load = session?.load;
    if (load && session.mode === MODES.MEASURING) curve.push(load.metrics.totalTime, load.h);
  }

  function drawWave(session) {
    const a = session?.latest?.analysis;
    if (a && (session.mode === MODES.CHECKING || session.mode === MODES.MEASURING)) wave.push(a.timestamp, a.levelDb);
    const floorDb = session?.noiseFloorRms > 0 ? 20 * Math.log10(session.noiseFloorRms) : null;
    const heights = waveHeights(wave.levels(), { floorDb });
    const key = heights.map((h) => h.toFixed(2)).join();
    if (key === waveDrawn) return;
    waveDrawn = key;
    for (const svg of root.querySelectorAll('[data-wave]:not([hidden]) svg')) {
      const full = svg.viewBox.baseVal.height;
      [...svg.children].forEach((bar, i) => {
        const h = Math.max(4, full * heights[i]);
        bar.setAttribute('y', String((full - h) / 2));
        bar.setAttribute('height', String(h));
      });
    }
  }

  function render(force = false) {
    if (ui.view !== 'teacher') return;
    drawWave(deps.getSession());
    trackCurve(deps.getSession());
    const now = performance.now();
    if (!force && now - ui.lastRender < RENDER_EVERY_MS) return;
    ui.lastRender = now;
    const session = deps.getSession();
    checkMorning();
    const step = nextTeacherStep(flowState(session), FLOW_OPTIONS);
    const screen = ui.tab === 'flow' ? step : ui.tab;
    const state = flowState(session);
    const doneScreens = [
      ...(state.ambientDone ? ['ambient'] : []),
      ...(ui.check && ui.check.profile === session?.profile ? ['check'] : []),
      ...(state.referenceDone || state.calibrated ? ['reference'] : []),
    ];
    const cards = ui.tab === 'flow' ? stageCards(step, { studyScreens: STUDY_SCREENS, doneScreens }) : null;
    const stage = flowStage(step).index;
    $('t-stage-prep').hidden = !cards || stage !== 1;
    $('t-stage-enrol').hidden = !cards || stage !== 2;
    for (const [name, node] of Object.entries(screens)) {
      const card = cards?.find((c) => c.screen === name);
      node.hidden = !card && name !== screen;
      if (card) {
        node.dataset.card = card.mode;
        node.dataset.done = String(card.done);
      } else delete node.dataset.card;
    }
    if (cards) (stage === 1 ? renderPrep : renderEnrol)(step, cards, session);
    renderBand(step, session);
    renderSteps(step);
    renderProgress(session);
    if (screen === 'codes') renderCodes();
    if (screen === 'plan' && !plan.draft && !plan.loading) loadPlan();
    if (screen === 'ready') renderReady(session);
    if (screen === 'live' && session) renderLive(session);
    if (screen === 'summary' && session) renderSessionSummary(session);
    if (screen === 'summary') renderFollowUp();
    if (screen === 'morning') renderMorning();
    if (screen === 'pre' || screen === 'post') renderRemaining(screen);
    if (screen === 'post') q('[data-lab-post-hint]').hidden = !$('lab-mode').checked;
    for (const node of root.querySelectorAll('[data-mirror-text]')) setText(node, $(node.dataset.mirrorText).textContent);
  }

  return {
    setView,
    /** Opens a tab of the teacher view. */
    showTab: selectTab,
    render,
    toast,
    get view() { return ui.view; },
  };
}
