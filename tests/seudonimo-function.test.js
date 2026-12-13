import test from 'node:test';
import assert from 'node:assert/strict';
import { handleSeudonimo } from '../supabase/functions/_shared/seudonimo-handler.js';
import { pseudonymOf, MIN_KEY_CHARS } from '../supabase/functions/_shared/pseudonym.js';

const KEY = 'k'.repeat(MIN_KEY_CHARS);
const CUIL = '20123456786';
const post = (body, token = 'jwt') => new Request('https://x/functions/v1/seudonimo', {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});
const asTeacher = (participantId) => async () => [{ role: 'teacher', participant_id: participantId }];
const run = (req, members, key = KEY) => handleSeudonimo(req, { key, members });
const json = async (res) => ({ status: res.status, body: await res.json() });

test('a teacher gets her own pseudonym; the CUIL is not echoed', async () => {
  const own = await pseudonymOf(KEY, CUIL);
  const { status, body } = await json(await run(post({ cuil: '20-12345678-6' }), asTeacher(own)));
  assert.equal(status, 200);
  assert.deepEqual(body, { participantId: own });
});

test('the CUIL of somebody else is refused (no oracle)', async () => {
  const other = await pseudonymOf(KEY, '27111111117');
  const { status, body } = await json(await run(post({ cuil: CUIL }), asTeacher(other)));
  assert.equal(status, 403);
  assert.match(body.error, /no corresponde a tu cuenta/);
  assert.ok(!JSON.stringify(body).includes('T-'), 'no pseudonym leaks');
});

test('directors, analysts, people without a role and signed-out callers are refused', async () => {
  const own = await pseudonymOf(KEY, CUIL);
  for (const rows of [[{ role: 'director', participant_id: null }], [{ role: 'analyst', participant_id: null }], []]) {
    assert.equal((await run(post({ cuil: CUIL }), async () => rows)).status, 403);
  }
  assert.equal((await run(post({ cuil: CUIL }, null), asTeacher(own))).status, 401);
});

test('an invalid CUIL, a bad body or a missing key are reported', async () => {
  assert.equal((await run(post({ cuil: '20123456787' }), asTeacher('x'))).status, 400);
  assert.equal((await run(post({}), asTeacher('x'))).status, 400);
  assert.equal((await run(post({ cuil: CUIL }), asTeacher('x'), '')).status, 500);
  const get = new Request('https://x/functions/v1/seudonimo', { method: 'GET', headers: { authorization: 'Bearer jwt' } });
  assert.equal((await run(get, asTeacher('x'))).status, 405);
});

test('answers the browser preflight with CORS headers', async () => {
  const res = await run(new Request('https://x/functions/v1/seudonimo', { method: 'OPTIONS' }), asTeacher('x'));
  assert.equal(res.status, 204);
  assert.match(res.headers.get('access-control-allow-headers'), /authorization/);
  const ok = await run(post({ cuil: CUIL }), asTeacher(await pseudonymOf(KEY, CUIL)));
  assert.equal(ok.headers.get('access-control-allow-origin'), '*');
});

test('the members lookup receives the caller token', async () => {
  let seen;
  await run(post({ cuil: CUIL }, 'abc'), async (token) => { seen = token; return []; });
  assert.equal(seen, 'abc');
});
