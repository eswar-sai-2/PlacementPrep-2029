-- =============================================================================
-- PlacementPrep 2029 - Grant Least-Privilege Table Permissions to authenticated
-- Run this script in the Supabase SQL Editor AFTER 001_initial_schema.sql
-- =============================================================================
-- Why this is needed:
-- PostgreSQL enforces BOTH (1) role-level GRANT privileges and (2) RLS policies.
-- If your Supabase project does not auto-grant table privileges on new tables
-- in the public schema, authenticated users receive:
--   ERROR 42501: permission denied for table tasks
-- even when RLS policies are configured correctly.
--
-- Security guarantees:
-- - Does NOT disable Row Level Security (RLS remains enabled on all 14 tables).
-- - Does NOT modify or weaken any existing RLS policy.
-- - Does NOT grant ANY table privileges to `anon` or `public`.
-- - Grants ONLY SELECT, INSERT, UPDATE, DELETE (not TRUNCATE/REFERENCES/TRIGGER/ALL)
--   to the `authenticated` role.
-- - Does NOT touch or delete any existing user accounts or records.
-- - Note: All primary keys use gen_random_uuid() (no sequences needed).
-- =============================================================================

-- Ensure authenticated role can resolve objects inside the public schema
grant usage on schema public to authenticated;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'profiles',
    'user_settings',
    'subjects',
    'roadmap_weeks',
    'roadmap_days',
    'topics',
    'tasks',
    'task_reschedule_history',
    'study_sessions',
    'learning_resources',
    'youtube_videos',
    'notes',
    'test_results',
    'revisions'
  ]
  loop
    -- Defense in depth: explicitly remove anonymous/public table privileges
    execute format('revoke all privileges on table public.%1$I from anon, public', tbl);

    -- Grant only required DML privileges to authenticated users (still filtered by RLS)
    execute format('grant select, insert, update, delete on table public.%1$I to authenticated', tbl);
  end loop;
end $$;

-- =============================================================================
-- Optional verification query (run separately in SQL Editor to inspect grants):
--
-- select table_name, grantee, privilege_type
-- from information_schema.role_table_grants
-- where table_schema = 'public'
--   and grantee in ('authenticated', 'anon', 'public')
-- order by table_name, grantee, privilege_type;
-- =============================================================================
