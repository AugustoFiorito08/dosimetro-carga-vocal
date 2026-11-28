// Dirección as aggregates only (odd/tasks/base-por-roles.md, T5, S2): one summary of a school week
// with no teacher codes and no figure from a group of fewer than 3 teachers. The database computes
// the same summary for real data (supabase/schema.sql, public.director_summary).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { generateDemoWorkdays } from '../src/store/demo-data.js';
import { directorSummary } from '../src/stats/director-summary.js';
import { MIN_GROUP, classroomDayHeatmap, classroomSummary, weekStart, workdaysOfWeek } from '../src/ui/boards/aggregate.js';

const days = generateDemoWorkdays({ seed: 3 });
const school = [...new Set(days.map((w) => w.schoolId))].sort()[0];

describe('director summary', () => {
  it('lists the schools and weeks, newest week first, and picks the requested one', () => {
    const s = directorSummary(days, { dose: 'none', caseThreshold: 20 });
    assert.deepEqual(s.schools, [...new Set(days.map((w) => w.schoolId))].sort());
    assert.equal(s.school, school);
    assert.deepEqual(s.weeks, [...s.weeks].sort().reverse());
    assert.equal(s.week, s.weeks[0]);
    const older = directorSummary(days, { school, week: s.weeks[1], dose: 'none', caseThreshold: 20 });
    assert.equal(older.week, s.weeks[1]);
  });

  it('gives the same heat map and classroom table as the board aggregates, for one unit', () => {
    const s = directorSummary(days, { school, dose: 'linear', caseThreshold: 20 });
    const week = workdaysOfWeek(days.filter((w) => (w.units ?? 'relative') === s.units), { schoolId: school, weekStart: s.week });
    assert.deepEqual(s.heat, classroomDayHeatmap(week, 'linear', s.week));
    assert.deepEqual(s.rows, classroomSummary(week, 'linear'));
    assert.equal(s.workdays, week.length);
    assert.equal(s.teachers, new Set(week.map((w) => w.participantId)).size);
  });

  it('never carries a teacher code', () => {
    const text = JSON.stringify(directorSummary(days, { school, dose: 'none', caseThreshold: 20 }));
    assert.ok(!/P-\d{4}/.test(text));
    assert.ok(!text.includes('participantId'));
  });

  it('with fewer than 3 teachers in the week it gives counts only', () => {
    const one = days.filter((w) => w.participantId === days[0].participantId);
    const s = directorSummary(one, { dose: 'none', caseThreshold: 20 });
    assert.equal(s.enough, false);
    assert.equal(s.teachers, 1);
    for (const hidden of ['meanDose', 'meanPost', 'highPre', 'heat', 'rows', 'histPre', 'histPost', 'daily']) assert.equal(s[hidden], null, hidden);
  });

  it('hides a day or a previous week with fewer than 3 teachers', () => {
    const s = directorSummary(days, { school, dose: 'none', caseThreshold: 20 });
    const week = workdaysOfWeek(days.filter((w) => (w.units ?? 'relative') === s.units), { schoolId: school, weekStart: s.week });
    s.daily.dates.forEach((d, i) => {
      const n = new Set(week.filter((w) => w.date === d).map((w) => w.participantId)).size;
      if (n < MIN_GROUP) assert.equal(s.daily.p50[i], null, d);
    });
    const firstWeek = directorSummary(days, { school, week: s.weeks.at(-1), dose: 'none', caseThreshold: 20 });
    assert.equal(firstWeek.meanDosePrev, null, 'no week before the first');
  });

  it('counts the teachers with a high pre-workday fatigue without naming them', () => {
    const s = directorSummary(days, { school, dose: 'none', caseThreshold: 20 });
    assert.equal(typeof s.highPre, 'number');
    assert.ok(s.highPre >= 0 && s.highPre <= s.teachers);
  });

  it('gives provisional action levels from all the workdays of the school in that unit', () => {
    const s = directorSummary(days, { school, dose: 'none', caseThreshold: 20 });
    assert.ok(s.levels.c1 === null || Number.isFinite(s.levels.c1));
    assert.equal(s.levels.provisional, true);
    assert.equal(weekStart(s.week), s.week);
  });
});
