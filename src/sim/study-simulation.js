// Simulated study for the database (odd/tasks/simulacion-supabase.md, T1, S2-S4). Teachers with a
// voice profile and a weekly schedule; each workday is measured as the app measures it: frames
// logged with createFrameLog, the voice following the schedule (talk in class, near silence in the
// breaks, other voices in the background), doses by replaying the engine on the frames, and the
// questionnaires, recovery and marked breaks of the protocol. Every code starts with SIM-, and the
// same seed gives the same study. Fatigue grows with the load rate (D0 per second) and the
// teacher's susceptibility plus noise: the memory models are not favoured by construction.
import { CATEGORIES } from '../dsp/frame-classifier.js';
import { describe } from '../stats/descriptive.js';
import { replayFrames } from '../stats/frame-recompute.js';
import { createFrameLog, decodeFrames } from '../store/frame-record.js';
import { sameEveryDay, scheduleFor, segmentsOf } from '../store/schedule.js';
import { STANDARD_TEXT_ID } from '../store/voice-assessment.js';
import { WORKDAY_SCHEMA, minuteTimeline, workdayId } from '../store/workday.js';

export const SIM_PREFIX = 'SIM-';
export const SIM_ALGORITHM_VERSION = '0.9.0-sim';
const SAMPLE_RATE = 48000;
const FRAME_SIZE = 2048;
const DT = FRAME_SIZE / SAMPLE_RATE;
const BORG = [0, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nearestBorg = (v) => BORG.reduce((best, b) => (Math.abs(b - v) < Math.abs(best - v) ? b : best), 0);

const SHIFTS = Object.freeze({
  am: { start: '08:00', end: '12:00', breaks: [{ start: '09:40', end: '09:55' }, { start: '10:55', end: '11:10' }] },
  pm: { start: '13:00', end: '17:00', breaks: [{ start: '14:40', end: '14:55' }, { start: '15:55', end: '16:10' }] },
});

/**
 * @param {{ seed?: number, schools?: number, teachersPerSchool?: number, weeks?: number, hours?: number, firstMonday?: string }} [options]
 *   hours: length of each measured session (4 covers the whole schedule)
 */
export function simulationPlan({ seed = 2026, schools = 2, teachersPerSchool = 6, weeks = 2, hours = 4, firstMonday = '2026-11-02' } = {}) {
  const rand = mulberry32(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const schoolList = Array.from({ length: schools }, (_, s) => ({ schoolId: `${SIM_PREFIX}E${s + 1}` }));
  const teachers = [];
  for (const [s, school] of schoolList.entries()) {
    for (let i = 0; i < teachersPerSchool; i++) {
      const shift = i % 2 ? 'pm' : 'am';
      const female = rand() < 0.75;
      teachers.push({
        participantId: `${SIM_PREFIX}P${s + 1}${pad(i + 1)}`,
        schoolId: school.schoolId,
        classroom: `${SIM_PREFIX}${s + 1}${String.fromCharCode(65 + Math.floor(i / 2))}`,
        shift,
        schedule: { validFrom: firstMonday, days: sameEveryDay(structuredClone(SHIFTS[shift])) },
        talk: clamp(0.55 + 0.15 * normal(), 0.25, 0.85), // share of class time talking
        f0: female ? clamp(215 + 20 * normal(), 170, 270) : clamp(125 + 15 * normal(), 95, 160),
        loud: clamp(3 + 2 * normal(), -1, 8), // dB over her own normal voice while teaching
        a0Rms: clamp(0.03 + 0.01 * normal(), 0.012, 0.06),
        susceptibility: clamp(1 + 0.3 * normal(), 0.4, 1.8),
        basePre: clamp(18 + 8 * normal(), 0, 50),
      });
    }
  }
  const [y, m, d] = firstMonday.split('-').map(Number);
  const dates = [];
  for (let w = 0; w < weeks; w++) for (let k = 0; k < 5; k++) dates.push(isoDay(new Date(y, m - 1, d + 7 * w + k)));
  return { seed, hours, schools: schoolList, teachers, dates };
}

/**
 * One simulated workday of teacher `t` on date number `d` of the plan.
 * @returns {{ workday: object, frames: { header: object, bytes: Uint8Array } }}
 */
export function simulateWorkday(plan, t, d) {
  const teacher = plan.teachers[t];
  const date = plan.dates[d];
  const rand = mulberry32(plan.seed * 1009 + t * 7919 + d * 104729);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const day = scheduleFor([teacher.schedule], date);
  const [y, m, dd] = date.split('-').map(Number);
  const [h0, m0] = day.start.split(':').map(Number);
  const startedAt = new Date(y, m - 1, dd, h0, m0 - Math.floor(rand() * 8), Math.floor(rand() * 60));
  const segments = segmentsOf(day, date, startedAt);
  const kindAt = (time) => segments.find((s) => time >= s.from && time < s.to)?.kind ?? 'outside';

  const log = createFrameLog({ sampleRate: SAMPLE_RATE, frameSize: FRAME_SIZE, pressureScale: { mode: 'own_voice', a0Rms: teacher.a0Rms }, referencePressure: 1, units: 'normalized', algorithmVersion: SIM_ALGORITHM_VERSION });
  const n = Math.round((plan.hours * 3600) / DT);
  const dayLoud = teacher.loud + 1.5 * normal();
  let talking = false;
  let loudBurst = 0;
  for (let i = 0; i < n; i++) {
    const time = i * DT;
    const kind = kindAt(time);
    const onRate = kind === 'class' ? 0.012 * teacher.talk / (1 - teacher.talk) : 0.0004;
    talking = talking ? rand() > 0.012 : rand() < onRate;
    if (loudBurst > 0) loudBurst -= 1;
    else if (talking && rand() < 0.0006) loudBurst = 200 + Math.floor(rand() * 600); // raised voice for 10-35 s
    let frame;
    if (talking && rand() < 0.88) {
      const gain = dayLoud + (loudBurst ? 6 : 0) + 2.5 * normal();
      frame = { dt: DT, rms: teacher.a0Rms * 10 ** (gain / 20), f0: clamp(teacher.f0 * (1 + 0.08 * normal() + (loudBurst ? 0.12 : 0)), 60, 600), snrDb: Math.round(clamp(24 + 5 * normal(), 8, 45)), V: 1, W: 1, Q: 1, phi: 1, category: CATEGORIES.ATTRIBUTED };
    } else if (rand() < (kind === 'class' ? 0.08 : 0.25)) {
      // Students or colleagues: voice, but not hers.
      frame = { dt: DT, rms: teacher.a0Rms * 10 ** ((-8 + 4 * normal()) / 20), f0: clamp(240 + 40 * normal(), 80, 500), snrDb: Math.round(clamp(12 + 4 * normal(), 3, 30)), V: 1, W: 0, Q: 1, phi: 0, category: CATEGORIES.UNATTRIBUTED_VOICE };
    } else if (rand() < 0.01) {
      frame = { dt: DT, rms: teacher.a0Rms * 0.1, f0: null, snrDb: 4, V: 0, W: 0, Q: 0, phi: 0, category: CATEGORIES.UNCERTAIN };
    } else {
      frame = { dt: DT, rms: teacher.a0Rms * 10 ** ((-28 + 3 * normal()) / 20), f0: null, snrDb: Math.round(clamp(20 + 4 * normal(), 5, 40)), V: 0, W: 0, Q: 1, phi: 0, category: CATEGORIES.SILENCE };
    }
    log.push(frame, time);
  }
  const frames = log.encode();
  const replay = replayFrames(frames.header, decodeFrames(frames.header, frames.bytes));

  // Questionnaires: fatigue grows with the load rate and her susceptibility, plus noise.
  const rate = replay.doses.none / Math.max(1, replay.durationS); // u per second
  const z = rate / 400;
  const pre = Math.round(clamp(teacher.basePre + 5 * normal() + 1.5 * (d % 5), 0, 100));
  const post = Math.round(clamp(pre + 2 + 13 * teacher.susceptibility * z + 6 * normal(), 0, 100));
  const endMs = startedAt.getTime() + replay.durationS * 1000;
  const tau = 50 + 60 * z;
  const recovery = [['R30', 31], ['R60', 62], ['R120', 121], ['R240', 245], ['NEXT', 20 * 60]].map(([slot, minutes]) => ({
    slot,
    at: new Date(endMs + minutes * 60000).toISOString(),
    minutes,
    value: Math.round(clamp(pre + (post - pre) * Math.exp(-minutes / tau) + 3 * normal(), 0, 100)),
  }));
  const breaks = segments.filter((s) => s.kind === 'break' && s.from >= 0 && s.from < replay.durationS);
  const uuidHex = Array.from({ length: 32 }, () => Math.floor(rand() * 16).toString(16)).join('');
  const sessionUuid = `${uuidHex.slice(0, 8)}-${uuidHex.slice(8, 12)}-4${uuidHex.slice(13, 16)}-a${uuidHex.slice(17, 20)}-${uuidHex.slice(20, 32)}`;
  const levelSummary = describe(replay.levelValues);
  const f0Summary = describe(replay.f0Values);
  const workday = {
    schema: WORKDAY_SCHEMA,
    id: workdayId(startedAt, teacher.participantId),
    sessionUuid,
    participantId: teacher.participantId,
    schoolId: teacher.schoolId,
    classroom: teacher.classroom,
    date,
    startedAt: startedAt.toISOString(),
    durationS: replay.durationS,
    phonationS: replay.phonationS,
    validRatio: replay.validRatio,
    doses: { ...replay.doses, distance: null },
    hMax: replay.hFinal,
    f0: { p10: f0Summary.p10, p50: f0Summary.p50, p90: f0Summary.p90 },
    level: { p10: levelSummary.p10, p50: levelSummary.p50, p90: levelSummary.p90 },
    units: 'normalized',
    ownVoiceRefDbfs: 20 * Math.log10(teacher.a0Rms),
    ownVoiceRef: { method: 'reading', textId: STANDARD_TEXT_ID, p10Dbfs: 20 * Math.log10(teacher.a0Rms) - 4, p50Dbfs: 20 * Math.log10(teacher.a0Rms), p90Dbfs: 20 * Math.log10(teacher.a0Rms) + 4, durationS: 30, validS: 22 },
    capture: { autoGainControl: false, noiseSuppression: false, echoCancellation: false },
    timeline: minuteTimeline(replay.series),
    events: breaks.map((b) => ({ t: Math.round(b.from), type: 'recreo', source: 'docente' })),
    fatigue: { pre, post, recovery },
    assessment: {
      textId: STANDARD_TEXT_ID,
      vas: {
        dryness: { pre: Math.round(clamp(15 + 8 * normal(), 0, 100)), post: Math.round(clamp(25 + 15 * z + 8 * normal(), 0, 100)) },
        discomfort: { pre: Math.round(clamp(10 + 6 * normal(), 0, 100)), post: Math.round(clamp(18 + 15 * z + 8 * normal(), 0, 100)) },
      },
      effortBorg: { pre: nearestBorg(clamp(1 + 0.6 * normal(), 0, 10)), post: nearestBorg(clamp(2 + 3 * z + normal(), 0, 10)) },
      results: [],
    },
    algorithmVersion: SIM_ALGORITHM_VERSION,
    source: 'live',
  };
  return { workday, frames };
}
