// The simulated study in the database (odd/tasks/simulacion-supabase.md, T2, S3, S4), on a real
// Postgres (PGlite) with the role-based schema: inserted with the service role, read by the
// Dirección summary, and frames that give back the same doses.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

import { simulationPlan, simulateWorkday } from '../src/sim/study-simulation.js';
import { TABLE_ORDER, planRows, workdayRows } from '../src/sim/simulation-rows.js';
import { decodeFrames, framesFromParts } from '../src/store/frame-record.js';
import { replayFrames } from '../src/stats/frame-recompute.js';

const SCHEMA = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const CLEANUP = readFileSync(new URL('../supabase/simulation_cleanup.sql', import.meta.url), 'utf8');
const DIRECTOR = '20000000-0000-4000-8000-000000000001';
const plan = simulationPlan({ seed: 11, schools: 1, teachersPerSchool: 3, weeks: 1, hours: 0.25, workdaysPerTeacher: null });

async function insert(db, table, rows) {
  if (!rows.length) return;
  // As PostgREST does: only the columns sent, so the defaults (created_at, received_at...) apply.
  const cols = Object.keys(rows[0]).join(', ');
  await db.query(`insert into public.${table} (${cols}) select ${cols} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`, [JSON.stringify(rows)]);
}

describe('simulated study in the database', () => {
  let db;
  const all = Object.fromEntries(TABLE_ORDER.map((t) => [t, []]));
  before(async () => {
    db = await PGlite.create({ extensions: { pgcrypto } });
    await db.exec(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      create schema extensions; create schema auth;
      create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth, public, extensions to anon, authenticated, service_role;
      grant execute on function auth.uid() to anon, authenticated, service_role;
      alter default privileges in schema public grant all on tables to anon, authenticated; -- recent Supabase projects grant the service role nothing on new tables
    `);
    await db.exec(SCHEMA);
    const base = planRows(plan);
    for (const t of Object.keys(base)) all[t].push(...base[t]);
    for (let t = 0; t < plan.teachers.length; t++) {
      for (let d = 0; d < plan.dates.length; d++) {
        const { workday, frames } = simulateWorkday(plan, t, d);
        const rows = await workdayRows(workday, frames, { maxChars: 20000 });
        for (const [table, list] of Object.entries(rows)) all[table].push(...list);
      }
    }
    await db.transaction(async (tx) => {
      await tx.exec('set local role service_role');
      for (const table of TABLE_ORDER) await insert(tx, table, all[table]);
    });
    await db.exec(`insert into auth.users (id) values ('${DIRECTOR}');
      insert into public.members (user_id, role, school_id) values ('${DIRECTOR}', 'director', '${plan.schools[0].schoolId}');`);
  });

  it('every table is filled and every code is simulated', async () => {
    const n = async (t) => (await db.query(`select count(*)::int as n from public.${t}`)).rows[0].n;
    assert.equal(await n('workdays'), plan.teachers.length * plan.dates.length);
    assert.equal(await n('schedules'), plan.teachers.length);
    assert.ok(await n('frames') >= await n('workdays'));
    assert.ok(all.workdays.every((w) => w.participant_id.startsWith('SIM-') && w.school_id.startsWith('SIM-') && w.classroom.startsWith('SIM-')));
  });

  it('Dirección reads it like real data', async () => {
    const s = await db.transaction(async (tx) => {
      await tx.exec('set local role authenticated');
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [DIRECTOR]);
      return (await tx.query('select public.director_summary(null, null, null, $1, 20) as s', ['none'])).rows[0].s;
    });
    assert.equal(s.school, plan.schools[0].schoolId);
    assert.equal(s.teachers, 3);
    assert.equal(s.enough, true);
    assert.ok(s.meanDose > 0);
  });

  it('the frames read back from the database give the doses of the cache', async () => {
    const key = all.workdays[0].sync_key;
    const parts = (await db.query('select data, header from public.frames where sync_key = $1 order by part', [key])).rows;
    const bytes = await framesFromParts(parts.map((p) => p.data));
    const replay = replayFrames(parts[0].header, decodeFrames(parts[0].header, bytes));
    const metrics = all.workday_metrics.find((m) => m.sync_key === key);
    assert.ok(Math.abs(replay.doses.none - metrics.doses.none) <= 1e-9 * metrics.doses.none);
  });

  it('the cleanup removes everything simulated and nothing else', async () => {
    await db.exec(`insert into public.schools (school_id) values ('E-REAL'); insert into public.participants values ('P-REAL', 'E-REAL');`);
    await db.exec(CLEANUP);
    for (const t of ['workdays', 'frames', 'self_reports', 'workday_metrics', 'schedules', 'consents']) {
      assert.equal((await db.query(`select count(*)::int as n from public.${t}`)).rows[0].n, 0, t);
    }
    assert.deepEqual((await db.query('select school_id from public.schools')).rows, [{ school_id: 'E-REAL' }]);
    assert.deepEqual((await db.query('select participant_id from public.participants')).rows, [{ participant_id: 'P-REAL' }]);
  });
});
