import test from 'node:test';
import assert from 'node:assert/strict';
import { pseudonymOf, PSEUDONYM_PATTERN, MIN_KEY_CHARS } from '../supabase/functions/_shared/pseudonym.js';
import { validateCode } from '../src/store/workday.js';

const KEY = 'k'.repeat(MIN_KEY_CHARS);

test('the same CUIL and key always give the same pseudonym, a valid workday code', async () => {
  const a = await pseudonymOf(KEY, '20-12345678-6');
  const b = await pseudonymOf(KEY, '20123456786');
  assert.equal(a, b);
  assert.match(a, PSEUDONYM_PATTERN);
  assert.match(a, /^T-[0-9A-F]{24}$/);
  assert.equal(validateCode('participantId', a), a);
  assert.ok(!a.includes('12345678'), 'the pseudonym does not carry the DNI');
});

test('another CUIL or another key gives another pseudonym', async () => {
  const a = await pseudonymOf(KEY, '20123456786');
  assert.notEqual(await pseudonymOf(KEY, '27111111117'), a);
  assert.notEqual(await pseudonymOf('z'.repeat(MIN_KEY_CHARS), '20123456786'), a);
});

test('a known vector pins the algorithm (HMAC-SHA256, prefix vd-cuil-v1)', async () => {
  const { createHmac } = await import('node:crypto');
  const expected = `T-${createHmac('sha256', KEY).update('vd-cuil-v1:20123456786').digest('hex').slice(0, 24).toUpperCase()}`;
  assert.equal(await pseudonymOf(KEY, '20123456786'), expected);
});

test('refuses an invalid CUIL and a short key', async () => {
  await assert.rejects(pseudonymOf(KEY, '20123456787'), /dígito verificador/);
  await assert.rejects(pseudonymOf('corta', '20123456786'), /key/);
});
