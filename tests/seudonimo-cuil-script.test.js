import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pseudonymizeCsv, parseCsv } from '../scripts/seudonimo-cuil.mjs';
import { pseudonymOf, MIN_KEY_CHARS } from '../supabase/functions/_shared/pseudonym.js';

const KEY = 'k'.repeat(MIN_KEY_CHARS);
const SCRIPT = fileURLToPath(new URL('../scripts/seudonimo-cuil.mjs', import.meta.url));

test('one CUIL prints the same code as the Edge Function; the key comes from the environment', async () => {
  const out = execFileSync(process.execPath, [SCRIPT, '20-12345678-6'], { env: { PSEUDONYM_KEY: KEY } }).toString();
  assert.equal(out, `${await pseudonymOf(KEY, '20123456786')}\n`);
  const noKey = spawnSync(process.execPath, [SCRIPT, '20123456786'], { env: {} });
  assert.equal(noKey.status, 1);
  assert.match(noKey.stderr.toString(), /key/);
});

test('an EMP CSV gets participant_id in place of the CUIL, other columns untouched', async () => {
  const csv = 'carpeta,CUIL,fecha,nota\nC-1,20-12345678-6,2026-03-01,"ronca, a veces"\nC-2,27111111117,2026-03-02,ok\n';
  const out = await pseudonymizeCsv(csv, KEY);
  const rows = parseCsv(out);
  assert.deepEqual(rows[0], ['carpeta', 'participant_id', 'fecha', 'nota']);
  assert.deepEqual(rows[1], ['C-1', await pseudonymOf(KEY, '20123456786'), '2026-03-01', 'ronca, a veces']);
  assert.equal(rows[2][1], await pseudonymOf(KEY, '27111111117'));
  assert.ok(!out.includes('12345678'), 'no CUIL left');
});

test('a bad CUIL names its line; a missing column is reported', async () => {
  await assert.rejects(pseudonymizeCsv('cuil\n20123456786\n20123456787\n', KEY), /line 3/);
  await assert.rejects(pseudonymizeCsv('dni\n1\n', KEY), /cuil/);
});
