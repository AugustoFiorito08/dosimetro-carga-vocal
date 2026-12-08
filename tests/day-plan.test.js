// Today's work plan on the phone (odd/tasks/pantallas-voz-laboral.md, S4): start, end and typed
// pauses, prefilled from the saved schedule and saved back for this day of the week.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_PLAN, planForToday, scheduleWithToday } from '../src/ui/teacher/day-plan.js';
import { validateSchedule } from '../src/store/schedule.js';

const monday = { start: '08:00', end: '16:00', breaks: [{ start: '12:00', end: '13:00', type: 'almuerzo' }] };
const saved = [validateSchedule({ validFrom: '2026-12-01', days: { mon: monday, tue: null } })];

describe("today's plan", () => {
  it('starts from the saved day of the week', () => {
    assert.deepEqual(planForToday(saved, '2026-12-07'), monday); // a Monday
  });

  it('without that day, from the last day with work saved, else a default', () => {
    assert.deepEqual(planForToday(saved, '2026-12-08'), monday, 'Tuesday has no work: Monday as a starting point');
    assert.deepEqual(planForToday([], '2026-12-08'), DEFAULT_PLAN);
  });

  it('saving puts the day into a schedule valid from today, keeping the other days', () => {
    const today = { start: '09:00', end: '13:00', breaks: [{ start: '11:00', end: '11:15', type: 'desayuno' }] };
    const s = scheduleWithToday(saved, '2026-12-08', today);
    assert.equal(s.validFrom, '2026-12-08');
    assert.deepEqual(s.days.tue, today);
    assert.deepEqual(s.days.mon, monday);
    assert.doesNotThrow(() => validateSchedule(s));
    assert.deepEqual(scheduleWithToday([], '2026-12-13', today).days.sun, today, 'a Sunday too');
  });
});
