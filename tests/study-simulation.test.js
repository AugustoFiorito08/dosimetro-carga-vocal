// Simulated study for the database (odd/tasks/simulacion-supabase.md, T1, S2-S4): teachers with
// their schedules, and workdays whose frames follow the schedule and go through the real contract.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { SIM_PREFIX, simulationPlan, simulateWorkday } from '../src/sim/study-simulation.js';
import { decodeFrames, validateFramesHeader } from '../src/store/frame-record.js';
import { scheduleFor, segmentsOf, validateSchedule } from '../src/store/schedule.js';
import { toUploadPayload } from '../src/store/upload-contract.js';
import { validateWorkday } from '../src/store/workday.js';

const SMALL = { seed: 7, schools: 1, teachersPerSchool: 3, weeks: 1, hours: 0.5 };

describe('simulated study', () => {
  it('plans the medium study: 2 schools x 6 teachers x 10 workdays, every code with SIM-', () => {
    const plan = simulationPlan();
    assert.equal(plan.schools.length, 2);
    assert.equal(plan.teachers.length, 12);
    assert.equal(plan.dates.length, 10);
    assert.equal(plan.teachers.length * plan.dates.length, 120);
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
    assert.ok(payload.recovery.length >= 3);
    assert.ok(payload.events.every((e) => e.type === 'recreo'));
  });

  it('more load gives more fatigue on average, so the outcomes have cases and controls', () => {
    const plan = simulationPlan({ ...SMALL, teachersPerSchool: 6, weeks: 2, hours: 0.5 });
    const rows = [];
    for (let t = 0; t < plan.teachers.length; t++) for (let d = 0; d < plan.dates.length; d++) rows.push(simulateWorkday(plan, t, d).workday);
    const deltas = rows.map((w) => w.fatigue.post - w.fatigue.pre);
    const cases = deltas.filter((x) => x >= 20).length;
    assert.ok(cases > 0 && cases < rows.length, `${cases} cases of ${rows.length}`);
  });
});
