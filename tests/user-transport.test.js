// Upload as the signed-in teacher (odd/tasks/base-por-roles.md, T3, S6): the workday and its frame
// parts go to public.submit_workday and public.submit_frames with her session, and the sync
// service builds the vd-des-upload/2 payload from the queued record.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { AuthError } from '../src/auth/supabase-auth.js';
import { createUserTransport } from '../src/store/user-transport.js';
import { createMemoryOutbox } from '../src/store/outbox.js';
import { createMemoryRepository } from '../src/store/workday-repository.js';
import { createSyncService } from '../src/store/sync-service.js';
import { toUploadPayload } from '../src/store/upload-contract.js';

const authWith = (answer) => {
  const calls = [];
  return { calls, rest: async (path, init) => { calls.push({ path, init }); return answer(path); } };
};
const fail = (error) => () => { throw error; };

describe('transport as the signed-in teacher', () => {
  it('calls the upload functions with the payload', async () => {
    const auth = authWith(() => 1);
    const t = createUserTransport({ auth });
    assert.deepEqual(await t.send({ format: 'vd-des-upload/2' }), { accepted: true });
    await t.sendFrames({ format: 'vd-des-frames-part/1' });
    assert.deepEqual(auth.calls.map((c) => [c.path, c.init.method, c.init.body]), [
      ['rpc/submit_workday', 'POST', { payload: { format: 'vd-des-upload/2' } }],
      ['rpc/submit_frames', 'POST', { payload: { format: 'vd-des-frames-part/1' } }],
    ]);
  });

  it('retries what can succeed later and stops on what never will', async () => {
    const outcome = async (error) => {
      try {
        await createUserTransport({ auth: authWith(fail(error)) }).send({});
        return 'ok';
      } catch (e) {
        return `${e.permanent ? 'permanent' : 'retry'}:${e.code}`;
      }
    };
    assert.equal(await outcome(new AuthError('network')), 'retry:network');
    assert.equal(await outcome(Object.assign(new AuthError('expired'), { status: 401 })), 'retry:signin');
    assert.equal(await outcome(Object.assign(new AuthError('server'), { status: 503 })), 'retry:server_error');
    assert.equal(await outcome(Object.assign(new AuthError('server'), { status: 425, pgCode: 'PT425' })), 'retry:not_yet');
    assert.equal(await outcome(Object.assign(new AuthError('server'), { status: 429 })), 'retry:rate_limited');
    assert.equal(await outcome(Object.assign(new AuthError('server'), { status: 403, pgCode: 'PT403' })), 'permanent:forbidden');
    assert.equal(await outcome(Object.assign(new AuthError('server'), { status: 400, pgCode: '22023' })), 'permanent:invalid');
  });
});

describe('sync service with the vd-des-upload/2 payload', () => {
  it('sends the payload built from the queued record, computed results only in the Dirección cache', async () => {
    const sent = [];
    const transport = { send: async (p) => { sent.push(p); return { accepted: true }; } };
    const outbox = createMemoryOutbox();
    const record = {
      schema: 'vd-des-workday/1', id: 'S-1', participantId: 'P1', schoolId: 'E1', classroom: '2B', date: '2026-11-27', startedAt: '2026-11-27T11:00:00.000Z',
      durationS: 60, phonationS: 30, doses: { none: 1 }, fatigue: { pre: 10, post: 20 }, events: [], source: 'live', algorithmVersion: '0.9.0',
    };
    await outbox.put({ key: 'S-1', workdayId: 'S-1', rev: 'r1', state: 'pending', attempts: 0, nextAttemptAt: 0, enqueuedAt: 0, lastError: null, record });
    const service = createSyncService({ transport, outbox, repository: createMemoryRepository(), buildPayload: toUploadPayload, purgeAfterSync: false, now: () => new Date(1000) });
    const r = await service.flush();
    assert.equal(r.sent, 1);
    assert.equal(sent[0].format, 'vd-des-upload/2');
    const { metrics, ...measured } = sent[0];
    assert.ok(!JSON.stringify(measured).includes('doses'));
    assert.deepEqual(metrics.doses, { none: 1 });
    assert.deepEqual(await outbox.list(), []);
  });
});
