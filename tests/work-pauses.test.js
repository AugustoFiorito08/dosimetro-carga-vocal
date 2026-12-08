// Pauses marked live (odd/tasks/pantallas-voz-laboral.md, S4-S5): «Estoy en pausa» with its type and
// «Vuelvo al trabajo» only mark the pause; the measurement goes on and the dose counts everything.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { openPause, pauseIntervals } from '../src/store/work-pauses.js';
import { EVENT_TYPES, validateWorkday } from '../src/store/workday.js';
import { toUploadPayload } from '../src/store/upload-contract.js';

const ev = (t, type, note) => ({ t, type, source: 'docente', ...(note ? { note } : {}) });

describe('marked pauses', () => {
  it('the event types include the start and the end of a pause', () => {
    assert.ok(EVENT_TYPES.includes('pausa') && EVENT_TYPES.includes('fin_pausa'));
  });

  it('the open pause is the last start without an end after it', () => {
    assert.equal(openPause([]), null);
    assert.deepEqual(openPause([ev(100, 'pausa', 'almuerzo')]), { t: 100, type: 'almuerzo' });
    assert.equal(openPause([ev(100, 'pausa', 'almuerzo'), ev(400, 'fin_pausa')]), null);
    assert.deepEqual(openPause([ev(100, 'pausa', 'almuerzo'), ev(400, 'fin_pausa'), ev(900, 'pausa', 'aseo')]), { t: 900, type: 'aseo' });
  });

  it('intervals pair each start with its end; one still open ends with the measurement', () => {
    const events = [ev(10, 'fonacion_sostenida'), ev(100, 'pausa', 'almuerzo'), ev(400, 'fin_pausa'), ev(900, 'pausa', 'aseo')];
    assert.deepEqual(pauseIntervals(events, 1000), [{ type: 'almuerzo', from: 100, to: 400 }, { type: 'aseo', from: 900, to: 1000 }]);
  });

  it('they are valid workday events and are uploaded with their type in the note', () => {
    const w = {
      schema: 'vd-des-workday/1', id: 'S-20261208-090000-P-0421', participantId: 'P-0421', schoolId: 'CC-1', classroom: 'T2',
      date: '2026-12-08', startedAt: new Date(2026, 11, 8, 9).toISOString(), durationS: 3600, phonationS: 1500, validRatio: 0.95,
      doses: { none: 10, linear: 10, power: 10, exponential: 10, saturating: 10, distance: null, time: 1500, cycle: 1 },
      hMax: 1, f0: { p10: 150, p50: 180, p90: 220 }, level: { p10: 60, p50: 70, p90: 80 }, units: 'normalized', ownVoiceRefDbfs: -30,
      timeline: { minutes: [1], doses: { none: [1], linear: [1], power: [1], exponential: [1], saturating: [1] } },
      events: [ev(100, 'pausa', 'almuerzo'), ev(400, 'fin_pausa')], fatigue: { pre: 10, post: 40 }, assessment: null, algorithmVersion: '0.9.0', source: 'live',
    };
    assert.equal(validateWorkday(w), w);
    assert.deepEqual(toUploadPayload(w).events, [{ tS: 100, type: 'pausa', note: 'almuerzo' }, { tS: 400, type: 'fin_pausa' }]);
  });
});
