-- Removes the simulated study (odd/tasks/simulacion-supabase.md): every school, teacher, classroom
-- and workday whose code starts with SIM-, with everything that hangs from them, and the roles that
-- point at them. Nothing real is touched. Run it in the SQL editor, or with
-- `node scripts/simular-en-supabase.mjs --borrar`.

begin;

-- Workdays cascade to frames, self_reports, recovery_points, workday_events, voice_tests and workday_metrics.
delete from public.workdays where school_id like 'SIM-%' or participant_id like 'SIM-%';
delete from public.schedules where participant_id like 'SIM-%';
delete from public.consents where participant_id like 'SIM-%';
delete from public.members where participant_id like 'SIM-%' or school_id like 'SIM-%';
delete from public.participants where participant_id like 'SIM-%';
delete from public.schools where school_id like 'SIM-%';

commit;
