// The signed-in person's workdays read from the database (odd/tasks/base-por-roles.md, T4, S1, S4,
// S5). RLS returns a teacher only her own rows. The declared data come from their tables; every
// computed value (doses, H, timeline, F0 and level summaries, automatic events) is rebuilt from the
// frames by replaying the engine (src/stats/frame-recompute.js replayFrames), so the record has the
// shape of a vd-des-workday/1 summary and the boards read it like a local one.
import { detectEvents } from './auto-events.js';
import { decodeFrames, framesFromParts } from './frame-record.js';
import { replayFrames } from '../stats/frame-recompute.js';
import { minuteTimeline } from './workday.js';
import { describe } from '../stats/descriptive.js';

const TABLES = ['self_reports', 'recovery_points', 'workday_events', 'voice_tests'];
const summary = (values) => {
  const s = describe(values);
  return { p10: s.p10, p50: s.p50, p90: s.p90 };
};
const iso = (t) => new Date(t).toISOString();

/** Every workday the caller may read, with its child rows: [{ row, selfReports, recovery, events, voiceTests }]. */
export async function listRemoteWorkdays(auth) {
  const [rows, selfReports, recovery, events, voiceTests] = await Promise.all([
    auth.rest('workdays?select=*&order=started_at.desc'),
    ...TABLES.map((t) => auth.rest(`${t}?select=*${t === 'workday_events' ? '&order=seq' : ''}`)),
  ]);
  const byKey = (list) => {
    const map = new Map();
    for (const r of list) {
      if (!map.has(r.sync_key)) map.set(r.sync_key, []);
      map.get(r.sync_key).push(r);
    }
    return map;
  };
  const [s, r, e, v] = [selfReports, recovery, events, voiceTests].map(byKey);
  return rows.map((row) => ({
    row,
    selfReports: s.get(row.sync_key) ?? [],
    recovery: r.get(row.sync_key) ?? [],
    events: e.get(row.sync_key) ?? [],
    voiceTests: v.get(row.sync_key) ?? [],
  }));
}

/**
 * The frame record of one workday from its parts: the newest complete set (a re-send in fewer parts
 * may leave older rows of another total). Null when it has no frames; throws when parts are missing.
 * @returns {Promise<{ header: object, bytes: Uint8Array } | null>}
 */
export async function loadRemoteFrames(auth, syncKey) {
  const rows = await auth.rest(`frames?select=part,parts,header,data,received_at&sync_key=eq.${encodeURIComponent(syncKey)}&order=part`);
  if (!rows.length) return null;
  const newest = rows.reduce((a, b) => (Date.parse(b.received_at) > Date.parse(a.received_at) ? b : a));
  const set = rows.filter((r) => r.parts === newest.parts).sort((a, b) => a.part - b.part);
  if (set.length !== newest.parts || set.some((r, i) => r.part !== i)) throw new Error(`the frames of ${syncKey} are incomplete (${set.length} of ${newest.parts} parts)`);
  return { header: newest.header, bytes: await framesFromParts(set.map((r) => r.data)) };
}

function reports(list) {
  const value = (timepoint, item) => list.find((r) => r.timepoint === timepoint && r.item === item)?.value ?? null;
  const pair = (item) => ({ pre: value('pre', item), post: value('post', item) });
  return { value, pair };
}

/**
 * A vd-des-workday/1-shaped record of a database workday. `replay` is replayFrames() of its frames
 * and `header` their header, or both null when it has no frames (then nothing computed is shown).
 */
export function remoteRecord({ row, selfReports, recovery, events, voiceTests }, header, replay) {
  const { pair } = reports(selfReports);
  const fatigue = pair('fatigue');
  const answered = selfReports.some((r) => r.item !== 'fatigue') || voiceTests.length > 0;
  const own = header?.pressureScale?.mode === 'own_voice' ? 20 * Math.log10(header.pressureScale.a0Rms) : null;
  return {
    schema: 'vd-des-workday/1',
    id: row.workday_id,
    sessionUuid: row.sync_key,
    participantId: row.participant_id,
    schoolId: row.school_id,
    classroom: row.classroom,
    date: row.work_date,
    startedAt: iso(row.started_at),
    durationS: replay?.durationS ?? row.duration_s,
    phonationS: replay?.phonationS ?? null,
    validRatio: replay?.validRatio ?? null,
    doses: replay ? { ...replay.doses } : null,
    // As in local records, the H at the end of the workday.
    hMax: replay?.hFinal ?? null,
    f0: replay ? summary(replay.f0Values) : null,
    level: replay ? summary(replay.levelValues) : null,
    units: header?.units ?? 'relative',
    ownVoiceRefDbfs: own,
    ...(row.own_voice_ref ? { ownVoiceRef: row.own_voice_ref } : {}),
    ...(row.own_voice_baseline ? { ownVoiceBaseline: row.own_voice_baseline } : {}),
    ...(row.capture ? { capture: row.capture } : {}),
    ...(row.protocol ? { protocol: row.protocol } : {}),
    ...(row.work ? { work: row.work } : {}),
    timeline: replay ? minuteTimeline(replay.series) : null,
    ...(replay?.perSecond ? { perSecond: replay.perSecond } : {}),
    events: [
      ...events.map((e) => ({ t: e.t_s, type: e.type, source: 'docente', ...(e.note ? { note: e.note } : {}) })),
      ...(replay ? detectEvents(replay.series) : []),
    ].sort((a, b) => a.t - b.t),
    fatigue: {
      pre: fatigue.pre,
      post: fatigue.post,
      recovery: recovery
        .map((p) => ({ slot: p.slot, at: iso(p.recorded_at), minutes: p.minutes_after_end, value: p.fatigue }))
        .sort((a, b) => a.minutes - b.minutes),
    },
    assessment: answered
      ? {
        textId: voiceTests[0]?.result?.textId ?? null,
        vas: { dryness: pair('dryness'), discomfort: pair('discomfort') },
        effortBorg: pair('effort'),
        results: voiceTests.map((v) => ({ timepoint: v.timepoint.toUpperCase(), task: v.task.toUpperCase(), ...v.result })),
      }
      : null,
    algorithmVersion: row.algorithm_version,
    ...(row.checkpoint_status === 'recovered' ? { checkpoint: { status: 'recovered', savedAt: iso(row.started_at) } } : {}),
    source: 'remote',
  };
}

/**
 * Source of Mi jornada and Analítica (src/ui/boards/boards.js): the workdays the signed-in person
 * may read in the database (a teacher, her own; an analyst, those of her schools), each rebuilt
 * from its frames. The frames are downloaded once and kept in the frame store of the phone
 * (by workday id); a workday whose frames have not arrived yet is left out until they do.
 * @param {{ auth, frames: { get, put }, canRead: () => boolean }} deps canRead: a teacher or an analyst is signed in
 */
export function createRemoteSource({ auth, frames, canRead, myParticipant = () => null }) {
  // Sync key -> the record as computed from its frames, built once: a later render only re-reads
  // the declared data (questionnaires, recovery, marked activities, voice tests), which may change.
  const computed = new Map();
  const downloaded = new Set(); // workday ids whose frames came from the database
  let skipped = 0;

  async function framesOf(row) {
    const kept = await frames.get(row.workday_id);
    if (kept) return kept;
    const loaded = await loadRemoteFrames(auth, row.sync_key);
    if (loaded) {
      await frames.put({ workdayId: row.workday_id, ...loaded });
      downloaded.add(row.workday_id);
    }
    return loaded;
  }

  async function decoded(row) {
    const entry = await framesOf(row);
    return entry ? { header: entry.header, frames: decodeFrames(entry.header, entry.bytes) } : null;
  }

  /** The declared data of an entry over its computed record. */
  function withDeclared(base, entry) {
    const declared = remoteRecord(entry, null, null);
    return {
      ...base,
      // Hers: she may add her recovery; an analyst reads the others' without editing them.
      mine: entry.row.participant_id === myParticipant(),
      fatigue: declared.fatigue,
      assessment: declared.assessment,
      events: [...declared.events, ...base.events.filter((e) => e.source !== 'docente')].sort((a, b) => a.t - b.t),
    };
  }

  return {
    /**
     * Her workdays in the database, except the sync keys in `except` (already on the phone). A
     * workday whose frames are missing or incomplete is left out and counted in skipped().
     * onProgress(done, total) follows the download and rebuild, which can take minutes.
     */
    async list({ except = new Set(), onProgress = () => {} } = {}) {
      skipped = 0;
      if (!canRead()) return [];
      const out = [];
      const entries = (await listRemoteWorkdays(auth)).filter((entry) => !except.has(entry.row.sync_key));
      onProgress(0, entries.length);
      for (const [i, entry] of entries.entries()) {
        const key = entry.row.sync_key;
        if (i > 0) onProgress(i, entries.length);
        let base = computed.get(key);
        if (!base) {
          try {
            const got = await decoded(entry.row);
            if (!got) {
              skipped += 1;
              continue;
            }
            base = remoteRecord(entry, got.header, replayFrames(got.header, got.frames));
            computed.set(key, base);
          } catch {
            skipped += 1; // incomplete or unreadable frames: shown once they arrive whole
            continue;
          }
        }
        out.push(withDeclared(base, entry));
      }
      if (entries.length) onProgress(entries.length, entries.length);
      return out;
    },
    /** On sign-out: removes from this device the frames downloaded from the database, and the computed records. */
    async forget() {
      for (const id of downloaded) await frames.remove(id).catch(() => {});
      downloaded.clear();
      computed.clear();
    },
    /** Workdays left out by the last list() because their frames are missing or incomplete. */
    skipped: () => skipped,
    /** Upserts one recovery point of a database workday (RLS: her own, with a current consent). */
    saveRecovery(workday, point) {
      return auth.rest('recovery_points?on_conflict=sync_key,slot', {
        method: 'POST',
        headers: { prefer: 'resolution=merge-duplicates' },
        body: { sync_key: workday.sessionUuid, slot: point.slot, recorded_at: point.at, minutes_after_end: point.minutes, fatigue: point.value },
      });
    },
    /** Header and decoded frames of a workday for its score. */
    async loadFrames(workday) {
      return decoded({ workday_id: workday.id, sync_key: workday.sessionUuid });
    },
  };
}
