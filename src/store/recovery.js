// Post-workday recovery (hito 10): the teacher records the fatigue VAS after the end of the
// workday. Each point is kept raw in `fatigue.recovery` of the workday ({ slot, at, minutes,
// value }); the indices are computed from them (src/stats/recovery.js). Since the functional
// case CASE_FUNC_v0.1 only the next morning is offered: it is the first 05:00-12:00 local
// window still open at +8 h, never before +8 h and at least 4 h long. The timed slots (+30 min
// to +4 h, each open from 5 min before its time until the next one opens) are no longer
// offered, but points already recorded in them stay valid and keep being shown.

/**
 * Recovery times, in minutes after the end of the workday. Every slot stays valid in stored
 * data; only the `offered` ones are asked for (protocol decision 5: the next morning), and the
 * `lab` ones too after a laboratory session (odd/tasks/modo-laboratorio.md, S3: +5, +15, +30 min).
 */
const isLab = (workday) => workday.protocol?.mode === 'lab';
// Condition E tests the app (lab-protocol.js): its follow-ups come in seconds, the next morning at +60 s.
const isTest = (workday) => isLab(workday) && workday.protocol.condition === 'E';
const offeredFor = (slot, workday) => slot.offered || (slot.lab === true && isLab(workday));
const TEST_WINDOWS = Object.freeze({ L5: 5, L15: 15, R30: 30, NEXT: 60 }); // seconds after the end
const TEST_CLOSE_S = 600; // all stay open 10 min, so none is missed while the session is saved
const TEST_LABELS = Object.freeze({ L5: '+5 s', L15: '+15 s', R30: '+30 s', NEXT: 'Mañana siguiente (simulada: +60 s)' });
export const RECOVERY_SLOTS = Object.freeze([
  { id: 'L5', targetMin: 5, label: '+5 min', offered: false, lab: true },
  { id: 'L15', targetMin: 15, label: '+15 min', offered: false, lab: true },
  { id: 'R30', targetMin: 30, label: '+30 min', offered: false, lab: true },
  { id: 'R60', targetMin: 60, label: '+1 h', offered: false },
  { id: 'R120', targetMin: 120, label: '+2 h', offered: false },
  { id: 'R240', targetMin: 240, label: '+4 h', offered: false },
  { id: 'NEXT', targetMin: null, label: 'Mañana siguiente', offered: true }, // first 05:00-12:00 window after +8 h
].map((s) => Object.freeze(s)));
export const RECOVERY_POINT_FIELDS = Object.freeze(['slot', 'at', 'minutes', 'value']);

const EARLY_MIN = 5;
const LAST_TIMED_CLOSE_MIN = 360;
const MORNING = { fromHour: 5, toHour: 12, minAfterMin: 480 };

/** End of the workday: the origin (t = 0) of the recovery times. */
export const recoveryEnd = (workday) => new Date(Date.parse(workday.startedAt) + workday.durationS * 1000);

const minutesSinceEnd = (workday, at) => (at.getTime() - recoveryEnd(workday).getTime()) / 60000;

/** Opening and closing of a slot, in minutes after the end of the workday. */
function windowOf(workday, index) {
  const slot = RECOVERY_SLOTS[index];
  if (isTest(workday) && TEST_WINDOWS[slot.id] !== undefined) {
    const opensMin = TEST_WINDOWS[slot.id] / 60;
    return { opensMin, closesMin: TEST_CLOSE_S / 60, dueMin: opensMin };
  }
  if (slot.targetMin === null) {
    // The first 05:00-12:00 window still open at +8 h: the next day after a day shift, the
    // same day after a night shift ending at 02:00.
    const end = recoveryEnd(workday);
    const dayAt = (offset, hour) => minutesSinceEnd(workday, new Date(end.getFullYear(), end.getMonth(), end.getDate() + offset, hour));
    let offset = 0;
    while (dayAt(offset, MORNING.toHour) <= MORNING.minAfterMin) offset++;
    const opensMin = Math.max(dayAt(offset, MORNING.fromHour), MORNING.minAfterMin);
    const closesMin = Math.max(dayAt(offset, MORNING.toHour), opensMin + 240);
    return { opensMin, closesMin, dueMin: opensMin };
  }
  const next = RECOVERY_SLOTS[index + 1];
  const closesMin = next.targetMin === null ? LAST_TIMED_CLOSE_MIN : next.targetMin - EARLY_MIN;
  return { opensMin: slot.targetMin - EARLY_MIN, closesMin, dueMin: slot.targetMin };
}

/**
 * Status of every offered slot, and of any other slot already recorded, at `now`: 'done'
 * (recorded), 'open', 'upcoming' or 'missed'.
 * `dueAt` is the planned time (the opening, for the next morning); `opensAt` the first moment; `closesAt` the last.
 * @returns {{ id: string, label: string, targetMin: number | null, dueAt: Date, opensAt: Date, closesAt: Date, status: string, point: object | null }[]}
 */
export function recoverySchedule(workday, now = new Date()) {
  const elapsed = minutesSinceEnd(workday, now);
  const recorded = workday.fatigue?.recovery ?? [];
  return RECOVERY_SLOTS.flatMap((slot, i) => {
    const point = recorded.find((p) => p.slot === slot.id) ?? null;
    if (!offeredFor(slot, workday) && !point) return [];
    const { opensMin, closesMin, dueMin } = windowOf(workday, i);
    const status = point ? 'done' : elapsed < opensMin ? 'upcoming' : elapsed < closesMin ? 'open' : 'missed';
    const at = (min) => new Date(recoveryEnd(workday).getTime() + min * 60000);
    const label = isTest(workday) ? TEST_LABELS[slot.id] ?? slot.label : slot.label;
    return [{ ...slot, label, dueAt: at(dueMin), opensAt: at(opensMin), closesAt: at(closesMin), status, point }];
  });
}

/** A copy of the workday with one more recovery point; throws if it cannot be recorded now. */
export function addRecoveryPoint(workday, { slot, value, at = new Date() }) {
  if (workday.source !== 'live') throw new RangeError('recovery can only be recorded on a live workday measured on this device');
  if (workday.checkpoint?.status === 'in_progress') throw new RangeError('the workday is still in progress');
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new RangeError(`the recovery VAS must be a number in 0-100, got ${value}`);
  }
  const known = RECOVERY_SLOTS.find((s) => s.id === slot);
  if (!known) throw new RangeError(`unknown recovery slot ${slot}`);
  if (!offeredFor(known, workday)) throw new RangeError(`recovery ${slot} is not offered for this workday (no longer offered outside laboratory sessions: only the next morning is recorded)`);
  const entry = recoverySchedule(workday, at).find((s) => s.id === slot);
  if (entry.status === 'done') throw new RangeError(`recovery ${slot} is already recorded`);
  if (entry.status !== 'open') throw new RangeError(`recovery ${slot} is not open now (${entry.status})`);
  const point = { slot, at: at.toISOString(), minutes: Math.round(minutesSinceEnd(workday, at) * 10) / 10, value };
  const recovery = [...(workday.fatigue?.recovery ?? []), point].sort((a, b) => a.minutes - b.minutes);
  return { ...workday, fatigue: { ...workday.fatigue, recovery } };
}

/**
 * The starting fatigue of a new workday is also the next-morning point of the earlier workdays
 * of the same person measured on this device whose next morning is open, and not yet recorded,
 * when the new one starts: she answers once and both workdays get it.
 * @returns {object[]} the earlier workdays with the point added (empty when none)
 */
export function carryMorningFatigue(workdays, next) {
  const value = next.fatigue?.pre;
  if (typeof value !== 'number' || !Number.isFinite(value)) return [];
  const at = new Date(next.startedAt);
  return workdays
    .filter((w) => w.id !== next.id && w.participantId === next.participantId && w.source === 'live' && w.checkpoint?.status !== 'in_progress')
    .filter((w) => recoverySchedule(w, at).some((s) => s.id === 'NEXT' && s.status === 'open'))
    .map((w) => addRecoveryPoint(w, { slot: 'NEXT', value, at }));
}

/**
 * The saved workday of this person whose next-morning fatigue can be recorded now (the most
 * recent, if several), or null: the app asks it first when it opens (odd/tasks/fatiga-pre-post.md, S3).
 */
export function openMorning(workdays, participantId, now = new Date()) {
  if (!participantId) return null;
  const open = workdays
    .filter((w) => w.participantId === participantId && w.source === 'live' && w.checkpoint?.status !== 'in_progress')
    .filter((w) => recoverySchedule(w, now).some((s) => s.id === 'NEXT' && s.status === 'open'));
  return open.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0] ?? null;
}

/**
 * The follow-ups of a saved laboratory session at `now` (+5, +15 and +30 min,
 * odd/tasks/seguimiento-laboratorio.md): the one open, the next to open, the ones missed, and whether
 * none is left. Null for a workday that is not a laboratory session.
 */
export function labFollowUp(workday, now = new Date()) {
  if (!isLab(workday)) return null;
  const test = isTest(workday); // the test asks its simulated next morning here too
  const slots = recoverySchedule(workday, now).filter((s) => s.lab === true || (test && s.id === 'NEXT'));
  return {
    test,
    open: slots.find((s) => s.status === 'open') ?? null,
    upcoming: slots.find((s) => s.status === 'upcoming') ?? null,
    missed: slots.filter((s) => s.status === 'missed'),
    complete: slots.every((s) => s.status === 'done' || s.status === 'missed'),
  };
}

/**
 * The recovery point of this person that can be recorded now, the one that closes first (a
 * laboratory follow-up or the next morning), with its workday, or null: the app asks it first when
 * it opens (odd/tasks/seguimiento-laboratorio.md, S3).
 * @returns {{ workday: object, slot: ReturnType<typeof recoverySchedule>[number] } | null}
 */
export function openRecovery(workdays, participantId, now = new Date()) {
  if (!participantId) return null;
  const open = workdays
    .filter((w) => w.participantId === participantId && w.source === 'live' && w.checkpoint?.status !== 'in_progress')
    .flatMap((w) => recoverySchedule(w, now).filter((s) => s.status === 'open').map((slot) => ({ workday: w, slot })));
  return open.sort((a, b) => a.slot.closesAt - b.slot.closesAt)[0] ?? null;
}

/**
 * Repository decorator: a save of a workday that carries no recovery points (a rebuilt
 * record, e.g. «Guardar jornada» pressed again) keeps the points already stored for it.
 */
export function preserveRecovery(repository) {
  return {
    ...repository,
    async save(workday) {
      if (!workday.fatigue?.recovery?.length) {
        const stored = await repository.get(workday.id);
        const kept = stored?.fatigue?.recovery;
        if (kept?.length) return repository.save({ ...workday, fatigue: { ...workday.fatigue, recovery: kept } });
      }
      return repository.save(workday);
    },
  };
}
