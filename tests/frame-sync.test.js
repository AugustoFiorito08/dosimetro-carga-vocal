// Sending the primary frames to Supabase in parts (odd/tasks/tramas-primarias.md, T4, S3, S7).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { CATEGORIES } from '../src/dsp/frame-classifier.js';
import { createFrameLog } from '../src/store/frame-record.js';
import { FRAME_PART_FORMAT, buildFrameParts, validateFramePart } from '../src/store/frame-sync.js';
import { createMemoryFrameStore } from '../src/store/frame-store.js';
import { createMemoryOutbox } from '../src/store/outbox.js';
import { createMemoryRepository } from '../src/store/workday-repository.js';
import { createSyncService, createSyncingRepository, enqueueFrames } from '../src/store/sync-service.js';

const DT = 2048 / 48000;
const KEY = 'S-20261127-080000-P-1';

function frameEntry(workdayId = KEY, n = 4000) {
  const log = createFrameLog({ sampleRate: 48000, frameSize: 2048, pressureScale: { mode: 'own_voice', a0Rms: 0.05 }, referencePressure: 1, units: 'normalized', algorithmVersion: 'test' });
  for (let i = 0; i < n; i++) {
    log.push({ dt: DT, rms: 0.01 + ((i * 7919) % 997) / 20000, f0: 150 + ((i * 31) % 97), snrDb: 20 + (i % 13), V: 1, W: 1, Q: 1, phi: i % 4 ? 1 : 0, category: CATEGORIES.ATTRIBUTED }, i * DT);
  }
  return { workdayId, ...log.encode() };
}

describe('frame part contract (vd-des-frames-part/1)', () => {
  it('splits a record in ordered parts that carry the header and the sync key', async () => {
    const parts = await buildFrameParts(frameEntry(), KEY, { maxChars: 2000 });
    assert.ok(parts.length > 1);
    parts.forEach((p, i) => {
      assert.equal(p.format, FRAME_PART_FORMAT);
      assert.equal(p.syncKey, KEY);
      assert.equal(p.part, i);
      assert.equal(p.parts, parts.length);
      assert.equal(p.header.frameCount, 4000);
      assert.doesNotThrow(() => validateFramePart(p));
    });
  });

  it('rejects a broken part', async () => {
    const [p] = await buildFrameParts(frameEntry(), KEY);
    for (const bad of [{ ...p, format: 'x' }, { ...p, part: 1, parts: 1 }, { ...p, data: 'not base64!' }, { ...p, data: '' }, { ...p, syncKey: '' }, { ...p, extra: 1 }, { ...p, header: { ...p.header, schema: 'x' } }]) {
      assert.throws(() => validateFramePart(bad), RangeError);
    }
  });
});

/** Service over memory adapters; the transport records workdays and frame parts in order. */
function setup({ failFramePart = null } = {}) {
  let clock = Date.UTC(2026, 10, 27, 12);
  const now = () => new Date(clock);
  const sent = [];
  const transport = {
    async send(payload) { sent.push(['workday', payload.workdays[0].id]); },
    async sendFrames(part) {
      if (failFramePart !== null && part.part === failFramePart) {
        failFramePart = null;
        throw Object.assign(new Error('503'), { permanent: false });
      }
      sent.push(['frames', part.part]);
    },
  };
  const outbox = createMemoryOutbox();
  const repository = createMemoryRepository();
  const frames = createMemoryFrameStore();
  const service = createSyncService({ transport, outbox, repository, frames, now, random: () => 0.5, baseDelayMs: 1000, maxDelayMs: 1000, framePartChars: 2000 });
  return { service, outbox, repository, frames, sent, advance: (ms) => { clock += ms; }, now };
}

const workdayItem = (now) => ({
  key: KEY, workdayId: KEY, rev: 'r1', state: 'pending', attempts: 0, nextAttemptAt: now().getTime(), enqueuedAt: now().toISOString(), lastError: null,
  record: { schema: 'vd-des-workday/1', id: KEY, participantId: 'P-1', schoolId: 'E-1', classroom: '1A', date: '2026-11-27', durationS: 1, phonationS: 1, source: 'live', fatigue: { pre: null, post: null }, events: [] },
});

describe('sync service: frames after their workday, resumable by part', () => {
  it('sends the workday first, then every part in order, and purges the local frames', async () => {
    const s = setup();
    await s.frames.put(frameEntry());
    await s.outbox.put(workdayItem(s.now));
    await enqueueFrames(s.outbox, { workdayId: KEY, syncKey: KEY, now: s.now });
    const r = await s.service.flush();
    const parts = s.sent.filter(([k]) => k === 'frames').map(([, p]) => p);
    assert.deepEqual(s.sent[0], ['workday', KEY]);
    assert.ok(parts.length > 1);
    assert.deepEqual(parts, parts.map((_, i) => i));
    assert.equal(r.sent, 2);
    assert.deepEqual(await s.outbox.list(), []);
    assert.equal(await s.frames.get(KEY), null);
  });

  it('frames queued while their workday is being sent go in the same flush', async () => {
    const s = setup();
    await s.frames.put(frameEntry());
    await s.outbox.put(workdayItem(s.now));
    const first = s.service.flush(); // the workday run starts
    await enqueueFrames(s.outbox, { workdayId: KEY, syncKey: KEY, now: s.now });
    const second = s.service.flush(); // during that run
    assert.equal(second, first, 'concurrent calls share the run');
    await first;
    assert.ok(s.sent.some(([k]) => k === 'frames'));
    assert.deepEqual(await s.outbox.list(), []);
  });

  it('frames wait while their workday is still queued', async () => {
    const s = setup();
    await s.frames.put(frameEntry());
    await s.outbox.put({ ...workdayItem(s.now), nextAttemptAt: s.now().getTime() + 60000 });
    await enqueueFrames(s.outbox, { workdayId: KEY, syncKey: KEY, now: s.now });
    const r = await s.service.flush();
    assert.deepEqual(s.sent, []);
    assert.deepEqual(r, { sent: 0, failed: 0, skipped: null });
    const frames = (await s.outbox.list()).find((i) => i.kind === 'frames');
    assert.equal(frames.state, 'pending');
  });

  it('the frames of a rejected workday are rejected with it, not left waiting', async () => {
    const s = setup();
    await s.frames.put(frameEntry());
    await s.outbox.put({ ...workdayItem(s.now), state: 'rejected' });
    await enqueueFrames(s.outbox, { workdayId: KEY, syncKey: KEY, now: s.now });
    const r = await s.service.flush();
    assert.deepEqual(s.sent, []);
    assert.equal(r.failed, 1);
    const frames = (await s.outbox.list()).find((i) => i.kind === 'frames');
    assert.equal(frames.state, 'rejected');
    assert.match(frames.lastError, /jornada.*rechazada/);
    assert.deepEqual(await s.service.pending(), { pending: 0, rejected: 2 });
    assert.ok(await s.frames.get(KEY), 'the local frames are kept');
    await enqueueFrames(s.outbox, { workdayId: KEY, syncKey: KEY, now: s.now }); // saved again
    assert.equal((await s.outbox.get(`frames:${KEY}`)).state, 'pending');
  });

  it('a failed part is retried later from that part, not from the start', async () => {
    const s = setup({ failFramePart: 1 });
    await s.frames.put(frameEntry());
    await enqueueFrames(s.outbox, { workdayId: KEY, syncKey: KEY, now: s.now });
    await s.service.flush();
    assert.deepEqual(s.sent, [['frames', 0]]);
    const [item] = await s.outbox.list();
    assert.equal(item.nextPart, 1);
    s.advance(5000);
    await s.service.flush();
    const sentParts = s.sent.map(([, p]) => p);
    assert.equal(sentParts.filter((p) => p === 0).length, 1, 'part 0 is not sent again');
    assert.deepEqual(sentParts, sentParts.map((_, i) => i), 'each part once, in order');
    assert.ok(sentParts.length >= 2);
    assert.deepEqual(await s.outbox.list(), []);
  });

  it('a frames item whose frames are gone is dropped', async () => {
    const s = setup();
    await enqueueFrames(s.outbox, { workdayId: KEY, syncKey: KEY, now: s.now });
    await s.service.flush();
    assert.deepEqual(await s.outbox.list(), []);
    assert.deepEqual(s.sent, []);
  });

  it('deleting the workday also cancels its frames upload', async () => {
    const s = setup();
    const syncing = createSyncingRepository(s.repository, s.outbox, { now: s.now });
    await enqueueFrames(s.outbox, { workdayId: KEY, syncKey: KEY, now: s.now });
    await syncing.remove(KEY);
    assert.deepEqual(await s.outbox.list(), []);
  });
});
