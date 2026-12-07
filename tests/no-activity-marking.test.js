// Simplification (protocol decisions 6 and 7 dropped): the teacher no longer marks what she is
// doing, in neither view; events already stored in earlier workdays stay valid.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { validateWorkday } from '../src/store/workday.js';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const teacherApp = readFileSync(new URL('../src/ui/teacher/teacher-app.js', import.meta.url), 'utf8');

describe('no activity marking', () => {
  it('neither view offers to mark an activity', () => {
    for (const gone of ['Marcar qué estoy haciendo', 't-activity', 'jr-event-add', 'jr-event-type', 'Actividad en curso', 'Lo que marcaste']) {
      assert.ok(!html.includes(gone), gone);
    }
    assert.ok(!teacherApp.includes('markEvent'));
  });

  it('a stored workday with marked events is still valid', () => {
    const w = {
      schema: 'vd-des-workday/1', id: 'S-20261112-080000-P-0421', participantId: 'P-0421', schoolId: 'E-25', classroom: '2B',
      date: '2026-11-12', startedAt: new Date(2026, 10, 12, 8).toISOString(), durationS: 3600, phonationS: 900, validRatio: 0.95,
      doses: { none: 10, linear: 10, power: 10, exponential: 10, saturating: 10, distance: null, time: 900, cycle: 1 },
      hMax: 1, f0: { p10: 150, p50: 180, p90: 220 }, level: { p10: 60, p50: 70, p90: 80 }, units: 'normalized', ownVoiceRefDbfs: -30,
      timeline: { minutes: [1], doses: { none: [1], linear: [1], power: [1], exponential: [1], saturating: [1] } },
      events: [{ t: 120, type: 'recreo', source: 'docente' }], fatigue: { pre: 10, post: 30 }, assessment: null, algorithmVersion: '0.9.0', source: 'live',
    };
    assert.equal(validateWorkday(w), w);
  });
});
