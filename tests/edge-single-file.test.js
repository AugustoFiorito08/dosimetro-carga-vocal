import test from 'node:test';
import assert from 'node:assert/strict';
import { singleFile } from '../scripts/edge-single-file.mjs';

for (const name of ['seudonimo', 'altas']) {
  test(`${name}: one file with its shared modules once, no imports or exports left`, () => {
    const text = singleFile(name);
    assert.doesNotMatch(text, /^import /m);
    assert.doesNotMatch(text, /^export /m);
    assert.equal(text.match(/async function pseudonymOf/g)?.length, 1);
    assert.match(text, /Deno\.serve\(/);
    assert.ok(text.indexOf('function pseudonymOf') < text.indexOf('Deno.serve('), 'modules before the entry');
  });
}

test('the pure part of the altas file runs as the sources do', async () => {
  const text = singleFile('altas');
  const pure = `${text.slice(0, text.indexOf('// ---- altas/index.ts'))}\nexport { handleAltas, pseudonymOf };`;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(pure).toString('base64')}`);
  const key = 'k'.repeat(32);
  const res = await mod.handleAltas(new Request('https://x', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ format: 'vd-altas/1', rows: [{ email: 'a@b.co', cuit: '30707070702', role: 'director' }] }) }), {
    key, members: async () => [{ role: 'lead' }],
    service: { invite: async () => ({ id: 'u1' }), userIdByEmail: async () => null, register: async () => 'created' },
  });
  assert.equal((await res.json()).results[0].status, 'created');
});

test('refuses a name that is not a function', () => {
  assert.throws(() => singleFile('../x'), /not a function name/);
});
