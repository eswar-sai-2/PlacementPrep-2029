-- Stage 6 preferences not represented by the original settings schema.
-- Existing user rows receive defaults without changing any study records.

alter table public.user_settings
  add column if not exists preferred_timezone text not null default 'Asia/Kolkata',
  add column if not exists subject_goals jsonb not null default '{}'::jsonb;

alter table public.user_settings
  drop constraint if exists user_settings_subject_goals_object;

alter table public.user_settings
  add constraint user_settings_subject_goals_object
  check (jsonb_typeof(subject_goals) = 'object');
