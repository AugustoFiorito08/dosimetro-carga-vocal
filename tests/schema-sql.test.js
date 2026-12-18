// Role-based schema (supabase/schema.sql; odd/tasks/base-por-roles.md, T1, S2-S6) run on a real
// Postgres (PGlite) with the pieces of Supabase it relies on: the anon, authenticated and
// service_role roles, auth.users and auth.uid() read from the request's JWT subject.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const SCHEMA = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');

const USERS = {
  t1: '00000000-0000-4000-8000-000000000001', // teacher P1, school E1
  t2: '00000000-0000-4000-8000-000000000002', // teacher P2, school E1
  t3: '00000000-0000-4000-8000-000000000003', // teacher P3, school E2
  dir: '00000000-0000-4000-8000-000000000004', // director of E1
  an1: '00000000-0000-4000-8000-000000000005', // analyst of E1
  anAll: '00000000-0000-4000-8000-000000000006', // analyst of every school
  stranger: '00000000-0000-4000-8000-000000000007', // signed in, no role
};

/** The Supabase pieces the schema expects, then the schema, then the study's people. */
async function createDatabase() {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema extensions; create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public, extensions to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    -- Supabase grants every privilege on new public tables by default; the schema must revoke them.
    alter default privileges in schema public grant all on tables to anon, authenticated; -- recent Supabase projects grant the service role nothing on new tables
  `);
  await db.exec(SCHEMA);
  await db.exec(`
    insert into auth.users (id) select unnest(array[${Object.values(USERS).map((u) => `'${u}'::uuid`).join(',')}]);
    insert into public.schools (school_id) values ('E1'), ('E2');
    insert into public.participants (participant_id, school_id) values ('P1', 'E1'), ('P2', 'E1'), ('P3', 'E2');
    insert into public.members (user_id, role, school_id, participant_id) values
      ('${USERS.t1}', 'teacher', 'E1', 'P1'), ('${USERS.t2}', 'teacher', 'E1', 'P2'), ('${USERS.t3}', 'teacher', 'E2', 'P3'),
      ('${USERS.dir}', 'director', 'E1', null), ('${USERS.an1}', 'analyst', 'E1', null), ('${USERS.anAll}', 'analyst', null, null);
    insert into public.consents (participant_id, version) values ('P1', 'vd-consent-datos-v4'), ('P3', 'vd-consent-datos-v4');
  `);
  return db;
}

/** Runs fn as a signed-in user (or anon with user = null), in a transaction that is kept. */
async function as(db, user, fn) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user ?? '']);
    return fn(tx);
  });
}
const rows = async (tx, sql, params) => (await tx.query(sql, params)).rows;
const code = (expected) => (e) => (e.code === expected ? true : assert.fail(`expected ${expected}, got ${e.code}: ${e.message}`));

const workday = (key, participant, school, extra = {}) => ({
  format: 'vd-des-upload/2',
  workday: {
    syncKey: key, workdayId: `S-${key}`, participantId: participant, schoolId: school, classroom: '2B',
    date: '2026-11-27', startedAt: '2026-11-27T11:00:00Z', durationS: 14400, appVersion: '0.10.0', algorithmVersion: '0.10.0',
    ownVoiceRef: { method: 'reading', p50Dbfs: -32 }, capture: { autoGainControl: false }, ...extra,
  },
  selfReports: [
    { timepoint: 'pre', item: 'fatigue', scale: 'vas100', value: 10 },
    { timepoint: 'post', item: 'fatigue', scale: 'vas100', value: 45 },
    { timepoint: 'pre', item: 'effort', scale: 'borg_cr10', value: 0.5 },
  ],
  events: [{ tS: 600, type: 'recreo' }, { tS: 1200, type: 'explicacion', note: 'tema nuevo' }],
  voiceTests: [{ timepoint: 'pre', task: 'vowel', result: { audioRetained: false, cpps: 12.3, ltas: Array(64).fill(-40) } }],
});
const submit = (tx, payload) => tx.query('select public.submit_workday($1::jsonb) as n', [JSON.stringify(payload)]);
const part = (key, p, parts) => ({ format: 'vd-des-frames-part/1', syncKey: key, part: p, parts, header: { schema: 'vd-des-frames/1' }, data: 'AAAA' });
const submitFrames = (tx, payload) => tx.query('select public.submit_frames($1::jsonb) as n', [JSON.stringify(payload)]);

describe('role-based schema on Postgres (supabase/schema.sql)', () => {
  let db;
  before(async () => {
    db = await createDatabase();
    await as(db, USERS.t1, (tx) => submit(tx, workday('K1', 'P1', 'E1')));
    await as(db, USERS.t3, (tx) => submit(tx, workday('K3', 'P3', 'E2')));
  });

  it('keeps only measured or declared data: computed results only in the regenerable cache for Dirección', async () => {
    const all = await rows(db, `select table_name, column_name from information_schema.columns where table_schema = 'public'`);
    const cols = all.filter((c) => c.table_name !== 'workday_metrics');
    const names = cols.map((c) => c.column_name);
    for (const banned of ['doses', 'dose', 'h_max', 'hmax', 'intensity', 'per_second', 'timeline', 'record', 'audio']) {
      assert.ok(!names.includes(banned), `no column ${banned}`);
    }
    assert.deepEqual([...new Set(all.map((c) => c.table_name))].sort(), [
      'consents', 'frames', 'members', 'participants', 'recovery_points', 'schedules', 'schools', 'self_reports', 'voice_baselines', 'voice_tests', 'workday_events', 'workday_metrics', 'workdays',
    ]);
  });

  it('a teacher with the current consent uploads her workday with its self-reports, activities and voice tests', async () => {
    const got = await as(db, USERS.t1, async (tx) => ({
      w: await rows(tx, 'select participant_id, school_id, classroom, duration_s from public.workdays'),
      s: await rows(tx, 'select timepoint, item, scale, value from public.self_reports order by timepoint, item'),
      e: await rows(tx, 'select seq, t_s, type, note from public.workday_events order by seq'),
      v: await rows(tx, 'select timepoint, task from public.voice_tests'),
    }));
    assert.deepEqual(got.w, [{ participant_id: 'P1', school_id: 'E1', classroom: '2B', duration_s: 14400 }]);
    assert.equal(got.s.length, 3);
    assert.deepEqual(got.e.map((r) => [r.seq, r.type, r.note]), [[0, 'recreo', null], [1, 'explicacion', 'tema nuevo']]);
    assert.deepEqual(got.v, [{ timepoint: 'pre', task: 'vowel' }]);
  });

  it('the workday keeps the summary of the stable reference its doses used', async () => {
    const baseline = { createdAt: '2026-12-01T12:00:00.000Z', levelDbfs: -31.1, cvPct: 4.2, spreadDb: 0.8 };
    await as(db, USERS.t1, async (tx) => {
      await submit(tx, workday('KB', 'P1', 'E1', { ownVoiceBaseline: baseline }));
      assert.deepEqual((await rows(tx, `select own_voice_baseline from public.workdays where sync_key = 'KB'`))[0].own_voice_baseline, baseline);
    });
    await assert.rejects(as(db, USERS.t1, (tx) => submit(tx, workday('KB2', 'P1', 'E1', { ownVoiceBaseline: 'x' }))), code('23514'), 'an object');
    await db.query(`delete from public.workdays where sync_key = 'KB'`); // keep the counts of the later tests
  });

  it('a laboratory session keeps its condition, and its short recovery points (odd/tasks/modo-laboratorio.md)', async () => {
    const protocol = { mode: 'lab', condition: 'B' };
    await as(db, USERS.t1, async (tx) => {
      const w = workday('KL', 'P1', 'E1', { protocol });
      w.recovery = [{ slot: 'L5', recordedAt: '2026-11-27T15:05:00Z', minutesAfterEnd: 5, fatigue: 40 }, { slot: 'L15', recordedAt: '2026-11-27T15:15:00Z', minutesAfterEnd: 15, fatigue: 30 }];
      await submit(tx, w);
      assert.deepEqual((await rows(tx, `select protocol from public.workdays where sync_key = 'KL'`))[0].protocol, protocol);
      assert.deepEqual(await rows(tx, `select slot from public.recovery_points where sync_key = 'KL' order by minutes_after_end`), [{ slot: 'L5' }, { slot: 'L15' }]);
    });
    await assert.rejects(as(db, USERS.t1, (tx) => submit(tx, workday('KL2', 'P1', 'E1', { protocol: { mode: 'lab', condition: 'Z' } }))), code('23514'), 'a known condition');
    for (const [i, protocol] of [{ mode: 'lab' }, { condition: 'A' }, {}].entries()) {
      await assert.rejects(as(db, USERS.t1, (tx) => submit(tx, workday(`KL3${i}`, 'P1', 'E1', { protocol }))), code('23514'), `incomplete: ${JSON.stringify(protocol)}`);
    }
    await db.query(`delete from public.workdays where sync_key = 'KL'`); // keep the counts of the later tests
  });

  it('the workday keeps the job activity, from a closed list or «Otra» with a word (odd/tasks/pantallas-voz-laboral.md)', async () => {
    await as(db, USERS.t1, async (tx) => {
      await submit(tx, workday('KW1', 'P1', 'E1', { work: { activity: 'otra', other: 'guía' } }));
      assert.deepEqual((await rows(tx, `select work from public.workdays where sync_key = 'KW1'`))[0].work, { activity: 'otra', other: 'guía' });
    });
    for (const [i, work] of [{ activity: 'piloto' }, { activity: 'otra' }, { activity: 'canto', other: 'coro' }, {}, { activity: 'canto', x: 1 }].entries()) {
      await assert.rejects(as(db, USERS.t1, (tx) => submit(tx, workday(`KW2${i}`, 'P1', 'E1', { work }))), code('23514'), JSON.stringify(work));
    }
    await db.query(`delete from public.workdays where sync_key = 'KW1'`); // keep the counts of the later tests
  });

  it('the workday keeps its CIUO-88 code, 4 digits, and «Otra» may be named by it (odd/tasks/cuil-seudonimo-ciuo.md, S2)', async () => {
    await as(db, USERS.t1, async (tx) => {
      await submit(tx, workday('KC1', 'P1', 'E1', { work: { activity: 'call_center', ciuo: '4223' } }));
      await submit(tx, workday('KC2', 'P1', 'E1', { work: { activity: 'otra', ciuo: '5113' } }));
      assert.deepEqual((await rows(tx, `select work from public.workdays where sync_key = 'KC1'`))[0].work, { activity: 'call_center', ciuo: '4223' });
    });
    for (const [i, work] of [{ activity: 'canto', ciuo: '245' }, { activity: 'canto', ciuo: 2453 }, { activity: 'canto', ciuo: 'abcd' }, { activity: 'canto', ciuo: '2453', other: 'coro' }].entries()) {
      await assert.rejects(as(db, USERS.t1, (tx) => submit(tx, workday(`KC3${i}`, 'P1', 'E1', { work }))), code('23514'), JSON.stringify(work));
    }
    await db.query(`delete from public.workdays where sync_key in ('KC1', 'KC2')`); // keep the counts of the later tests
  });

  it('pauses marked live are workday events (odd/tasks/pantallas-voz-laboral.md, S4)', async () => {
    await as(db, USERS.t1, async (tx) => {
      const w = workday('KP1', 'P1', 'E1');
      w.events = [{ tS: 100, type: 'pausa', note: 'almuerzo' }, { tS: 400, type: 'fin_pausa' }];
      await submit(tx, w);
      assert.deepEqual(await rows(tx, `select type, note from public.workday_events where sync_key = 'KP1' order by seq`), [{ type: 'pausa', note: 'almuerzo' }, { type: 'fin_pausa', note: null }]);
    });
    await db.query(`delete from public.workdays where sync_key = 'KP1'`); // keep the counts of the later tests
  });

  it('a re-sent workday replaces its rows and keeps the recovery points', async () => {
    await as(db, USERS.t1, async (tx) => {
      await submit(tx, workday('KR', 'P1', 'E1'));
      await tx.query(`insert into public.recovery_points values ('KR', 'R30', now(), 31, 30)`);
      const again = workday('KR', 'P1', 'E1', { classroom: 'Box Clientes' });
      again.selfReports = again.selfReports.slice(0, 1);
      await submit(tx, again);
      assert.deepEqual(await rows(tx, `select classroom from public.workdays where sync_key = 'KR'`), [{ classroom: 'Box Clientes' }]);
      assert.equal((await rows(tx, `select 1 from public.self_reports where sync_key = 'KR'`)).length, 1);
      assert.equal((await rows(tx, `select 1 from public.recovery_points where sync_key = 'KR'`)).length, 1);
    });
  });

  it('the recovery points travel with the workday: added or corrected, never removed by a re-send', async () => {
    await as(db, USERS.t1, async (tx) => {
      const w = workday('KV', 'P1', 'E1');
      w.recovery = [{ slot: 'R30', recordedAt: '2026-11-27T15:31:00Z', minutesAfterEnd: 31, fatigue: 30 }];
      await submit(tx, w);
      w.recovery = [{ slot: 'R30', recordedAt: '2026-11-27T15:31:00Z', minutesAfterEnd: 31, fatigue: 25 }, { slot: 'R60', recordedAt: '2026-11-27T16:00:00Z', minutesAfterEnd: 60, fatigue: 20 }];
      await submit(tx, w);
      await submit(tx, workday('KV', 'P1', 'E1')); // without recovery
      assert.deepEqual(await rows(tx, `select slot, fatigue from public.recovery_points where sync_key = 'KV' order by slot`), [{ slot: 'R30', fatigue: 25 }, { slot: 'R60', fatigue: 20 }]);
    });
    const bad = workday('KW', 'P1', 'E1');
    bad.recovery = [{ slot: 'R45', recordedAt: '2026-11-27T15:31:00Z', minutesAfterEnd: 45, fatigue: 30 }];
    await assert.rejects(as(db, USERS.t1, (tx) => submit(tx, bad)), code('23514'));
  });

  it('refuses uploads without sign-in, without consent, for another code or school, or from another role', async () => {
    await assert.rejects(as(db, USERS.stranger, (tx) => submit(tx, workday('X', 'P1', 'E1'))), code('PT403'));
    await assert.rejects(as(db, USERS.t2, (tx) => submit(tx, workday('X2', 'P2', 'E1'))), code('PT403'), 'no consent');
    await assert.rejects(as(db, USERS.t1, (tx) => submit(tx, workday('X3', 'P2', 'E1'))), code('PT403'), 'another code');
    await assert.rejects(as(db, USERS.t1, (tx) => submit(tx, workday('X4', 'P1', 'E2'))), code('PT403'), 'another school');
    await assert.rejects(as(db, USERS.t3, (tx) => submit(tx, workday('K1', 'P3', 'E2'))), code('PT403'), 'another teacher\'s sync key');
    await assert.rejects(as(db, USERS.dir, (tx) => submit(tx, workday('X5', 'P1', 'E1'))), code('PT403'), 'a director');
    await assert.rejects(as(db, USERS.an1, (tx) => submit(tx, workday('X6', 'P1', 'E1'))), code('PT403'), 'an analyst');
    await assert.rejects(as(db, null, (tx) => submit(tx, workday('X7', 'P1', 'E1'))), code('42501'), 'anon cannot call it');
  });

  it('refuses computed or malformed data: unknown fields, values off their scale, audio in a voice test', async () => {
    const t1 = (payload) => as(db, USERS.t1, (tx) => submit(tx, payload));
    await assert.rejects(t1(workday('Y1', 'P1', 'E1', { doses: { none: 1 } })), code('22023'));
    const borg = workday('Y2', 'P1', 'E1');
    borg.selfReports = [{ timepoint: 'pre', item: 'effort', scale: 'borg_cr10', value: 1.5 }];
    await assert.rejects(t1(borg), code('23514'));
    const vas = workday('Y3', 'P1', 'E1');
    vas.selfReports = [{ timepoint: 'post', item: 'fatigue', scale: 'borg_cr10', value: 3 }];
    await assert.rejects(t1(vas), code('23514'), 'fatigue is a VAS');
    const longArray = workday('Y4', 'P1', 'E1');
    longArray.voiceTests = [{ timepoint: 'pre', task: 'vowel', result: { audioRetained: false, samples: Array(101).fill(0) } }];
    await assert.rejects(t1(longArray), code('22023'));
    const audio = workday('Y5', 'P1', 'E1');
    audio.voiceTests = [{ timepoint: 'pre', task: 'vowel', result: { audioRetained: true } }];
    await assert.rejects(t1(audio), code('23514'));
    await assert.rejects(t1({ ...workday('Y6', 'P1', 'E1'), format: 'vd-des-workdays/1' }), code('22023'));
    const encoded = workday('Y7', 'P1', 'E1');
    encoded.voiceTests = [{ timepoint: 'pre', task: 'vowel', result: { audioRetained: false, wav: `UklGR${'A'.repeat(300)}` } }];
    await assert.rejects(t1(encoded), code('22023'), 'no audio as a long string either');
    assert.deepEqual(await rows(db, `select sync_key from public.workdays where sync_key like 'Y%'`), [], 'nothing half-written');
  });

  it('frames go after their workday, only to the teacher who uploaded it, without a stale tail', async () => {
    await assert.rejects(as(db, USERS.t1, (tx) => submitFrames(tx, part('NOPE', 0, 1))), code('PT425'));
    await assert.rejects(as(db, USERS.t3, (tx) => submitFrames(tx, part('K1', 0, 1))), code('PT403'));
    await as(db, USERS.t1, async (tx) => {
      for (let p = 0; p < 3; p++) await submitFrames(tx, part('K1', p, 3));
      await submitFrames(tx, part('K1', 0, 2));
      assert.deepEqual((await rows(tx, `select part from public.frames where sync_key = 'K1' order by part`)).map((r) => r.part), [0, 1]);
    });
    await assert.rejects(as(db, USERS.t1, (tx) => submitFrames(tx, { ...part('K1', 0, 1), data: 'no base64!' })), code('22023'));
  });

  it('each role reads only its scope: own workdays, none for the director, the schools of each analyst', async () => {
    await as(db, USERS.t3, (tx) => submitFrames(tx, part('K3', 0, 1)));
    const keys = (user, table = 'workdays') => as(db, user, async (tx) => (await rows(tx, `select distinct sync_key from public.${table} order by sync_key`)).map((r) => r.sync_key));
    assert.deepEqual(await keys(USERS.t1), ['K1', 'KR', 'KV']);
    assert.deepEqual(await keys(USERS.t2), []);
    assert.deepEqual(await keys(USERS.t3), ['K3']);
    assert.deepEqual(await keys(USERS.dir), [], 'the director gets aggregates from a server function, never rows');
    assert.deepEqual(await keys(USERS.an1), ['K1', 'KR', 'KV']);
    assert.deepEqual(await keys(USERS.anAll), ['K1', 'K3', 'KR', 'KV']);
    assert.deepEqual(await keys(USERS.stranger), []);
    for (const table of ['frames', 'self_reports', 'workday_events', 'voice_tests']) {
      assert.ok(!(await keys(USERS.t1, table)).includes('K3'), `t1 does not read ${table} of K3`);
      assert.deepEqual(await keys(USERS.dir, table), [], `director reads no ${table}`);
      assert.ok((await keys(USERS.anAll, table)).includes('K3'), `the analyst of every school reads ${table} of K3`);
      assert.ok(!(await keys(USERS.an1, table)).includes('K3'), `the analyst of E1 does not read ${table} of K3`);
    }
    await assert.rejects(as(db, null, (tx) => tx.query('select * from public.workdays')), code('42501'), 'anon reads nothing');
  });

  it('a teacher records and corrects her recovery, also later, and only on her own workdays', async () => {
    await as(db, USERS.t1, async (tx) => {
      await tx.query(`insert into public.recovery_points values ('K1', 'NEXT', now(), 1200, 15)`);
      await tx.query(`update public.recovery_points set fatigue = 12 where sync_key = 'K1' and slot = 'NEXT'`);
      assert.deepEqual(await rows(tx, `select fatigue from public.recovery_points where sync_key = 'K1'`), [{ fatigue: 12 }]);
    });
    await assert.rejects(as(db, USERS.t3, (tx) => tx.query(`insert into public.recovery_points values ('K1', 'R60', now(), 60, 20)`)), code('42501'));
    await assert.rejects(as(db, USERS.an1, (tx) => tx.query(`insert into public.recovery_points values ('K1', 'R60', now(), 60, 20)`)), code('42501'));
    await assert.rejects(as(db, USERS.t1, (tx) => tx.query(`insert into public.recovery_points values ('K1', 'R60', now(), 60, 101)`)), code('23514'));
  });

  it('a teacher accepts and withdraws only her own consent; she cannot undo a withdrawal', async () => {
    await as(db, USERS.t2, (tx) => tx.query(`insert into public.consents (participant_id, version) values ('P2', 'vd-consent-datos-v4')`));
    await as(db, USERS.t2, (tx) => submit(tx, workday('K2', 'P2', 'E1')));
    await assert.rejects(as(db, USERS.t2, (tx) => tx.query(`insert into public.consents (participant_id, version) values ('P1', 'vd-consent-datos-v4')`)), code('42501'));
    await as(db, USERS.t2, (tx) => tx.query(`update public.consents set withdrawn_at = now() where participant_id = 'P2'`));
    await assert.rejects(as(db, USERS.t2, (tx) => submit(tx, workday('K2b', 'P2', 'E1'))), code('PT403'), 'no uploads after withdrawing');
    await assert.rejects(as(db, USERS.t2, (tx) => submitFrames(tx, part('K2', 0, 1))), code('PT403'), 'no frames after withdrawing');
    await assert.rejects(as(db, USERS.t2, (tx) => tx.query(`insert into public.recovery_points values ('K2', 'R30', now(), 30, 20)`)), code('42501'), 'no recovery after withdrawing');
    await assert.rejects(as(db, USERS.t2, (tx) => tx.query(`update public.consents set withdrawn_at = null where participant_id = 'P2'`)), code('42501'));
    await assert.rejects(as(db, USERS.t2, (tx) => tx.query(`update public.consents set version = 'vd-consent-datos-v9' where participant_id = 'P2'`)), code('42501'));
    await as(db, USERS.t2, (tx) => tx.query(`insert into public.consents (participant_id, version) values ('P2', 'vd-consent-datos-v4')`));
    await as(db, USERS.t2, (tx) => submit(tx, workday('K2c', 'P2', 'E1')));
    await assert.rejects(as(db, USERS.t2, (tx) => tx.query(`insert into public.consents (participant_id, version) values ('P2', 'vd-consent-datos-v4')`)), code('23505'), 'one active acceptance per version');
  });

  it('nobody but the study lead changes schools, codes or roles; each person reads only her own role', async () => {
    for (const user of [USERS.t1, USERS.dir, USERS.anAll]) {
      await assert.rejects(as(db, user, (tx) => tx.query(`insert into public.members (user_id, role, school_id) values ('${user}', 'analyst', null)`)), code('42501'));
      await assert.rejects(as(db, user, (tx) => tx.query(`insert into public.participants values ('P9', 'E1')`)), code('42501'));
    }
    const roles = await as(db, USERS.t1, (tx) => rows(tx, 'select role, participant_id from public.members'));
    assert.deepEqual(roles, [{ role: 'teacher', participant_id: 'P1' }]);
  });

  it('the weekly schedule: the teacher writes her own with consent, her analyst reads it, nobody else', async () => {
    const days = JSON.stringify({ mon: { start: '08:00', end: '12:00', breaks: [{ start: '10:00', end: '10:15' }] }, tue: null, wed: null, thu: null, fri: null });
    await as(db, USERS.t1, (tx) => tx.query(`insert into public.schedules (participant_id, valid_from, days) values ('P1', '2026-11-30', $1::jsonb)`, [days]));
    await as(db, USERS.t1, (tx) => tx.query(`update public.schedules set days = $1::jsonb where participant_id = 'P1'`, [days]));
    await assert.rejects(as(db, USERS.t3, (tx) => tx.query(`insert into public.schedules (participant_id, valid_from, days) values ('P1', '2026-12-01', $1::jsonb)`, [days])), code('42501'), 'another teacher');
    await assert.rejects(as(db, USERS.t1, (tx) => tx.query(`insert into public.schedules (participant_id, valid_from, days) values ('P1', '2026-12-02', '{"xyz": null}'::jsonb)`)), code('23514'), 'only the days of the week');
    await as(db, USERS.t1, (tx) => tx.query(`insert into public.schedules (participant_id, valid_from, days) values ('P1', '2026-12-04', '{"sat": {"start": "09:00", "end": "13:00", "breaks": [{"start": "11:00", "end": "11:15", "type": "desayuno"}]}, "sun": null}'::jsonb)`));
    await assert.rejects(as(db, USERS.t1, (tx) => tx.query(`insert into public.schedules (participant_id, valid_from, days) values ('P1', '2026-12-05', '{"mon": {"start": "08:00", "end": "12:00", "breaks": [{"start": "10:00", "end": "10:15", "type": "siesta"}]}}'::jsonb)`)), code('23514'), 'a known pause type');
    await db.query(`delete from public.schedules where valid_from = '2026-12-04'`); // keep the reads below
    await assert.rejects(as(db, USERS.t1, (tx) => tx.query(`insert into public.schedules (participant_id, valid_from, days) values ('P1', '2026-12-03', '{"mon": {"start": "12:00", "end": "08:00", "breaks": []}}'::jsonb)`)), code('23514'), 'end before start');
    const read = async (user) => (await as(db, user, (tx) => tx.query('select participant_id from public.schedules'))).rows.map((r) => r.participant_id);
    assert.deepEqual(await read(USERS.t1), ['P1']);
    assert.deepEqual(await read(USERS.an1), ['P1']);
    assert.deepEqual(await read(USERS.dir), [], 'the director reads no schedule');
    assert.deepEqual(await read(USERS.t3), []);
  });

  it('the stable voice reference: the teacher keeps her own with consent, her analyst reads it, nobody changes it', async () => {
    const readings = JSON.stringify([1, 2, 3].map(() => ({ method: 'connected_speech', p50Dbfs: -31 })));
    const insert = (participant, extra = {}) => {
      const b = { device: 'dev-12345678', mic: 'mic-0a1b2c3d', a0: 0.028, readings, ...extra };
      return `insert into public.voice_baselines (participant_id, device_id, microphone, created_at, a0_rms, level_dbfs, cv_pct, spread_db, readings)
        values ('${participant}', '${b.device}', '${b.mic}', '2026-12-02T12:00:00Z', ${b.a0}, -31.06, 4.2, 0.8, '${b.readings}'::jsonb)`;
    };
    await as(db, USERS.t1, (tx) => tx.query(insert('P1')));
    await assert.rejects(as(db, USERS.t3, (tx) => tx.query(insert('P1', { device: 'dev-87654321' }))), code('42501'), 'another teacher');
    await db.query(`update public.consents set withdrawn_at = now() where participant_id = 'P2' and withdrawn_at is null`);
    await assert.rejects(as(db, USERS.t2, (tx) => tx.query(insert('P2'))), code('42501'), 'without the current consent');
    await assert.rejects(as(db, USERS.t1, (tx) => tx.query(insert('P1', { device: 'dev-2', readings: JSON.stringify([{}, {}]) }))), code('23514'), 'three readings');
    await assert.rejects(as(db, USERS.t1, (tx) => tx.query(insert('P1', { device: 'dev-22222222', mic: 'AirPods de María' }))), code('23514'), 'a key, never the microphone label');
    await assert.rejects(as(db, USERS.t1, (tx) => tx.query(insert('P1', { device: 'dev-33333333', a0: 0 }))), code('23514'), 'A0 > 0');
    await assert.rejects(as(db, USERS.t1, (tx) => tx.query(`update public.voice_baselines set a0_rms = 0.5`)), code('42501'), 'a reference is never edited');
    const read = async (user) => (await as(db, user, (tx) => tx.query('select participant_id from public.voice_baselines'))).rows.map((r) => r.participant_id);
    assert.deepEqual(await read(USERS.t1), ['P1']);
    assert.deepEqual(await read(USERS.an1), ['P1']);
    assert.deepEqual(await read(USERS.dir), [], 'the director reads none');
    assert.deepEqual(await read(USERS.t3), []);
  });

  it('withdrawal deletes everything of one code, and only the service role can run it', async () => {
    await db.query(`insert into public.schedules (participant_id, valid_from, days) values ('P3', '2026-11-30', '{"mon": null}'::jsonb)`);
    await db.query(`insert into public.voice_baselines (participant_id, device_id, microphone, created_at, a0_rms, level_dbfs, cv_pct, spread_db, readings)
      values ('P3', 'dev-12345678', 'mic-0a1b2c3d', now(), 0.02, -34, 3, 1, '[{}, {}, {}]'::jsonb)`);
    await assert.rejects(as(db, USERS.anAll, (tx) => tx.query(`select public.withdraw_participant('P3')`)), code('42501'));
    const removed = await db.transaction(async (tx) => {
      await tx.exec('set local role service_role');
      return (await rows(tx, `select public.withdraw_participant('P3') as n`))[0].n;
    });
    assert.equal(removed, 1);
    for (const table of ['workdays', 'frames', 'self_reports', 'workday_events', 'voice_tests', 'recovery_points']) {
      assert.deepEqual(await rows(db, `select 1 from public.${table} where sync_key = 'K3'`), [], `${table} of K3 deleted`);
    }
    assert.ok((await rows(db, `select withdrawn_at from public.consents where participant_id = 'P3'`))[0].withdrawn_at);
    assert.deepEqual(await rows(db, `select 1 from public.schedules where participant_id = 'P3'`), [], 'the schedule goes too');
    assert.deepEqual(await rows(db, `select 1 from public.voice_baselines where participant_id = 'P3'`), [], 'and the stable voice reference');
    assert.equal((await rows(db, `select 1 from public.workdays where participant_id = 'P1'`)).length, 3, 'other codes untouched');
  });

  it('can be run again over itself (idempotent)', async () => {
    await db.exec(SCHEMA);
    assert.equal((await rows(db, 'select count(*)::int as n from public.workdays'))[0].n, 5);
  });
});

// «Altas» (odd/tasks/altas-responsable.md, S4): the study lead role and the registration the
// Edge Function `altas` runs with the service role.
describe('study lead and account registration (supabase/schema.sql)', () => {
  let db;
  const LEAD = '00000000-0000-4000-8000-0000000000aa';
  const NEW1 = '00000000-0000-4000-8000-0000000000b1';
  const NEW2 = '00000000-0000-4000-8000-0000000000b2';
  const CODE1 = 'T-0123456789ABCDEF01234567';
  const CODE2 = 'T-FEDCBA987654321001234567';
  const asService = (fn) => db.transaction(async (tx) => { await tx.exec('set local role service_role'); return fn(tx); });
  const register = (tx, user, role, school, label, participant) =>
    tx.query('select public.lead_register($1::uuid, $2, $3, $4, $5) as s', [user, role, school, label, participant]).then((r) => r.rows[0].s);

  before(async () => {
    db = await createDatabase();
    await db.exec(`insert into auth.users (id, email) values ('${LEAD}', 'lider@estudio.org'), ('${NEW1}', 'Ana@Empresa.com'), ('${NEW2}', 'bruno@empresa.com');
      insert into public.members (user_id, role) values ('${LEAD}', 'lead');`);
  });

  it('a lead has no school and no participant', async () => {
    await assert.rejects(db.query(`insert into public.members (user_id, role, school_id) values ('${NEW2}', 'lead', 'E1')`), code('23514'));
    assert.deepEqual(await as(db, LEAD, (tx) => rows(tx, 'select role from public.members')), [{ role: 'lead' }]);
  });

  it('registers a worker: the CUIT as workplace, the pseudonym as participant; again is «exists»', async () => {
    const first = await asService((tx) => register(tx, NEW1, 'teacher', '30707070702', 'Call center Norte', CODE1));
    assert.equal(first, 'created');
    assert.deepEqual(await rows(db, `select label from public.schools where school_id = '30707070702'`), [{ label: 'Call center Norte' }]);
    assert.deepEqual(await rows(db, `select role, school_id, participant_id from public.members where user_id = '${NEW1}'`),
      [{ role: 'teacher', school_id: '30707070702', participant_id: CODE1 }]);
    assert.equal(await asService((tx) => register(tx, NEW1, 'teacher', '30707070702', null, CODE1)), 'exists');
  });

  it('registers a director of a workplace', async () => {
    assert.equal(await asService((tx) => register(tx, NEW2, 'director', '30707070702', null, null)), 'created');
    assert.equal(await asService((tx) => register(tx, NEW2, 'director', '30707070702', null, null)), 'exists');
  });

  it('refuses a CUIL already used by another email, another CUIT for the same CUIL, and a second worker code for one email', async () => {
    await assert.rejects(asService((tx) => register(tx, NEW2, 'teacher', '30707070702', null, CODE1)), /otro correo/);
    await assert.rejects(asService((tx) => register(tx, NEW2, 'teacher', '33693450239', null, CODE1)), /otro CUIT/);
    await assert.rejects(asService((tx) => register(tx, NEW1, 'teacher', '30707070702', null, CODE2)), /ya es de otro trabajador/);
  });

  it('refuses analysts and leads, bad CUITs and codes that are not pseudonyms', async () => {
    for (const [role, school, participant] of [['analyst', '30707070702', null], ['lead', '30707070702', null], ['teacher', 'E-25', CODE2], ['teacher', '30707070702', 'P-0421']]) {
      await assert.rejects(asService((tx) => register(tx, NEW2, role, school, null, participant)), code('22023'), `${role} ${school} ${participant}`);
    }
  });

  it('only the service role runs the registration and finds a user by email', async () => {
    await assert.rejects(as(db, LEAD, (tx) => register(tx, NEW2, 'teacher', '30707070702', null, CODE2)), code('42501'));
    await assert.rejects(as(db, LEAD, (tx) => tx.query(`select public.user_id_by_email('ana@empresa.com')`)), code('42501'));
    const found = await asService((tx) => rows(tx, `select public.user_id_by_email(' ana@EMPRESA.com ') as id`));
    assert.equal(found[0].id, NEW1);
    assert.equal((await asService((tx) => rows(tx, `select public.user_id_by_email('nadie@x.com') as id`)))[0].id, null);
  });
});

// Self sign-up (odd/tasks/cuenta-email.md, T1, S2-S4): a person creates her own account with email
// and password; once signed in she joins as a worker with a random pseudonymous code and no school.
describe('self sign-up: a worker without institution (supabase/schema.sql)', () => {
  let db;
  const SELF = '00000000-0000-4000-8000-0000000000c1';
  const OTHER = '00000000-0000-4000-8000-0000000000c2';
  const join = (tx) => tx.query('select public.join_as_worker() as code').then((r) => r.rows[0].code);

  before(async () => {
    db = await createDatabase();
    await db.exec(`insert into auth.users (id, email) values ('${SELF}', 'ana@correo.com'), ('${OTHER}', 'bruno@correo.com');`);
  });

  it('a new account joins as a worker with its own random code and no school; joining again keeps it', async () => {
    const first = await as(db, SELF, join);
    assert.match(first, /^U-[0-9A-F]{24}$/);
    assert.deepEqual(await as(db, SELF, (tx) => rows(tx, 'select role, school_id, participant_id from public.members')),
      [{ role: 'teacher', school_id: null, participant_id: first }]);
    assert.deepEqual(await rows(db, `select school_id from public.participants where participant_id = $1`, [first]), [{ school_id: null }]);
    assert.equal(await as(db, SELF, join), first);
    const other = await as(db, OTHER, join);
    assert.notEqual(other, first);
  });

  it('she uploads her workday without a school once she consents, and cannot claim one', async () => {
    const me = await as(db, SELF, join);
    await as(db, SELF, (tx) => tx.query(`insert into public.consents (participant_id, version) values ($1, 'vd-consent-datos-v4')`, [me]));
    const w = workday('S1', me, undefined);
    delete w.workday.schoolId;
    await as(db, SELF, (tx) => submit(tx, w));
    assert.deepEqual(await as(db, SELF, (tx) => rows(tx, 'select participant_id, school_id from public.workdays')),
      [{ participant_id: me, school_id: null }]);
    await assert.rejects(as(db, SELF, (tx) => submit(tx, workday('S2', me, 'E1'))), code('PT403'), 'a school she does not have');
  });

  it('only a signed-in account may run it, with an empty search path', async () => {
    const [f] = await rows(db, `select has_function_privilege('anon', 'public.join_as_worker()', 'execute') as anon,
      has_function_privilege('authenticated', 'public.join_as_worker()', 'execute') as authenticated,
      proconfig from pg_proc where proname = 'join_as_worker'`);
    assert.deepEqual([f.anon, f.authenticated, f.proconfig], [false, true, ['search_path=""']]);
  });

  it('nobody signed out joins, and a person with another role does not become a worker', async () => {
    await assert.rejects(as(db, null, join), code('42501'));
    await assert.rejects(as(db, USERS.dir, join), code('PT403'));
    await assert.rejects(as(db, USERS.an1, join), code('PT403'));
    assert.equal(await as(db, USERS.t1, join), 'P1', 'a worker registered by the lead keeps her code');
  });
});
