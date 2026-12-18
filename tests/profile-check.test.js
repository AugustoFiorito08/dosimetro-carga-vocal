// «Probá tu perfil» (design, Enrolamiento): after enrolling, a short phrase in the usual voice is
// scored against the profile and compared with the similarity threshold («Exigencia»), so the
// person sees whether the app recognises her before measuring (odd/tasks/diseno-claro.md, S12).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_SESSION_CONFIG, MODES, createSessionController } from '../src/audio/session-controller.js';
import { interruptSession } from '../src/audio/session-lifecycle.js';
import { frameSizeFor } from '../src/audio/frame-accumulator.js';
import { whiteNoise } from './helpers/signals.js';
import { SPEAKERS, frames, speak } from './helpers/voices.js';

const SR = 16000;
const N = frameSizeFor(SR);
const ambient = whiteNoise(N, 0.0005, 1);
const framesFor = (seconds) => Math.ceil((seconds * SR) / N);

async function enrolled() {
  const session = createSessionController({ sampleRate: SR });
  let sample = 0;
  const send = (samples) => {
    session.handleMessage({ type: 'frame', samples, sequence: sample / N, startSample: sample });
    sample += N;
  };
  const sendSignal = (signal) => { for (const frame of frames(signal, N)) send(frame); };
  const c = session.calibrate();
  for (let i = 0; i < framesFor(5); i++) send(ambient);
  await c;
  const e = session.enroll();
  sendSignal(speak(SPEAKERS.target, 8, SR, 1));
  sendSignal(speak(SPEAKERS.target, 9, SR, 2, { f0Factor: 1.3 }));
  await e;
  return { session, send, sendSignal };
}

describe('profile check («Probá tu perfil»)', () => {
  it('needs a profile first', async () => {
    const session = createSessionController({ sampleRate: SR });
    await assert.rejects(session.checkProfile(), /enrol/);
  });

  it('recognises the enrolled voice: score over the threshold, back to idle, nothing else changed', async () => {
    const { session, sendSignal } = await enrolled();
    const profile = session.profile;
    const progress = [];
    session.subscribe((event) => { if (event.type === 'progress') progress.push(event); });
    const done = session.checkProfile();
    assert.equal(session.mode, MODES.CHECKING);
    sendSignal(speak(SPEAKERS.target, 8, SR, 7));
    const result = await done;
    assert.equal(session.mode, MODES.IDLE);
    assert.equal(result.threshold, session.similarityThreshold);
    assert.ok(result.score >= result.threshold, `own voice scored ${result.score}`);
    assert.equal(result.recognized, true);
    assert.ok(result.voicedS >= DEFAULT_SESSION_CONFIG.checkSeconds, `voiced ${result.voicedS} s`);
    assert.equal(session.profile, profile, 'the profile is not touched');
    const last = progress.at(-1);
    assert.equal(last.mode, MODES.CHECKING);
    assert.equal(last.target, DEFAULT_SESSION_CONFIG.checkSeconds);
    assert.ok(last.validTime >= DEFAULT_SESSION_CONFIG.checkSeconds);
  });

  it('a similar voice scores lower and is not recognised at the default threshold', async () => {
    const { session, sendSignal } = await enrolled();
    const own = session.checkProfile();
    sendSignal(speak(SPEAKERS.target, 8, SR, 7));
    const ownResult = await own;
    const other = session.checkProfile();
    sendSignal(speak(SPEAKERS.similar, 12, SR, 9));
    const otherResult = await other;
    assert.ok(otherResult.score < ownResult.score, `other ${otherResult.score} vs own ${ownResult.score}`);
    assert.equal(otherResult.recognized, false);
  });

  it('judges against the threshold in force («Exigencia»)', async () => {
    const { session, sendSignal } = await enrolled();
    session.setSimilarityThreshold(0.99);
    const done = session.checkProfile();
    sendSignal(speak(SPEAKERS.target, 8, SR, 7));
    const result = await done;
    assert.equal(result.threshold, 0.99);
    assert.equal(result.recognized, result.score >= 0.99);
  });

  it('gives up when there is too little voice', async () => {
    const { session, send } = await enrolled();
    const done = session.checkProfile();
    for (let i = 0; i < framesFor(DEFAULT_SESSION_CONFIG.checkMaxWallSeconds); i++) send(ambient);
    await assert.rejects(done, /valid voice/);
    assert.equal(session.mode, MODES.IDLE);
  });

  it('is cancelled by stop() and by an interrupted capture', async () => {
    const { session } = await enrolled();
    const first = session.checkProfile();
    session.stop();
    await assert.rejects(first, /checking cancelled/);
    const second = session.checkProfile();
    assert.equal(interruptSession(session), 'cancelled');
    await assert.rejects(second, /cancelled/);
    assert.equal(session.mode, MODES.IDLE);
  });
});
