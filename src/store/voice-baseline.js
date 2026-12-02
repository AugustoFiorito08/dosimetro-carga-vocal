// Stable own-voice reference (odd/tasks/linea-base-a0.md, T2; protocol decision 2): three readings
// of the standard text at enrolment give a stable A0 per teacher, used for the doses, while the
// daily reading stays as a covariate. It is valid only on the same installation of the app and the
// same microphone, because the sensitivity of the phone and the headset is part of A0 (spec §10.1).
// It holds level statistics and the A0 value only: no audio, no voice template.
import { DEVICE_ID_PATTERN, OWN_VOICE_REF_FIELDS } from './workday.js';

export const BASELINE_READINGS = 3;
export const BASELINES_KEY = 'dosimetro.voice-baselines';
export const INSTALLATION_KEY = 'dosimetro.installation-id';

const toDb = (rms) => 20 * Math.log10(rms);

/**
 * A short key of the microphone label (FNV-1a, 32 bit): enough to notice another headset, and it
 * never keeps the label, which can carry the owner's name ("AirPods de …").
 */
export function microphoneKey(label) {
  let h = 0x811c9dc5;
  for (const ch of String(label ?? '')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `mic-${h.toString(16).padStart(8, '0')}`;
}

// With the browser storage blocked, the id and the baselines live in memory for this session only.
let sessionId = null;

/** A random id of this installation of the app (never a hardware id), kept on the phone. */
export function installationId(storage = globalThis.localStorage) {
  try {
    const kept = storage?.getItem(INSTALLATION_KEY);
    if (kept && DEVICE_ID_PATTERN.test(kept)) return kept;
  } catch {
    // storage blocked: the id of this session below
  }
  try {
    if (!storage) throw new Error('no storage');
    const id = globalThis.crypto.randomUUID();
    storage.setItem(INSTALLATION_KEY, id);
    return id;
  } catch {
    sessionId ??= globalThis.crypto.randomUUID();
    return sessionId;
  }
}

/** What the baseline keeps of each reading: the same statistics as the workday's ownVoiceRef. */
const summary = (r) => Object.fromEntries(OWN_VOICE_REF_FIELDS.map((k) => [k, r[k] ?? (k === 'p50Dbfs' ? r.levelDbfs ?? null : null)]));

/**
 * @param {{participantId: string, deviceId: string, microphone: string, readings: object[], createdAt: string}} args
 *   readings: the references of captureVoiceReference, each with its `rms` (A0 of that reading)
 */
export function buildBaseline({ participantId, deviceId, microphone, readings, createdAt }) {
  if (!Array.isArray(readings) || readings.length !== BASELINE_READINGS) throw new RangeError(`a stable reference needs ${BASELINE_READINGS} readings`);
  if (!readings.every((r) => Number.isFinite(r?.rms) && r.rms > 0)) throw new RangeError('every reading needs its A0 (rms > 0)');
  const rms = readings.map((r) => r.rms);
  const sorted = [...rms].sort((a, b) => a - b);
  const a0Rms = sorted[1];
  const mean = rms.reduce((s, v) => s + v, 0) / rms.length;
  const sd = Math.sqrt(rms.reduce((s, v) => s + (v - mean) ** 2, 0) / (rms.length - 1));
  return Object.freeze({
    participantId,
    deviceId,
    microphone: microphoneKey(microphone),
    createdAt,
    a0Rms,
    levelDbfs: toDb(a0Rms),
    cvPct: (100 * sd) / mean,
    spreadDb: toDb(sorted[sorted.length - 1]) - toDb(sorted[0]),
    readings: readings.map(summary),
  });
}

/** True when the baseline belongs to this teacher code, installation and microphone. */
export function baselineMatches(b, { participantId, deviceId, microphone }) {
  return Boolean(b) && b.participantId === participantId && b.deviceId === deviceId && b.microphone === microphoneKey(microphone);
}

const looksValid = (b) => b && typeof b === 'object' && Number.isFinite(b.a0Rms) && b.a0Rms > 0
  && typeof b.participantId === 'string' && typeof b.deviceId === 'string' && typeof b.microphone === 'string'
  && typeof b.createdAt === 'string' && Array.isArray(b.readings) && b.readings.length === BASELINE_READINGS;

const row = (b) => ({
  participant_id: b.participantId,
  device_id: b.deviceId,
  microphone: b.microphone,
  created_at: b.createdAt,
  a0_rms: b.a0Rms,
  level_dbfs: b.levelDbfs,
  cv_pct: b.cvPct,
  spread_db: b.spreadDb,
  readings: b.readings,
});

/**
 * The stable references kept on the phone, by teacher code (several: one per installation and
 * microphone). When the teacher of that code is signed in, each one also goes to
 * public.voice_baselines, insert-only (RLS: hers, with her current consent); one that could not go
 * up stays marked and goes up on the next flush.
 * @param {{ storage?: Storage, auth?: { rest: Function } | null, signedInAs?: () => string | null }} [deps]
 */
export function createBaselineStore({ storage = globalThis.localStorage, auth = null, signedInAs = () => null } = {}) {
  let inMemory = null; // used when the storage is missing or blocked: this session only
  const readAll = () => {
    if (inMemory) return structuredClone(inMemory);
    try {
      const all = JSON.parse(storage?.getItem(BASELINES_KEY) ?? '{}');
      return all && typeof all === 'object' ? all : {};
    } catch {
      return {};
    }
  };
  const writeAll = (all) => {
    try {
      if (!storage) throw new Error('no storage');
      storage.setItem(BASELINES_KEY, JSON.stringify(all));
    } catch {
      inMemory = all; // storage blocked: the baseline lives only in this session
    }
  };
  const same = (a, b) => a?.createdAt === b.createdAt && a.deviceId === b.deviceId && a.microphone === b.microphone;
  const keep = (baseline, pending) => {
    const all = readAll();
    const list = Array.isArray(all[baseline.participantId]) ? all[baseline.participantId] : [];
    all[baseline.participantId] = [...list.filter((b) => !same(b, baseline)), { ...baseline, ...(pending ? { pending: true } : {}) }];
    writeAll(all);
  };
  const mine = (participantId) => Boolean(auth) && signedInAs() === participantId;
  const upload = (b) => auth.rest('voice_baselines?on_conflict=participant_id,device_id,microphone,created_at', {
    method: 'POST',
    headers: { prefer: 'resolution=ignore-duplicates' },
    body: row(b),
  });
  const strip = ({ pending, ...b }) => b;

  return {
    /** The latest valid baseline of that code for this installation and microphone (its label), or null. */
    current(where) {
      const list = readAll()[where.participantId];
      if (!Array.isArray(list)) return null;
      const found = list.filter((b) => looksValid(b) && baselineMatches(b, where)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      return found ? strip(found) : null;
    },

    /** Keeps it on the phone and sends it when it is the signed-in teacher's; resolves to { remote: 'saved' | 'pending' | 'local' }. */
    async save(baseline) {
      if (!mine(baseline.participantId)) {
        keep(baseline, false);
        return { remote: 'local' };
      }
      keep(baseline, true);
      try {
        await upload(baseline);
        keep(baseline, false);
        return { remote: 'saved' };
      } catch {
        return { remote: 'pending' };
      }
    },

    /** Sends the ones of that code still waiting; resolves to how many went up. */
    async flush(participantId) {
      if (!mine(participantId)) return 0;
      const waiting = (readAll()[participantId] ?? []).filter((b) => b?.pending && looksValid(b));
      let sent = 0;
      for (const b of waiting) {
        try {
          await upload(strip(b));
        } catch {
          break; // offline or without consent: try again next time
        }
        keep(strip(b), false);
        sent++;
      }
      return sent;
    },
  };
}
