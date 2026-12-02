// Dirección computed in the database (odd/tasks/base-por-roles.md, T5, S2): public.director_summary
// gives the same summary as src/stats/director-summary.js over the same workdays, only to a
// director or an analyst of the school, and nobody but them reads the cache it uses.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

import { generateDemoWorkdays } from '../src/store/demo-data.js';
import { directorSummary } from '../src/stats/director-summary.js';
import { toUploadPayload } from '../src/store/upload-contract.js';

const SCHEMA = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const days = generateDemoWorkdays({ seed: 3 }).map((w, i) => ({ ...w, sessionUuid: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` }));
const USERS = { dir: '10000000-0000-4000-8000-000000000001', other: '10000000-0000-4000-8000-000000000002', an: '10000000-0000-4000-8000-000000000003', teacher: '10000000-0000-4000-8000-000000000004' };

async function as(db, user, fn) {
  return db.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user]);
    return fn(tx);
  });
}
const summaryOf = async (db, user, args) => (await as(db, user, (tx) => tx.query(
  'select public.director_summary($1, $2::date, $3, $4, $5) as s', [args.school ?? null, args.week ?? null, args.units ?? null, args.dose, args.caseThreshold],
))).rows[0].s;

/** Numbers within 1e-9 relative, arrays and objects key by key. */
function same(a, b, path = '') {
  if (typeof a === 'number' && typeof b === 'number') return assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${path}: ${a} vs ${b}`);
  if (Array.isArray(b)) {
    assert.ok(Array.isArray(a), `${path} is an array`);
    assert.equal(a.length, b.length, `${path} length`);
    return b.forEach((v, i) => same(a[i], v, `${path}[${i}]`));
  }
  if (b && typeof b === 'object') return Object.keys(b).forEach((k) => same(a?.[k], b[k], `${path}.${k}`));
  return assert.deepEqual(a, b, path);
}

describe('Dirección in the database', () => {
  let db;
  const school = [...new Set(days.map((w) => w.schoolId))].sort()[0];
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
    const schools = [...new Set(days.map((w) => w.schoolId))];
    const people = [...new Map(days.map((w) => [w.participantId, w.schoolId])).entries()];
    await db.exec(`insert into auth.users (id) values ${Object.values(USERS).map((u) => `('${u}')`).join(',')};`);
    await db.query(`insert into public.schools (school_id) select unnest($1::text[])`, [schools]);
    await db.query(`insert into public.participants (participant_id, school_id) select * from unnest($1::text[], $2::text[])`, [people.map(([p]) => p), people.map(([, s]) => s)]);
    await db.exec(`insert into public.members (user_id, role, school_id, participant_id) values
      ('${USERS.dir}', 'director', '${school}', null), ('${USERS.other}', 'director', '${schools.find((s) => s !== school)}', null),
      ('${USERS.an}', 'analyst', null, null), ('${USERS.teacher}', 'teacher', '${people[0][1]}', '${people[0][0]}');`);
    // As the phones would upload them: the workday, its self-reports and its metrics.
    for (const w of days) {
      const p = toUploadPayload({ ...w, source: 'live' });
      await db.query(`insert into public.workdays (sync_key, workday_id, participant_id, school_id, classroom, work_date, started_at, duration_s, app_version, algorithm_version)
        values ($1, $2, $3, $4, $5, $6, $7, $8, '0.9.0', '0.9.0')`, [p.workday.syncKey, w.id, w.participantId, w.schoolId, w.classroom, w.date, w.startedAt, w.durationS]);
      for (const r of p.selfReports) await db.query('insert into public.self_reports values ($1, $2, $3, $4, $5)', [p.workday.syncKey, r.timepoint, r.item, r.scale, r.value]);
      await db.query('select public.store_workday_metrics($1, $2::jsonb)', [p.workday.syncKey, JSON.stringify(p.metrics)]);
    }
  });

  it('the upload carries the cache of results, and the database keeps it apart', async () => {
    const p = toUploadPayload({ ...days[0], source: 'live' });
    assert.deepEqual(Object.keys(p.metrics).sort(), ['algorithmVersion', 'doses', 'phonationS', 'units', 'validRatio']);
    const n = (await db.query('select count(*)::int as n from public.workday_metrics')).rows[0].n;
    assert.equal(n, days.length);
  });

  it('gives the same summary as the reference, for several weeks, doses and thresholds', async () => {
    const weeks = directorSummary(days, { school, dose: 'none', caseThreshold: 20 }).weeks;
    for (const args of [
      { school, dose: 'none', caseThreshold: 20 },
      { school, week: weeks[1], dose: 'exponential', caseThreshold: 15 },
      { school, week: weeks.at(-1), dose: 'linear', caseThreshold: 25 },
    ]) {
      same(await summaryOf(db, USERS.dir, args), directorSummary(days.filter((w) => w.schoolId === school), args));
    }
  });

  it('never returns the action levels, only a zone per classroom', async () => {
    const s = await summaryOf(db, USERS.dir, { school, dose: 'none', caseThreshold: 20 });
    assert.ok(!('levels' in s));
    assert.ok(s.rows.every((r) => [null, 'low', 'mid', 'high'].includes(r.zone)));
  });

  it('its working table is its own: a caller\'s table of the same name is replaced, and nothing is left after', async () => {
    await as(db, USERS.dir, async (tx) => {
      await tx.exec(`create temporary table ds_rows (sync_key text, participant_id text, classroom text, work_date date, started_at timestamptz, units text, dose double precision, pre double precision, post double precision);
        create temporary table spy (n int);
        create function pg_temp.spy() returns trigger language plpgsql as $$ begin insert into pg_temp.spy values (1); return new; end $$;
        create trigger t before insert on ds_rows for each row execute function pg_temp.spy();`);
      await tx.query('select public.director_summary($1, null, null, $2, 20)', [school, 'none']);
      assert.equal((await tx.query('select count(*)::int as n from pg_temp.spy')).rows[0].n, 0, 'the caller trigger never ran');
      assert.equal((await tx.query(`select to_regclass('pg_temp.ds_rows') as t`)).rows[0].t, null, 'no table left behind');
    });
  });

  it('refuses absurd doses in the cache', async () => {
    const key = toUploadPayload({ ...days[0], source: 'live' }).workday.syncKey;
    await assert.rejects(db.query('select public.store_workday_metrics($1, $2::jsonb)', [key, JSON.stringify({ algorithmVersion: '0.9.0', units: 'relative', doses: { none: 1e300 } })]), (e) => e.code === '22023');
  });

  it('never carries a teacher code, and gives counts only below 3 teachers', async () => {
    const s = await summaryOf(db, USERS.dir, { school, dose: 'none', caseThreshold: 20 });
    assert.ok(!/P-\d{4}/.test(JSON.stringify(s)));
    await db.exec(`delete from public.workday_metrics m using public.workdays w
      where m.sync_key = w.sync_key and w.school_id = '${school}' and w.participant_id not in (
        select participant_id from public.participants where school_id = '${school}' order by participant_id limit 2)`);
    const few = await summaryOf(db, USERS.dir, { school, dose: 'none', caseThreshold: 20 });
    assert.equal(few.enough, false);
    assert.equal(few.meanDose, null);
    assert.equal(few.heat, null);
  });

  it('only a director of the school or an analyst may ask; nobody else reads the cache', async () => {
    await assert.rejects(summaryOf(db, USERS.other, { school, dose: 'none', caseThreshold: 20 }), (e) => e.code === 'PT403');
    await assert.rejects(summaryOf(db, USERS.teacher, { school, dose: 'none', caseThreshold: 20 }), (e) => e.code === 'PT403');
    assert.ok(await summaryOf(db, USERS.an, { school, dose: 'none', caseThreshold: 20 }));
    const seen = await as(db, USERS.dir, async (tx) => (await tx.query('select count(*)::int as n from public.workday_metrics')).rows[0].n);
    assert.equal(seen, 0, 'the director reads no row of the cache');
    await assert.rejects(as(db, USERS.dir, (tx) => tx.query(`select public.director_levels(20)`)), (e) => e.code === '42501');
  });
});
