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

  it('lists the same classrooms as the board aggregates, hiding those under 3 teachers', () => {
    const s = directorSummary(days, { school, dose: 'linear', caseThreshold: 20 });
    const week = workdaysOfWeek(days.filter((w) => (w.units ?? 'relative') === s.units), { schoolId: school, weekStart: s.week });
    const reference = classroomSummary(week, 'linear');
    assert.deepEqual(s.rows.map((r) => [r.classroom, r.teachers, r.suppressed]), reference.map((r) => [r.classroom, r.teachers, r.suppressed]));
    assert.deepEqual(s.heat.suppressed, classroomDayHeatmap(week, 'linear', s.week).suppressed);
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
    assert.ok(!('levels' in s));
  });

  it('hides a day or a previous week with fewer than 3 teachers', () => {
    const s = directorSummary(days, { school, dose: 'none', caseThreshold: 20 });
    const week = workdaysOfWeek(days.filter((w) => (w.units ?? 'relative') === s.units), { schoolId: school, weekStart: s.week });
    s.daily.dates.forEach((d, i) => {
      const n = new Set(week.filter((w) => w.date === d).map((w) => w.participantId)).size;
      if (n < 5) assert.equal(s.daily.p50[i], null, d);
    });
    const firstWeek = directorSummary(days, { school, week: s.weeks.at(-1), dose: 'none', caseThreshold: 20 });
    assert.equal(firstWeek.meanDosePrev, null, 'no week before the first');
  });

  it('counts the teachers with a high pre-workday fatigue without naming them', () => {
    const s = directorSummary(days, { school, dose: 'none', caseThreshold: 20 });
    assert.equal(typeof s.highPre, 'number');
    assert.ok(s.highPre >= 0 && s.highPre <= s.teachers);
  });

  it('gives each classroom its zone, never the action levels themselves (each one is a workday dose)', () => {
    const s = directorSummary(days, { school, dose: 'none', caseThreshold: 20 });
    assert.ok(!('levels' in s));
    for (const r of s.rows) assert.ok([null, 'low', 'mid', 'high'].includes(r.zone), r.zone);
    assert.ok(s.rows.some((r) => r.zone !== null));
    assert.equal(weekStart(s.week), s.week);
  });

  it('every figure needs 3 teachers with that value: a day cell, a mean of fatigue or dose', () => {
    const s0 = directorSummary(days, { school, dose: 'none', caseThreshold: 20 });
    const week = workdaysOfWeek(days.filter((w) => (w.units ?? 'relative') === s0.units), { schoolId: school, weekStart: s0.week });
    s0.heat.classrooms.forEach((c, i) => s0.heat.days.forEach((d, j) => {
      const n = new Set(week.filter((w) => w.classroom === c && w.date === d && Number.isFinite(w.doses.none)).map((w) => w.participantId)).size;
      if (n < MIN_GROUP) assert.equal(s0.heat.cells[i][j], null, `${c} ${d}`);
    }));
    const keep = new Set([...new Set(week.map((w) => w.participantId))].slice(0, 2));
    const fewPost = days.map((w) => (w.schoolId === school && week.includes(w) && !keep.has(w.participantId) ? { ...w, fatigue: { ...w.fatigue, post: null } } : w));
    const s = directorSummary(fewPost, { school, dose: 'none', caseThreshold: 20 });
    assert.equal(s.enough, true);
    assert.equal(s.meanPost, null, 'only 2 teachers answered the post fatigue');
    for (const r of s.rows) assert.equal(r.meanPost, null);
  });

  it('daily percentiles need 5 teachers: with 3 values they could be solved back', () => {
    const s = directorSummary(days, { school, dose: 'none', caseThreshold: 20 });
    const week = workdaysOfWeek(days.filter((w) => (w.units ?? 'relative') === s.units), { schoolId: school, weekStart: s.week });
    s.daily.dates.forEach((d, i) => {
      const n = new Set(week.filter((w) => w.date === d && Number.isFinite(w.fatigue?.pre)).map((w) => w.participantId)).size;
      assert.equal(s.daily.p50[i] === null, n < 5, d);
    });
  });
});
