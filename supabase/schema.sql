-- Role-based schema (odd/tasks/base-por-roles.md, T1; design: Diseño de la base de datos VocalDose).
-- Run it once in the project's SQL editor (or as a migration). It holds no secret and is idempotent.
--
-- Model
-- - The database keeps only what is measured or declared in a workday: identification, the
--   primary frames, self-reports, recovery points, marked activities and the results of the
--   voice tests (their audio is deleted on the phone, so they cannot be recomputed). It never
--   keeps audio, the speaker template, I_k, H_k, doses or any other load computed from frames:
--   every board computes them on read.
-- - Every person signs in with Supabase Auth (email link or password) and has a role in public.members:
--   teacher (one participant code), director (one school) or analyst (one school, or every
--   school when school_id is null). Row Level Security enforces what each role reads:
--     teacher  -> her own workdays and everything under them;
--     director -> no rows (Dirección gets aggregates of 3+ teachers from a server function, T5);
--     analyst  -> every workday of her schools.
-- - Teachers write through public.submit_workday and public.submit_frames (security definer,
--   validated, idempotent by sync key), and directly into recovery_points and consents (RLS).
-- - Accounts, roles, schools and participant codes are created by the study lead (console or the
--   Edge Function `altas`), except a worker's own account: she signs up with email and password and
--   joins through public.join_as_worker, with a random code and no school. Nobody else can change them.
-- - New names (workdays, frames, submit_*) do not clash with the 0.9.0 objects
--   (workday_sync, workday_frames, upsert_workdays, upload_workday_frames, analysts,
--   upload_tokens), so both run side by side until the app switches; supabase/drop_v1.sql then
--   removes the old ones (by hand).
--
-- Setting up a teacher (SQL editor, service role), after inviting her email from
-- Authentication > Users:
--   insert into public.schools (school_id, label) values ('E-25', 'Escuela 25');
--   insert into public.participants (participant_id, school_id) values ('P-0421', 'E-25');
--   insert into public.members (user_id, role, school_id, participant_id)
--   values ((select id from auth.users where email = '<her email>'), 'teacher', 'E-25', 'P-0421');
-- A director: role 'director', her school, no participant. An analyst: role 'analyst',
-- school_id null for every school.

create extension if not exists pgcrypto with schema extensions;

-- ---------- people and permissions ----------

create table if not exists public.schools (
  school_id  text primary key check (school_id ~ '^[A-Za-z0-9._-]{1,32}$'),
  label      text check (char_length(label) <= 120),
  created_at timestamptz not null default now()
);

-- A participant code is unique in the whole study, so a withdrawal deletes exactly one person.
create table if not exists public.participants (
  participant_id text primary key check (participant_id ~ '^[A-Za-z0-9._-]{1,32}$'),
  school_id      text references public.schools (school_id), -- null: a self-registered worker (odd/tasks/cuenta-email.md, S4)
  created_at     timestamptz not null default now()
);
alter table public.participants alter column school_id drop not null;

create table if not exists public.members (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references auth.users (id) on delete cascade,
  role           text not null constraint members_role_check check (role in ('teacher', 'director', 'analyst', 'lead')),
  school_id      text references public.schools (school_id),
  participant_id text references public.participants (participant_id),
  created_at     timestamptz not null default now(),
  constraint members_role_scope check (
    (role = 'teacher' and participant_id is not null)
    or (role = 'director' and participant_id is null and school_id is not null)
    or (role = 'analyst' and participant_id is null)
    or (role = 'lead' and participant_id is null and school_id is null)
  )
);
-- The study lead («responsable», odd/tasks/altas-responsable.md, S4) creates worker and director
-- accounts from the app through the Edge Function `altas`; leads themselves are created only here,
-- from the console. Existing databases get the wider checks again on every run.
alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check check (role in ('teacher', 'director', 'analyst', 'lead'));
alter table public.members drop constraint if exists members_role_scope;
alter table public.members add constraint members_role_scope check (
  (role = 'teacher' and participant_id is not null)
  or (role = 'director' and participant_id is null and school_id is not null)
  or (role = 'analyst' and participant_id is null)
  or (role = 'lead' and participant_id is null and school_id is null));
create unique index if not exists members_one_teacher_per_user on public.members (user_id) where role = 'teacher';
create unique index if not exists members_unique_role on public.members (user_id, role, coalesce(school_id, '*'));

create table if not exists public.consents (
  id             bigint generated always as identity primary key,
  participant_id text not null references public.participants (participant_id) on delete cascade,
  version        text not null check (version ~ '^vd-consent-datos-v[0-9]+$'),
  accepted_at    timestamptz not null default now(),
  withdrawn_at   timestamptz
);
-- One active acceptance per version; after a withdrawal the teacher may accept again (a new row),
-- so the history of acceptances and withdrawals is kept. Replaces an earlier unique constraint.
alter table public.consents drop constraint if exists consents_participant_id_version_key;
create unique index if not exists consents_one_active on public.consents (participant_id, version) where withdrawn_at is null;

-- ---------- workdays and what hangs from them ----------

create table if not exists public.workdays (
  sync_key          text primary key check (char_length(sync_key) between 1 and 128),
  workday_id        text not null check (char_length(workday_id) between 1 and 128),
  participant_id    text not null references public.participants (participant_id) on delete cascade,
  school_id         text references public.schools (school_id), -- null for a worker without institution
  classroom         text not null constraint workdays_classroom_check check (char_length(classroom) <= 32 and classroom ~ '^[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ._-]+( [A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ._-]+)*$'),
  work_date         date not null,
  started_at        timestamptz not null,
  duration_s        double precision not null check (duration_s >= 0 and duration_s <= 86400),
  device_id         text check (device_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  app_version       text not null check (char_length(app_version) between 1 and 32),
  algorithm_version text not null check (char_length(algorithm_version) between 1 and 32),
  checkpoint_status text check (checkpoint_status in ('recovered')),
  own_voice_ref     jsonb check (own_voice_ref is null or jsonb_typeof(own_voice_ref) = 'object'),
  capture           jsonb check (capture is null or jsonb_typeof(capture) = 'object'),
  received_at       timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.workdays alter column school_id drop not null;
-- Summary of the stable own-voice reference the doses used (odd/tasks/linea-base-a0.md, T3);
-- added after the first release, so existing projects get it here.
alter table public.workdays add column if not exists own_voice_baseline jsonb
  check (own_voice_baseline is null or jsonb_typeof(own_voice_baseline) = 'object');
-- Laboratory reading study (odd/tasks/modo-laboratorio.md): the session's condition, A-D, or E, the
-- functional test of the app (30 s of reading, never analysed).
-- Both keys are required: a missing key would make the comparisons null, and a null CHECK passes.
alter table public.workdays add column if not exists protocol jsonb;
alter table public.workdays drop constraint if exists workdays_protocol_check;
alter table public.workdays add constraint workdays_protocol_check
  check (protocol is null or (jsonb_typeof(protocol) = 'object' and protocol ?& array['mode', 'condition']
    and protocol ->> 'mode' = 'lab' and protocol ->> 'condition' in ('A', 'B', 'C', 'D', 'E')
    and (protocol - 'mode' - 'condition') = '{}'::jsonb));
-- Job activity of the person measured (odd/tasks/pantallas-voz-laboral.md, S3): a closed list, or
-- «otra». Each workday also carries its CIUO-88 code, 4 digits only, never the title
-- (odd/tasks/cuil-seudonimo-ciuo.md, S2; the app checks it against the list). «otra» is named by
-- the code or, in older records, by a word of 1-40 characters. Every key is checked where present
-- and required where it applies (a missing key would make the comparisons null, and a null CHECK passes).
alter table public.workdays add column if not exists work jsonb;
alter table public.workdays drop constraint if exists workdays_work_check;
alter table public.workdays add constraint workdays_work_check
  check (work is null or (jsonb_typeof(work) = 'object' and work ? 'activity'
    and work ->> 'activity' in ('docente_inicial', 'docente_primaria', 'docente_secundaria', 'docente_universitaria',
      'call_center', 'ventas_atencion', 'locucion_medios', 'canto', 'salud', 'otra')
    and (work - 'activity' - 'other' - 'ciuo') = '{}'::jsonb
    and (not (work ? 'ciuo') or (jsonb_typeof(work -> 'ciuo') = 'string' and work ->> 'ciuo' ~ '^[0-9]{4}$'))
    and (not (work ? 'other') or (work ->> 'activity' = 'otra' and jsonb_typeof(work -> 'other') = 'string'
      and char_length(btrim(work ->> 'other')) between 1 and 40))
    and (work ->> 'activity' <> 'otra' or work ? 'other' or work ? 'ciuo')));
create index if not exists workdays_participant on public.workdays (participant_id, work_date);
create index if not exists workdays_school on public.workdays (school_id, work_date);

-- Primary frames (vd-des-frames/1): level, F0, V/W/Q/Φ, category and SNR of every frame, gzipped
-- and split in base64 parts under 2 MB. The header holds dt, the pauses and the pressure scale.
create table if not exists public.frames (
  sync_key    text not null references public.workdays (sync_key) on delete cascade,
  part        integer not null check (part >= 0),
  parts       integer not null check (parts between 1 and 64),
  header      jsonb not null,
  data        text not null,
  received_at timestamptz not null default now(),
  primary key (sync_key, part)
);

create table if not exists public.self_reports (
  sync_key  text not null references public.workdays (sync_key) on delete cascade,
  timepoint text not null check (timepoint in ('pre', 'post')),
  item      text not null check (item in ('fatigue', 'dryness', 'discomfort', 'effort')),
  scale     text not null check (scale in ('vas100', 'borg_cr10')),
  value     double precision not null,
  primary key (sync_key, timepoint, item),
  constraint self_reports_scale_of_item check ((item = 'effort') = (scale = 'borg_cr10')),
  constraint self_reports_value_in_scale check (
    (scale = 'vas100' and value between 0 and 100)
    or (scale = 'borg_cr10' and value in (0, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10))
  )
);

create table if not exists public.recovery_points (
  sync_key          text not null references public.workdays (sync_key) on delete cascade,
  slot              text not null check (slot in ('L5', 'L15', 'R30', 'R60', 'R120', 'R240', 'NEXT')),
  recorded_at       timestamptz not null,
  minutes_after_end double precision not null check (minutes_after_end >= 0 and minutes_after_end <= 2880),
  fatigue           double precision not null check (fatigue between 0 and 100),
  primary key (sync_key, slot)
);
-- The short recovery of the laboratory sessions (+5 and +15 min) came later: existing projects get it here.
alter table public.recovery_points drop constraint if exists recovery_points_slot_check;
alter table public.recovery_points add constraint recovery_points_slot_check
  check (slot in ('L5', 'L15', 'R30', 'R60', 'R120', 'R240', 'NEXT'));

-- Activities marked by the teacher; the automatic ones are recomputed from the frames.
create table if not exists public.workday_events (
  sync_key text not null references public.workdays (sync_key) on delete cascade,
  seq      integer not null check (seq >= 0),
  t_s      double precision not null check (t_s >= 0 and t_s <= 86400),
  type     text not null check (type in ('llamado_atencion', 'explicacion', 'actividad_grupal', 'recreo', 'otro', 'pausa', 'fin_pausa')),
  note     text check (char_length(note) <= 200),
  primary key (sync_key, seq)
);
-- The pauses marked live came later (odd/tasks/pantallas-voz-laboral.md, S4): existing projects get them here.
alter table public.workday_events drop constraint if exists workday_events_type_check;
alter table public.workday_events add constraint workday_events_type_check
  check (type in ('llamado_atencion', 'explicacion', 'actividad_grupal', 'recreo', 'otro', 'pausa', 'fin_pausa'));

-- Results of the PRE/POST voice tests: computed on the phone because their audio is deleted
-- there. No array longer than 100 values (spectra are averaged), never audio.
create table if not exists public.voice_tests (
  sync_key  text not null references public.workdays (sync_key) on delete cascade,
  timepoint text not null check (timepoint in ('pre', 'post')),
  task      text not null check (task in ('vowel', 'speech')),
  result    jsonb not null check (jsonb_typeof(result) = 'object' and result ->> 'audioRetained' = 'false'),
  primary key (sync_key, timepoint, task)
);

-- ---------- who is calling ----------
-- Security definer helpers read public.members without recursing into its own policies.

create or replace function public.my_participant()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.participant_id from public.members m
   where m.user_id = (select auth.uid()) and m.role = 'teacher'
   limit 1;
$$;

create or replace function public.analyst_reads(school text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
     where m.user_id = (select auth.uid()) and m.role = 'analyst'
       and (m.school_id is null or m.school_id = school)
  );
$$;

create or replace function public.can_read_workday(key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workdays w
     where w.sync_key = key
       and (w.participant_id = public.my_participant() or public.analyst_reads(w.school_id))
  );
$$;

create or replace function public.owns_workday(key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workdays w where w.sync_key = key and w.participant_id = public.my_participant()
  );
$$;

-- Consent that enables uploads; the app shows this version's text (src/store/sync-settings.js).
create or replace function public.current_consent_version()
returns text
language sql
immutable
set search_path = ''
as $$ select 'vd-consent-datos-v4'::text $$;

-- True while the calling teacher holds the current consent: every teacher write needs it
-- (workday, frames and recovery points), so nothing more arrives after a withdrawal.
create or replace function public.has_current_consent()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.consents c
     where c.participant_id = public.my_participant()
       and c.version = public.current_consent_version() and c.withdrawn_at is null
  );
$$;

revoke all on function public.my_participant(), public.analyst_reads(text), public.can_read_workday(text), public.owns_workday(text) from public, anon;
grant execute on function public.my_participant(), public.analyst_reads(text), public.can_read_workday(text), public.owns_workday(text) to authenticated;

-- ---------- privileges and row level security ----------

alter table public.schools enable row level security;
alter table public.participants enable row level security;
alter table public.members enable row level security;
alter table public.consents enable row level security;
alter table public.workdays enable row level security;
alter table public.frames enable row level security;
alter table public.self_reports enable row level security;
alter table public.recovery_points enable row level security;
alter table public.workday_events enable row level security;
alter table public.voice_tests enable row level security;

revoke all on public.schools, public.participants, public.members, public.consents, public.workdays,
  public.frames, public.self_reports, public.recovery_points, public.workday_events, public.voice_tests
  from anon, authenticated;
grant select on public.schools, public.participants, public.members, public.consents, public.workdays,
  public.frames, public.self_reports, public.recovery_points, public.workday_events, public.voice_tests
  to authenticated;
grant insert, update on public.recovery_points to authenticated;
grant insert on public.consents to authenticated;
grant update (withdrawn_at) on public.consents to authenticated;

-- Each person sees her own role rows (the app reads them to know which screens to show).
drop policy if exists members_read_own on public.members;
create policy members_read_own on public.members for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists schools_read on public.schools;
create policy schools_read on public.schools for select to authenticated
  using (
    public.analyst_reads(school_id)
    or exists (select 1 from public.members m where m.user_id = (select auth.uid()) and m.school_id = schools.school_id)
  );

drop policy if exists participants_read on public.participants;
create policy participants_read on public.participants for select to authenticated
  using (participant_id = public.my_participant() or public.analyst_reads(school_id));

drop policy if exists consents_read on public.consents;
create policy consents_read on public.consents for select to authenticated
  using (
    participant_id = public.my_participant()
    or exists (select 1 from public.participants p where p.participant_id = consents.participant_id and public.analyst_reads(p.school_id))
  );
drop policy if exists consents_accept_own on public.consents;
create policy consents_accept_own on public.consents for insert to authenticated
  with check (participant_id = public.my_participant() and withdrawn_at is null);
drop policy if exists consents_withdraw_own on public.consents;
create policy consents_withdraw_own on public.consents for update to authenticated
  using (participant_id = public.my_participant())
  with check (participant_id = public.my_participant() and withdrawn_at is not null);

drop policy if exists workdays_read on public.workdays;
create policy workdays_read on public.workdays for select to authenticated
  using (participant_id = public.my_participant() or public.analyst_reads(school_id));

drop policy if exists frames_read on public.frames;
create policy frames_read on public.frames for select to authenticated
  using (public.can_read_workday(sync_key));
drop policy if exists self_reports_read on public.self_reports;
create policy self_reports_read on public.self_reports for select to authenticated
  using (public.can_read_workday(sync_key));
drop policy if exists workday_events_read on public.workday_events;
create policy workday_events_read on public.workday_events for select to authenticated
  using (public.can_read_workday(sync_key));
drop policy if exists voice_tests_read on public.voice_tests;
create policy voice_tests_read on public.voice_tests for select to authenticated
  using (public.can_read_workday(sync_key));

drop policy if exists recovery_read on public.recovery_points;
create policy recovery_read on public.recovery_points for select to authenticated
  using (public.can_read_workday(sync_key));
-- The teacher records her recovery directly, also days after the workday was sent.
drop policy if exists recovery_write_own on public.recovery_points;
create policy recovery_write_own on public.recovery_points for insert to authenticated
  with check (public.owns_workday(sync_key) and public.has_current_consent());
drop policy if exists recovery_update_own on public.recovery_points;
create policy recovery_update_own on public.recovery_points for update to authenticated
  using (public.owns_workday(sync_key))
  with check (public.owns_workday(sync_key) and public.has_current_consent());

-- ---------- uploads ----------

-- Payload (vd-des-upload/2):
--   { format, workday: { syncKey, workdayId, participantId, schoolId, classroom, date, startedAt,
--     durationS, deviceId?, appVersion, algorithmVersion, checkpointStatus?, ownVoiceRef?, ownVoiceBaseline?, capture? },
--     selfReports: [{ timepoint, item, scale, value }], events: [{ tS, type, note? }],
--     voiceTests: [{ timepoint, task, result }], recovery?: [{ slot, recordedAt, minutesAfterEnd, fatigue }] }
-- Errors: PT401 not signed in; PT403 not this teacher's code or school, or no current consent;
-- 22023 malformed; PT413 over 512 KB. A re-sent workday replaces its rows (idempotent by sync
-- key) except the recovery points: those in the payload are added or corrected, and none is
-- removed, because the teacher keeps recording them after the workday (also directly, via RLS).
create or replace function public.submit_workday(payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := public.my_participant();
  w jsonb := payload -> 'workday';
  key text := payload #>> '{workday,syncKey}';
  my_school text;
  owner text;
  allowed constant text[] := array['syncKey', 'workdayId', 'participantId', 'schoolId', 'classroom', 'date',
    'startedAt', 'durationS', 'deviceId', 'appVersion', 'algorithmVersion', 'checkpointStatus', 'ownVoiceRef', 'ownVoiceBaseline', 'capture', 'protocol', 'work'];
  bad_key text;
  el jsonb;
  n integer := 0;
begin
  if (select auth.uid()) is null then
    raise exception 'sign in to upload' using errcode = 'PT401';
  end if;
  if me is null then
    raise exception 'only a teacher uploads workdays' using errcode = 'PT403';
  end if;
  if octet_length(payload::text) > 512 * 1024 then
    raise exception 'workday payload too large' using errcode = 'PT413';
  end if;
  if payload ->> 'format' is distinct from 'vd-des-upload/2'
     or jsonb_typeof(w) is distinct from 'object'
     or jsonb_typeof(payload -> 'selfReports') is distinct from 'array'
     or jsonb_typeof(payload -> 'events') is distinct from 'array'
     or jsonb_typeof(payload -> 'voiceTests') is distinct from 'array'
     or jsonb_typeof(coalesce(payload -> 'recovery', '[]'::jsonb)) is distinct from 'array' then
    raise exception 'payload must be a vd-des-upload/2 workday' using errcode = '22023';
  end if;
  select k into bad_key from jsonb_object_keys(w) as k where k <> all (allowed) limit 1;
  if bad_key is not null then
    raise exception 'unknown workday field %', bad_key using errcode = '22023';
  end if;
  if jsonb_typeof(w -> 'durationS') is distinct from 'number'
     or coalesce(w ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
     or coalesce(key, '') = '' then
    raise exception 'workday needs syncKey, date and durationS' using errcode = '22023';
  end if;

  select p.school_id into my_school from public.participants p where p.participant_id = me;
  if w ->> 'participantId' is distinct from me or w ->> 'schoolId' is distinct from my_school then
    raise exception 'a teacher uploads only her own workdays' using errcode = 'PT403';
  end if;
  if not public.has_current_consent() then
    raise exception 'no current consent for uploads' using errcode = 'PT403';
  end if;
  select x.participant_id into owner from public.workdays x where x.sync_key = key;
  if owner is not null and owner <> me then
    raise exception 'this sync key belongs to another teacher' using errcode = 'PT403';
  end if;

  insert into public.workdays as x (
    sync_key, workday_id, participant_id, school_id, classroom, work_date, started_at, duration_s,
    device_id, app_version, algorithm_version, checkpoint_status, own_voice_ref, own_voice_baseline, capture, protocol, work
  ) values (
    key, w ->> 'workdayId', me, my_school, w ->> 'classroom', (w ->> 'date')::date,
    (w ->> 'startedAt')::timestamptz, (w ->> 'durationS')::double precision, w ->> 'deviceId',
    w ->> 'appVersion', w ->> 'algorithmVersion', w ->> 'checkpointStatus', w -> 'ownVoiceRef',
    w -> 'ownVoiceBaseline', w -> 'capture', w -> 'protocol', w -> 'work'
  )
  on conflict (sync_key) do update set
    workday_id = excluded.workday_id,
    classroom = excluded.classroom,
    work_date = excluded.work_date,
    started_at = excluded.started_at,
    duration_s = excluded.duration_s,
    device_id = excluded.device_id,
    app_version = excluded.app_version,
    algorithm_version = excluded.algorithm_version,
    checkpoint_status = excluded.checkpoint_status,
    own_voice_ref = excluded.own_voice_ref,
    own_voice_baseline = excluded.own_voice_baseline,
    capture = excluded.capture,
    protocol = excluded.protocol,
    work = excluded.work,
    updated_at = now()
  where x.participant_id = me; -- a concurrent claim of the same key by another teacher changes nothing
  if not found then
    raise exception 'this sync key belongs to another teacher' using errcode = 'PT403';
  end if;

  delete from public.self_reports where sync_key = key;
  delete from public.workday_events where sync_key = key;
  delete from public.voice_tests where sync_key = key;

  for el in select e.value from jsonb_array_elements(payload -> 'selfReports') as e(value) loop
    insert into public.self_reports (sync_key, timepoint, item, scale, value)
    values (key, el ->> 'timepoint', el ->> 'item', el ->> 'scale', (el ->> 'value')::double precision);
  end loop;
  for el in select e.value from jsonb_array_elements(payload -> 'events') with ordinality as e(value, i) order by e.i loop
    insert into public.workday_events (sync_key, seq, t_s, type, note)
    values (key, n, (el ->> 'tS')::double precision, el ->> 'type', el ->> 'note');
    n := n + 1;
  end loop;
  for el in select e.value from jsonb_array_elements(payload -> 'voiceTests') as e(value) loop
    if jsonb_path_exists(el -> 'result', 'strict $.** ? (@.type() == "array" && @.size() > 100)')
       or jsonb_path_exists(el -> 'result', 'strict $.** ? (@.type() == "string" && @ like_regex "^.{201}")') then
      raise exception 'voice test results hold no array over 100 values or text over 200 characters (no audio)' using errcode = '22023';
    end if;
    insert into public.voice_tests (sync_key, timepoint, task, result)
    values (key, el ->> 'timepoint', el ->> 'task', el -> 'result');
  end loop;
  perform public.store_workday_metrics(key, payload -> 'metrics');
  for el in select e.value from jsonb_array_elements(coalesce(payload -> 'recovery', '[]'::jsonb)) as e(value) loop
    insert into public.recovery_points as r (sync_key, slot, recorded_at, minutes_after_end, fatigue)
    values (key, el ->> 'slot', (el ->> 'recordedAt')::timestamptz, (el ->> 'minutesAfterEnd')::double precision, (el ->> 'fatigue')::double precision)
    on conflict (sync_key, slot) do update set
      recorded_at = excluded.recorded_at, minutes_after_end = excluded.minutes_after_end, fatigue = excluded.fatigue;
  end loop;
  return 1;
end;
$$;

-- Frame parts (vd-des-frames-part/1) of a workday the caller uploaded. PT425 (retried by the
-- device) while the workday has not arrived; PT403 for another teacher's workday.
create or replace function public.submit_frames(payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  key text := payload ->> 'syncKey';
  part_no integer;
  total integer;
  owner text;
begin
  if (select auth.uid()) is null then
    raise exception 'sign in to upload' using errcode = 'PT401';
  end if;
  if octet_length(payload::text) > 2 * 1024 * 1024 then
    raise exception 'frame part too large' using errcode = 'PT413';
  end if;
  if payload ->> 'format' is distinct from 'vd-des-frames-part/1'
     or coalesce(key, '') = ''
     or jsonb_typeof(payload -> 'part') is distinct from 'number'
     or jsonb_typeof(payload -> 'parts') is distinct from 'number'
     or jsonb_typeof(payload -> 'header') is distinct from 'object'
     or jsonb_typeof(payload -> 'data') is distinct from 'string'
     or payload #>> '{header,schema}' is distinct from 'vd-des-frames/1' then
    raise exception 'payload must be a vd-des-frames-part/1 part' using errcode = '22023';
  end if;
  part_no := (payload ->> 'part')::integer;
  total := (payload ->> 'parts')::integer;
  if total < 1 or total > 64 or part_no < 0 or part_no >= total
     or (payload ->> 'data') !~ '^[A-Za-z0-9+/]+=*$' then
    raise exception 'frame part % of % is not valid', part_no, total using errcode = '22023';
  end if;

  select w.participant_id into owner from public.workdays w where w.sync_key = key;
  if owner is null then
    raise exception 'workday % has not been received yet', key using errcode = 'PT425';
  end if;
  if owner is distinct from public.my_participant() then
    raise exception 'a teacher uploads only frames of her own workdays' using errcode = 'PT403';
  end if;
  if not public.has_current_consent() then
    raise exception 'no current consent for uploads' using errcode = 'PT403';
  end if;

  insert into public.frames as f (sync_key, part, parts, header, data)
  values (key, part_no, total, payload -> 'header', payload ->> 'data')
  on conflict (sync_key, part) do update set
    parts = excluded.parts, header = excluded.header, data = excluded.data, received_at = now();
  -- A record re-sent in fewer parts leaves no stale tail.
  delete from public.frames f where f.sync_key = key and f.part >= total;
  return 1;
end;
$$;

revoke all on function public.current_consent_version(), public.has_current_consent(), public.submit_workday(jsonb), public.submit_frames(jsonb) from public, anon;
grant execute on function public.current_consent_version(), public.has_current_consent(), public.submit_workday(jsonb), public.submit_frames(jsonb) to authenticated;

-- ---------- withdrawal of consent ----------
-- Deletes every workday of a participant code, with its frames, self-reports, recovery points,
-- activities and voice tests (cascade), her weekly schedules and her stable voice references, and
-- marks her consents withdrawn. Service role only.

create or replace function public.withdraw_participant(participant text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  with gone as (delete from public.workdays where participant_id = participant returning 1)
  select count(*)::integer into removed from gone;
  update public.consents set withdrawn_at = coalesce(withdrawn_at, now()) where participant_id = participant;
  -- Created later in this file (weekly schedule); resolved when the function runs.
  delete from public.schedules where participant_id = participant;
  delete from public.voice_baselines where participant_id = participant;
  return removed;
end;
$$;

revoke all on function public.withdraw_participant(text) from public, anon, authenticated;
grant execute on function public.withdraw_participant(text) to service_role;

-- ---------- Dirección (odd/tasks/base-por-roles.md, T5) ----------
-- A cache of results per workday, sent by the teacher's phone with the upload (decision of
-- 2026-11-28): Dirección cannot recompute every workday of a school from its frames on each
-- request (Edge Functions allow 2 s of CPU). The frames remain the source of truth: this table can
-- be emptied and rebuilt from them at any time, and Analítica never reads it. Nobody reads it
-- directly but the teacher (her own) and the analysts; directors get only public.director_summary.

create table if not exists public.workday_metrics (
  sync_key          text primary key references public.workdays (sync_key) on delete cascade,
  algorithm_version text not null check (char_length(algorithm_version) between 1 and 32),
  units             text not null check (units in ('calibrated', 'normalized', 'relative')),
  doses             jsonb not null check (jsonb_typeof(doses) = 'object'),
  phonation_s       double precision check (phonation_s >= 0 and phonation_s <= 86400),
  valid_ratio       double precision check (valid_ratio >= 0 and valid_ratio <= 1),
  computed_at       timestamptz not null default now()
);

alter table public.workday_metrics enable row level security;
revoke all on public.workday_metrics from anon, authenticated;
grant select on public.workday_metrics to authenticated;
drop policy if exists workday_metrics_read on public.workday_metrics;
create policy workday_metrics_read on public.workday_metrics for select to authenticated
  using (public.can_read_workday(sync_key));

-- Called by submit_workday with payload -> 'metrics' (vd-des-upload/2).
create or replace function public.store_workday_metrics(key text, m jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed constant text[] := array['none', 'linear', 'power', 'exponential', 'saturating', 'time', 'cycle', 'distance'];
  k text;
begin
  if m is null or jsonb_typeof(m) = 'null' then
    return;
  end if;
  if jsonb_typeof(m) <> 'object' or jsonb_typeof(m -> 'doses') is distinct from 'object' then
    raise exception 'metrics must hold a doses object' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(m -> 'doses') loop
    if k <> all (allowed) or jsonb_typeof(m -> 'doses' -> k) <> 'number'
       or (m -> 'doses' ->> k)::double precision < 0 or (m -> 'doses' ->> k)::double precision > 1e15 then
      raise exception 'dose % is not a number between 0 and 1e15', k using errcode = '22023';
    end if;
  end loop;
  insert into public.workday_metrics as x (sync_key, algorithm_version, units, doses, phonation_s, valid_ratio)
  values (key, coalesce(m ->> 'algorithmVersion', 'unknown'), m ->> 'units', m -> 'doses', (m ->> 'phonationS')::double precision, (m ->> 'validRatio')::double precision)
  on conflict (sync_key) do update set
    algorithm_version = excluded.algorithm_version, units = excluded.units, doses = excluded.doses,
    phonation_s = excluded.phonation_s, valid_ratio = excluded.valid_ratio, computed_at = now();
end;
$$;
revoke all on function public.store_workday_metrics(text, jsonb) from public, anon, authenticated;

-- Summary of one school week for Dirección, with the rules of src/stats/director-summary.js (the
-- reference it is tested against): no teacher code; every figure needs 3 teachers with that value
-- (daily percentiles need 5); the action levels only place each classroom in a zone and are never
-- returned, because each one is the dose of some workday. Callers: a director of the school, or an
-- analyst who reads it. Errors: PT401, PT403. The working table is created fresh in pg_temp and
-- dropped before returning, so a caller's own pg_temp table can never stand in for it.
create or replace function public.director_summary(
  p_school text default null, p_week date default null, p_units text default null,
  p_dose text default 'none', p_case_threshold double precision default 20
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  min_group constant integer := 3;
  percentile_group constant integer := 5;
  schools text[];
  school text;
  units_chosen text;
  available jsonb;
  weeks date[];
  monday date;
  prev_monday date;
  n_teachers integer;
  n_workdays integer;
  levels jsonb;
  c1 double precision;
  c2 double precision;
  result jsonb;
begin
  if uid is null then
    raise exception 'sign in' using errcode = 'PT401';
  end if;
  if p_dose not in ('none', 'linear', 'power', 'exponential', 'saturating', 'time', 'cycle', 'distance') then
    raise exception 'unknown dose %', p_dose using errcode = '22023';
  end if;
  select coalesce(array_agg(sid order by sid collate "C"), '{}') into schools
    from (select distinct w.school_id as sid from public.workdays w
           where exists (select 1 from public.members m where m.user_id = uid and m.role = 'director' and m.school_id = w.school_id)
              or public.analyst_reads(w.school_id)) x;
  if p_school is not null and not (p_school = any (schools))
     and not exists (select 1 from public.members m where m.user_id = uid and m.role = 'director' and m.school_id = p_school)
     and not public.analyst_reads(p_school) then
    raise exception 'not a director or analyst of this school' using errcode = 'PT403';
  end if;
  if p_school is null and coalesce(array_length(schools, 1), 0) = 0
     and not exists (select 1 from public.members m where m.user_id = uid and m.role in ('director', 'analyst')) then
    raise exception 'not a director or analyst' using errcode = 'PT403';
  end if;
  school := coalesce(p_school, schools[1]);

  drop table if exists pg_temp.ds_rows;
  create temporary table ds_rows (
    sync_key text, participant_id text, classroom text, work_date date, started_at timestamptz,
    units text, dose double precision, pre double precision, post double precision
  ) on commit drop;
  insert into pg_temp.ds_rows
  select w.sync_key, w.participant_id, w.classroom, w.work_date, w.started_at, m.units,
         case when jsonb_typeof(m.doses -> p_dose) = 'number' then (m.doses ->> p_dose)::double precision end,
         (select s.value from public.self_reports s where s.sync_key = w.sync_key and s.timepoint = 'pre' and s.item = 'fatigue'),
         (select s.value from public.self_reports s where s.sync_key = w.sync_key and s.timepoint = 'post' and s.item = 'fatigue')
    from public.workdays w join public.workday_metrics m on m.sync_key = w.sync_key
   where w.school_id = school;

  select coalesce(jsonb_agg(jsonb_build_object('units', u, 'count', c) order by u collate "C"), '[]') into available
    from (select units as u, count(*)::int as c from pg_temp.ds_rows group by units) a;
  units_chosen := case
    when exists (select 1 from pg_temp.ds_rows where units = p_units) then p_units
    else (select units from pg_temp.ds_rows order by started_at desc limit 1) end;
  delete from pg_temp.ds_rows where units is distinct from units_chosen;

  select coalesce(array_agg(d order by d desc), '{}') into weeks
    from (select distinct date_trunc('week', work_date)::date as d from pg_temp.ds_rows) x;
  monday := case when p_week = any (weeks) then p_week else weeks[1] end;
  prev_monday := (select d from unnest(weeks) d where d < monday order by d desc limit 1);

  select count(distinct participant_id)::int, count(*)::int into n_teachers, n_workdays
    from pg_temp.ds_rows where work_date between monday and monday + 4;

  result := jsonb_build_object(
    'schools', to_jsonb(schools), 'school', school, 'units', units_chosen, 'available', available,
    'weeks', to_jsonb(weeks), 'week', monday, 'dose', p_dose,
    'teachers', coalesce(n_teachers, 0), 'workdays', coalesce(n_workdays, 0),
    'enough', coalesce(n_teachers, 0) >= min_group
  );
  if coalesce(n_teachers, 0) < min_group then
    drop table pg_temp.ds_rows;
    return result || jsonb_build_object('meanDose', null, 'meanDosePrev', null, 'meanPost', null, 'meanPostPrev', null,
      'highPre', null, 'heat', null, 'rows', null, 'histPre', null, 'histPost', null, 'daily', null);
  end if;

  levels := public.director_levels(p_case_threshold);
  c1 := (levels ->> 'c1')::double precision;
  c2 := (levels ->> 'c2')::double precision;

  result := result || jsonb_build_object(
    'meanDose', (select case when count(distinct participant_id) filter (where dose is not null) >= min_group then avg(dose) end
                   from pg_temp.ds_rows where work_date between monday and monday + 4),
    'meanDosePrev', (select case when count(distinct participant_id) filter (where dose is not null) >= min_group then avg(dose) end
                       from pg_temp.ds_rows where prev_monday is not null and work_date between prev_monday and prev_monday + 4),
    'meanPost', (select case when count(distinct participant_id) filter (where post is not null) >= min_group then avg(post) end
                   from pg_temp.ds_rows where work_date between monday and monday + 4),
    'meanPostPrev', (select case when count(distinct participant_id) filter (where post is not null) >= min_group then avg(post) end
                       from pg_temp.ds_rows where prev_monday is not null and work_date between prev_monday and prev_monday + 4),
    'highPre', (select case when count(distinct participant_id) filter (where pre is not null) >= min_group then
                  (select count(*)::int from (
                     select participant_id from pg_temp.ds_rows where work_date between monday and monday + 4
                      group by participant_id having avg(pre) >= 30) t) end
                  from pg_temp.ds_rows where work_date between monday and monday + 4),
    'heat', (select jsonb_build_object(
               'days', (select jsonb_agg(to_char(monday + i, 'YYYY-MM-DD') order by i) from generate_series(0, 4) i),
               'classrooms', coalesce(jsonb_agg(c.classroom order by c.classroom collate "C") filter (where c.n >= min_group), '[]'),
               'cells', coalesce(jsonb_agg(c.cells order by c.classroom collate "C") filter (where c.n >= min_group), '[]'),
               'suppressed', coalesce(jsonb_agg(c.classroom order by c.classroom collate "C") filter (where c.n < min_group), '[]'))
             from (select r.classroom, count(distinct r.participant_id) as n,
                          (select jsonb_agg((select case when count(distinct x.participant_id) filter (where x.dose is not null) >= min_group then avg(x.dose) end
                                               from pg_temp.ds_rows x where x.classroom = r.classroom and x.work_date = monday + i) order by i)
                             from generate_series(0, 4) i) as cells
                     from pg_temp.ds_rows r where r.work_date between monday and monday + 4 group by r.classroom) c),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object(
               'classroom', classroom, 'teachers', n, 'suppressed', n < min_group,
               'meanDose', md, 'meanPost', mp,
               'zone', case when md is null or c1 is null then null when c2 is not null and md >= c2 then 'high' when md >= c1 then 'mid' else 'low' end)
               order by classroom collate "C"), '[]')
             from (select classroom, count(distinct participant_id)::int as n,
                          case when count(distinct participant_id) >= min_group and count(distinct participant_id) filter (where dose is not null) >= min_group then avg(dose) end as md,
                          case when count(distinct participant_id) >= min_group and count(distinct participant_id) filter (where post is not null) >= min_group then avg(post) end as mp
                     from pg_temp.ds_rows where work_date between monday and monday + 4 group by classroom) c),
    'histPre', public.director_histogram((select array_agg(pre) from pg_temp.ds_rows where work_date between monday and monday + 4)),
    'histPost', public.director_histogram((select array_agg(post) from pg_temp.ds_rows where work_date between monday and monday + 4)),
    'daily', (select jsonb_build_object(
               'dates', jsonb_agg(to_char(day, 'YYYY-MM-DD') order by day),
               'p10', jsonb_agg(p10 order by day), 'p50', jsonb_agg(p50 order by day), 'p90', jsonb_agg(p90 order by day))
             from (select monday + i as day,
                          case when count(distinct r.participant_id) filter (where r.pre is not null) >= percentile_group then percentile_cont(0.1) within group (order by r.pre) end as p10,
                          case when count(distinct r.participant_id) filter (where r.pre is not null) >= percentile_group then percentile_cont(0.5) within group (order by r.pre) end as p50,
                          case when count(distinct r.participant_id) filter (where r.pre is not null) >= percentile_group then percentile_cont(0.9) within group (order by r.pre) end as p90
                     from generate_series(0, 4) i left join pg_temp.ds_rows r on r.work_date = monday + i
                    group by i) d)
  );
  drop table pg_temp.ds_rows;
  return result;
end;
$$;

-- Ten bins of 10 over 0-100, as histogram(values, { bins: 10, min: 0, max: 100 }); empty without values.
create or replace function public.director_histogram(xs double precision[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when (select count(v) from unnest(coalesce(xs, '{}')) v) = 0 then jsonb_build_object('edges', '[]'::jsonb, 'counts', '[]'::jsonb)
    else jsonb_build_object(
      'edges', (select jsonb_agg(e * 10 order by e) from generate_series(0, 10) e),
      'counts', (select jsonb_agg((select count(*) from unnest(xs) y where y >= 0 and y <= 100 and least(9, floor(y / 10)::int) = b) order by b)
                   from generate_series(0, 9) b))
    end;
$$;

-- Provisional action levels over ds_rows (the school in the chosen units, every week): C1 = the
-- Youden cut (ties to the higher sensitivity), C2 = the lowest cut with specificity >= 0.90.
create or replace function public.director_levels(p_case_threshold double precision)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  return (with labelled as (
    select dose, participant_id, case when post - pre >= p_case_threshold then 1 else 0 end as label
      from pg_temp.ds_rows where dose is not null and pre is not null and post is not null
  ), totals as (
    select count(*) filter (where label = 1) as p, count(*) filter (where label = 0) as n,
           count(distinct participant_id) as teachers from labelled
  ), points as (
    select c.dose as threshold,
           (select count(*) from labelled l where l.label = 1 and l.dose >= c.dose)::double precision / t.p as tpr,
           (select count(*) from labelled l where l.label = 0 and l.dose >= c.dose)::double precision / t.n as fpr
      from (select distinct dose from labelled) c, totals t
     where t.p > 0 and t.n > 0 and t.teachers >= 3
  )
  select jsonb_build_object(
    'c1', (select threshold from points order by round((tpr - fpr)::numeric, 9) desc, tpr desc, threshold desc limit 1),
    'c2', (select min(threshold) from points where 1 - fpr >= 0.9),
    'provisional', true));
end;
$$;

revoke all on function public.director_summary(text, date, text, text, double precision) from public, anon;
grant execute on function public.director_summary(text, date, text, text, double precision) to authenticated;
revoke all on function public.director_histogram(double precision[]), public.director_levels(double precision) from public, anon, authenticated;

-- ---------- weekly schedule (odd/tasks/horario-semanal.md, T2) ----------
-- Declared by the teacher: for each weekday (mon..fri) the start and end of the workday and its
-- breaks in local time HH:MM, or null for a day without classes; valid from a date. The full rules
-- (breaks inside the day, in order and apart) live in src/store/schedule.js; the database checks
-- the shape and that each day and break ends after it starts.

create or replace function public.valid_schedule_days(days jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  d jsonb;
  b jsonb;
  hhmm constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if jsonb_typeof(days) <> 'object' then
    return false;
  end if;
  for k, d in select key, value from jsonb_each(days) loop
    if k <> all (array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) then
      return false;
    end if;
    continue when jsonb_typeof(d) = 'null';
    if jsonb_typeof(d) <> 'object' or coalesce(d ->> 'start', '') !~ hhmm or coalesce(d ->> 'end', '') !~ hhmm
       or (d ->> 'end') <= (d ->> 'start') or jsonb_typeof(coalesce(d -> 'breaks', '[]'::jsonb)) <> 'array'
       or jsonb_array_length(coalesce(d -> 'breaks', '[]'::jsonb)) > 12 then
      return false;
    end if;
    for b in select value from jsonb_array_elements(coalesce(d -> 'breaks', '[]'::jsonb)) loop
      if coalesce(b ->> 'start', '') !~ hhmm or coalesce(b ->> 'end', '') !~ hhmm or (b ->> 'end') <= (b ->> 'start')
         or (b ->> 'start') < (d ->> 'start') or (b ->> 'end') > (d ->> 'end')
         or (b ? 'type' and coalesce(b ->> 'type', '') <> all (array['recreo', 'refrigerio', 'aseo', 'necesidades',
           'desayuno', 'almuerzo', 'merienda', 'cena', 'otra'])) then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end;
$$;

create table if not exists public.schedules (
  participant_id text not null references public.participants (participant_id) on delete cascade,
  valid_from     date not null,
  days           jsonb not null check (public.valid_schedule_days(days)),
  updated_at     timestamptz not null default now(),
  primary key (participant_id, valid_from)
);

alter table public.schedules enable row level security;
revoke all on public.schedules from anon, authenticated;
grant select, insert, update, delete on public.schedules to authenticated;

drop policy if exists schedules_read on public.schedules;
create policy schedules_read on public.schedules for select to authenticated
  using (
    participant_id = public.my_participant()
    or exists (select 1 from public.participants p where p.participant_id = schedules.participant_id and public.analyst_reads(p.school_id))
  );
drop policy if exists schedules_write_own on public.schedules;
create policy schedules_write_own on public.schedules for insert to authenticated
  with check (participant_id = public.my_participant() and public.has_current_consent());
drop policy if exists schedules_update_own on public.schedules;
create policy schedules_update_own on public.schedules for update to authenticated
  using (participant_id = public.my_participant())
  with check (participant_id = public.my_participant() and public.has_current_consent());
drop policy if exists schedules_delete_own on public.schedules;
create policy schedules_delete_own on public.schedules for delete to authenticated
  using (participant_id = public.my_participant());

-- ---------- stable own-voice reference ----------
-- Three readings of the standard text at enrolment (odd/tasks/linea-base-a0.md, T3; protocol
-- decision 2). The doses use its A0; it is valid for one installation of the app and one
-- microphone, kept as a key of its label (never the label, which can carry a name). Level
-- statistics only: no audio, no voice template. Written once by the teacher with her current
-- consent, never edited; read by her and the analyst of her school; the director never.

create table if not exists public.voice_baselines (
  participant_id text not null references public.participants (participant_id) on delete cascade,
  device_id      text not null check (device_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  microphone     text not null check (microphone ~ '^mic-[0-9a-f]{8}$'),
  created_at     timestamptz not null,
  a0_rms         double precision not null check (a0_rms > 0 and a0_rms <= 1),
  level_dbfs     double precision not null check (level_dbfs between -200 and 0),
  cv_pct         double precision not null check (cv_pct >= 0),
  spread_db      double precision not null check (spread_db >= 0),
  readings       jsonb not null check (jsonb_typeof(readings) = 'array' and jsonb_array_length(readings) = 3),
  received_at    timestamptz not null default now(),
  primary key (participant_id, device_id, microphone, created_at)
);

alter table public.voice_baselines enable row level security;
revoke all on public.voice_baselines from anon, authenticated;
grant select, insert, delete on public.voice_baselines to authenticated;

drop policy if exists voice_baselines_read on public.voice_baselines;
create policy voice_baselines_read on public.voice_baselines for select to authenticated
  using (
    participant_id = public.my_participant()
    or exists (select 1 from public.participants p where p.participant_id = voice_baselines.participant_id and public.analyst_reads(p.school_id))
  );
drop policy if exists voice_baselines_write_own on public.voice_baselines;
create policy voice_baselines_write_own on public.voice_baselines for insert to authenticated
  with check (participant_id = public.my_participant() and public.has_current_consent());
drop policy if exists voice_baselines_delete_own on public.voice_baselines;
create policy voice_baselines_delete_own on public.voice_baselines for delete to authenticated
  using (participant_id = public.my_participant());

-- The sector is alphanumeric with single spaces, e.g. «Box Clientes» (odd/tasks/codes-input-rules.md,
-- S2); existing databases get the wider check again on every run (old codes still match it).
alter table public.workdays drop constraint if exists workdays_classroom_check;
alter table public.workdays add constraint workdays_classroom_check
  check (char_length(classroom) <= 32 and classroom ~ '^[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ._-]+( [A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ._-]+)*$');

-- ---------- «Altas»: accounts created by the study lead (odd/tasks/altas-responsable.md) ----------
-- Run only by the Edge Function `altas` with the service role, after it checked that the caller is
-- a lead, invited the email and turned the CUIL into its pseudonym (the CUIL never reaches the
-- database). One call per person; it checks and writes atomically and says 'created' or 'exists'.
-- Its messages are shown to the lead as they are.
create or replace function public.lead_register(p_user uuid, p_role text, p_school text, p_label text, p_participant text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  code_school text;
  code_owner uuid;
begin
  if p_role is null or p_role not in ('teacher', 'director') then
    raise exception 'Solo se dan de alta trabajadores y direcciones.' using errcode = '22023';
  end if;
  if coalesce(p_school, '') !~ '^[0-9]{11}$' then
    raise exception 'El CUIT tiene que tener 11 dígitos.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_label, '')) > 120 then
    raise exception 'El nombre del lugar de trabajo tiene más de 120 caracteres.' using errcode = '22023';
  end if;
  insert into public.schools (school_id, label) values (p_school, nullif(btrim(p_label), ''))
    on conflict (school_id) do update set label = coalesce(public.schools.label, excluded.label);

  if p_role = 'director' then
    if exists (select 1 from public.members m where m.user_id = p_user and m.role = 'director' and m.school_id = p_school) then
      return 'exists';
    end if;
    insert into public.members (user_id, role, school_id) values (p_user, 'director', p_school);
    return 'created';
  end if;

  if coalesce(p_participant, '') !~ '^T-[0-9A-F]{24}$' then
    raise exception 'Falta el código seudónimo del CUIL.' using errcode = '22023';
  end if;
  select p.school_id into code_school from public.participants p where p.participant_id = p_participant;
  if code_school is null then
    insert into public.participants (participant_id, school_id) values (p_participant, p_school);
  elsif code_school <> p_school then
    raise exception 'Ese CUIL ya está dado de alta con otro CUIT (%).', code_school using errcode = 'P0001';
  end if;
  select m.user_id into code_owner from public.members m where m.role = 'teacher' and m.participant_id = p_participant limit 1;
  if code_owner = p_user then
    return 'exists';
  elsif code_owner is not null then
    raise exception 'Ese CUIL ya tiene una cuenta con otro correo.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.members m where m.user_id = p_user and m.role = 'teacher') then
    raise exception 'Ese correo ya es de otro trabajador.' using errcode = 'P0001';
  end if;
  insert into public.members (user_id, role, school_id, participant_id) values (p_user, 'teacher', p_school, p_participant);
  return 'created';
end;
$$;
revoke all on function public.lead_register(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.lead_register(uuid, text, text, text, text) to service_role;

-- Self sign-up (odd/tasks/cuenta-email.md, S2-S4): a person creates her own account with email and
-- password (Supabase Auth) and, once signed in, the app calls this to join as a worker. She gets a
-- random pseudonymous code and no school; calling it again returns the same code. An account that
-- already has another role (director, analyst, lead) does not become a worker.
create or replace function public.join_as_worker()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  code text;
begin
  if me is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select m.participant_id into code from public.members m where m.user_id = me and m.role = 'teacher';
  if code is not null then
    return code;
  end if;
  if exists (select 1 from public.members m where m.user_id = me) then
    raise exception 'this account already has another role' using errcode = 'PT403';
  end if;
  code := 'U-' || upper(encode(extensions.gen_random_bytes(12), 'hex'));
  begin
    insert into public.participants (participant_id) values (code);
    insert into public.members (user_id, role, participant_id) values (me, 'teacher', code);
  exception when unique_violation then -- a second call raced this one: hers won
    select m.participant_id into code from public.members m where m.user_id = me and m.role = 'teacher';
  end;
  return code;
end;
$$;
revoke all on function public.join_as_worker() from public, anon;
grant execute on function public.join_as_worker() to authenticated;

-- The account of an email already registered in Auth (an invitation to it is refused), or null.
create or replace function public.user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1 $$;
revoke all on function public.user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.user_id_by_email(text) to service_role;

-- ---------- service role ----------
-- Recent Supabase projects grant the service role (the secret key) nothing on new tables. It is
-- used only from the study lead's own computer: setting up accounts and codes from the console,
-- and loading or removing the simulated study (scripts/simular-en-supabase.mjs). It bypasses RLS,
-- so it never goes to a device (src/store/sync-settings.js isSecretKey).
grant usage on schema public to service_role;
grant select, insert, update, delete on
  public.schools, public.participants, public.members, public.consents, public.workdays, public.frames,
  public.self_reports, public.recovery_points, public.workday_events, public.voice_tests,
  public.workday_metrics, public.schedules, public.voice_baselines
  to service_role;
grant usage, select on all sequences in schema public to service_role;
