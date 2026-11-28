// Dirección as aggregates only (odd/tasks/base-por-roles.md, T5, S2). One summary of a school week:
// counts, means, the classroom by weekday map, the classroom table, the fatigue distributions, the
// daily pre-fatigue percentiles and provisional action levels. It carries no teacher code, and no
// figure comes from a group of fewer than MIN_GROUP teachers. The database computes the same summary
// for real workdays (public.director_summary in supabase/schema.sql); this one serves the simulated
// data and is the reference the SQL is tested against.
import { quantile } from './descriptive.js';
import { caseLabels, histogram } from './inference.js';
import { MIN_GROUP, actionLevels, classroomDayHeatmap, classroomSummary, weekDays, weekStart, workdaysOfWeek } from '../ui/boards/aggregate.js';

const unitsOf = (w) => w.units ?? 'relative';
const teachersIn = (ws) => new Set(ws.map((w) => w.participantId)).size;
const finite = (xs) => xs.filter((v) => Number.isFinite(v));
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const HIGH_PRE = 30;

/** Mean of pick() over a group, or null when the group has fewer than MIN_GROUP teachers. */
const groupMean = (ws, pick) => (teachersIn(ws) >= MIN_GROUP ? mean(finite(ws.map(pick))) : null);

/**
 * @param {object[]} workdays vd-des-workday/1 records of any schools
 * @param {{ school?: string, week?: string, units?: string, dose: string, caseThreshold: number }} options
 */
export function directorSummary(workdays, { school, week, units, dose, caseThreshold }) {
  const schools = [...new Set(workdays.map((w) => w.schoolId))].sort();
  const chosenSchool = schools.includes(school) ? school : schools[0] ?? null;
  const ofSchool = workdays.filter((w) => w.schoolId === chosenSchool);
  const counts = new Map();
  for (const w of ofSchool) counts.set(unitsOf(w), (counts.get(unitsOf(w)) ?? 0) + 1);
  const available = [...counts.entries()].map(([u, count]) => ({ units: u, count })).sort((a, b) => a.units.localeCompare(b.units));
  const latest = ofSchool.reduce((m, w) => (!m || w.startedAt > m.startedAt ? w : m), null);
  const chosenUnits = counts.has(units) ? units : latest ? unitsOf(latest) : null;
  const pool = ofSchool.filter((w) => unitsOf(w) === chosenUnits);
  const weeks = [...new Set(pool.map((w) => weekStart(w.date)))].sort().reverse();
  const monday = weeks.includes(week) ? week : weeks[0] ?? null;
  const base = { schools, school: chosenSchool, units: chosenUnits, available, weeks, week: monday, dose };
  const inWeek = monday ? workdaysOfWeek(pool, { schoolId: chosenSchool, weekStart: monday }) : [];
  const teachers = teachersIn(inWeek);
  const enough = teachers >= MIN_GROUP;
  const hidden = { meanDose: null, meanDosePrev: null, meanPost: null, meanPostPrev: null, highPre: null, heat: null, rows: null, histPre: null, histPost: null, daily: null };
  if (!enough) return { ...base, teachers, workdays: inWeek.length, enough, ...hidden, levels: actionLevels(pool.map((w) => w.doses?.[dose]), caseLabels(pool, caseThreshold)) };

  const prevMonday = weeks[weeks.indexOf(monday) + 1];
  const prev = prevMonday ? workdaysOfWeek(pool, { schoolId: chosenSchool, weekStart: prevMonday }) : [];
  const byTeacher = new Map();
  for (const w of inWeek) byTeacher.set(w.participantId, [...(byTeacher.get(w.participantId) ?? []), w]);
  const highPre = [...byTeacher.values()].filter((ws) => {
    const m = mean(finite(ws.map((w) => w.fatigue?.pre)));
    return m !== null && m >= HIGH_PRE;
  }).length;
  const dates = weekDays(monday);
  const daily = { dates, p10: [], p50: [], p90: [] };
  for (const d of dates) {
    const day = inWeek.filter((w) => w.date === d);
    const xs = finite(day.map((w) => w.fatigue?.pre));
    const shown = teachersIn(day) >= MIN_GROUP && xs.length > 0;
    daily.p10.push(shown ? quantile(xs, 0.1) : null);
    daily.p50.push(shown ? quantile(xs, 0.5) : null);
    daily.p90.push(shown ? quantile(xs, 0.9) : null);
  }
  return {
    ...base,
    teachers,
    workdays: inWeek.length,
    enough,
    meanDose: groupMean(inWeek, (w) => w.doses?.[dose]),
    meanDosePrev: groupMean(prev, (w) => w.doses?.[dose]),
    meanPost: groupMean(inWeek, (w) => w.fatigue?.post),
    meanPostPrev: groupMean(prev, (w) => w.fatigue?.post),
    highPre,
    heat: classroomDayHeatmap(inWeek, dose, monday),
    rows: classroomSummary(inWeek, dose),
    histPre: histogram(inWeek.map((w) => w.fatigue?.pre), { bins: 10, min: 0, max: 100 }),
    histPost: histogram(inWeek.map((w) => w.fatigue?.post), { bins: 10, min: 0, max: 100 }),
    daily,
    levels: actionLevels(pool.map((w) => w.doses?.[dose]), caseLabels(pool, caseThreshold)),
  };
}
