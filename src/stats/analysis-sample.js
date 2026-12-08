// Sample of Analítica: one workday per person, the first valid one, so nobody counts more than
// once in the statistics (a person measured again, e.g. one workday per month, would otherwise be
// taken as several independent persons). Prespecified and blind to the outcome: always the
// earliest valid workday, never the "best" or "worst" one.
import { VALID_RATIO } from './analysis-report.js';

const earlier = (a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * @param {object[]} workdays
 * @returns {{ workdays: object[], repeats: number, notValid: number, personsWithoutValid: number }}
 *   the first valid workday of each person, earliest first; the later valid workdays left out
 *   (repeats), the workdays that are not valid, and the persons without any valid workday
 */
export function firstValidPerPerson(workdays) {
  const sorted = [...workdays].sort(earlier);
  const chosen = new Map();
  const persons = new Set();
  let notValid = 0;
  for (const w of sorted) {
    persons.add(w.participantId);
    if (!(w.validRatio >= VALID_RATIO)) notValid += 1;
    else if (!chosen.has(w.participantId)) chosen.set(w.participantId, w);
  }
  const kept = [...chosen.values()];
  return { workdays: kept, repeats: workdays.length - kept.length - notValid, notValid, personsWithoutValid: persons.size - chosen.size };
}
