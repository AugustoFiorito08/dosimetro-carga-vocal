// Stable own-voice reference (odd/tasks/linea-base-a0.md, T2, S4, S5, S7): three readings at
// enrolment, the median A0, how much the readings agree, and a store per teacher code that only
// gives it back for the same installation and microphone.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  BASELINE_READINGS, buildBaseline, baselineMatches, createBaselineStore, installationId, microphoneKey,
} from '../src/store/voice-baseline.js';

const toDb = (rms) => 20 * Math.log10(rms);
const reading = (rms, extra = {}) => ({
  method: 'connected_speech', textId: 'viento-norte-sol-v1', rms, levelDbfs: toDb(rms),
  p10Dbfs: toDb(rms) - 4, p25Dbfs: toDb(rms) - 2, p50Dbfs: toDb(rms), p75Dbfs: toDb(rms) + 1, p90Dbfs: toDb(rms) + 2,
  durationS: 30, validS: 20, ...extra,
});
const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), data };
};
const where = { participantId: 'P-0421', deviceId: 'dev-12345678', microphone: 'Headset USB' };
const at = '2026-12-02T12:00:00.000Z';

describe('stable reference from the enrolment readings', () => {
  it('takes three readings and keeps the median A0, its level, CV and spread', () => {
    assert.equal(BASELINE_READINGS, 3);
    const b = buildBaseline({ ...where, readings: [reading(0.02), reading(0.04), reading(0.025)], createdAt: at });
    assert.equal(b.a0Rms, 0.025);
    assert.equal(b.levelDbfs, toDb(0.025));
    const mean = (0.02 + 0.04 + 0.025) / 3;
    const sd = Math.sqrt(((0.02 - mean) ** 2 + (0.04 - mean) ** 2 + (0.025 - mean) ** 2) / 2);
    assert.ok(Math.abs(b.cvPct - (100 * sd) / mean) < 1e-9);
    assert.ok(Math.abs(b.spreadDb - (toDb(0.04) - toDb(0.02))) < 1e-9);
    assert.deepEqual([b.participantId, b.deviceId, b.microphone, b.createdAt], [where.participantId, where.deviceId, microphoneKey(where.microphone), at]);
  });

  it('keeps level statistics of each reading, never audio and never the raw RMS of a reading', () => {
    const b = buildBaseline({ ...where, readings: [reading(0.02), reading(0.04), reading(0.025)], createdAt: at });
    assert.equal(b.readings.length, 3);
    assert.deepEqual(Object.keys(b.readings[0]).sort(), ['durationS', 'method', 'p10Dbfs', 'p25Dbfs', 'p50Dbfs', 'p75Dbfs', 'p90Dbfs', 'textId', 'validS']);
    assert.ok(!JSON.stringify(b).includes('audio'));
  });

  it('refuses another number of readings or a reading without A0', () => {
    assert.throws(() => buildBaseline({ ...where, readings: [reading(0.02), reading(0.03)], createdAt: at }), /3 readings/);
    assert.throws(() => buildBaseline({ ...where, readings: [reading(0.02), reading(0.03), reading(0)], createdAt: at }), /A0/);
  });

  it('keeps a key of the microphone label, never the label: it can carry a person\'s name', () => {
    const b = buildBaseline({ ...where, microphone: 'AirPods de María', readings: [reading(0.02), reading(0.04), reading(0.025)], createdAt: at });
    assert.match(b.microphone, /^mic-[0-9a-f]{8}$/);
    assert.ok(!JSON.stringify(b).includes('María'));
    assert.equal(microphoneKey('AirPods de María'), b.microphone);
    assert.notEqual(microphoneKey('Built-in'), b.microphone);
    assert.equal(baselineMatches(b, { ...where, microphone: 'AirPods de María' }), true);
  });

  it('matches only the same teacher code, installation and microphone', () => {
    const b = buildBaseline({ ...where, readings: [reading(0.02), reading(0.04), reading(0.025)], createdAt: at });
    assert.equal(baselineMatches(b, where), true);
    assert.equal(baselineMatches(b, { ...where, participantId: 'P-0422' }), false);
    assert.equal(baselineMatches(b, { ...where, deviceId: 'dev-other-1' }), false, 'another phone');
    assert.equal(baselineMatches(b, { ...where, microphone: 'Built-in' }), false, 'another headset');
    assert.equal(baselineMatches(null, where), false);
  });
});

describe('installation id and the store on the phone', () => {
  it('the installation id is random, kept, and fits the workday pattern', () => {
    const storage = memory();
    const first = installationId(storage);
    assert.match(first, /^[A-Za-z0-9_-]{8,64}$/);
    assert.equal(installationId(storage), first);
    assert.notEqual(installationId(memory()), first);
  });

  it('gives back the latest baseline of that code for this installation and microphone', () => {
    const storage = memory();
    const store = createBaselineStore({ storage });
    const old = buildBaseline({ ...where, readings: [reading(0.02), reading(0.02), reading(0.02)], createdAt: '2026-11-01T12:00:00.000Z' });
    const now = buildBaseline({ ...where, readings: [reading(0.03), reading(0.03), reading(0.03)], createdAt: at });
    const otherMic = buildBaseline({ ...where, microphone: 'Built-in', readings: [reading(0.05), reading(0.05), reading(0.05)], createdAt: '2026-12-03T12:00:00.000Z' });
    store.save(old);
    store.save(now);
    store.save(otherMic);
    assert.equal(store.current(where).a0Rms, 0.03);
    assert.equal(store.current({ ...where, microphone: 'Built-in' }).a0Rms, 0.05);
    assert.equal(store.current({ ...where, participantId: 'P-9999' }), null);
    assert.equal(createBaselineStore({ storage }).current(where).a0Rms, 0.03, 'survives a reload');
  });

  it('ignores a damaged entry; with storage blocked it keeps the id and the baseline for this session', async () => {
    const storage = memory();
    storage.setItem('dosimetro.voice-baselines', '{"P-0421":[{"a0Rms":"x"}]}');
    assert.equal(createBaselineStore({ storage }).current(where), null);
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    assert.equal(installationId(blocked), installationId(blocked), 'the same id during the session');
    const store = createBaselineStore({ storage: blocked });
    await store.save(buildBaseline({ ...where, readings: [reading(0.02), reading(0.02), reading(0.02)], createdAt: at }));
    assert.equal(store.current(where).a0Rms, 0.02, 'usable in this session, so the workday can start');
    const none = createBaselineStore({ storage: null });
    await none.save(buildBaseline({ ...where, readings: [reading(0.03), reading(0.03), reading(0.03)], createdAt: at }));
    assert.equal(none.current(where).a0Rms, 0.03);
  });
});

describe('the stable reference in the database', () => {
  const fakeAuth = () => {
    const calls = [];
    let fail = null;
    return {
      calls,
      failWith: (e) => { fail = e; },
      rest: async (path, init = {}) => {
        calls.push({ path, method: init.method ?? 'GET', body: init.body, headers: init.headers });
        if (fail) throw fail;
        return [];
      },
    };
  };
  const baseline = () => buildBaseline({ ...where, readings: [reading(0.02), reading(0.04), reading(0.025)], createdAt: at });

  it('the signed-in teacher sends her own once, insert-only, with level statistics and keys only', async () => {
    const auth = fakeAuth();
    const store = createBaselineStore({ storage: memory(), auth, signedInAs: () => 'P-0421' });
    assert.deepEqual(await store.save(baseline()), { remote: 'saved' });
    const [post] = auth.calls;
    assert.equal(post.method, 'POST');
    assert.equal(post.path, 'voice_baselines?on_conflict=participant_id,device_id,microphone,created_at');
    assert.equal(post.headers.prefer, 'resolution=ignore-duplicates');
    assert.deepEqual(Object.keys(post.body).sort(), ['a0_rms', 'created_at', 'cv_pct', 'device_id', 'level_dbfs', 'microphone', 'participant_id', 'readings', 'spread_db']);
    assert.equal(post.body.microphone, microphoneKey(where.microphone));
    assert.equal(post.body.a0_rms, 0.025);
  });

  it('offline it stays pending on the phone and goes up on the next flush', async () => {
    const auth = fakeAuth();
    const storage = memory();
    const store = createBaselineStore({ storage, auth, signedInAs: () => 'P-0421' });
    auth.failWith(Object.assign(new Error('offline'), { code: 'network' }));
    assert.deepEqual(await store.save(baseline()), { remote: 'pending' });
    assert.equal(store.current(where).a0Rms, 0.025, 'usable at once');
    auth.failWith(null);
    assert.equal(await store.flush('P-0421'), 1);
    assert.equal(await store.flush('P-0421'), 0, 'sent once');
    assert.equal(auth.calls.filter((c) => c.method === 'POST').length, 2);
  });

  it('another code, or nobody signed in, keeps it on the phone only', async () => {
    const auth = fakeAuth();
    const store = createBaselineStore({ storage: memory(), auth, signedInAs: () => 'P-9999' });
    assert.deepEqual(await store.save(baseline()), { remote: 'local' });
    assert.equal(await store.flush('P-0421'), 0);
    assert.deepEqual(auth.calls, []);
    assert.deepEqual(await createBaselineStore({ storage: memory() }).save(baseline()), { remote: 'local' });
  });
});
