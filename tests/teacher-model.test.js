// Teacher view models (odd/tasks/vista-docente-movil.md, T1): which screen of the guided flow
// comes next, and how today's load compares with the teacher's own history (S2).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { MODES } from '../src/audio/session-controller.js';

import { MIN_HISTORY, codesErrorText, comparisonText, flowStage, followUpText, nextTeacherStep, personalComparison, sessionBadge, stageCards } from '../src/ui/teacher/teacher-model.js';

const ready = {
  codesOk: true, planOk: true, connected: true, ambientDone: true, enrolled: true, referenceDone: true, calibrated: false,
  preDone: true, mode: 'idle', recordCount: 0, saved: false,
};

describe('next step of the guided flow', () => {
  it('walks the preparation in order', () => {
    const steps = [
      [{ codesOk: false }, 'codes'],
      [{ planOk: false }, 'plan'],
      [{ connected: false }, 'microphone'],
      [{ ambientDone: false }, 'ambient'],
      [{ enrolled: false }, 'enrol'],
      [{ referenceDone: false }, 'reference'],
      [{ preDone: false }, 'pre'],
      [{}, 'ready'],
    ];
    for (const [change, step] of steps) assert.equal(nextTeacherStep({ ...ready, ...change }), step, step);
  });

  it('an earlier missing step wins over a later one', () => {
    assert.equal(nextTeacherStep({ ...ready, connected: false, enrolled: false }), 'microphone');
  });

  it('a calibrated session needs no voice reference', () => {
    assert.equal(nextTeacherStep({ ...ready, referenceDone: false, calibrated: true }), 'ready');
  });

  it('measuring or paused is the live panel; finished and unsaved is POST; saved is the summary', () => {
    assert.equal(nextTeacherStep({ ...ready, mode: 'measuring', recordCount: 10 }), 'live');
    assert.equal(nextTeacherStep({ ...ready, mode: 'paused', recordCount: 10 }), 'live');
    assert.equal(nextTeacherStep({ ...ready, recordCount: 10 }), 'post');
    assert.equal(nextTeacherStep({ ...ready, recordCount: 10, saved: true }), 'summary');
  });

  it('a running preparation task stays on its screen', () => {
    assert.equal(nextTeacherStep({ ...ready, ambientDone: false, mode: 'calibrating' }), 'ambient');
    assert.equal(nextTeacherStep({ ...ready, enrolled: false, mode: 'enrolling' }), 'enrol');
    assert.equal(nextTeacherStep({ ...ready, referenceDone: false, mode: 'referencing' }), 'reference');
  });
});

describe('personal comparison', () => {
  const day = (id, perMinute, { units = 'normalized', participantId = 'P-1', minutes = 60 } = {}) => ({
    id, participantId, units,
    timeline: { minutes: Array.from({ length: minutes }, (_, i) => i + 1), doses: { none: Array.from({ length: minutes }, (_, i) => (i + 1) * perMinute) } },
  });
  const history = [10, 20, 30, 40, 50].map((rate, i) => day(`W${i}`, rate));

  it('needs at least 5 earlier workdays of the same teacher and units', () => {
    assert.equal(MIN_HISTORY, 5);
    const few = personalComparison(history.slice(0, 4), { participantId: 'P-1', units: 'normalized', elapsedMin: 30, dose: 600 });
    assert.equal(few.status, 'insufficient');
    assert.equal(few.n, 4);
    const others = [...history.slice(0, 4), day('X', 10, { participantId: 'P-2' }), day('Y', 10, { units: 'calibrated' })];
    assert.equal(personalComparison(others, { participantId: 'P-1', units: 'normalized', elapsedMin: 30, dose: 600 }).status, 'insufficient');
  });

  it('compares with the dose the same workdays had at the same elapsed minute', () => {
    // At minute 30: 300, 600, 900, 1200, 1500 → median 900, P75 1200.
    const at = (dose) => personalComparison(history, { participantId: 'P-1', units: 'normalized', elapsedMin: 30, dose });
    assert.deepEqual({ ...at(800), ratio: undefined }, { status: 'usual', n: 5, median: 900, p75: 1200, ratio: undefined });
    near(at(800).ratio, 800 / 900);
    assert.equal(at(1000).status, 'above_median');
    assert.equal(at(1300).status, 'above');
  });

  it('only workdays that lasted that long count, and the current one never does', () => {
    const short = [...history, day('S', 1000, { minutes: 10 })];
    assert.equal(personalComparison(short, { participantId: 'P-1', units: 'normalized', elapsedMin: 30, dose: 800 }).n, 5);
    assert.equal(personalComparison(history, { participantId: 'P-1', units: 'normalized', elapsedMin: 30, dose: 800, excludeId: 'W0' }).n, 4);
  });

  it('the whole workday is compared at its full length', () => {
    const r = personalComparison(history, { participantId: 'P-1', units: 'normalized', elapsedMin: 60, dose: 3000 });
    assert.equal(r.median, 1800);
  });

  it('says it in plain words, without zones', () => {
    assert.match(comparisonText({ status: 'insufficient', n: 2 }), /3 jornadas más/);
    assert.match(comparisonText({ status: 'usual', n: 5 }), /dentro de tu jornada habitual/);
    assert.match(comparisonText({ status: 'above_median', n: 5 }), /algo por encima/);
    assert.match(comparisonText({ status: 'above', n: 5 }), /por encima de tu jornada habitual/);
    for (const s of ['usual', 'above_median', 'above']) assert.doesNotMatch(comparisonText({ status: s, n: 5 }), /zona|amarill|roj|alta carga/i);
    assert.match(comparisonText({ status: 'above', n: 5 }, { scope: 'day' }), /^Esta jornada estuvo por encima/);
    assert.doesNotMatch(comparisonText({ status: 'usual', n: 5 }, { scope: 'day' }), /a esta hora/);
  });
});

function near(a, b, tol = 1e-9) {
  assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
}

describe('study screens hidden for now (odd/tasks/diseno-claro.md, S11)', () => {
  const none = { ...ready, codesOk: false, planOk: false, preDone: false };
  const hidden = { studyScreens: false };

  it('skips Horario and the PRE tests, but keeps Tus datos and the voice reference: the reference is per participant', () => {
    assert.equal(nextTeacherStep(none, hidden), 'codes');
    const coded = { ...none, codesOk: true };
    assert.equal(nextTeacherStep({ ...coded, connected: false }, hidden), 'microphone');
    assert.equal(nextTeacherStep({ ...coded, referenceDone: false }, hidden), 'reference');
    assert.equal(nextTeacherStep(coded, hidden), 'ready');
  });

  it('goes from the finished session straight to the summary, without POST', () => {
    assert.equal(nextTeacherStep({ ...none, codesOk: true, recordCount: 10 }, hidden), 'summary');
    assert.equal(nextTeacherStep({ ...none, mode: 'measuring', recordCount: 10 }, hidden), 'live');
  });

  it('the screens are still there when switched back on', () => {
    assert.equal(nextTeacherStep(none), 'codes');
    assert.equal(nextTeacherStep({ ...ready, recordCount: 10 }), 'post');
  });
});

describe('fewer repeated steps on the phone (odd/tasks/pantallas-voz-laboral.md, S6)', async () => {
  const { codesSummary, planDoneToday } = await import('../src/ui/teacher/teacher-model.js');
  it('the saved data read as one line', () => {
    // The person is her account now (odd/tasks/cuenta-email.md, S1-S2): no CUIL, CUIT or CIUO in the line.
    assert.equal(codesSummary({ name: 'Ana Pérez', classroom: 'T2', work: { activity: 'call_center' }, lab: null }), 'Ana Pérez · T2 · Atención telefónica / call center · Campo');
    assert.equal(codesSummary({ name: '', classroom: 'S', work: { activity: 'otra', other: 'guía' }, lab: 'B' }), 'S · Otra: guía · Laboratorio, condición B');
  });

  it("today's plan counts as done only for the same participant on the same day", () => {
    assert.equal(planDoneToday('P-0421|2026-12-08', 'P-0421', '2026-12-08'), true);
    assert.equal(planDoneToday('P-0421|2026-12-07', 'P-0421', '2026-12-08'), false, 'yesterday');
    assert.equal(planDoneToday('P-9|2026-12-08', 'P-0421', '2026-12-08'), false, 'another participant');
    assert.equal(planDoneToday(null, 'P-0421', '2026-12-08'), false);
  });
});

describe('the four stages of the design (odd/tasks/diseno-claro.md, S3)', () => {
  it('groups every screen of the flow into Preparación, Enrolamiento, Medición and Resumen', () => {
    const stages = {
      codes: 1, plan: 1, microphone: 1, ambient: 1,
      enrol: 2, reference: 2,
      pre: 3, ready: 3, live: 3,
      post: 4, summary: 4,
    };
    for (const [step, index] of Object.entries(stages)) assert.equal(flowStage(step).index, index, step);
  });

  it('names the stage and the next one; the last one has none', () => {
    assert.deepEqual(flowStage('ambient'), { index: 1, label: 'Preparación', next: 'Enrolamiento' });
    assert.deepEqual(flowStage('live'), { index: 3, label: 'Medición', next: 'Resumen' });
    assert.deepEqual(flowStage('summary'), { index: 4, label: 'Resumen', next: null });
  });
});

describe('session state in the header', () => {
  const idle = { mode: 'idle', enrolled: false, recordCount: 0 };

  it('follows the session: no session, profile ready, measuring, paused, finished', () => {
    assert.deepEqual(sessionBadge(idle), { text: 'Sin sesión', tone: 'idle' });
    assert.deepEqual(sessionBadge({ ...idle, enrolled: true }), { text: 'Perfil listo', tone: 'ready' });
    assert.deepEqual(sessionBadge({ ...idle, mode: 'measuring', recordCount: 5 }), { text: 'Midiendo', tone: 'live' });
    assert.deepEqual(sessionBadge({ ...idle, mode: 'paused', recordCount: 5 }), { text: 'En pausa', tone: 'paused' });
    assert.deepEqual(sessionBadge({ ...idle, enrolled: true, recordCount: 5 }), { text: 'Sesión finalizada', tone: 'done' });
  });

  it('says what a running preparation task is doing', () => {
    assert.equal(sessionBadge({ ...idle, mode: 'calibrating' }).text, 'Midiendo silencio');
    assert.equal(sessionBadge({ ...idle, mode: 'enrolling' }).text, 'Grabando tu voz');
    assert.equal(sessionBadge({ ...idle, mode: 'enrolling' }).tone, 'busy');
  });

  it('without a microphone there is no session', () => {
    assert.deepEqual(sessionBadge({ mode: null, enrolled: false, recordCount: 0 }), { text: 'Sin sesión', tone: 'idle' });
  });
});

describe('Preparación as one screen of cards (odd/tasks/diseno-claro.md, T3)', () => {
  it('stays on Preparación after the silence until «Continuar» is tapped', () => {
    assert.equal(nextTeacherStep({ ...ready, prepConfirmed: false }), 'ambient');
    assert.equal(nextTeacherStep({ ...ready, prepConfirmed: true }), 'ready');
    assert.equal(nextTeacherStep({ ...ready, ambientDone: false, prepConfirmed: false }), 'ambient');
  });

  it('shows the active step as the main card and the others as rows, done before it', () => {
    assert.deepEqual(stageCards('microphone', { studyScreens: false, doneScreens: [] }), [
      { screen: 'codes', mode: 'row', done: true },
      { screen: 'microphone', mode: 'full', done: false },
      { screen: 'ambient', mode: 'row', done: false },
    ]);
  });

  it('marks the silence done while it waits for «Continuar»', () => {
    assert.deepEqual(stageCards('ambient', { studyScreens: false, doneScreens: ['ambient'] }).at(-1), { screen: 'ambient', mode: 'full', done: true });
  });

  it('includes Horario only with the study screens, and nothing outside Preparación', () => {
    assert.deepEqual(stageCards('codes', { studyScreens: true, doneScreens: [] }).map((c) => c.screen), ['codes', 'plan', 'microphone', 'ambient']);
    assert.equal(stageCards('pre', { studyScreens: true, doneScreens: [] }), null);
  });
});

describe('Enrolamiento: sample, «Probá tu perfil» and the usual voice (odd/tasks/diseno-claro.md, T4, S12)', () => {
  const enrolledOnly = { ...ready, referenceDone: false };
  it('after enrolling comes the profile check, then the usual-voice reading', () => {
    assert.equal(nextTeacherStep({ ...enrolledOnly, profileChecked: false }), 'check');
    assert.equal(nextTeacherStep({ ...enrolledOnly, profileChecked: true }), 'reference');
    assert.equal(nextTeacherStep({ ...enrolledOnly, profileChecked: false, mode: MODES.CHECKING }), 'check');
  });

  it('stays on Enrolamiento until «Empezar a medir», then measuring takes over', () => {
    assert.equal(nextTeacherStep({ ...ready, profileChecked: true, enrolConfirmed: false }), 'reference');
    assert.equal(nextTeacherStep({ ...ready, profileChecked: true, enrolConfirmed: true }), 'ready');
    assert.equal(nextTeacherStep({ ...ready, profileChecked: true, enrolConfirmed: false, mode: MODES.MEASURING }), 'live');
  });

  it('is stage 2 with three cards', () => {
    assert.equal(flowStage('check').index, 2);
    assert.deepEqual(stageCards('check', { studyScreens: false, doneScreens: [] }), [
      { screen: 'enrol', mode: 'row', done: true },
      { screen: 'check', mode: 'full', done: false },
      { screen: 'reference', mode: 'row', done: false },
    ]);
    assert.deepEqual(stageCards('reference', { studyScreens: false, doneScreens: ['reference'] }).at(-1), { screen: 'reference', mode: 'full', done: true });
  });

  it('the badge says the profile is being checked', () => {
    assert.deepEqual(sessionBadge({ mode: MODES.CHECKING, enrolled: true, recordCount: 0 }), { text: 'Probando tu perfil', tone: 'busy' });
  });
});

describe('minimal fatigue screens (odd/tasks/fatiga-pre-post.md)', () => {
  const options = { studyScreens: false, fatigueScreens: true };
  const coded = { ...ready, planOk: false, preDone: false };

  it('S1: asks PRE before measuring, but not Horario', () => {
    assert.equal(nextTeacherStep(coded, options), 'pre');
    assert.equal(nextTeacherStep({ ...coded, preDone: true }, options), 'ready');
  });

  it('S2: goes to POST after the measurement and to the summary once saved', () => {
    assert.equal(nextTeacherStep({ ...coded, recordCount: 10 }, options), 'post');
    assert.equal(nextTeacherStep({ ...coded, recordCount: 10, saved: true }, options), 'summary');
  });

  it('S3: the next-morning fatigue comes first when it is due, and only when idle', () => {
    assert.equal(nextTeacherStep({ ...coded, codesOk: false, morningDue: true }, options), 'morning');
    assert.equal(nextTeacherStep({ ...coded, morningDue: true, mode: MODES.MEASURING }, options), 'live');
    assert.equal(nextTeacherStep({ ...coded, morningDue: true }, options), 'pre', 'it never takes over a flow already under way');
    assert.equal(nextTeacherStep({ ...coded, morningDue: true, recordCount: 10 }, options), 'post');
    assert.equal(nextTeacherStep({ ...coded, codesOk: false, morningDue: false }, options), 'codes');
    assert.equal(flowStage('morning').label, 'Preparación');
    assert.equal(stageCards('morning', { studyScreens: false }), null);
  });

  it('S5: a POST take keeps the POST screen; a PRE take keeps PRE', () => {
    assert.equal(nextTeacherStep({ ...coded, mode: MODES.RECORDING, recordCount: 10 }, options), 'post');
    assert.equal(nextTeacherStep({ ...coded, mode: MODES.RECORDING }, options), 'pre');
  });

  it('without fatigueScreens the hidden flow is unchanged', () => {
    assert.equal(nextTeacherStep(coded, { studyScreens: false }), 'ready');
    assert.equal(nextTeacherStep({ ...coded, recordCount: 10 }, { studyScreens: false }), 'summary');
    assert.equal(nextTeacherStep({ ...coded, codesOk: false, morningDue: true }, { studyScreens: false }), 'codes');
  });
});

describe('«Seguimiento» card text (odd/tasks/seguimiento-laboratorio.md, S1-S2)', () => {
  const now = new Date(2026, 11, 26, 10, 0, 0);
  const at = (min) => new Date(now.getTime() + min * 60000);
  const slot = (id, label, extra) => ({ id, label, ...extra });

  it('S1: the open question with the time left', () => {
    const f = { open: slot('L5', '+5 min', { closesAt: at(7) }), upcoming: slot('L15', '+15 min', { opensAt: at(7) }), missed: [], complete: false };
    assert.equal(followUpText(f, now), 'Ahora: ¿cuánta fatiga sentís en tu voz a los +5 min de terminar? Cierra en 7:00.');
  });

  it('S1: the countdown to the next one', () => {
    const f = { open: null, upcoming: slot('L15', '+15 min', { opensAt: at(4.5) }), missed: [], complete: false };
    assert.equal(followUpText(f, now), 'Próxima pregunta: a los +15 min de terminar, en 4:30. Dejá la app abierta: la pregunta aparece sola.');
  });

  it('S2: complete, with the missed ones', () => {
    const f = { open: null, upcoming: null, missed: [slot('L5', '+5 min')], complete: true };
    assert.equal(followUpText(f, now), 'Seguimiento completo. Mañana, entre las 05:00 y las 12:00, la app te pregunta cómo amaneció tu voz. Se pasó: +5 min.');
  });
});

describe('follow-up text of the test condition E', () => {
  it('says the test is complete instead of announcing tomorrow', () => {
    assert.equal(followUpText({ open: null, upcoming: null, missed: [], complete: true, test: true }, new Date()), 'Prueba completa: se registraron los seguimientos y la mañana simulada.');
  });
});

describe('the warning of «Tus datos»', () => {
  it('signed out: sign in', () => {
    assert.equal(codesErrorText(['jr-participant'], { signedIn: false }), 'Entrá con tu cuenta para seguir.');
  });

  it('signed in with an account that is not a participant (no code): use a participant account', () => {
    assert.equal(codesErrorText(['jr-participant'], { signedIn: true }), 'Esta cuenta no es de participante y no puede medir. Para medir, cerrá la sesión (arriba a la derecha) y entrá con una cuenta de participante.');
  });

  it('the job and the sector, as before', () => {
    assert.equal(codesErrorText([], { signedIn: true }), '');
    assert.equal(codesErrorText(['jr-work-other'], { signedIn: true }), 'Escribí cuál es tu puesto.');
    assert.equal(codesErrorText(['jr-classroom', 'jr-activity'], { signedIn: true }), 'Escribí el sector y elegí tu puesto de trabajo.');
  });
});
