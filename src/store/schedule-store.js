// Weekly schedules on the phone and in the database (odd/tasks/horario-semanal.md, T3, S4). The
// phone keeps every schedule by teacher code, so the workday bar works offline; when the teacher of
// that code is signed in, each schedule is also upserted into public.schedules (RLS: hers, with her
// current consent) and the database ones are read back. One that could not go up stays marked and
// goes up on the next read.
import { validateSchedule } from './schedule.js';

export const SCHEDULES_KEY = 'dosimetro.schedules';

/**
 * @param {{ storage?: Storage, auth: { rest: Function } | null, signedInAs: () => string | null, signedIn?: () => boolean }} deps
 *   signedInAs: the participant code of the signed-in teacher, or null; signedIn: anyone is signed in
 *   (an analyst reads the schedules of her schools from the database, read-only and not kept here)
 */
export function createScheduleStore({ storage = globalThis.localStorage, auth, signedInAs, signedIn = () => false }) {
  const readAll = () => {
    try {
      const all = JSON.parse(storage?.getItem(SCHEDULES_KEY) ?? '{}');
      return all && typeof all === 'object' ? all : {};
    } catch {
      return {};
    }
  };
  const writeAll = (all) => {
    try {
      storage?.setItem(SCHEDULES_KEY, JSON.stringify(all));
    } catch {
      // storage blocked: the schedule lives only in the database
    }
  };
  const sorted = (list) => [...list].sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1));
  const mine = (participantId) => Boolean(auth) && signedInAs() === participantId;

  function keep(participantId, schedule, pending) {
    const all = readAll();
    const list = (all[participantId] ?? []).filter((s) => s.validFrom !== schedule.validFrom);
    all[participantId] = sorted([...list, { ...schedule, ...(pending ? { pending: true } : {}) }]);
    writeAll(all);
  }

  async function remoteOf(participantId) {
    const rows = await auth.rest(`schedules?select=valid_from,days&participant_id=eq.${encodeURIComponent(participantId)}&order=valid_from.desc`);
    return rows.map((r) => validateSchedule({ validFrom: String(r.valid_from).slice(0, 10), days: r.days }));
  }

  async function upload(participantId, schedule) {
    await auth.rest('schedules?on_conflict=participant_id,valid_from', {
      method: 'POST',
      headers: { prefer: 'resolution=merge-duplicates' },
      body: { participant_id: participantId, valid_from: schedule.validFrom, days: schedule.days },
    });
  }

  return {
    /** The schedules of a teacher code, newest first; the database ones when she is signed in. */
    async list(participantId) {
      let local = readAll()[participantId] ?? [];
      if (!mine(participantId)) {
        const kept = local.map(({ pending, ...s }) => s);
        if (auth && signedIn()) {
          try {
            // Another teacher's, for an analyst: read only, not kept here, next to what this
            // device saved for that code (the database wins on the same date).
            const merged = new Map(kept.map((x) => [x.validFrom, x]));
            for (const x of await remoteOf(participantId)) merged.set(x.validFrom, x);
            return sorted([...merged.values()]);
          } catch {
            // offline: what this phone has, if anything
          }
        }
        return kept;
      }
      try {
        for (const s of local.filter((x) => x.pending)) {
          await upload(participantId, s);
          keep(participantId, { validFrom: s.validFrom, days: s.days }, false);
        }
        const remote = await remoteOf(participantId);
        local = readAll()[participantId] ?? [];
        // The database is the reference: a schedule deleted there (or by a withdrawal) is dropped
        // here too; only those still waiting to go up are kept.
        const merged = new Map(local.filter((s) => s.pending).map((s) => [s.validFrom, s]));
        for (const s of remote) merged.set(s.validFrom, s);
        const all = readAll();
        all[participantId] = sorted([...merged.values()]);
        writeAll(all);
        return all[participantId].map(({ pending, ...s }) => s);
      } catch {
        return local.map(({ pending, ...s }) => s); // offline or without consent: the phone copy
      }
    },

    /** Saves a schedule; resolves to { remote: 'saved' | 'pending' | 'local' }. Throws RangeError if invalid. */
    async save(participantId, schedule) {
      const valid = validateSchedule(schedule);
      if (!mine(participantId)) {
        keep(participantId, valid, false);
        return { remote: 'local' };
      }
      try {
        await upload(participantId, valid);
        keep(participantId, valid, false);
        return { remote: 'saved' };
      } catch {
        keep(participantId, valid, true);
        return { remote: 'pending' };
      }
    },
  };
}
