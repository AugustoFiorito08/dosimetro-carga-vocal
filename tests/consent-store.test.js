// The teacher's consent kept in the database (odd/tasks/base-por-roles.md, T3, S6): ticking the box
// accepts the current version, unticking withdraws it, and the upload runs only while it is active.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { CONSENT_VERSION } from '../src/store/sync-settings.js';
import { acceptConsent, activeConsent, loadConsents, withdrawConsent } from '../src/store/consent-store.js';

const fakeAuth = (answer = () => []) => {
  const calls = [];
  return { calls, rest: async (path, init = {}) => { calls.push({ path, method: init.method ?? 'GET', body: init.body }); return answer(path); } };
};

describe('consent in the database', () => {
  it('the version the app shows is the one the database requires for uploads', () => {
    assert.equal(CONSENT_VERSION, 'vd-consent-datos-v3');
  });

  it('only an acceptance of the current version, not withdrawn, is active', () => {
    assert.equal(activeConsent([]), null);
    assert.equal(activeConsent([{ version: 'vd-consent-datos-v2', accepted_at: '2026-11-01', withdrawn_at: null }]), null);
    assert.equal(activeConsent([{ version: CONSENT_VERSION, accepted_at: '2026-11-01', withdrawn_at: '2026-11-02' }]), null);
    const row = { version: CONSENT_VERSION, accepted_at: '2026-11-03', withdrawn_at: null };
    assert.equal(activeConsent([{ version: CONSENT_VERSION, accepted_at: '2026-11-01', withdrawn_at: '2026-11-02' }, row]), row);
  });

  it('reads, accepts and withdraws the teacher\'s own consent', async () => {
    const auth = fakeAuth();
    await loadConsents(auth);
    await acceptConsent(auth, 'P1');
    await withdrawConsent(auth, 'P1', new Date('2026-11-28T12:00:00Z'));
    assert.deepEqual(auth.calls, [
      { path: 'consents?select=version,accepted_at,withdrawn_at&order=accepted_at.desc', method: 'GET', body: undefined },
      { path: 'consents', method: 'POST', body: { participant_id: 'P1', version: CONSENT_VERSION } },
      { path: 'consents?participant_id=eq.P1&withdrawn_at=is.null', method: 'PATCH', body: { withdrawn_at: '2026-11-28T12:00:00.000Z' } },
    ]);
  });
});
