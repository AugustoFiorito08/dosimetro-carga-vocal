// «Altas» screen (odd/tasks/altas-responsable.md, S1-S3): the rows of the workbook become the API
// format; the lead sees them with the CUIL masked; they go to the server in batches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rowsFromTable, rowsFromJson, maskCuil, sendAltas, ALTAS_FORMAT } from '../src/ui/altas-panel.js';
import { MAX_ROWS } from '../supabase/functions/_shared/altas-handler.js';

const HEAD = ['correo', 'cuil', 'cuit', 'lugar_de_trabajo', 'rol'];

test('the template columns become API rows; roles in Spanish, with or without accent', () => {
  const { rows, errors } = rowsFromTable([
    HEAD,
    ['ana@empresa.com', '20-12345678-6', '30-70707070-2', 'Call center Norte', 'Trabajador'],
    ['dir@empresa.com', '', '30707070702', '', 'Dirección'],
    ['', '', '', '', ''],
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(rows, [
    { email: 'ana@empresa.com', cuil: '20-12345678-6', cuit: '30-70707070-2', workplace: 'Call center Norte', role: 'worker' },
    { email: 'dir@empresa.com', cuil: '', cuit: '30707070702', workplace: '', role: 'director' },
  ]);
});

test('columns may come in another order or with capitals; a missing column is reported', () => {
  const { rows } = rowsFromTable([['Rol', 'CUIT', 'Correo', 'CUIL'], ['direccion', '30707070702', 'd@x.co', '']]);
  assert.deepEqual(rows, [{ email: 'd@x.co', cuil: '', cuit: '30707070702', workplace: '', role: 'director' }]);
  assert.match(rowsFromTable([['correo', 'cuil', 'rol'], ['a@b.co', '1', 'trabajador']]).errors[0], /cuit/);
  assert.match(rowsFromTable([]).errors[0], /vacía/);
  assert.equal(rowsFromTable([HEAD, ['a@b.co', '', '30707070702', '', 'jefe']]).rows[0].role, 'jefe', 'an unknown role goes to the server, which says why');
});

test('a JSON file in the API format is taken as is; anything else is refused', () => {
  const rows = [{ email: 'a@b.co', cuit: '30707070702', role: 'director' }];
  assert.deepEqual(rowsFromJson(JSON.stringify({ format: ALTAS_FORMAT, rows })), { rows, errors: [] });
  assert.match(rowsFromJson('{"rows":[]}').errors[0], /vd-altas\/1/);
  assert.match(rowsFromJson('no').errors[0], /JSON/);
});

test('the CUIL is shown masked', () => {
  assert.equal(maskCuil('20-12345678-6'), '•••••••• 786');
  assert.equal(maskCuil(''), '');
});

test('sends in batches of at most MAX_ROWS and numbers the results across batches', async () => {
  const rows = Array.from({ length: MAX_ROWS + 3 }, (_, i) => ({ email: `p${i}@x.co`, cuit: '30707070702', role: 'director' }));
  const calls = [];
  const fn = async (name, payload) => {
    calls.push({ name, n: payload.rows.length, format: payload.format, redirectTo: payload.redirectTo });
    return { format: 'vd-altas-result/1', results: payload.rows.map((r, i) => ({ row: i + 1, email: r.email, status: 'created', message: 'ok' })) };
  };
  const progress = [];
  const results = await sendAltas({ fn }, rows, { redirectTo: 'https://app/x', onProgress: (done) => progress.push(done) });
  assert.deepEqual(calls.map((c) => [c.name, c.n, c.format, c.redirectTo]), [['altas', MAX_ROWS, 'vd-altas/1', 'https://app/x'], ['altas', 3, 'vd-altas/1', 'https://app/x']]);
  assert.equal(results.length, MAX_ROWS + 3);
  assert.equal(results.at(-1).row, MAX_ROWS + 3);
  assert.deepEqual(progress, [MAX_ROWS, MAX_ROWS + 3]);
});

test('a refused batch marks its rows with the server message and stops', async () => {
  const fn = async () => { throw Object.assign(new Error('Solo un responsable del estudio puede dar de alta cuentas.'), { status: 403 }); };
  const results = await sendAltas({ fn }, [{ email: 'a@b.co' }, { email: 'c@d.co' }], {});
  assert.deepEqual(results.map((r) => [r.row, r.status]), [[1, 'error'], [2, 'error']]);
  assert.match(results[0].message, /responsable/);
});

test('signed out or offline: says so in Spanish instead of the client error', async () => {
  for (const [code, text] of [['expired', /Entrá con tu cuenta/], ['network', /Sin conexión/]]) {
    const fn = async () => { throw Object.assign(new Error('sign in again'), { code }); };
    assert.match((await sendAltas({ fn }, [{ email: 'a@b.co' }], {}))[0].message, text);
  }
});

test('a JSON file with rows that are not objects keeps only the objects and says so', () => {
  const { rows, errors } = rowsFromJson(JSON.stringify({ format: ALTAS_FORMAT, rows: [null, 3, { email: 'a@b.co' }] }));
  assert.deepEqual(rows, [{ email: 'a@b.co' }]);
  assert.match(errors[0], /saltearon/);
});
