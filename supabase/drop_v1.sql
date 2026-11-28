-- Removes the 0.9.0 upload objects (odd/tasks/base-por-roles.md, T7). Run it by hand in the SQL
-- editor ONLY after the app that uploads through public.submit_workday is published and no phone
-- runs 0.9.0 any more: from then on, a 0.9.0 phone cannot upload (its calls fail as not found).
--
-- It deletes data: every row of workday_sync and workday_frames (summaries and frames uploaded with
-- the school token), the upload tokens and the 0.9.0 analyst list. Export anything you want to keep
-- first. The role-based schema (supabase/schema.sql) is not touched.

begin;

drop function if exists public.upsert_workdays(jsonb);
drop function if exists public.upload_workday_frames(jsonb);
drop function if exists public.delete_participant_workdays(text);
drop table if exists public.workday_frames;
drop table if exists public.workday_sync;
drop table if exists public.upload_tokens;
drop table if exists public.analysts;

commit;
