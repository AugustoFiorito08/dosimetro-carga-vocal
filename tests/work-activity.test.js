// Job activity of the person measured (odd/tasks/pantallas-voz-laboral.md, S3).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { WORK_ACTIVITIES, validateWork, workFromForm, workLabel } from '../src/store/work-activity.js';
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

  it('carries a CIUO-88 code of 4 digits from the list; «Otra» with a code needs no word', () => {
    assert.ok(validateWork({ activity: 'docente_primaria', ciuo: '2331' }));
    assert.ok(validateWork({ activity: 'otra', ciuo: '5113' }), '«Otra» named by its CIUO code');
    assert.ok(validateWork({ activity: 'otra', other: 'guía', ciuo: '5113' }), 'an old word may stay');
    assert.throws(() => validateWork({ activity: 'canto', ciuo: '9999' }), /work.ciuo/);
    assert.throws(() => validateWork({ activity: 'canto', ciuo: 2453 }), /work.ciuo/);
    assert.throws(() => validateWork({ activity: 'canto', ciuo: '245' }), /work.ciuo/);
    assert.throws(() => validateWork({ activity: 'canto', ciuo: null }), /work.ciuo/);
    assert.equal(workLabel({ activity: 'docente_primaria', ciuo: '2331' }), 'Docente de primaria · CIUO 2331');
    assert.equal(workLabel({ activity: 'otra', ciuo: '5113' }), 'Otra · CIUO 5113');
  });

  it('the CIUO-88 list has the 390 unit groups with their titles, and stores only the code', async () => {
    const { CIUO88, CIUO88_MAJOR_GROUPS, isCiuo88, ciuo88Title } = await import('../src/store/ciuo88.js');
    assert.equal(CIUO88.length, 390);
    assert.equal(CIUO88_MAJOR_GROUPS.length, 10);
    assert.equal(new Set(CIUO88.map(([c]) => c)).size, 390);
    assert.ok(CIUO88.every(([c, t]) => /^\d{4}$/.test(c) && t.length > 3));
    assert.deepEqual(CIUO88.map(([c]) => c), [...CIUO88.map(([c]) => c)].sort());
    assert.equal(ciuo88Title('4223'), 'Telefonistas');
    assert.equal(ciuo88Title('0110'), 'Fuerzas armadas');
    assert.equal(isCiuo88('2331'), true);
    assert.equal(isCiuo88('9999'), false);
    const w = workday({ work: { activity: 'call_center', ciuo: '4223' } });
    assert.deepEqual(toUploadPayload(w).workday.work, { activity: 'call_center', ciuo: '4223' }, 'no title travels');
    assert.equal(WORKDAY_SYNC_JSON_SCHEMA.properties.work.properties.ciuo.pattern, '^[0-9]{4}$');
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
    const withCiuo = { ...days[0], work: { activity: 'call_center', ciuo: '4223' } };
    const [h2, r2] = summariesCsv([withCiuo]).trimEnd().split('\r\n');
    assert.equal(r2.split(',')[h2.split(',').indexOf('work_ciuo')], '4223', 'the code only, no title');
    assert.equal(row.split(',')[cols.indexOf('protocol_mode')], 'field');
    assert.equal(JSON.parse(reportFile(days, { dose: 'none', activity: 'call_center' }, new Date(0)).text).dataset.sampling.activity, 'call_center');
  });

  it('a «Trabajo» filter lists the activities present', () => {
    const root = { innerHTML: '' };
    renderAnalytics(root, days, { dose: 'none', activity: 'call_center' });
    assert.match(root.innerHTML, /<label>Trabajo <select data-filter="activity"><option value="">Todos<\/option><option value="docente_primaria">Docente de primaria<\/option><option value="call_center" selected>Atención telefónica \/ call center<\/option><\/select><\/label>/);
  });
});

describe('the job of the workday from «Tus datos» (no CIUO asked since the own account)', () => {
  it('Campo: the job is kept without a CIUO code', () => {
    assert.deepEqual(workFromForm({ activity: 'call_center', ciuo: '', other: '', lab: false }), { activity: 'call_center' });
    assert.deepEqual(validateWork(workFromForm({ activity: 'call_center', ciuo: '', other: '', lab: false })), { activity: 'call_center' });
  });

  it('Campo: «Otra» is named by the short word, trimmed', () => {
    assert.deepEqual(workFromForm({ activity: 'otra', ciuo: '', other: '  Guía de turismo ', lab: false }), { activity: 'otra', other: 'Guía de turismo' });
    assert.throws(() => workFromForm({ activity: 'otra', ciuo: '', other: '  ', lab: false }), /work.other or work.ciuo/);
  });

  it('a CIUO code still saved, as before', () => {
    assert.deepEqual(workFromForm({ activity: 'salud', ciuo: '2221', other: '', lab: false }), { activity: 'salud', ciuo: '2221' });
    assert.deepEqual(workFromForm({ activity: 'otra', ciuo: '2221', other: '', lab: false }), { activity: 'otra', ciuo: '2221' });
  });

  it('the word is only for «Otra»', () => {
    assert.deepEqual(workFromForm({ activity: 'salud', ciuo: '', other: 'algo', lab: false }), { activity: 'salud' });
  });

  it('Laboratorio asks no job, and none chosen gives none', () => {
    assert.equal(workFromForm({ activity: 'salud', ciuo: '', other: '', lab: true }), null);
    assert.equal(workFromForm({ activity: '', ciuo: '', other: '', lab: false }), null);
  });
});
