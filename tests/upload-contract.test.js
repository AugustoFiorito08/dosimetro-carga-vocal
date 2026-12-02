// Upload contract vd-des-upload/2 (odd/tasks/base-por-roles.md, T3, S4, S5): from the workday the
// phone keeps, only what was measured or declared goes to the database; nothing computed.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { UPLOAD_FORMAT, toUploadPayload } from '../src/store/upload-contract.js';
import { APP_VERSION } from '../src/app-config.js';

const record = (extra = {}) => ({
  schema: 'vd-des-workday/1', id: 'S-20261127-080000-P1', sessionUuid: '0b6f4f3a-1c2d-4e5f-8a9b-0c1d2e3f4a5b',
  participantId: 'P1', schoolId: 'E1', classroom: '2B', date: '2026-11-27', startedAt: '2026-11-27T11:00:00.000Z',
  durationS: 14400, phonationS: 3600, validRatio: 0.9, doses: { none: 123 }, hMax: 40, f0: { p50: 210 }, level: { p50: -30 },
  units: 'normalized', ownVoiceRefDbfs: -32, ownVoiceRef: { method: 'reading', textId: 'viento-norte-sol-v1', p10Dbfs: -36, p50Dbfs: -32, p90Dbfs: -28, durationS: 30, validS: 20 },
  capture: { autoGainControl: false, noiseSuppression: false, echoCancellation: false },
  timeline: { minutes: 1 }, perSecond: { phonation: [1], f0I: [200] },
  events: [
    { t: 600, type: 'recreo', source: 'docente' },
    { t: 900, type: 'fonacion_sostenida', source: 'algoritmo', durationS: 60 },
    { t: 1200, type: 'otro', source: 'docente', note: 'x'.repeat(250) },
  ],
  fatigue: { pre: 10, post: 45, recovery: [{ slot: 'R30', at: '2026-11-27T15:31:00.000Z', minutes: 31, value: 30 }] },
  assessment: {
    textId: 'viento-norte-sol-v1',
    vas: { dryness: { pre: 5, post: null }, discomfort: { pre: 0, post: 20 } },
    effortBorg: { pre: 0.5, post: 3 },
    results: [{ timepoint: 'PRE', task: 'VOWEL', audioRetained: false, cpps: 12.3, quality: { snrDb: 35 } }],
  },
  algorithmVersion: '0.9.0', source: 'live',
  ...extra,
});

describe('upload contract vd-des-upload/2', () => {
  it('sends the identification and the session reference, keyed by the random session id', () => {
    const p = toUploadPayload(record());
    assert.equal(p.format, UPLOAD_FORMAT);
    assert.deepEqual(p.workday, {
      syncKey: '0b6f4f3a-1c2d-4e5f-8a9b-0c1d2e3f4a5b', workdayId: 'S-20261127-080000-P1', participantId: 'P1', schoolId: 'E1', classroom: '2B',
      date: '2026-11-27', startedAt: '2026-11-27T11:00:00.000Z', durationS: 14400, appVersion: APP_VERSION, algorithmVersion: '0.9.0',
      ownVoiceRef: { method: 'reading', textId: 'viento-norte-sol-v1', p10Dbfs: -36, p50Dbfs: -32, p90Dbfs: -28, durationS: 30, validS: 20 },
      capture: { autoGainControl: false, noiseSuppression: false, echoCancellation: false },
    });
  });

  it('sends the summary of the stable reference with the workday (decision 2)', () => {
    const baseline = { createdAt: '2026-12-01T12:00:00.000Z', levelDbfs: -33.4, cvPct: 4.1, spreadDb: 0.7 };
    assert.deepEqual(toUploadPayload({ ...record(), ownVoiceBaseline: baseline }).workday.ownVoiceBaseline, baseline);
    assert.equal('ownVoiceBaseline' in toUploadPayload(record()).workday, false);
  });

  it('sends computed results only in the Dirección cache: no H, levels, timeline or per-second series anywhere', () => {
    const { metrics, ...rest } = toUploadPayload(record());
    assert.deepEqual(metrics, { algorithmVersion: '0.9.0', units: 'normalized', doses: { none: 123 }, phonationS: 3600, validRatio: 0.9 });
    const text = JSON.stringify(rest);
    for (const computed of ['doses', 'hMax', 'phonationS', 'validRatio', 'timeline', 'perSecond', 'f0I', 'ownVoiceRefDbfs', '"level"', 'fonacion_sostenida']) {
      assert.ok(!text.includes(computed), `no ${computed}`);
    }
  });

  it('turns the questionnaires into one self-report per answer, leaving out the unanswered ones', () => {
    assert.deepEqual(toUploadPayload(record()).selfReports, [
      { timepoint: 'pre', item: 'fatigue', scale: 'vas100', value: 10 },
      { timepoint: 'post', item: 'fatigue', scale: 'vas100', value: 45 },
      { timepoint: 'pre', item: 'dryness', scale: 'vas100', value: 5 },
      { timepoint: 'pre', item: 'discomfort', scale: 'vas100', value: 0 },
      { timepoint: 'post', item: 'discomfort', scale: 'vas100', value: 20 },
      { timepoint: 'pre', item: 'effort', scale: 'borg_cr10', value: 0.5 },
      { timepoint: 'post', item: 'effort', scale: 'borg_cr10', value: 3 },
    ]);
    assert.deepEqual(toUploadPayload(record({ assessment: null, fatigue: { pre: null, post: null } })).selfReports, []);
  });

  it('sends only the activities the teacher marked, with notes cut to 200 characters', () => {
    const { events } = toUploadPayload(record());
    assert.deepEqual(events.map((e) => [e.tS, e.type]), [[600, 'recreo'], [1200, 'otro']]);
    assert.equal(events[1].note.length, 200);
    assert.ok(!('note' in events[0]));
  });

  it('sends the voice-test results as measured, and the recovery points', () => {
    const p = toUploadPayload(record());
    assert.deepEqual(p.voiceTests, [{ timepoint: 'pre', task: 'vowel', result: { audioRetained: false, cpps: 12.3, quality: { snrDb: 35 } } }]);
    assert.deepEqual(p.recovery, [{ slot: 'R30', recordedAt: '2026-11-27T15:31:00.000Z', minutesAfterEnd: 31, fatigue: 30 }]);
  });

  it('marks a recovered session and refuses one still in progress', () => {
    assert.equal(toUploadPayload(record({ checkpoint: { status: 'recovered', savedAt: '2026-11-27T12:00:00.000Z' } })).workday.checkpointStatus, 'recovered');
    assert.throws(() => toUploadPayload(record({ checkpoint: { status: 'in_progress', savedAt: '2026-11-27T12:00:00.000Z' } })), RangeError);
  });

  it('falls back to the workday id as the key of workdays recorded before the random session id', () => {
    const { sessionUuid, ...older } = record();
    assert.equal(toUploadPayload(older).workday.syncKey, 'S-20261127-080000-P1');
  });
});
