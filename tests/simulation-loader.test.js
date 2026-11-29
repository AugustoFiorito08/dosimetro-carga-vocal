// The simulation loader never reaches the network on a dry run (odd/tasks/simulacion-supabase.md,
// T4, S3, S5): it runs as a child process with a fetch that fails loudly if anything calls it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = new URL('../scripts/simular-en-supabase.mjs', import.meta.url).pathname;

function run(args, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sim-loader-'));
  const guard = join(dir, 'no-network.mjs');
  writeFileSync(guard, "globalThis.fetch = () => { throw new Error('NETWORK CALLED'); };\n");
  try {
    return spawnSync(process.execPath, ['--import', guard, SCRIPT, ...args], {
      env: { PATH: process.env.PATH, SUPABASE_SECRET_KEY: 'sb_secret_fake_key_for_tests_0000', ...env },
      encoding: 'utf8',
      timeout: 60000,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('simulation loader', () => {
  it('refuses --dry-run together with --borrar, without touching the network', () => {
    const r = run(['--dry-run', '--borrar']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--dry-run/);
    assert.ok(!`${r.stdout}${r.stderr}`.includes('NETWORK CALLED'));
    assert.ok(!`${r.stdout}${r.stderr}`.includes('sb_secret_fake'), 'the key is never printed');
  });

  it('refuses a public key before any request', () => {
    const r = run(['--borrar'], { SUPABASE_SECRET_KEY: 'sb_publishable_abcdefghijklmnopqrstuv' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /clave secreta/);
    assert.ok(!`${r.stdout}${r.stderr}`.includes('NETWORK CALLED'));
  });
});
