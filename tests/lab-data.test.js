// Laboratory sessions through sync, upload, the database read-back and the recovery schedule
// (odd/tasks/modo-laboratorio.md, S1 and S3).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { addRecoveryPoint, recoverySchedule } from '../src/store/recovery.js';
import { remoteRecord } from '../src/store/remote-workdays.js';
import { WORKDAY_SYNC_JSON_SCHEMA, toSyncRecord } from '../src/store/workday-sync.js';
import { toUploadPayload } from '../src/store/upload-contract.js';
import { validateWorkday } from '../src/store/workday.js';

const STARTED = new Date(2026, 11, 8, 9, 0).toISOString();
const END = Date.parse(STARTED) + 3600 * 1000;
const after = (min) => new Date(END + min * 60000);
const workday = (extra = {}) => ({
  schema: 'vd-des-workday/1', id: 'S-20261208-090000-P-0421', participantId: 'P-0421', schoolId: 'LAB', classroom: 'L1',
  date: '2026-12-08', startedAt: STARTED, durationS: 3600, phonationS: 1500, validRatio: 0.95,
  doses: { none: 10, linear: 10, power: 10, exponential: 10, saturating: 10, distance: null, time: 1500, cycle: 1 },
  hMax: 1, f0: { p10: 150, p50: 180, p90: 220 }, level: { p10: 60, p50: 70, p90: 80 }, units: 'normalized', ownVoiceRefDbfs: -30,
  timeline: { minutes: [1], doses: { none: [1], linear: [1], power: [1], exponential: [1], saturating: [1] } },
  events: [], fatigue: { pre: 10, post: 40 }, assessment: null, algorithmVersion: '0.9.0', source: 'live', ...extra,
});
const lab = (condition = 'B') => workday({ protocol: { mode: 'lab', condition } });

describe('laboratory condition in sync, upload and read-back', () => {
  it('travels in the sync record, which the schema describes', () => {
    assert.deepEqual(toSyncRecord(lab()).protocol, { mode: 'lab', condition: 'B' });
    assert.deepEqual(WORKDAY_SYNC_JSON_SCHEMA.properties.protocol.properties.condition.enum, ['A', 'B', 'C', 'D', 'E']);
  });

  it('is uploaded with the workday, and only for laboratory sessions', () => {
    assert.deepEqual(toUploadPayload(lab('D')).workday.protocol, { mode: 'lab', condition: 'D' });
    assert.equal('protocol' in toUploadPayload(workday()).workday, false);
  });

  it('comes back from the database row', () => {
    const row = { sync_key: 'k', workday_id: 'S-1', participant_id: 'P-0421', school_id: 'LAB', classroom: 'L1', work_date: '2026-12-08', started_at: STARTED, duration_s: 3600, algorithm_version: '0.9.0', protocol: { mode: 'lab', condition: 'A' } };
    assert.deepEqual(remoteRecord({ row, selfReports: [], recovery: [], events: [], voiceTests: [] }, null, null).protocol, { mode: 'lab', condition: 'A' });
    assert.equal('protocol' in remoteRecord({ row: { ...row, protocol: null }, selfReports: [], recovery: [], events: [], voiceTests: [] }, null, null), false);
  });
});

describe('short recovery after a laboratory session (S3)', () => {
  it('a laboratory session asks at +5, +15 and +30 min and the next morning; a field one only the next morning', () => {
    assert.deepEqual(recoverySchedule(lab(), after(1)).map((s) => s.id), ['L5', 'L15', 'R30', 'NEXT']);
    assert.deepEqual(recoverySchedule(workday(), after(1)).map((s) => s.id), ['NEXT']);
  });

  it('each short time opens 5 min early and closes when the next one opens', () => {
    const state = (min) => Object.fromEntries(recoverySchedule(lab(), after(min)).map((s) => [s.id, s.status]));
    assert.equal(state(1).L5, 'open');
    assert.equal(state(11).L5, 'missed');
    assert.equal(state(11).L15, 'open');
    assert.equal(state(26).R30, 'open');
  });

  it('records them on a laboratory session only', () => {
    const w = addRecoveryPoint(lab(), { slot: 'L5', value: 35, at: after(5) });
    assert.deepEqual(w.fatigue.recovery.map((p) => p.slot), ['L5']);
    assert.equal(validateWorkday(w), w);
    assert.throws(() => addRecoveryPoint(workday(), { slot: 'L5', value: 35, at: after(5) }), /not offered/);
  });
});
