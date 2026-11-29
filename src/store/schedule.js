// Weekly schedule of a teacher (odd/tasks/horario-semanal.md, T1, S1, S3): for each weekday from
// Monday to Friday, the start and end of the workday and its breaks, in local time (HH:MM), or null
// for a day without classes. A schedule is valid from a date; a new one replaces it from its own
// date on, and older workdays keep the previous one. Each workday uses the day of its weekday.
// Declared data, like the questionnaires: no computation reads it but the workday bar of the score.

export const WEEKDAYS = Object.freeze(['mon', 'tue', 'wed', 'thu', 'fri']);
export const MAX_BREAKS = 8;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function checkTime(name, value) {
  if (typeof value !== 'string' || !TIME.test(value)) throw new RangeError(`${name} must be a time HH:MM, got "${value}"`);
  return value;
}

/** A validated copy of one day, or null for a day without classes. */
export function validateDay(day, name = 'day') {
  if (day === null || day === undefined) return null;
  const start = checkTime(`${name}.start`, day.start);
  const end = checkTime(`${name}.end`, day.end);
  if (minutesOf(end) <= minutesOf(start)) throw new RangeError(`${name} must end after it starts`);
  const breaks = day.breaks ?? [];
  if (!Array.isArray(breaks) || breaks.length > MAX_BREAKS) throw new RangeError(`${name} has at most ${MAX_BREAKS} breaks`);
  let previousEnd = minutesOf(start);
  const out = breaks.map((b, i) => {
    const bs = checkTime(`${name}.breaks[${i}].start`, b?.start);
    const be = checkTime(`${name}.breaks[${i}].end`, b?.end);
    if (minutesOf(be) <= minutesOf(bs)) throw new RangeError(`${name}.breaks[${i}] must end after it starts`);
    if (minutesOf(bs) < previousEnd || minutesOf(be) > minutesOf(end)) {
      throw new RangeError(`${name}.breaks[${i}] must be inside the workday, in order and apart from the others`);
    }
    previousEnd = minutesOf(be);
    return { start: bs, end: be };
  });
  return { start, end, breaks: out };
}

/** A validated copy of a schedule { validFrom, days: { mon..fri } }. */
export function validateSchedule(schedule) {
  if (typeof schedule?.validFrom !== 'string' || !DATE.test(schedule.validFrom)) throw new RangeError('validFrom must be a date YYYY-MM-DD');
  const unknown = Object.keys(schedule.days ?? {}).find((d) => !WEEKDAYS.includes(d));
  if (unknown) throw new RangeError(`unknown weekday "${unknown}" (Monday to Friday only)`);
  const days = Object.fromEntries(WEEKDAYS.map((d) => [d, validateDay(schedule.days?.[d], d)]));
  return { validFrom: schedule.validFrom, days };
}

/** One day copied to the five weekdays ("todos los días iguales"). */
export function sameEveryDay(day) {
  return Object.fromEntries(WEEKDAYS.map((d) => [d, day === null ? null : structuredClone(day)]));
}

/** Weekday key of a date YYYY-MM-DD ('mon'..'fri'), or null on a weekend. */
export function weekdayOf(date) {
  const [y, m, d] = date.split('-').map(Number);
  const js = new Date(y, m - 1, d).getDay(); // 0 Sunday .. 6 Saturday
  return js >= 1 && js <= 5 ? WEEKDAYS[js - 1] : null;
}

/** The day of the schedule valid on `date` (the latest validFrom not after it), or null. */
export function scheduleFor(schedules, date) {
  const weekday = weekdayOf(date);
  if (!weekday) return null;
  const valid = schedules.filter((s) => s.validFrom <= date).sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1))[0];
  return valid?.days[weekday] ?? null;
}

/**
 * Class and break segments of a day on the score clock: seconds since `startDate` (the session
 * start), in local time of `date`.
 * @returns {{ kind: 'class' | 'break', from: number, to: number }[]}
 */
export function segmentsOf(day, date, startDate) {
  if (!day) return [];
  const [y, m, d] = date.split('-').map(Number);
  const at = (hhmm) => (new Date(y, m - 1, d, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5))).getTime() - startDate.getTime()) / 1000;
  const out = [];
  let cursor = day.start;
  for (const b of day.breaks) {
    out.push({ kind: 'class', from: at(cursor), to: at(b.start) });
    out.push({ kind: 'break', from: at(b.start), to: at(b.end) });
    cursor = b.end;
  }
  out.push({ kind: 'class', from: at(cursor), to: at(day.end) });
  return out.filter((s) => s.to > s.from);
}

/**
 * Day shown before a session (odd/tasks/horario-semanal.md): today when it has classes, else the
 * next day with classes within a week; null without one. `today` says which.
 * @returns {{ date: string, day: object, today: boolean } | null}
 */
export function previewDay(schedules, today) {
  const [y, m, d] = today.split('-').map(Number);
  for (let i = 0; i < 7; i++) {
    const at = new Date(y, m - 1, d + i);
    const date = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
    const day = scheduleFor(schedules, date);
    if (day) return { date, day, today: i === 0 };
  }
  return null;
}
