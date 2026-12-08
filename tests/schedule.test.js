// Weekly schedule of a teacher (odd/tasks/horario-semanal.md, T1, S1, S3): start and end of each
// workday and its breaks, Monday to Friday, valid from a date; each workday uses its weekday.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { PAUSE_TYPES, WEEKDAYS, WORKWEEK, sameEveryDay, scheduleFor, segmentsOf, validateSchedule, weekdayOf } from '../src/store/schedule.js';

const day = (start, end, breaks = []) => ({ start, end, breaks: breaks.map(([s, e]) => ({ start: s, end: e })) });
const MON = day('08:00', '12:00', [['10:00', '10:15']]);

describe('weekly schedule', () => {
  it('accepts a day with breaks inside it, in order and apart', () => {
    const s = validateSchedule({ validFrom: '2026-11-30', days: { mon: MON, tue: day('13:00', '17:30', [['15:00', '15:15'], ['16:00', '16:10']]), wed: null, thu: null, fri: null } });
    assert.deepEqual(s.days.mon, MON);
    assert.equal(s.days.wed, null, 'a day without classes');
  });

  it('refuses times that are not HH:MM, an end before its start, or breaks outside, overlapping or out of order', () => {
    const bad = [
      { mon: day('8:00', '12:00') },
      { mon: day('12:00', '08:00') },
      { mon: day('08:00', '12:00', [['07:30', '08:10']]) },
      { mon: day('08:00', '12:00', [['10:00', '10:30'], ['10:20', '10:40']]) },
      { mon: day('08:00', '12:00', [['11:00', '11:10'], ['10:00', '10:10']]) },
      { mon: day('08:00', '12:00', [['10:00', '10:00']]) },
      { xyz: day('08:00', '12:00') },
      { mon: { start: '08:00', end: '12:00', breaks: [{ start: '10:00', end: '10:15', type: 'siesta' }] } },
    ];
    for (const days of bad) assert.throws(() => validateSchedule({ validFrom: '2026-11-30', days }), RangeError, JSON.stringify(days));
    assert.throws(() => validateSchedule({ validFrom: '30/11/2026', days: { mon: MON } }), RangeError);
    assert.throws(() => validateSchedule({ validFrom: '2026-11-30', days: { mon: day('04:00', '23:00', Array.from({ length: 13 }, (_, i) => [`${String(5 + i).padStart(2, '0')}:00`, `${String(5 + i).padStart(2, '0')}:10`])) } }), RangeError, 'at most 12 breaks');
  });

  it('every day of the week, Saturday and Sunday included (odd/tasks/pantallas-voz-laboral.md, S4)', () => {
    assert.deepEqual(WEEKDAYS, ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
    const s = validateSchedule({ validFrom: '2026-12-07', days: { sat: day('09:00', '13:00'), sun: null } });
    assert.equal(s.days.sat.start, '09:00');
    assert.equal(weekdayOf('2026-12-12'), 'sat');
    assert.equal(weekdayOf('2026-12-13'), 'sun');
    assert.deepEqual(scheduleFor([s], '2026-12-12'), s.days.sat);
  });

  it('each pause may say what it is; an old one without a type keeps its shape', () => {
    assert.deepEqual(Object.keys(PAUSE_TYPES), ['recreo', 'refrigerio', 'aseo', 'necesidades', 'desayuno', 'almuerzo', 'merienda', 'cena', 'otra']);
    const typed = { start: '08:00', end: '17:00', breaks: [{ start: '12:00', end: '13:00', type: 'almuerzo' }] };
    assert.deepEqual(validateSchedule({ validFrom: '2026-12-07', days: { mon: typed } }).days.mon, typed);
    assert.deepEqual(validateSchedule({ validFrom: '2026-12-07', days: { mon: MON } }).days.mon, MON);
    assert.deepEqual(segmentsOf(typed, '2026-12-07', new Date(2026, 11, 7, 8, 0)).map((x) => x.type ?? null), [null, 'almuerzo', null]);
  });

  it('the same every day copies one day to Monday-Friday, the weekend stays free', () => {
    const days = sameEveryDay(MON);
    assert.deepEqual(WORKWEEK, ['mon', 'tue', 'wed', 'thu', 'fri']);
    for (const d of WORKWEEK) assert.deepEqual(days[d], MON);
    assert.equal(days.sat ?? null, null);
    days.mon.breaks.push({ start: '11:00', end: '11:10' });
    assert.equal(days.tue.breaks.length, 1, 'independent copies');
  });

  it('a workday uses the schedule valid on its date, for its weekday', () => {
    const older = validateSchedule({ validFrom: '2026-03-01', days: sameEveryDay(day('07:30', '12:30')) });
    const newer = validateSchedule({ validFrom: '2026-11-30', days: { ...sameEveryDay(MON), fri: null } });
    const list = [newer, older];
    assert.equal(weekdayOf('2026-11-30'), 'mon');
    assert.deepEqual(scheduleFor(list, '2026-12-01'), MON);
    assert.equal(scheduleFor(list, '2026-12-04'), null, 'no classes that Friday');
    assert.equal(scheduleFor(list, '2026-11-27').start, '07:30', 'before the new one, the old one');
    assert.equal(scheduleFor(list, '2026-12-05'), null, 'Saturday without work');
    assert.equal(scheduleFor(list, '2026-02-27'), null, 'before any schedule');
  });

  it('turns a day into class and break segments on the score clock (seconds since the session start)', () => {
    const start = new Date(2026, 10, 30, 7, 50, 0); // the session started at 07:50 local time
    assert.deepEqual(segmentsOf(MON, '2026-11-30', start), [
      { kind: 'class', from: 600, to: 7800 },
      { kind: 'break', from: 7800, to: 8700 },
      { kind: 'class', from: 8700, to: 15000 },
    ]);
    assert.deepEqual(segmentsOf(null, '2026-11-30', start), []);
  });
});

describe('score range with the workday bar', async () => {
  const { scoreRange } = await import('../src/ui/score-chart.js');
  it('stretches to the declared workday, and keeps the measured range without one', () => {
    assert.deepEqual(scoreRange(600, 9000, []), { from: 600, to: 9000 });
    assert.deepEqual(scoreRange(600, 9000, [{ from: 0, to: 7800 }, { from: 8700, to: 15000 }]), { from: 0, to: 15000 });
    assert.equal(scoreRange(null, null, [{ from: 0, to: 10 }]), null, 'nothing measured yet');
  });
});

describe('score range only stretches to a workday that overlaps the measurement', async () => {
  const { scoreRange } = await import('../src/ui/score-chart.js');
  it('a session outside the declared hours keeps its own range', () => {
    assert.deepEqual(scoreRange(0, 1800, [{ from: -43200, to: -28800 }]), { from: 0, to: 1800 });
  });
});

describe('preview of the schedule before a session', async () => {
  const { previewDay } = await import('../src/store/schedule.js');
  const list = [validateSchedule({ validFrom: '2026-11-01', days: { ...sameEveryDay(MON), wed: null } })];
  it('today when it has classes', () => {
    assert.deepEqual(previewDay(list, '2026-11-30'), { date: '2026-11-30', day: MON, today: true });
  });
  it('else the next day with classes, within a week', () => {
    assert.deepEqual(previewDay(list, '2026-11-29'), { date: '2026-11-30', day: MON, today: false }, 'Sunday -> Monday');
    assert.equal(previewDay(list, '2026-12-02').date, '2026-12-03', 'Wednesday off -> Thursday');
  });
  it('nothing without a schedule', () => {
    assert.equal(previewDay([], '2026-11-30'), null);
  });
});

describe('half-hour lines of the score', async () => {
  const { halfHourMarks } = await import('../src/ui/score-chart.js');
  it('falls on the :00 and :30 of the wall clock, whatever minute the session started', () => {
    const start = new Date(2026, 10, 30, 8, 5, 0); // 08:05
    assert.deepEqual(halfHourMarks(0, 3600, start), [25 * 60, 55 * 60], '08:30 and 09:00');
    assert.deepEqual(halfHourMarks(-300, 1500, start), [-300, 1500], '08:00 and 08:30, edges included');
  });
  it('without a start date, every 30 minutes of the session', () => {
    assert.deepEqual(halfHourMarks(0, 4000, null), [0, 1800, 3600]);
  });
});
