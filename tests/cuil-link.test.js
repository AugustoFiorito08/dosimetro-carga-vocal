import test from 'node:test';
import assert from 'node:assert/strict';
import { createCuilLink, CUIL_TEXT, LINKED_PATTERN } from '../src/ui/cuil-link.js';

test('the participant code is the CUIL pseudonym or the code of a self-made account (odd/tasks/cuenta-email.md, S2)', () => {
  assert.ok(LINKED_PATTERN.test('T-0123456789ABCDEF01234567'));
  assert.ok(LINKED_PATTERN.test('U-0123456789ABCDEF01234567'));
  assert.ok(!LINKED_PATTERN.test('P-0421'));
});

/** Minimal element: value, attributes, textContent and events. */
function el(value = '') {
  const listeners = {};
  const attrs = new Map();
  const events = [];
  return {
    value, textContent: '', events,
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    dispatchEvent: (e) => { events.push(e.type); for (const fn of listeners[e.type] ?? []) fn(e); return true; },
    setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k), getAttribute: (k) => attrs.get(k) ?? null,
  };
}
const CODE = 'T-0123456789ABCDEF01234567';
const setup = (request, { targetValue = '' } = {}) => {
  const input = el();
  const target = el(targetValue);
  const status = el();
  const calls = [];
  const link = createCuilLink({ input, target, status, requestPseudonym: async (c) => { calls.push(c); return request(c); } });
  const type = async (v) => { input.value = v; input.dispatchEvent(new Event('input')); await link.pending(); };
  return { input, target, status, calls, link, type };
};

test('asks for the CUIL, or says it is linked when the phone already has the code', () => {
  assert.equal(setup(() => CODE).status.textContent, CUIL_TEXT.ask);
  assert.equal(setup(() => CODE, { targetValue: CODE }).status.textContent, CUIL_TEXT.linked);
});

test('a valid CUIL is sent once; the code is kept and the CUIL is cleared from the field', async () => {
  const s = setup(() => CODE);
  await s.type('20-1234567');
  assert.equal(s.status.textContent, 'Faltan 2 dígitos.');
  assert.deepEqual(s.calls, []);
  await s.type('20-12345678-6');
  assert.deepEqual(s.calls, ['20123456786'], 'only the digits');
  assert.equal(s.target.value, CODE);
  assert.ok(s.target.events.includes('change'));
  assert.equal(s.input.value, '', 'the CUIL does not stay on screen');
  assert.ok(s.input.events.includes('mirror-refresh'), 'the phone field is cleared too');
  assert.equal(s.status.textContent, CUIL_TEXT.linked);
  assert.equal(s.link.linked(), true);
});

test('a wrong check digit or letters never reach the server', async () => {
  const s = setup(() => CODE);
  await s.type('20123456787');
  assert.match(s.status.textContent, /dígito verificador/);
  assert.equal(s.input.getAttribute('aria-invalid'), 'true');
  await s.type('2012345678a');
  assert.match(s.status.textContent, /11 dígitos/);
  assert.deepEqual(s.calls, []);
});

test('offline, signed out or refused: says why, keeps the old code and lets her try again', async () => {
  for (const [err, text] of [
    [{ code: 'network' }, CUIL_TEXT.offline],
    [{ code: 'expired' }, CUIL_TEXT.signIn],
    [{ code: 'server', status: 403, message: 'El CUIL no corresponde a tu cuenta.' }, 'El CUIL no corresponde a tu cuenta.'],
    [new Error('boom'), CUIL_TEXT.failed],
  ]) {
    const s = setup(() => { throw err; }, { targetValue: 'P-OLD' });
    await s.type('20123456786');
    assert.equal(s.status.textContent, text);
    assert.equal(s.target.value, 'P-OLD');
    await s.type('20123456786');
    assert.equal(s.calls.length, 2, 'a failed CUIL can be sent again');
  }
});
