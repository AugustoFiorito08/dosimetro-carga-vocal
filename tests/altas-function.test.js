// Edge Function `altas` (odd/tasks/altas-responsable.md, S3, S4): only a study lead registers
// accounts; each row gets its own result; the CUIL is turned into the pseudonym and never returned.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAltas, MAX_ROWS } from '../supabase/functions/_shared/altas-handler.js';
import { pseudonymOf, MIN_KEY_CHARS } from '../supabase/functions/_shared/pseudonym.js';

const KEY = 'k'.repeat(MIN_KEY_CHARS);
const ROW = { email: 'Ana@Empresa.com', cuil: '20-12345678-6', cuit: '30-70707070-2', workplace: 'Call center Norte', role: 'worker' };
const post = (body, token = 'jwt') => new Request('https://x/functions/v1/altas', {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});

/** Service double: records calls; `existing` maps emails to ids already in Auth. */
function service({ existing = {}, register = async () => 'created', inviteFails = false } = {}) {
  const calls = { invite: [], lookup: [], register: [] };
  return {
    calls,
    invite: async (email, redirectTo) => {
      calls.invite.push({ email, redirectTo });
      if (inviteFails) throw Object.assign(new Error('smtp down'), { status: 500 });
      if (existing[email]) throw Object.assign(new Error('A user with this email address has already been registered'), { status: 422 });
      return { id: `id-${email}` };
    },
    userIdByEmail: async (email) => { calls.lookup.push(email); return existing[email] ?? null; },
    register: async (args) => { calls.register.push(args); return register(args); },
  };
}
const lead = async () => [{ role: 'lead', school_id: null, participant_id: null }];
const run = (req, svc, { members = lead, key = KEY } = {}) => handleAltas(req, { key, members, service: svc });
const body = async (res) => ({ status: res.status, json: await res.json() });

test('a lead registers a worker: invitation, pseudonym, CUIT digits; the CUIL is not returned', async () => {
  const svc = service();
  const { status, json } = await body(await run(post({ format: 'vd-altas/1', redirectTo: 'https://app.example/public/index.html', rows: [ROW] }), svc));
  assert.equal(status, 200);
  assert.equal(json.format, 'vd-altas-result/1');
  assert.deepEqual(json.results, [{ row: 1, email: 'ana@empresa.com', status: 'created', message: 'Alta hecha: se envió la invitación por correo.' }]);
  assert.deepEqual(svc.calls.invite, [{ email: 'ana@empresa.com', redirectTo: 'https://app.example/public/index.html' }]);
  assert.deepEqual(svc.calls.register, [{ user: 'id-ana@empresa.com', role: 'teacher', school: '30707070702', label: 'Call center Norte', participant: await pseudonymOf(KEY, '20123456786') }]);
  const text = JSON.stringify(json);
  assert.ok(!text.includes('12345678') && !text.includes('T-'), 'neither the CUIL nor the code travel back');
});

test('a director needs no CUIL; an email already in Auth is reused without a new invitation', async () => {
  const svc = service({ existing: { 'dir@empresa.com': 'uuid-dir' } });
  const { json } = await body(await run(post({ format: 'vd-altas/1', rows: [{ email: 'dir@empresa.com', cuit: '30707070702', role: 'director' }] }), svc));
  assert.equal(json.results[0].status, 'created');
  assert.match(json.results[0].message, /ya tenía cuenta/);
  assert.deepEqual(svc.calls.register, [{ user: 'uuid-dir', role: 'director', school: '30707070702', label: null, participant: null }]);
});

test('each row reports its own result; a bad row does not stop the others', async () => {
  const svc = service({ register: async (a) => (a.user === 'id-c@x.com' ? Promise.reject(new RangeError('Ese CUIL ya tiene una cuenta con otro correo.')) : 'exists') });
  const rows = [
    ROW,
    { ...ROW, email: 'no-es-correo' },
    { ...ROW, email: 'b@x.com', cuil: '20123456787' },
    { ...ROW, email: 'c@x.com', cuil: '27111111117' },
    { ...ROW, email: 'd@x.com', cuit: '123' },
    { ...ROW, email: 'e@x.com', role: 'analyst' },
    { ...ROW, email: 'f@x.com', cuil: '' },
    { email: 'g@x.com', cuit: '30707070702', role: 'director', cuil: '20123456786' },
    { ...ROW },
  ];
  const { json } = await body(await run(post({ format: 'vd-altas/1', rows }), svc));
  const got = json.results.map((r) => [r.row, r.status, r.message]);
  assert.deepEqual(got.map(([row, status]) => [row, status]), [[1, 'exists'], [2, 'error'], [3, 'error'], [4, 'error'], [5, 'error'], [6, 'error'], [7, 'error'], [8, 'error'], [9, 'error']]);
  assert.match(got[1][2], /correo/);
  assert.match(got[2][2], /CUIL.*dígito verificador/);
  assert.match(got[3][2], /otro correo/);
  assert.match(got[4][2], /CUIT.*11 dígitos/);
  assert.match(got[5][2], /trabajador o direccion/);
  assert.match(got[6][2], /CUIL/);
  assert.match(got[7][2], /dirección no lleva CUIL/);
  assert.match(got[8][2], /repetido/);
  assert.equal(svc.calls.invite.length, 2, 'invitations only for the rows that passed the checks');
});

test('an invitation that fails is reported on its row', async () => {
  const { json } = await body(await run(post({ format: 'vd-altas/1', rows: [ROW] }), service({ inviteFails: true })));
  assert.equal(json.results[0].status, 'error');
  assert.match(json.results[0].message, /invitación/);
});

test('only a signed-in lead; a bad format, too many rows or a missing key are refused before any write', async () => {
  for (const rows of [[{ role: 'teacher', participant_id: 'P1', school_id: 'E1' }], [{ role: 'analyst', school_id: null }], []]) {
    const svc = service();
    assert.equal((await run(post({ format: 'vd-altas/1', rows: [ROW] }), svc, { members: async () => rows })).status, 403);
    assert.equal(svc.calls.invite.length, 0);
  }
  assert.equal((await run(post({ format: 'vd-altas/1', rows: [ROW] }, null), service())).status, 401);
  assert.equal((await run(post({ format: 'vd-altas/1', rows: [ROW] }), service(), { members: async () => { throw new Error('401'); } })).status, 401);
  assert.equal((await run(post({ rows: [ROW] }), service())).status, 400);
  assert.equal((await run(post({ format: 'vd-altas/1', rows: [] }), service())).status, 400);
  assert.equal((await run(post({ format: 'vd-altas/1', rows: Array(MAX_ROWS + 1).fill(ROW) }), service())).status, 413);
  assert.equal((await run(post({ format: 'vd-altas/1', rows: [ROW] }), service(), { key: '' })).status, 500);
});

test('a redirect that is not https (or localhost) is dropped; preflight answers CORS', async () => {
  const svc = service();
  await run(post({ format: 'vd-altas/1', redirectTo: 'javascript:alert(1)', rows: [ROW] }), svc);
  assert.equal(svc.calls.invite[0].redirectTo, null);
  const svc2 = service();
  await run(post({ format: 'vd-altas/1', redirectTo: 'http://localhost:8080/public/index.html', rows: [ROW] }), svc2);
  assert.equal(svc2.calls.invite[0].redirectTo, 'http://localhost:8080/public/index.html');
  const pre = await run(new Request('https://x/functions/v1/altas', { method: 'OPTIONS' }), service());
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers'), /authorization/);
});

test('an unexpected server error is reported generically, without database internals', async () => {
  const svc = service({ register: async () => { throw new Error('duplicate key value violates unique constraint (participant_id)=(T-0123456789ABCDEF01234567)'); } });
  const { json } = await body(await run(post({ format: 'vd-altas/1', rows: [ROW] }), svc));
  assert.equal(json.results[0].status, 'error');
  assert.doesNotMatch(json.results[0].message, /T-[0-9A-F]{24}|duplicate/);
});

test('a lead cannot create a lead or an analyst', async () => {
  const svc = service();
  const { json } = await body(await run(post({ format: 'vd-altas/1', rows: ['lead', 'analyst'].map((role, i) => ({ email: `x${i}@b.co`, cuit: '30707070702', role })) }), svc));
  assert.deepEqual(json.results.map((r) => r.status), ['error', 'error']);
  assert.equal(svc.calls.register.length, 0);
});
