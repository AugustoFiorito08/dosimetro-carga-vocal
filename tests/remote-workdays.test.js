// The teacher's workdays read from the database (odd/tasks/base-por-roles.md, T4, S1, S4, S5): the
// declared data come from their tables, and everything computed is rebuilt from the frames.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { CATEGORIES } from '../src/dsp/frame-classifier.js';
import { createFrameLog, decodeFrames, framesToParts } from '../src/store/frame-record.js';
import { listRemoteWorkdays, loadRemoteFrames, remoteRecord } from '../src/store/remote-workdays.js';
import { replayFrames } from '../src/stats/frame-recompute.js';
import { validateWorkday } from '../src/store/workday.js';

const DT = 2048 / 48000;
const KEY = '0b6f4f3a-1c2d-4e5f-8a9b-0c1d2e3f4a5b';

function encoded(n = 3000) {
  const log = createFrameLog({ sampleRate: 48000, frameSize: 2048, pressureScale: { mode: 'own_voice', a0Rms: 0.04 }, referencePressure: 1, units: 'normalized', algorithmVersion: '0.9.0' });
  for (let i = 0; i < n; i++) {
    const phi = i % 3 ? 1 : 0;
    log.push({ dt: DT, rms: 0.03, f0: 200, snrDb: 30, V: 1, W: phi, Q: 1, phi, category: phi ? CATEGORIES.ATTRIBUTED : CATEGORIES.UNATTRIBUTED_VOICE }, i * DT);
  }
  return log.encode();
}

const ROW = {
  sync_key: KEY, workday_id: 'S-20261127-080000-P1', participant_id: 'P1', school_id: 'E1', classroom: '2B', work_date: '2026-11-27',
  started_at: '2026-11-27T11:00:00+00:00', duration_s: 128, device_id: null, app_version: '0.9.0', algorithm_version: '0.9.0',
  checkpoint_status: null, own_voice_ref: { method: 'reading', p50Dbfs: -28 }, capture: { autoGainControl: false },
};
const TABLES = {
  workdays: [ROW],
  self_reports: [
    { sync_key: KEY, timepoint: 'pre', item: 'fatigue', scale: 'vas100', value: 10 },
    { sync_key: KEY, timepoint: 'post', item: 'fatigue', scale: 'vas100', value: 40 },
    { sync_key: KEY, timepoint: 'post', item: 'dryness', scale: 'vas100', value: 30 },
    { sync_key: KEY, timepoint: 'pre', item: 'effort', scale: 'borg_cr10', value: 2 },
  ],
  recovery_points: [
    { sync_key: KEY, slot: 'R60', recorded_at: '2026-11-27T12:09:00+00:00', minutes_after_end: 66.9, fatigue: 20 },
    { sync_key: KEY, slot: 'R30', recorded_at: '2026-11-27T11:33:00+00:00', minutes_after_end: 30.9, fatigue: 30 },
  ],
  workday_events: [{ sync_key: KEY, seq: 0, t_s: 60, type: 'recreo', note: null }],
  voice_tests: [{ sync_key: KEY, timepoint: 'pre', task: 'vowel', result: { audioRetained: false, cpps: 12 } }],
};

const fakeAuth = (frameRows = []) => {
  const calls = [];
  return {
    calls,
    rest: async (path) => {
      calls.push(path);
      const table = path.split('?')[0];
      return table === 'frames' ? frameRows : TABLES[table] ?? [];
    },
  };
};

describe('workdays read from the database', () => {
  it('reads the five tables once and groups the children by workday', async () => {
    const auth = fakeAuth();
    const list = await listRemoteWorkdays(auth);
    assert.deepEqual(auth.calls.map((p) => p.split('?')[0]).sort(), ['recovery_points', 'self_reports', 'voice_tests', 'workday_events', 'workdays']);
    assert.equal(list.length, 1);
    assert.equal(list[0].row.sync_key, KEY);
    assert.equal(list[0].selfReports.length, 4);
    assert.equal(list[0].recovery.length, 2);
  });

  it('puts the frames back together from their newest complete set of parts', async () => {
    const { header, bytes } = encoded();
    const data = await framesToParts(bytes, { maxChars: 20 });
    assert.ok(data.length > 1);
    const rows = data.map((d, part) => ({ part, parts: data.length, header, data: d, received_at: '2026-11-27T13:00:00Z' }));
    const stale = { part: data.length + 2, parts: data.length + 5, header, data: data[0], received_at: '2026-11-27T12:00:00Z' };
    const got = await loadRemoteFrames(fakeAuth([...rows, stale]), KEY);
    assert.deepEqual(Array.from(got.bytes), Array.from(bytes));
    assert.deepEqual(got.header, header);
    await assert.rejects(loadRemoteFrames(fakeAuth(rows.slice(1)), KEY), /incomplete/);
    assert.equal(await loadRemoteFrames(fakeAuth([]), KEY), null);
  });

  it('builds the record the boards read: declared data from the tables, computed data from the frames', async () => {
    const [entry] = await listRemoteWorkdays(fakeAuth());
    const { header, bytes } = encoded();
    const frames = decodeFrames(header, bytes);
    const w = remoteRecord(entry, header, replayFrames(header, frames));
    assert.equal(w.id, 'S-20261127-080000-P1');
    assert.equal(w.sessionUuid, KEY);
    assert.equal(w.source, 'remote');
    assert.equal(w.units, 'normalized');
    near(w.ownVoiceRefDbfs, 20 * Math.log10(0.04));
    assert.equal('ownVoiceBaseline' in w, false, 'workdays before the stable reference have none');
    const withBaseline = remoteRecord({ ...entry, row: { ...entry.row, own_voice_baseline: { levelDbfs: -28, cvPct: 3 } } }, header, replayFrames(header, frames));
    assert.deepEqual(withBaseline.ownVoiceBaseline, { levelDbfs: -28, cvPct: 3 });
    near(w.durationS, 3000 * DT);
    near(w.phonationS, 2000 * DT);
    assert.ok(w.doses.none > 0 && w.doses.linear > w.doses.none);
    assert.equal(w.f0.p50, 200);
    assert.ok(w.timeline.minutes.length >= 2);
    assert.deepEqual(w.fatigue.pre, 10);
    assert.deepEqual(w.fatigue.post, 40);
    assert.deepEqual(w.fatigue.recovery.map((p) => p.slot), ['R30', 'R60'], 'sorted by time');
    assert.deepEqual(w.fatigue.recovery[0], { slot: 'R30', at: '2026-11-27T11:33:00.000Z', minutes: 30.9, value: 30 });
    assert.deepEqual(w.assessment.vas.dryness, { pre: null, post: 30 });
    assert.deepEqual(w.assessment.effortBorg, { pre: 2, post: null });
    assert.deepEqual(w.assessment.results, [{ timepoint: 'PRE', task: 'VOWEL', audioRetained: false, cpps: 12 }]);
    assert.deepEqual(w.events.filter((e) => e.source === 'docente'), [{ t: 60, type: 'recreo', source: 'docente' }]);
    assert.doesNotThrow(() => validateWorkday({ ...w, source: 'import' }), 'a valid workday record');
  });

  it('a workday without frames still shows its declared data, with nothing computed', async () => {
    const [entry] = await listRemoteWorkdays(fakeAuth());
    const w = remoteRecord(entry, null, null);
    assert.equal(w.doses, null);
    assert.equal(w.timeline, null);
    assert.equal(w.fatigue.post, 40);
    assert.equal(w.durationS, 128);
  });
});

function near(a, b) {
  assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${a} vs ${b}`);
}

describe('remote source of the teacher boards', async () => {
  const { createRemoteSource } = await import('../src/store/remote-workdays.js');
  const { createMemoryFrameStore } = await import('../src/store/frame-store.js');

  async function source({ withFrames = true, teacher = true } = {}) {
    const { header, bytes } = encoded();
    const data = await framesToParts(bytes, { maxChars: 50 });
    const frameRows = withFrames ? data.map((d, part) => ({ part, parts: data.length, header, data: d, received_at: '2026-11-27T13:00:00Z' })) : [];
    const auth = fakeAuth(frameRows);
    const posts = [];
    const rest = auth.rest;
    auth.rest = async (path, init = {}) => {
      if (init.method === 'POST') { posts.push({ path, init }); return []; }
      return rest(path, init);
    };
    const frames = createMemoryFrameStore();
    return { auth, posts, frames, remote: createRemoteSource({ auth, frames, canRead: () => teacher }) };
  }

  it('lists the teacher\'s workdays computed from their frames, downloading each record once', async () => {
    const s = await source();
    const [w] = await s.remote.list();
    assert.equal(w.source, 'remote');
    assert.ok(w.doses.none > 0);
    assert.ok(await s.frames.get(w.id), 'kept on the phone');
    const before = s.auth.calls.filter((p) => p.startsWith('frames')).length;
    await s.remote.list();
    assert.equal(s.auth.calls.filter((p) => p.startsWith('frames')).length, before, 'not downloaded again');
  });

  it('reports its progress while it downloads and rebuilds the workdays', async () => {
    const s = await source();
    const seen = [];
    await s.remote.list({ onProgress: (done, total) => seen.push([done, total]) });
    assert.deepEqual(seen, [[0, 1], [1, 1]]);
  });

  it('lists nothing for other roles and leaves out workdays whose frames have not arrived', async () => {
    assert.deepEqual(await (await source({ teacher: false })).remote.list(), []);
    assert.deepEqual(await (await source({ withFrames: false })).remote.list(), []);
  });

  it('writes a recovery point straight to the database, replacing the one of the same moment', async () => {
    const s = await source();
    const [w] = await s.remote.list();
    await s.remote.saveRecovery(w, { slot: 'R120', at: '2026-11-27T13:10:00.000Z', minutes: 128, value: 15 });
    assert.equal(s.posts[0].path, 'recovery_points?on_conflict=sync_key,slot');
    assert.equal(s.posts[0].init.headers.prefer, 'resolution=merge-duplicates');
    assert.deepEqual(s.posts[0].init.body, { sync_key: KEY, slot: 'R120', recorded_at: '2026-11-27T13:10:00.000Z', minutes_after_end: 128, fatigue: 15 });
  });

  it('gives the frames of a workday for its score', async () => {
    const s = await source();
    const [w] = await s.remote.list();
    const got = await s.remote.loadFrames(w);
    assert.equal(got.header.schema, 'vd-des-frames/1');
    assert.equal(got.frames.phi.length, 3000);
  });
});

describe('remote source: robust and cheap on every render', async () => {
  const { createRemoteSource } = await import('../src/store/remote-workdays.js');
  const { createMemoryFrameStore } = await import('../src/store/frame-store.js');
  const OTHER = '1b6f4f3a-1c2d-4e5f-8a9b-0c1d2e3f4a5b';

  async function twoWorkdays() {
    const { header, bytes } = encoded();
    const data = await framesToParts(bytes, { maxChars: 50 });
    const good = data.map((d, part) => ({ sync_key: KEY, part, parts: data.length, header, data: d, received_at: '2026-11-27T13:00:00Z' }));
    const cut = [{ sync_key: OTHER, part: 0, parts: 2, header, data: data[0], received_at: '2026-11-27T13:00:00Z' }];
    const tables = structuredClone(TABLES);
    tables.workdays.push({ ...ROW, sync_key: OTHER, workday_id: 'S-20261128-080000-P1', started_at: '2026-11-28T11:00:00+00:00' });
    const calls = [];
    const auth = {
      calls,
      rest: async (path) => {
        calls.push(path);
        const table = path.split('?')[0];
        if (table === 'frames') return path.includes(OTHER) ? cut : good.map(({ sync_key, ...r }) => r);
        return tables[table] ?? [];
      },
    };
    return { auth, tables, remote: createRemoteSource({ auth, frames: createMemoryFrameStore(), canRead: () => true }) };
  }

  it('a workday with incomplete frames is left out and counted, the others still show', async () => {
    const s = await twoWorkdays();
    const list = await s.remote.list();
    assert.deepEqual(list.map((w) => w.sessionUuid), [KEY]);
    assert.equal(s.remote.skipped(), 1);
  });

  it('computes each workday once; later renders only re-read the declared data', async () => {
    const s = await twoWorkdays();
    const [first] = await s.remote.list();
    s.tables.recovery_points.push({ sync_key: KEY, slot: 'R120', recorded_at: '2026-11-27T13:05:00+00:00', minutes_after_end: 125, fatigue: 12 });
    s.tables.self_reports.find((r) => r.item === 'fatigue' && r.timepoint === 'post').value = 45;
    const [second] = await s.remote.list();
    assert.equal(second.timeline, first.timeline, 'the computed part is reused');
    assert.equal(second.fatigue.post, 45);
    assert.deepEqual(second.fatigue.recovery.map((p) => p.slot), ['R30', 'R60', 'R120']);
  });

  it('does no work for workdays that are already on the phone', async () => {
    const s = await twoWorkdays();
    const list = await s.remote.list({ except: new Set([KEY, OTHER]) });
    assert.deepEqual(list, []);
    assert.ok(!s.auth.calls.some((p) => p.startsWith('frames')));
  });
});

describe('remote source: hers and the analyst\'s, and nothing left after sign-out', async () => {
  const { createRemoteSource } = await import('../src/store/remote-workdays.js');
  const { createMemoryFrameStore } = await import('../src/store/frame-store.js');

  async function source(myParticipant) {
    const { header, bytes } = encoded();
    const data = await framesToParts(bytes, { maxChars: 50 });
    const frames = createMemoryFrameStore();
    const auth = fakeAuth(data.map((d, part) => ({ part, parts: data.length, header, data: d, received_at: '2026-11-27T13:00:00Z' })));
    return { frames, remote: createRemoteSource({ auth, frames, canRead: () => true, myParticipant }) };
  }

  it('marks her own workdays, so only she may add her recovery', async () => {
    assert.equal((await (await source(() => 'P1')).remote.list())[0].mine, true);
    assert.equal((await (await source(() => null)).remote.list())[0].mine, false, 'an analyst reads it only');
  });

  it('forgets on sign-out the frames it downloaded', async () => {
    const s = await source(() => 'P1');
    const [w] = await s.remote.list();
    assert.ok(await s.frames.get(w.id));
    await s.remote.forget();
    assert.equal(await s.frames.get(w.id), null);
  });
});
