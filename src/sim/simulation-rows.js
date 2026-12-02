// Database rows of the simulated study (odd/tasks/simulacion-supabase.md, T2, S3, S4). Each workday
// goes through the real upload contract (toUploadPayload) and is laid out as public.submit_workday
// and public.submit_frames lay it out, so the boards read it exactly like a real one. The loader
// inserts these rows with the service role, because simulated teachers have no accounts.
import { CONSENT_VERSION } from '../store/sync-settings.js';
import { framesToParts } from '../store/frame-record.js';
import { toUploadPayload } from '../store/upload-contract.js';
import { SIM_PREFIX } from './study-simulation.js';

const assertSim = (code) => {
  if (!String(code).startsWith(SIM_PREFIX)) throw new RangeError(`simulated codes start with ${SIM_PREFIX}, got "${code}"`);
  return code;
};

/** Schools, participants, weekly schedules and current consents of the plan. */
export function planRows(plan) {
  return {
    schools: plan.schools.map((s) => ({ school_id: assertSim(s.schoolId), label: `Escuela simulada ${s.schoolId.slice(SIM_PREFIX.length)}` })),
    participants: plan.teachers.map((t) => ({ participant_id: assertSim(t.participantId), school_id: assertSim(t.schoolId) })),
    schedules: plan.teachers.map((t) => ({ participant_id: t.participantId, valid_from: t.schedule.validFrom, days: t.schedule.days })),
    consents: plan.teachers.map((t) => ({ participant_id: t.participantId, version: CONSENT_VERSION })),
  };
}

/** Rows of one simulated workday for each table, frames in parts as submit_frames keeps them. */
export async function workdayRows(workday, frames, { maxChars } = {}) {
  assertSim(workday.participantId);
  assertSim(workday.schoolId);
  assertSim(workday.classroom);
  const p = toUploadPayload(workday);
  const key = p.workday.syncKey;
  const data = await framesToParts(frames.bytes, maxChars ? { maxChars } : undefined);
  return {
    workdays: [{
      sync_key: key, workday_id: p.workday.workdayId, participant_id: p.workday.participantId, school_id: p.workday.schoolId,
      classroom: p.workday.classroom, work_date: p.workday.date, started_at: p.workday.startedAt, duration_s: p.workday.durationS,
      device_id: null, app_version: p.workday.appVersion, algorithm_version: p.workday.algorithmVersion, checkpoint_status: null,
      own_voice_ref: p.workday.ownVoiceRef ?? null, capture: p.workday.capture ?? null,
    }],
    self_reports: p.selfReports.map((r) => ({ sync_key: key, ...r })),
    workday_events: p.events.map((e, seq) => ({ sync_key: key, seq, t_s: e.tS, type: e.type, note: e.note ?? null })),
    recovery_points: p.recovery.map((r) => ({ sync_key: key, slot: r.slot, recorded_at: r.recordedAt, minutes_after_end: r.minutesAfterEnd, fatigue: r.fatigue })),
    voice_tests: p.voiceTests.map((v) => ({ sync_key: key, timepoint: v.timepoint, task: v.task, result: v.result })),
    workday_metrics: [{ sync_key: key, algorithm_version: p.metrics.algorithmVersion, units: p.metrics.units, doses: p.metrics.doses, phonation_s: p.metrics.phonationS, valid_ratio: p.metrics.validRatio }],
    frames: data.map((chunk, part) => ({ sync_key: key, part, parts: data.length, header: frames.header, data: chunk })),
  };
}

/** Order in which the tables are filled (parents first) and emptied (children first). */
export const TABLE_ORDER = Object.freeze(['schools', 'participants', 'consents', 'schedules', 'workdays', 'self_reports', 'workday_events', 'recovery_points', 'voice_tests', 'workday_metrics', 'frames']);
