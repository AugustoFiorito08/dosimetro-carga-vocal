// Post-workday recovery (hito 10): fatigue VAS at fixed times after the end of the workday,
// kept as raw points in fatigue.recovery, and the indices R(t), T50, T90 and AUC_F computed
// from them (never stored, so they can be recomputed if their definition changes).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { RECOVERY_SLOTS, addRecoveryPoint, carryMorningFatigue, labFollowUp, openMorning, openRecovery, preserveRecovery, recoveryEnd, recoverySchedule } from '../src/store/recovery.js';
import { recoveryIndices } from '../src/stats/recovery.js';
import { validateWorkday } from '../src/store/workday.js';
import { isLabSession } from '../src/stats/lab-analysis.js';
import { WORKDAY_SYNC_JSON_SCHEMA, toSyncRecord } from '../src/store/workday-sync.js';
import { createMemoryRepository } from '../src/store/workday-repository.js';
import { renderTeacher, summariesCsv } from '../src/ui/boards/views.js';

const STARTED = new Date(2026, 10, 12, 8, 0).toISOString(); // 08:00 local, in any time zone
const END = Date.parse(STARTED) + 4 * 3600 * 1000; // a 4 h workday
const after = (min) => new Date(END + min * 60000);
const morning = (min = 0) => after(17 * 60 + min); // 05:00 local the next day
const near = (a, b, tol, label) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`);

function workday(extra = {}) {
  return {
    schema: 'vd-des-workday/1', id: 'S-20261112-080000-P-0421', participantId: 'P-0421', schoolId: 'E-25', classroom: '2B',
    date: '2026-11-12', startedAt: STARTED, durationS: 4 * 3600, phonationS: 3600, validRatio: 0.9,
    doses: { none: 10, linear: 10, power: 10, exponential: 10, saturating: 10, distance: null, time: 3600, cycle: 1 },
    hMax: 1, f0: { p10: 150, p50: 180, p90: 220 }, level: { p10: 60, p50: 70, p90: 80 }, units: 'normalized', ownVoiceRefDbfs: -30,
    timeline: { minutes: [1, 2], doses: { none: [1, 2], linear: [1, 2], power: [1, 2], exponential: [1, 2], saturating: [1, 2] } },
    events: [], fatigue: { pre: 10, post: 50 }, assessment: null, algorithmVersion: '0.9.0', source: 'live', ...extra,
  };
}

describe('recovery schedule', () => {
  it('keeps the fixed times +30 min, +1 h, +2 h, +4 h valid but only offers the next morning', () => {
    assert.deepEqual(RECOVERY_SLOTS.map((s) => s.id), ['L5', 'L15', 'R30', 'R60', 'R120', 'R240', 'NEXT']);
    assert.deepEqual(RECOVERY_SLOTS.map((s) => s.targetMin), [5, 15, 30, 60, 120, 240, null]);
    assert.deepEqual(RECOVERY_SLOTS.filter((s) => s.lab).map((s) => s.id), ['L5', 'L15', 'R30'], 'the short ones, after a laboratory session only');
    assert.deepEqual(RECOVERY_SLOTS.filter((s) => s.offered).map((s) => s.id), ['NEXT']);
  });

  it('starts at the end of the workday', () => {
    assert.equal(recoveryEnd(workday()).getTime(), END);
  });

  it('the schedule only lists the next morning, plus earlier times already recorded', () => {
    const state = (w, min) => Object.fromEntries(recoverySchedule(w, after(min)).map((s) => [s.id, s.status]));
    assert.deepEqual(state(workday(), 26), { NEXT: 'upcoming' });
    const old = workday({ fatigue: { pre: 10, post: 50, recovery: [{ slot: 'R30', at: after(30).toISOString(), minutes: 30, value: 40 }] } });
    assert.deepEqual(state(old, 60), { R30: 'done', NEXT: 'upcoming' });
    assert.equal(recoverySchedule(old, after(60))[0].dueAt.getTime(), after(30).getTime(), 'an old point keeps its planned time');
  });

  it('the next morning is the first 05:00-12:00 local window still open at +8 h', () => {
    const end = new Date(END);
    const nextDay = (hour, min = 0) => new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1, hour, min);
    const status = (at) => recoverySchedule(workday(), at).find((s) => s.id === 'NEXT').status;
    assert.equal(status(nextDay(4, 59)), 'upcoming');
    assert.equal(status(nextDay(5)), 'open');
    assert.equal(status(nextDay(11, 59)), 'open');
    assert.equal(status(nextDay(12)), 'missed');
    // A workday ending at 02:00 (night shift): that same morning, from +8 h and for 4 h.
    const night = workday({ startedAt: new Date(2026, 10, 12, 22, 0).toISOString(), durationS: 4 * 3600 });
    const nightEnd = new Date(2026, 10, 13, 2, 0).getTime();
    const s = recoverySchedule(night, new Date(nightEnd + 479 * 60000)).find((x) => x.id === 'NEXT');
    assert.equal(s.status, 'upcoming');
    assert.equal(s.dueAt.getTime(), nightEnd + 480 * 60000);
    assert.equal(s.closesAt.getTime(), nightEnd + 720 * 60000);
  });
});

describe('recording a recovery point', () => {
  it('stores the slot, the real time, the minutes since the end and the VAS', () => {
    const w = addRecoveryPoint(workday(), { slot: 'NEXT', value: 40, at: morning(3) });
    assert.deepEqual(w.fatigue.recovery, [{ slot: 'NEXT', at: morning(3).toISOString(), minutes: 1023, value: 40 }]);
    assert.equal(w.fatigue.pre, 10);
    assert.equal(w.fatigue.post, 50);
    assert.equal(validateWorkday(w), w);
  });

  it('refuses a slot that is not open, a repeated slot, a time no longer offered or an invalid VAS', () => {
    assert.throws(() => addRecoveryPoint(workday(), { slot: 'NEXT', value: 40, at: after(30) }), /not open/);
    const once = addRecoveryPoint(workday(), { slot: 'NEXT', value: 40, at: morning() });
    assert.throws(() => addRecoveryPoint(once, { slot: 'NEXT', value: 30, at: morning(1) }), /already/);
    assert.throws(() => addRecoveryPoint(workday(), { slot: 'R30', value: 40, at: after(30) }), /no longer offered/);
    assert.throws(() => addRecoveryPoint(workday(), { slot: 'NEXT', value: 140, at: morning() }), /0-100/);
  });

  it('only on a finished live workday', () => {
    assert.throws(() => addRecoveryPoint(workday({ source: 'demo' }), { slot: 'NEXT', value: 40, at: morning() }), /live/);
    const running = workday({ checkpoint: { status: 'in_progress', savedAt: STARTED } });
    assert.throws(() => addRecoveryPoint(running, { slot: 'NEXT', value: 40, at: morning() }), /in progress/);
  });

  it('the validator rejects malformed recovery points', () => {
    const bad = (point) => workday({ fatigue: { pre: 10, post: 50, recovery: [point] } });
    assert.throws(() => validateWorkday(bad({ slot: 'R45', at: STARTED, minutes: 45, value: 1 })), /slot/);
    assert.throws(() => validateWorkday(bad({ slot: 'R30', at: 'yesterday', minutes: 30, value: 1 })), /at/);
    assert.throws(() => validateWorkday(bad({ slot: 'R30', at: STARTED, minutes: -1, value: 1 })), /minutes/);
    assert.throws(() => validateWorkday(bad({ slot: 'R30', at: STARTED, minutes: 30, value: 101 })), /0-100/);
    assert.throws(() => validateWorkday(bad({ slot: 'R30', at: STARTED, minutes: 30, value: 1, note: 'x' })), /unknown/);
  });
});

describe('the next workday completes the next morning', () => {
  const nextDay = (extra = {}) => workday({ id: 'S-20261113-073000-P-0421', date: '2026-11-13', startedAt: morning(150).toISOString(), fatigue: { pre: 35, post: null }, ...extra });

  it('its starting fatigue becomes the next-morning point of the earlier workday of the same person', () => {
    const [carried, ...rest] = carryMorningFatigue([workday()], nextDay());
    assert.equal(rest.length, 0);
    assert.deepEqual(carried.fatigue.recovery, [{ slot: 'NEXT', at: morning(150).toISOString(), minutes: 1170, value: 35 }]);
    assert.equal(validateWorkday(carried), carried);
  });

  it('nothing when the morning is closed, already recorded, of another person, not live, or without a starting fatigue', () => {
    assert.deepEqual(carryMorningFatigue([workday()], nextDay({ startedAt: morning(8 * 60).toISOString() })), [], 'after 12:00');
    const recorded = addRecoveryPoint(workday(), { slot: 'NEXT', value: 20, at: morning() });
    assert.deepEqual(carryMorningFatigue([recorded], nextDay()), []);
    assert.deepEqual(carryMorningFatigue([workday({ participantId: 'P-0999' })], nextDay()), []);
    assert.deepEqual(carryMorningFatigue([workday({ source: 'demo' })], nextDay()), []);
    assert.deepEqual(carryMorningFatigue([workday()], nextDay({ fatigue: { pre: null, post: null } })), []);
    assert.deepEqual(carryMorningFatigue([nextDay()], nextDay()), [], 'never itself');
  });
});

describe('recovery indices', () => {
  const points = [{ minutes: 30, value: 40 }, { minutes: 60, value: 30 }, { minutes: 120, value: 20 }, { minutes: 240, value: 12 }];

  it('ΔF and R(t) = (F_post − F(t)) / ΔF at each point', () => {
    const r = recoveryIndices({ pre: 10, post: 50, points });
    assert.equal(r.deltaF, 40);
    assert.deepEqual(r.points.map((p) => p.r), [0.25, 0.5, 0.75, 0.95]);
  });

  it('T50 and T90 by linear interpolation from the end of the workday (R = 0 at t = 0)', () => {
    const r = recoveryIndices({ pre: 10, post: 50, points });
    assert.equal(r.t50Min, 60);
    near(r.t90Min, 120 + (120 * 0.15) / 0.2, 1e-9, 'T90 between +2 h and +4 h');
    const early = recoveryIndices({ pre: 10, post: 50, points: [{ minutes: 30, value: 20 }] });
    assert.equal(early.t50Min, 20, '50 % reached between 0 and 30 min');
  });

  it('a level not reached by the last point is censored, not invented', () => {
    const r = recoveryIndices({ pre: 10, post: 50, points: points.slice(0, 2) });
    assert.equal(r.t90Min, null);
    assert.equal(r.t90Censored, true);
    assert.equal(r.horizonMin, 60);
  });

  it('AUC_F integrates the residual fatigue F(t) − F_pre with trapezoids, in VAS·h', () => {
    const r = recoveryIndices({ pre: 10, post: 50, points: [{ minutes: 60, value: 30 }, { minutes: 120, value: 10 }] });
    // (40 + 20) / 2 · 1 h + (20 + 0) / 2 · 1 h
    near(r.aucF, 40, 1e-9, 'AUC_F');
  });

  it('without a fatigue increase there is nothing to recover: R, T50 and T90 are null', () => {
    const r = recoveryIndices({ pre: 30, post: 30, points });
    assert.equal(r.deltaF, 0);
    assert.equal(r.t50Min, null);
    assert.equal(r.t90Censored, false);
    assert.ok(r.points.every((p) => p.r === null));
  });

  it('without PRE/POST or without points everything is null', () => {
    const r = recoveryIndices({ pre: null, post: 50, points });
    assert.equal(r.deltaF, null);
    assert.equal(r.aucF, null);
    assert.equal(recoveryIndices({ pre: 10, post: 50, points: [] }).aucF, null);
  });
});

describe('recovery through storage, sync and the boards', () => {
  it('a later save of the same workday without recovery keeps the recorded points', async () => {
    const repo = preserveRecovery(createMemoryRepository());
    const w = workday();
    await repo.save(addRecoveryPoint(w, { slot: 'NEXT', value: 40, at: morning() }));
    await repo.save(w); // e.g. «Guardar jornada» pressed again
    assert.equal((await repo.get(w.id)).fatigue.recovery.length, 1);
  });

  it('travels in the sync record inside fatigue, which the schema describes', () => {
    const w = addRecoveryPoint(workday(), { slot: 'NEXT', value: 40, at: morning() });
    assert.deepEqual(toSyncRecord(w).fatigue, w.fatigue);
    assert.equal(WORKDAY_SYNC_JSON_SCHEMA.properties.fatigue.properties.recovery.type, 'array');
  });

  it('Mi jornada asks only for the next morning and shows the functional case', () => {
    const page = (w, at) => {
      const root = { innerHTML: '' };
      renderTeacher(root, [w], { dose: 'none', now: () => at });
      return root.innerHTML;
    };
    const evening = page(workday(), after(58));
    assert.doesNotMatch(evening, /data-action="recovery-save"/, 'nothing open the same afternoon');
    assert.ok(!evening.includes('+30 min'));
    assert.match(page(workday(), morning(5)), /data-action="recovery-save" data-slot="NEXT"/);
    const done = page(addRecoveryPoint(workday(), { slot: 'NEXT', value: 35, at: morning(5) }), morning(10));
    for (const text of ['Recuperación', 'Mañana siguiente', 'A la mañana', 'Caso funcional', 'CASE_FUNC_v0.1']) assert.ok(done.includes(text), text);
    assert.match(done, /Caso funcional<\/h3><p class="value">Sí/, 'rose 40 and kept 25 the next morning');
  });

  it('the summary CSV adds the recovery indices', () => {
    const w = addRecoveryPoint(workday(), { slot: 'NEXT', value: 30, at: morning() });
    const [head, row] = summariesCsv([w]).trimEnd().split('\r\n');
    const cols = head.split(',');
    for (const c of ['recovery_points', 'recovery_t50_min', 'recovery_t90_min', 'recovery_auc_f']) assert.ok(cols.includes(c), c);
    assert.equal(row.split(',')[cols.indexOf('recovery_points')], '1');
  });
});

describe('the next-morning fatigue due on opening (odd/tasks/fatiga-pre-post.md, S3)', () => {
  it('finds the saved workday of that person whose next morning is open', () => {
    const w = workday();
    assert.equal(openMorning([w], 'P-0421', morning(30))?.id, w.id);
  });

  it('none before the window, after it, once recorded, for another person or for a workday in progress', () => {
    const w = workday();
    assert.equal(openMorning([w], 'P-0421', after(60)), null);
    assert.equal(openMorning([w], 'P-0421', morning(8 * 60)), null);
    assert.equal(openMorning([addRecoveryPoint(w, { slot: 'NEXT', value: 30, at: morning(10) })], 'P-0421', morning(30)), null);
    assert.equal(openMorning([w], 'P-9999', morning(30)), null);
    assert.equal(openMorning([workday({ checkpoint: { status: 'in_progress' } })], 'P-0421', morning(30)), null);
    assert.equal(openMorning([w], '', morning(30)), null);
  });

  it('the most recent of several', () => {
    const old = workday({ id: 'S-old', startedAt: new Date(Date.parse(STARTED) - 3600000).toISOString() });
    assert.equal(openMorning([old, workday()], 'P-0421', morning(30))?.id, 'S-20261112-080000-P-0421');
  });
});

describe('laboratory follow-ups after a saved session (odd/tasks/seguimiento-laboratorio.md)', () => {
  const lab = (extra = {}) => workday({ protocol: { mode: 'lab', condition: 'A' }, ...extra });

  it('S1: counts down to +5, then asks it inside its window', () => {
    const f = labFollowUp(lab(), after(-1));
    assert.equal(f.open, null);
    assert.equal(f.upcoming.id, 'L5');
    assert.equal(f.upcoming.opensAt.getTime(), after(0).getTime());
    const g = labFollowUp(lab(), after(3));
    assert.equal(g.open.id, 'L5');
    assert.equal(g.open.closesAt.getTime(), after(10).getTime());
    assert.equal(g.upcoming.id, 'L15');
    assert.equal(g.complete, false);
  });

  it('S1: after +5 is recorded, the next is +15 from minute 10', () => {
    const w = addRecoveryPoint(lab(), { slot: 'L5', value: 40, at: after(4) });
    const f = labFollowUp(w, after(6));
    assert.equal(f.open, null);
    assert.equal(f.upcoming.id, 'L15');
    assert.equal(labFollowUp(w, after(12)).open.id, 'L15');
  });

  it('S2: a closed window is missed; all answered or missed is complete', () => {
    const f = labFollowUp(lab(), after(12));
    assert.deepEqual(f.missed.map((s) => s.label), ['+5 min']);
    assert.equal(f.open.id, 'L15');
    let w = addRecoveryPoint(lab(), { slot: 'L15', value: 30, at: after(14) });
    w = addRecoveryPoint(w, { slot: 'R30', value: 20, at: after(30) });
    const done = labFollowUp(w, after(31));
    assert.equal(done.complete, true);
    assert.equal(done.open, null);
    assert.equal(done.upcoming, null);
  });

  it('S2: a field workday has no follow-up', () => {
    assert.equal(labFollowUp(workday(), after(3)), null);
  });

  it('S3: on opening, the open recovery point of that person, the one that closes first', () => {
    const r = openRecovery([lab()], 'P-0421', after(12));
    assert.equal(r.slot.id, 'L15');
    assert.equal(r.workday.id, lab().id);
    assert.equal(openRecovery([workday()], 'P-0421', morning(30)).slot.id, 'NEXT');
    assert.equal(openRecovery([workday()], 'P-0421', after(60)), null);
    assert.equal(openRecovery([lab()], 'P-9999', after(3)), null);
    assert.equal(openRecovery([lab({ checkpoint: { status: 'in_progress' } })], 'P-0421', after(3)), null);
  });
});

describe('condition E: the follow-ups in seconds, to test the app', () => {
  const testDay = (extra = {}) => workday({ protocol: { mode: 'lab', condition: 'E' }, durationS: 30, ...extra });
  const end = () => recoveryEnd(testDay()).getTime();
  const sec = (s) => new Date(end() + s * 1000);

  it('asks +5 s, +15 s, +30 s and the simulated next morning at +60 s, in that order', () => {
    const s = recoverySchedule(testDay(), sec(0));
    assert.deepEqual(s.map((x) => x.id), ['L5', 'L15', 'R30', 'NEXT']);
    assert.deepEqual(s.map((x) => x.label), ['+5 s', '+15 s', '+30 s', 'Mañana siguiente (simulada: +60 s)']);
    assert.deepEqual(s.map((x) => (x.opensAt - end()) / 1000), [5, 15, 30, 60]);
    assert.ok(s.every((x) => x.status === 'upcoming'));
  });

  it('none is missed while saving: each stays open 10 min after the end', () => {
    const s = recoverySchedule(testDay(), sec(45));
    assert.deepEqual(s.map((x) => x.status), ['open', 'open', 'open', 'upcoming']);
    assert.ok(s.every((x) => (x.closesAt - end()) / 1000 === 600));
    assert.ok(recoverySchedule(testDay(), sec(601)).every((x) => x.status === 'missed'));
  });

  it('the follow-up card asks them one after the other, the next morning included, and then is complete', () => {
    let day = testDay();
    for (const [slot, s] of [['L5', 40], ['L15', 41], ['R30', 42], ['NEXT', 61]]) {
      const f = labFollowUp(day, sec(s));
      assert.equal(f.test, true);
      assert.equal(f.open?.id, slot);
      assert.equal(openRecovery([day], day.participantId, sec(s)).slot.id, slot);
      day = addRecoveryPoint(day, { slot, value: 20, at: sec(s) });
    }
    assert.equal(labFollowUp(day, sec(62)).complete, true);
    assert.doesNotThrow(() => validateWorkday(day));
    assert.equal(day.fatigue.recovery.find((p) => p.slot === 'NEXT').minutes, 1);
  });

  it('a laboratory session of a study condition keeps its minutes, and stays a laboratory session', () => {
    const a = workday({ protocol: { mode: 'lab', condition: 'A' }, durationS: 3600 });
    const s = recoverySchedule(a, after(0));
    assert.deepEqual(s.map((x) => x.label), ['+5 min', '+15 min', '+30 min', 'Mañana siguiente']);
    assert.equal(labFollowUp(a, after(0)).test, false);
    assert.equal(isLabSession(testDay()), true, 'E is never counted as a field workday');
  });

  it('the workday and its upload accept condition E', () => {
    assert.doesNotThrow(() => validateWorkday(testDay()));
    assert.deepEqual(WORKDAY_SYNC_JSON_SCHEMA.properties.protocol.properties.condition.enum, ['A', 'B', 'C', 'D', 'E']);
  });
});
