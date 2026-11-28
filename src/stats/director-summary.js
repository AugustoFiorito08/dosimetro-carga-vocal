// Dirección as aggregates only (odd/tasks/base-por-roles.md, T5, S2). One summary of a school week:
// counts, means, the classroom by weekday map, the classroom table with a zone per classroom, the
// fatigue distributions and the daily pre-fatigue percentiles. It carries no teacher code, and every
// figure needs MIN_GROUP teachers that have that value (the daily percentiles need
// PERCENTILE_GROUP: with three values, P10, P50 and P90 give the three values back). The provisional
// action levels are used only to place each classroom in a zone: each one is the dose of some
// workday, so they are never returned. The database computes the same summary for real workdays
// (public.director_summary in supabase/schema.sql); this one serves the simulated data and is the
// reference the SQL is tested against.
import { quantile } from './descriptive.js';
import { caseLabels, histogram } from './inference.js';
import { MIN_GROUP, actionLevels, weekDays, weekStart, workdaysOfWeek } from '../ui/boards/aggregate.js';

export const PERCENTILE_GROUP = 5;
const HIGH_PRE = 30;
const unitsOf = (w) => w.units ?? 'relative';
const teachersIn = (ws) => new Set(ws.map((w) => w.participantId)).size;
const finite = (xs) => xs.filter((v) => Number.isFinite(v));
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
/** Code-point order, as the database orders text with the "C" collation. */
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Teachers with a finite value of pick() in the group. */
const teachersWith = (ws, pick) => new Set(ws.filter((w) => Number.isFinite(pick(w))).map((w) => w.participantId)).size;
/** Mean of pick(), or null unless MIN_GROUP teachers have that value. */
const guardedMean = (ws, pick) => (teachersWith(ws, pick) >= MIN_GROUP ? mean(finite(ws.map(pick))) : null);

function zoneOf(value, levels) {
  if (!Number.isFinite(value) || levels.c1 === null) return null;
  if (levels.c2 !== null && value >= levels.c2) return 'high';
  return value >= levels.c1 ? 'mid' : 'low';
}

/** Action levels over a pool, only when MIN_GROUP teachers have a labelled dose. */
function levelsOf(pool, dose, caseThreshold) {
  const labels = caseLabels(pool, caseThreshold);
  const labelled = pool.filter((w, i) => labels[i] !== null && Number.isFinite(w.doses?.[dose]));
  if (teachersIn(labelled) < MIN_GROUP) return { c1: null, c2: null };
  return actionLevels(pool.map((w) => w.doses?.[dose]), labels);
}

/**
 * @param {object[]} workdays vd-des-workday/1 records of any schools
 * @param {{ school?: string, week?: string, units?: string, dose: string, caseThreshold: number }} options
 */
export function directorSummary(workdays, { school, week, units, dose, caseThreshold }) {
  const schools = [...new Set(workdays.map((w) => w.schoolId))].sort(byCode);
  const chosenSchool = schools.includes(school) ? school : schools[0] ?? null;
  const ofSchool = workdays.filter((w) => w.schoolId === chosenSchool);
  const counts = new Map();
  for (const w of ofSchool) counts.set(unitsOf(w), (counts.get(unitsOf(w)) ?? 0) + 1);
  const available = [...counts.entries()].map(([u, count]) => ({ units: u, count })).sort((a, b) => byCode(a.units, b.units));
  const latest = ofSchool.reduce((m, w) => (!m || w.startedAt > m.startedAt ? w : m), null);
  const chosenUnits = counts.has(units) ? units : latest ? unitsOf(latest) : null;
  const pool = ofSchool.filter((w) => unitsOf(w) === chosenUnits);
  const weeks = [...new Set(pool.map((w) => weekStart(w.date)))].sort().reverse();
  const monday = weeks.includes(week) ? week : weeks[0] ?? null;
  const base = { schools, school: chosenSchool, units: chosenUnits, available, weeks, week: monday, dose };
  const inWeek = monday ? workdaysOfWeek(pool, { schoolId: chosenSchool, weekStart: monday }) : [];
  const teachers = teachersIn(inWeek);
  const enough = teachers >= MIN_GROUP;
  if (!enough) {
    return { ...base, teachers, workdays: inWeek.length, enough, meanDose: null, meanDosePrev: null, meanPost: null, meanPostPrev: null, highPre: null, heat: null, rows: null, histPre: null, histPost: null, daily: null };
  }

  const doseOf = (w) => w.doses?.[dose];
  const preOf = (w) => w.fatigue?.pre;
  const postOf = (w) => w.fatigue?.post;
  const prevMonday = weeks[weeks.indexOf(monday) + 1];
  const prev = prevMonday ? workdaysOfWeek(pool, { schoolId: chosenSchool, weekStart: prevMonday }) : [];
  const levels = levelsOf(pool, dose, caseThreshold);
  const dates = weekDays(monday);

  const byTeacher = new Map();
  for (const w of inWeek) byTeacher.set(w.participantId, [...(byTeacher.get(w.participantId) ?? []), w]);
  const highPre = teachersWith(inWeek, preOf) >= MIN_GROUP
    ? [...byTeacher.values()].filter((ws) => (mean(finite(ws.map(preOf))) ?? -Infinity) >= HIGH_PRE).length
    : null;

  const classrooms = [...new Set(inWeek.map((w) => w.classroom))].sort(byCode).map((classroom) => [classroom, inWeek.filter((w) => w.classroom === classroom)]);
  const shown = classrooms.filter(([, ws]) => teachersIn(ws) >= MIN_GROUP);
  const heat = {
    days: dates,
    classrooms: shown.map(([c]) => c),
    cells: shown.map(([, ws]) => dates.map((d) => guardedMean(ws.filter((w) => w.date === d), doseOf))),
    suppressed: classrooms.filter(([, ws]) => teachersIn(ws) < MIN_GROUP).map(([c]) => c),
  };
  const rows = classrooms.map(([classroom, ws]) => {
    const suppressed = teachersIn(ws) < MIN_GROUP;
    const meanDose = suppressed ? null : guardedMean(ws, doseOf);
    return { classroom, teachers: teachersIn(ws), suppressed, meanDose, meanPost: suppressed ? null : guardedMean(ws, postOf), zone: zoneOf(meanDose, levels) };
  });

  const daily = { dates, p10: [], p50: [], p90: [] };
  for (const d of dates) {
    const day = inWeek.filter((w) => w.date === d);
    const xs = finite(day.map(preOf));
    const ok = teachersWith(day, preOf) >= PERCENTILE_GROUP;
    daily.p10.push(ok ? quantile(xs, 0.1) : null);
    daily.p50.push(ok ? quantile(xs, 0.5) : null);
    daily.p90.push(ok ? quantile(xs, 0.9) : null);
  }

  return {
    ...base,
    teachers,
    workdays: inWeek.length,
    enough,
    meanDose: guardedMean(inWeek, doseOf),
    meanDosePrev: guardedMean(prev, doseOf),
    meanPost: guardedMean(inWeek, postOf),
    meanPostPrev: guardedMean(prev, postOf),
    highPre,
    heat,
    rows,
    histPre: histogram(inWeek.map(preOf), { bins: 10, min: 0, max: 100 }),
    histPost: histogram(inWeek.map(postOf), { bins: 10, min: 0, max: 100 }),
    daily,
  };
}
