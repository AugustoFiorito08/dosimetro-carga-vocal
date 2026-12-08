// Job activity of the person measured (odd/tasks/pantallas-voz-laboral.md, S3).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { WORK_ACTIVITIES, validateWork, workLabel } from '../src/store/work-activity.js';
import { remoteRecord } from '../src/store/remote-workdays.js';
import { WORKDAY_SYNC_JSON_SCHEMA, toSyncRecord } from '../src/store/workday-sync.js';
import { toUploadPayload } from '../src/store/upload-contract.js';
import { validateWorkday } from '../src/store/workday.js';

const STARTED = new Date(2026, 11, 8, 9, 0).toISOString();
const workday = (extra = {}) => ({
  schema: 'vd-des-workday/1', id: 'S-20261208-090000-P-0421', participantId: 'P-0421', schoolId: 'CC-1', classroom: 'T2',
  date: '2026-12-08', startedAt: STARTED, durationS: 3600, phonationS: 1500, validRatio: 0.95,
  doses: { none: 10, linear: 10, power: 10, exponential: 10, saturating: 10, distance: null, time: 1500, cycle: 1 },
  hMax: 1, f0: { p10: 150, p50: 180, p90: 220 }, level: { p10: 60, p50: 70, p90: 80 }, units: 'normalized', ownVoiceRefDbfs: -30,
  timeline: { minutes: [1], doses: { none: [1], linear: [1], power: [1], exponential: [1], saturating: [1] } },
  events: [], fatigue: { pre: 10, post: 40 }, assessment: null, algorithmVersion: '0.9.0', source: 'live', ...extra,
});

describe('job activity', () => {
  it('is a closed list with «Otra»', () => {
    assert.deepEqual(Object.keys(WORK_ACTIVITIES), ['docente_inicial', 'docente_primaria', 'docente_secundaria', 'docente_universitaria', 'call_center', 'ventas_atencion', 'locucion_medios', 'canto', 'salud', 'otra']);
  });

  it('«Otra» needs a short word, the others none', () => {
    assert.ok(validateWork({ activity: 'call_center' }));
    assert.ok(validateWork({ activity: 'otra', other: 'guía de turismo' }));
    assert.throws(() => validateWork({ activity: 'otra' }), /work.other/);
    assert.throws(() => validateWork({ activity: 'otra', other: 'x'.repeat(41) }), /work.other/);
    assert.throws(() => validateWork({ activity: 'canto', other: 'coro' }), /only for/);
    assert.throws(() => validateWork({ activity: 'piloto' }), /work.activity/);
    assert.throws(() => validateWork({ activity: 'canto', note: 'x' }), /unknown field work.note/);
  });

  it('shows its label, or the word given for «Otra»', () => {
    assert.equal(workLabel({ activity: 'salud' }), 'Salud');
    assert.equal(workLabel({ activity: 'otra', other: 'guía' }), 'Otra: guía');
    assert.equal(workLabel(undefined), 'Sin dato');
  });

  it('travels with the workday: record, sync, upload and back from the database', () => {
    const w = workday({ work: { activity: 'call_center' } });
    assert.equal(validateWorkday(w), w);
    assert.throws(() => validateWorkday(workday({ work: { activity: 'x' } })), /work.activity/);
    assert.deepEqual(toSyncRecord(w).work, { activity: 'call_center' });
    assert.ok(WORKDAY_SYNC_JSON_SCHEMA.properties.work.properties.activity.enum.includes('otra'));
    assert.deepEqual(toUploadPayload(w).workday.work, { activity: 'call_center' });
    assert.equal('work' in toUploadPayload(workday()).workday, false);
    const row = { sync_key: 'k', workday_id: 'S-1', participant_id: 'P-0421', school_id: 'CC-1', classroom: 'T2', work_date: '2026-12-08', started_at: STARTED, duration_s: 3600, algorithm_version: '0.9.0', work: { activity: 'canto' } };
    assert.deepEqual(remoteRecord({ row, selfReports: [], recovery: [], events: [], voiceTests: [] }, null, null).work, { activity: 'canto' });
  });
});

describe('Analítica by job activity', async () => {
  const { generateDemoWorkdays } = await import('../src/store/demo-data.js');
  const { analyticsSample, renderAnalytics } = await import('../src/ui/boards/views.js');
  const demo = generateDemoWorkdays({ seed: 8 });
  const persons = [...new Set(demo.map((w) => w.participantId))];
  const days = demo.map((w) => ({ ...w, work: { activity: persons.indexOf(w.participantId) % 2 ? 'call_center' : 'docente_primaria' } }));

  it('the sample keeps only the chosen activity, or every one', () => {
    const all = analyticsSample(days, { sampling: 'all' }).workdays;
    const cc = analyticsSample(days, { sampling: 'all', activity: 'call_center' }).workdays;
    assert.ok(cc.length > 0 && cc.length < all.length);
    assert.ok(cc.every((w) => w.work.activity === 'call_center'));
  });

  it('the summary CSV and the report carry the activity and the measurement mode', async () => {
    const { summariesCsv, reportFile } = await import('../src/ui/boards/views.js');
    const [head, row] = summariesCsv([days[0]]).trimEnd().split('\r\n');
    const cols = head.split(',');
    assert.equal(row.split(',')[cols.indexOf('work_activity')], days[0].work.activity);
    assert.equal(row.split(',')[cols.indexOf('protocol_mode')], 'field');
    assert.equal(JSON.parse(reportFile(days, { dose: 'none', activity: 'call_center' }, new Date(0)).text).dataset.sampling.activity, 'call_center');
  });

  it('a «Trabajo» filter lists the activities present', () => {
    const root = { innerHTML: '' };
    renderAnalytics(root, days, { dose: 'none', activity: 'call_center' });
    assert.match(root.innerHTML, /<label>Trabajo <select data-filter="activity"><option value="">Todos<\/option><option value="docente_primaria">Docente de primaria<\/option><option value="call_center" selected>Atención telefónica \/ call center<\/option><\/select><\/label>/);
  });
});
