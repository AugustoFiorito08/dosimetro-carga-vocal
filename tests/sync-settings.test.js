import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createMemoryRepository } from '../src/store/workday-repository.js';
import { createMemoryOutbox } from '../src/store/outbox.js';
import { createSyncingRepository } from '../src/store/sync-service.js';
import { LEGACY_SYNC_SETTINGS_KEY, createOptInRepository, forgetLegacySyncSettings, isSecretKey } from '../src/store/sync-settings.js';
import { buildWorkday } from '../src/store/workday.js';
import { createScoreSeries } from '../src/ui/score-series.js';


const jwt = (payload) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'signature'].join('.');

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
    data,
  };
}

function workday({ source = 'live' } = {}) {
  const series = createScoreSeries();
  series.push({ t: 0, dt: 60, phi: 1, f0: 180, level: 80, h: 1, doses: { none: 60, linear: 60, power: 60, exponential: 60, saturating: 60 }, distanceDose: null });
  const load = {
    h: 1, units: 'relative', ownVoiceReferenceDbfs: null, params: { beta: 1 / 300 },
    doses: { none: 60, linear: 60, power: 60, exponential: 60, saturating: 60 },
    conventionalDoses: { time: 60, cycle: 10800 }, distanceDose: null,
    metrics: { totalTime: 60, phonationTime: 60, nonPhonationTime: 0, timeByCategory: { attributed: 60, uncertain: 0 } },
  };
  const meta = { participantId: 'P-0421', schoolId: 'E-25', classroom: '2B', fatiguePre: null, fatiguePost: null, events: [] };
  return buildWorkday({ meta, load, series, startedAt: new Date(2026, 10, 23, 8, 0, 0), algorithmVersion: '0.8.0', source });
}

describe('what is left of the device sync settings', () => {
  it('refuses secret keys: they must never reach a device', () => {
    assert.equal(isSecretKey('sb_secret_abcdefghijklmnop'), true);
    assert.equal(isSecretKey(jwt({ role: 'service_role' })), true);
    assert.equal(isSecretKey(jwt({ role: 'anon' })), false);
    assert.equal(isSecretKey('sb_publishable_abcdefghijklmnop'), false);
  });

  it('removes the 0.9.0 settings, upload token included, and survives unavailable storage', () => {
    const storage = memoryStorage({ [LEGACY_SYNC_SETTINGS_KEY]: JSON.stringify({ uploadToken: 'x' }) });
    assert.equal(forgetLegacySyncSettings(storage), true);
    assert.equal(storage.getItem(LEGACY_SYNC_SETTINGS_KEY), null);
    assert.equal(forgetLegacySyncSettings(storage), false);
    assert.equal(forgetLegacySyncSettings({ getItem() { throw new Error('blocked'); } }), false);
  });
});

describe('createOptInRepository', () => {
  function setup(enabled) {
    const repository = createMemoryRepository();
    const outbox = createMemoryOutbox();
    const syncing = createSyncingRepository(repository, outbox);
    const state = { enabled };
    return { repository, outbox, state, gated: createOptInRepository({ repository, syncingRepository: syncing, isEnabled: () => state.enabled }) };
  }

  it('queues nothing while the sync is off: nothing leaves the browser without opt-in', async () => {
    const { gated, outbox, repository } = setup(false);
    const w = workday();
    await gated.save(w);
    assert.equal((await repository.list()).length, 1);
    assert.deepEqual(await outbox.list(), []);
  });

  it('queues saved live workdays once the sync is on', async () => {
    const { gated, outbox } = setup(true);
    await gated.save(workday());
    assert.equal((await outbox.list()).length, 1);
  });

  it('still cancels queued sends when a workday is removed with the sync off', async () => {
    const { gated, outbox, state } = setup(true);
    const w = workday();
    await gated.save(w);
    state.enabled = false;
    await gated.remove(w.id);
    assert.deepEqual(await outbox.list(), []);
  });
});
