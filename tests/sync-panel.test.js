// Upload panel of the signed-in teacher (odd/tasks/base-por-roles.md, T3, S1, S6), on a minimal
// fake DOM: the upload follows the consent in the database, and a phone opened offline still
// queues what the teacher saves when she had already accepted on this device.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createSyncPanel } from '../src/ui/sync-panel.js';
import { createMemoryOutbox } from '../src/store/outbox.js';
import { createMemoryRepository } from '../src/store/workday-repository.js';
import { CONSENT_VERSION } from '../src/store/sync-settings.js';

function fakeDom() {
  const els = new Map();
  const el = () => {
    const listeners = {};
    return { textContent: '', dataset: {}, hidden: false, checked: false, disabled: false, listeners,
      addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); } };
  };
  return { $: (id) => { if (!els.has(id)) els.set(id, el()); return els.get(id); }, els };
}
function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
const fakeWin = () => {
  const listeners = {};
  return { listeners, confirm: () => true, addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); } };
};

const TEACHER = { signedIn: true, roles: ['teacher'], teacher: { participantId: 'P1', schoolId: 'E1' }, directorSchools: [], analyst: null };
const ACCEPTED = { version: CONSENT_VERSION, accepted_at: '2026-11-28T10:00:00Z', withdrawn_at: null };
const offline = () => { throw Object.assign(new Error('offline'), { code: 'network' }); };

function setup({ consents = () => [ACCEPTED], storage = memoryStorage() } = {}) {
  const dom = fakeDom();
  const outbox = createMemoryOutbox();
  const calls = [];
  const state = { consents };
  const auth = {
    rest: async (path, init = {}) => {
      calls.push({ path, method: init.method ?? 'GET', body: init.body });
      if (path.startsWith('consents?select')) return state.consents();
      if (path.startsWith('rpc/')) return 1;
      return [];
    },
  };
  const win = fakeWin();
  const timers = { setInterval: () => 0, clearInterval: () => {} };
  const panel = createSyncPanel({ $: dom.$, outbox, repository: createMemoryRepository(), auth, storage, win, timers });
  return { panel, dom, outbox, calls, state, storage, win };
}

describe('upload panel of the signed-in teacher', () => {
  it('uploads only for a teacher with an active consent', async () => {
    const s = setup();
    assert.equal(s.panel.isQueueing(), false, 'signed out');
    await s.panel.setAccess(TEACHER);
    assert.equal(s.panel.isEnabled(), true);
    assert.equal(s.panel.isQueueing(), true);
    await s.panel.setAccess({ ...TEACHER, roles: ['director'], teacher: null, directorSchools: ['E1'] });
    assert.equal(s.panel.isEnabled(), false);
    assert.equal(s.panel.isQueueing(), false);
    const none = setup({ consents: () => [] });
    await none.panel.setAccess(TEACHER);
    assert.equal(none.panel.isQueueing(), false);
  });

  it('opened offline after accepting on this device, it keeps queueing and starts sending when online', async () => {
    const storage = memoryStorage();
    const first = setup({ storage });
    await first.panel.setAccess(TEACHER); // accepted and confirmed online once
    const s = setup({ storage, consents: offline });
    await s.panel.setAccess(null); // the session could not even be refreshed offline
    assert.equal(s.panel.isQueueing(), true, 'saves go to the queue');
    assert.equal(s.panel.isEnabled(), false, 'nothing is sent yet');
    assert.match(s.dom.$('sync-status').textContent, /Sin conexión/);
    s.state.consents = () => [ACCEPTED];
    await s.panel.setAccess(TEACHER); // back online
    assert.equal(s.panel.isEnabled(), true);
  });

  it('forgets the remembered consent when the database says there is none, on withdrawal and on sign-out', async () => {
    const storage = memoryStorage();
    const a = setup({ storage });
    await a.panel.setAccess(TEACHER);
    const b = setup({ storage, consents: () => [] });
    await b.panel.setAccess(TEACHER);
    assert.equal(b.panel.isQueueing(), false);
    const c = setup({ storage, consents: offline });
    await c.panel.setAccess(null);
    assert.equal(c.panel.isQueueing(), false, 'nothing remembered any more');

    const d = setup({ storage });
    await d.panel.setAccess(TEACHER);
    d.state.consents = () => [];
    d.dom.$('sync-enabled').checked = false;
    for (const fn of d.dom.$('sync-enabled').listeners.change) await fn({ target: d.dom.$('sync-enabled') });
    assert.ok(d.calls.some((c) => c.method === 'PATCH'), 'withdrawn in the database');
    assert.equal(d.panel.isQueueing(), false);

    const e = setup({ storage });
    await e.panel.setAccess(TEACHER);
    await e.panel.signedOut();
    assert.equal(e.panel.isQueueing(), false);
  });

  it('accepting again puts back in the queue what was rejected meanwhile', async () => {
    const s = setup({ consents: () => [] });
    await s.panel.setAccess(TEACHER);
    await s.outbox.put({ key: 'K1', workdayId: 'S-1', rev: 'r1', state: 'rejected', attempts: 3, nextAttemptAt: 0, enqueuedAt: 0, lastError: 'no current consent', record: {} });
    s.state.consents = () => [ACCEPTED];
    s.dom.$('sync-enabled').checked = true;
    for (const fn of s.dom.$('sync-enabled').listeners.change) await fn({ target: s.dom.$('sync-enabled') });
    assert.ok(s.calls.some((c) => c.method === 'POST' && c.path === 'consents'));
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(s.calls.some((c) => c.path === 'rpc/submit_workday'), 'sent again once accepted');
    assert.deepEqual(await s.outbox.list(), []);
  });
});
