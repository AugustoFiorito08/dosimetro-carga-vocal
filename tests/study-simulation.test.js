// Simulated study for the database (odd/tasks/simulacion-supabase.md, T1, S2-S4): teachers with
// their schedules, and workdays whose frames follow the schedule and go through the real contract.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { SIM_PREFIX, simulationPlan, simulateWorkday } from '../src/sim/study-simulation.js';
import { outcomeCase } from '../src/stats/outcomes.js';
import { decodeFrames, validateFramesHeader } from '../src/store/frame-record.js';
import { scheduleFor, segmentsOf, validateSchedule } from '../src/store/schedule.js';
import { toUploadPayload } from '../src/store/upload-contract.js';
import { validateWorkday } from '../src/store/workday.js';

const SMALL = { seed: 7, schools: 1, teachersPerSchool: 3, weeks: 1, hours: 0.5, workdaysPerTeacher: null };

describe('simulated study', () => {
  it('plans one workday per teacher: 4 schools x 30 teachers, spread over 10 dates, every code with SIM-', () => {
    const plan = simulationPlan();
    assert.equal(plan.schools.length, 4);
    assert.equal(plan.teachers.length, 120);
    assert.equal(plan.dates.length, 10);
    assert.equal(plan.workdays.length, 120);
    assert.equal(new Set(plan.workdays.map((w) => w.t)).size, 120, 'each teacher once');
    assert.equal(new Set(plan.workdays.map((w) => w.d)).size, 10, 'every date has workdays');
    assert.equal(plan.effect, 'memory');
    assert.equal(simulationPlan({ ...SMALL }).workdays.length, 3 * 5, 'null: every date');
    assert.throws(() => simulationPlan({ effect: 'other' }), /effect/);
    for (const t of plan.teachers) {
      for (const code of [t.participantId, t.schoolId, t.classroom]) assert.ok(code.startsWith(SIM_PREFIX), code);
      assert.doesNotThrow(() => validateSchedule(t.schedule));
    }
    assert.ok(plan.dates.every((d) => scheduleFor([plan.teachers[0].schedule], d)), 'every date is a school day');
  });

  it('is the same study for the same seed', () => {
    const a = simulateWorkday(simulationPlan(SMALL), 0, 0);
    const b = simulateWorkday(simulationPlan(SMALL), 0, 0);
    assert.deepEqual(a.workday, b.workday);
    assert.deepEqual(Array.from(a.frames.bytes), Array.from(b.frames.bytes));
  });

  it('the voice follows the schedule: the teacher talks in class and hardly in the breaks', () => {
    const plan = simulationPlan({ ...SMALL, hours: 4 });
    const { workday, frames } = simulateWorkday(plan, 0, 0);
    const teacher = plan.teachers[0];
    const decoded = decodeFrames(frames.header, frames.bytes);
    const segments = segmentsOf(scheduleFor([teacher.schedule], workday.date), workday.date, new Date(workday.startedAt));
    const share = (kind) => {
      let n = 0;
      let voiced = 0;
      decoded.timestamps.forEach((t, i) => {
        if (segments.some((s) => s.kind === kind && t >= s.from && t < s.to)) {
          n += 1;
          voiced += decoded.phi[i];
        }
      });
      return voiced / n;
    };
    assert.ok(share('class') > 0.25, `class ${share('class')}`);
    assert.ok(share('break') < 0.05, `break ${share('break')}`);
  });

  it('each workday is a valid record with the engine doses, and goes through the upload contract', () => {
    const { workday, frames } = simulateWorkday(simulationPlan(SMALL), 1, 2);
    assert.doesNotThrow(() => validateWorkday(workday));
    assert.doesNotThrow(() => validateFramesHeader(frames.header));
    assert.equal(frames.header.frameCount, Math.round((0.5 * 3600) / frames.header.dt));
    const payload = toUploadPayload(workday);
    assert.equal(payload.workday.participantId, workday.participantId);
    assert.ok(payload.metrics.doses.none > 0);
    assert.ok(payload.selfReports.length >= 6, 'fatigue, dryness, discomfort and effort, pre and post');
    assert.ok(payload.recovery.every((r) => r.slot === 'NEXT'), 'only the next morning, as the app asks');
    assert.deepEqual(payload.events, [], 'no marked activities');
  });

  it('the functional case has cases and controls with either effect', () => {
    for (const effect of ['memory', 'none']) {
      const plan = simulationPlan({ ...SMALL, teachersPerSchool: 6, weeks: 2, hours: 0.25, effect });
      const labels = plan.workdays.map(({ t, d }) => outcomeCase(simulateWorkday(plan, t, d).workday, 'caseFunc', 20));
      const cases = labels.filter((l) => l === 1).length;
      const controls = labels.filter((l) => l === 0).length;
      assert.ok(cases > 0 && controls > 0, `${effect}: ${cases} cases, ${controls} controls of ${labels.length}`);
    }
  });

  it('the effect changes only the questionnaires, never the voice', () => {
    const a = simulateWorkday(simulationPlan({ ...SMALL, effect: 'memory' }), 1, 1);
    const b = simulateWorkday(simulationPlan({ ...SMALL, effect: 'none' }), 1, 1);
    assert.deepEqual(Array.from(a.frames.bytes), Array.from(b.frames.bytes));
    assert.deepEqual(a.workday.doses, b.workday.doses);
    assert.notDeepEqual(a.workday.fatigue, b.workday.fatigue);
  });
});
