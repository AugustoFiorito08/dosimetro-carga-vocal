// Longitudinal layer of Analítica (document 09, §6): sessions are nested in persons, so each
// value splits into the person's own mean and the day's deviation from it. Two pure tools:
// - the weekly profile (FR-ICC-05, AC-ICC-06): per weekday, or per day of each person's
//   measured week, the plain mean and the mean deviation from each person's own mean, which
//   does not move with who happened to be measured that day;
// - the within/between split of a slope (FR-ICC-04, AC-ICC-03; Wang & Maxwell, 2015): within,
//   do the days above a person's own exposure bring more response than her own average? and
//   between, do the persons more exposed on average respond more? Closed-form OLS estimators,
//   not a mixed model. Inputs are sorted first, so the order of the rows does not matter.
import { WORKWEEK, weekdayOf } from '../store/schedule.js';
import { tQuantile975 } from './inference.js';

const mondayOf = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
};

/** Position (1, 2, ...) of each workday among the measured days of its person in its week. */
export function daySequence(workdays) {
  const sorted = [...workdays].sort((a, b) => a.participantId.localeCompare(b.participantId) || a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const counts = new Map();
  const out = new Map();
  for (const w of sorted) {
    const key = `${w.participantId}\u0000${mondayOf(w.date)}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    out.set(w.id, n);
  }
  return out;
}

/** Group of a workday: its weekday ('mon'..'fri', null on weekends) or its day sequence. */
export function weekGroup(w, by, sequences = null) {
  if (by === 'sequence') return sequences?.get(w.id) ?? null;
  const day = weekdayOf(w.date);
  return WORKWEEK.includes(day) ? day : null; // the weekly profile is Monday to Friday
}

const mean = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
const byPerson = (a, b) => (a.person < b.person ? -1 : a.person > b.person ? 1 : 0);

function tInterval(xs) {
  if (xs.length < 2) return null;
  const m = mean(xs);
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / (xs.length - 1));
  const half = tQuantile975(xs.length - 1) * (sd / Math.sqrt(xs.length));
  return [m - half, m + half];
}

/**
 * @param {{person: string, group: *, value: number}[]} rows one per session
 * @param {Array} groups the groups to report, in order
 * @returns per group: sessions n, mean, within (mean deviation from the person's own mean over
 *   all the rows given) and its 95 % t interval; null where there are no sessions.
 */
export function weeklyProfile(rows, groups) {
  const kept = rows.filter((r) => r.group != null && Number.isFinite(r.value)).sort((a, b) => byPerson(a, b) || String(a.group).localeCompare(String(b.group)) || a.value - b.value);
  const own = new Map();
  for (const r of kept) {
    if (!own.has(r.person)) own.set(r.person, []);
    own.get(r.person).push(r.value);
  }
  const personMean = new Map([...own].map(([p, xs]) => [p, mean(xs)]));
  return groups.map((group) => {
    const here = kept.filter((r) => r.group === group);
    if (!here.length) return { group, n: 0, mean: null, within: null, withinCi: null };
    const deviations = here.map((r) => r.value - personMean.get(r.person));
    return { group, n: here.length, mean: mean(here.map((r) => r.value)), within: mean(deviations), withinCi: tInterval(deviations) };
  });
}

function slopeWithCi(dx, dy, df) {
  const sxx = dx.reduce((s, v) => s + v * v, 0);
  if (sxx === 0) return null;
  const slope = dx.reduce((s, v, i) => s + v * dy[i], 0) / sxx;
  if (df < 1) return { slope, ci: null, df };
  const sse = dx.reduce((s, v, i) => s + (dy[i] - slope * v) ** 2, 0);
  const half = tQuantile975(df) * Math.sqrt(sse / df / sxx);
  return { slope, ci: [slope - half, slope + half], df };
}

/**
 * @param {{person: string, x: number, y: number}[]} rows one per session; incomplete pairs ignored
 * @returns within: slope of (y - ȳᵢ) on (x - x̄ᵢ) pooled over persons, df = n - N - 1;
 *   between: slope of ȳᵢ on x̄ᵢ over persons, df = N - 2. Each null when not estimable;
 *   its interval null when the df run out.
 */
export function withinBetween(rows) {
  const kept = rows.filter((r) => Number.isFinite(r.x) && Number.isFinite(r.y)).sort((a, b) => byPerson(a, b) || a.x - b.x || a.y - b.y);
  const persons = new Map();
  for (const r of kept) {
    if (!persons.has(r.person)) persons.set(r.person, []);
    persons.get(r.person).push(r);
  }
  const means = [...persons.values()].map((g) => ({ x: mean(g.map((r) => r.x)), y: mean(g.map((r) => r.y)) }));
  const dx = [];
  const dy = [];
  [...persons.values()].forEach((g, i) => {
    for (const r of g) {
      dx.push(r.x - means[i].x);
      dy.push(r.y - means[i].y);
    }
  });
  const n = kept.length;
  const k = persons.size;
  const w = n ? slopeWithCi(dx, dy, n - k - 1) : null;
  let between = null;
  if (k >= 2) {
    const mx = mean(means.map((m) => m.x));
    const my = mean(means.map((m) => m.y));
    const b = slopeWithCi(means.map((m) => m.x - mx), means.map((m) => m.y - my), k - 2);
    if (b) between = { ...b, persons: k };
  }
  return { within: w && { ...w, sessions: n, persons: k }, between };
}
