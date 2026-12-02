// Weekly schedules kept on the phone and in the database (odd/tasks/horario-semanal.md, T3, S4).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { SCHEDULES_KEY, createScheduleStore } from '../src/store/schedule-store.js';
import { sameEveryDay } from '../src/store/schedule.js';

function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
const MON = { start: '08:00', end: '12:00', breaks: [{ start: '10:00', end: '10:15' }] };
const SCHEDULE = { validFrom: '2026-11-30', days: sameEveryDay(MON) };

function fakeAuth({ remote = [], fail = null } = {}) {
  const calls = [];
  return {
    calls,
    remote,
    rest: async (path, init = {}) => {
      calls.push({ path, method: init.method ?? 'GET', body: init.body, headers: init.headers });
      if (fail) throw fail;
      if (init.method === 'POST') {
        const i = remote.findIndex((r) => r.valid_from === init.body.valid_from);
        if (i >= 0) remote.splice(i, 1);
        remote.push({ valid_from: init.body.valid_from, days: init.body.days });
        return [];
      }
      return path.startsWith('schedules?select') ? [...remote].sort((a, b) => (a.valid_from < b.valid_from ? 1 : -1)) : [];
    },
  };
}

describe('schedule store', () => {
  it('keeps the schedules of a teacher code on the phone, newest first, one per date', async () => {
    const store = createScheduleStore({ storage: memoryStorage(), auth: null, signedInAs: () => null });
    await store.save('P1', SCHEDULE);
    await store.save('P1', { validFrom: '2026-03-01', days: sameEveryDay(null) });
    await store.save('P1', { ...SCHEDULE, days: { ...SCHEDULE.days, fri: null } });
    const list = await store.list('P1');
    assert.deepEqual(list.map((s) => s.validFrom), ['2026-11-30', '2026-03-01']);
    assert.equal(list[0].days.fri, null, 'replaced');
    assert.deepEqual(await store.list('P2'), []);
  });

  it('refuses an invalid schedule before keeping anything', async () => {
    const storage = memoryStorage();
    const store = createScheduleStore({ storage, auth: null, signedInAs: () => null });
    await assert.rejects(store.save('P1', { validFrom: '2026-11-30', days: { mon: { start: '12:00', end: '08:00', breaks: [] } } }), RangeError);
    assert.equal(storage.getItem(SCHEDULES_KEY), null);
  });

  it('signed in as that teacher, it also writes the database and reads it back', async () => {
    const remote = [{ valid_from: '2026-03-01', days: sameEveryDay(null) }];
    const auth = fakeAuth({ remote });
    const store = createScheduleStore({ storage: memoryStorage(), auth, signedInAs: () => 'P1' });
    const r = await store.save('P1', SCHEDULE);
    assert.equal(r.remote, 'saved');
    const post = auth.calls.find((c) => c.method === 'POST');
    assert.equal(post.path, 'schedules?on_conflict=participant_id,valid_from');
    assert.equal(post.headers.prefer, 'resolution=merge-duplicates');
    assert.deepEqual(post.body, { participant_id: 'P1', valid_from: '2026-11-30', days: SCHEDULE.days });
    const list = await store.list('P1');
    assert.deepEqual(list.map((s) => s.validFrom), ['2026-11-30', '2026-03-01'], 'the database one joins the phone ones');
  });

  it('offline or without consent the schedule stays on the phone and goes up on the next read', async () => {
    const storage = memoryStorage();
    const offline = createScheduleStore({ storage, auth: fakeAuth({ fail: Object.assign(new Error('x'), { code: 'network' }) }), signedInAs: () => 'P1' });
    assert.equal((await offline.save('P1', SCHEDULE)).remote, 'pending');
    assert.deepEqual((await offline.list('P1')).map((s) => s.validFrom), ['2026-11-30'], 'the phone copy when offline');
    const auth = fakeAuth({ remote: [] });
    const online = createScheduleStore({ storage, auth, signedInAs: () => 'P1' });
    await online.list('P1');
    assert.ok(auth.calls.some((c) => c.method === 'POST' && c.body.valid_from === '2026-11-30'), 'sent once back online');
  });

  it('another teacher\'s code is never written to the database', async () => {
    const auth = fakeAuth();
    const store = createScheduleStore({ storage: memoryStorage(), auth, signedInAs: () => 'P9' });
    assert.equal((await store.save('P1', SCHEDULE)).remote, 'local');
    assert.ok(!auth.calls.some((c) => c.method === 'POST'));
  });
});

describe('schedule store: reading others and following the database', () => {
  it('an analyst reads a teacher\'s schedule from the database without keeping or writing it', async () => {
    const remote = [{ valid_from: '2026-11-30', days: sameEveryDay(MON) }];
    const auth = fakeAuth({ remote });
    const storage = memoryStorage();
    const store = createScheduleStore({ storage, auth, signedInAs: () => null, signedIn: () => true });
    assert.deepEqual((await store.list('P1')).map((s) => s.validFrom), ['2026-11-30']);
    assert.ok(!auth.calls.some((c) => c.method === 'POST'));
    assert.equal(storage.getItem(SCHEDULES_KEY), null, 'nothing kept on the analyst device');
  });

  it('her schedule deleted in the database stops showing from the phone copy', async () => {
    const storage = memoryStorage();
    const auth = fakeAuth({ remote: [] });
    const store = createScheduleStore({ storage, auth, signedInAs: () => 'P1' });
    await store.save('P1', SCHEDULE); // saved and sent
    assert.equal((await store.list('P1')).length, 1);
    auth.remote.splice(0); // deleted in the database (for instance by a withdrawal)
    assert.deepEqual(await store.list('P1'), [], 'the database no longer has it');
  });
});

describe('schedule store: a schedule saved on this device while signed in with another account', () => {
  it('shows it next to the database ones (an analyst testing a teacher code)', async () => {
    const auth = fakeAuth({ remote: [] });
    const store = createScheduleStore({ storage: memoryStorage(), auth, signedInAs: () => null, signedIn: () => true });
    assert.equal((await store.save('P-PRUEBA', SCHEDULE)).remote, 'local');
    assert.deepEqual((await store.list('P-PRUEBA')).map((s) => s.validFrom), ['2026-11-30']);
  });
});
