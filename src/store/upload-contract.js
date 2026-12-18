// Upload contract vd-des-upload/2 (odd/tasks/base-por-roles.md, T3, S4, S5; server side:
// public.submit_workday in supabase/schema.sql). From the workday record the phone keeps
// (vd-des-workday/1), only what was measured or declared leaves the device: identification, the
// session reference, the answers to the questionnaires, the activities the teacher marked, the
// voice-test results (their audio is already gone) and the recovery points. Doses, H, levels,
// the timeline, the per-second series and the automatic events are computed from the frames,
// which travel apart (src/store/frame-sync.js). The one exception is `metrics`, the cache of the
// workday's results that Dirección aggregates (T5): stored apart, regenerable from the frames.
import { APP_VERSION } from '../app-config.js';
import { syncKey } from './workday-sync.js';

export const UPLOAD_FORMAT = 'vd-des-upload/2';
const MAX_NOTE_CHARS = 200;
const VAS_ITEMS = ['dryness', 'discomfort'];

const answered = (v) => typeof v === 'number' && Number.isFinite(v);
const METRIC_DOSES = ['none', 'linear', 'power', 'exponential', 'saturating', 'time', 'cycle', 'distance'];

/** Results of the workday for the Dirección cache, or null when it has none. */
function metrics(w) {
  if (!w.doses) return null;
  const doses = Object.fromEntries(METRIC_DOSES.filter((k) => answered(w.doses[k]) && w.doses[k] >= 0).map((k) => [k, w.doses[k]]));
  return {
    algorithmVersion: w.algorithmVersion ?? APP_VERSION,
    units: w.units ?? 'relative',
    doses,
    phonationS: answered(w.phonationS) ? w.phonationS : null,
    validRatio: answered(w.validRatio) ? w.validRatio : null,
  };
}

function selfReports(w) {
  const out = [];
  const add = (timepoint, item, scale, value) => { if (answered(value)) out.push({ timepoint, item, scale, value }); };
  add('pre', 'fatigue', 'vas100', w.fatigue?.pre);
  add('post', 'fatigue', 'vas100', w.fatigue?.post);
  for (const item of VAS_ITEMS) {
    add('pre', item, 'vas100', w.assessment?.vas?.[item]?.pre);
    add('post', item, 'vas100', w.assessment?.vas?.[item]?.post);
  }
  add('pre', 'effort', 'borg_cr10', w.assessment?.effortBorg?.pre);
  add('post', 'effort', 'borg_cr10', w.assessment?.effortBorg?.post);
  return out;
}

/**
 * @param {object} w a vd-des-workday/1 record measured on this device
 * @returns {object} the vd-des-upload/2 payload
 */
export function toUploadPayload(w) {
  if (w.checkpoint?.status === 'in_progress') throw new RangeError('a session in progress is not uploaded');
  return {
    format: UPLOAD_FORMAT,
    workday: {
      syncKey: syncKey(w),
      workdayId: w.id,
      participantId: w.participantId,
      ...(w.schoolId ? { schoolId: w.schoolId } : {}),
      classroom: w.classroom,
      date: w.date,
      startedAt: w.startedAt,
      durationS: w.durationS,
      ...(w.deviceId ? { deviceId: w.deviceId } : {}),
      appVersion: APP_VERSION,
      algorithmVersion: w.algorithmVersion ?? APP_VERSION,
      ...(w.checkpoint?.status === 'recovered' ? { checkpointStatus: 'recovered' } : {}),
      ...(w.ownVoiceRef ? { ownVoiceRef: structuredClone(w.ownVoiceRef) } : {}),
      ...(w.ownVoiceBaseline ? { ownVoiceBaseline: structuredClone(w.ownVoiceBaseline) } : {}),
      ...(w.capture ? { capture: structuredClone(w.capture) } : {}),
      ...(w.protocol ? { protocol: structuredClone(w.protocol) } : {}),
      ...(w.work ? { work: structuredClone(w.work) } : {}),
    },
    selfReports: selfReports(w),
    events: (w.events ?? [])
      .filter((e) => e.source === 'docente')
      .map((e) => ({ tS: e.t, type: e.type, ...(e.note ? { note: String(e.note).slice(0, MAX_NOTE_CHARS) } : {}) })),
    voiceTests: (w.assessment?.results ?? []).map(({ timepoint, task, ...result }) => ({
      timepoint: timepoint.toLowerCase(), task: task.toLowerCase(), result: structuredClone(result),
    })),
    recovery: (w.fatigue?.recovery ?? []).map((p) => ({ slot: p.slot, recordedAt: p.at, minutesAfterEnd: p.minutes, fatigue: p.value })),
    metrics: metrics(w),
  };
}
