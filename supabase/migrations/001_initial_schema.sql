-- =============================================================================
-- PlacementPrep 2029 - Initial Database Schema Migration
-- Run this script in the Supabase SQL Editor (Dashboard -> SQL Editor -> New Query)
-- =============================================================================

-- Note: PostgreSQL 13+ (used by all Supabase projects) includes gen_random_uuid()
-- built into core, so no extra UUID extension is required.

-- -----------------------------------------------------------------------------
-- Utility trigger function to keep updated_at current
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. profiles (user profile linked 1:1 with auth.users)
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '',
  degree text not null default 'B.Tech',
  branch text not null default 'Artificial Intelligence and Machine Learning (AIML)',
  current_year integer not null default 2 check (current_year between 1 and 5),
  university text not null default 'Aditya University',
  graduation_year integer not null default 2029 check (graduation_year between 2024 and 2040),
  cgpa numeric(4,2) default 8.15 check (cgpa is null or (cgpa >= 0 and cgpa <= 10)),
  preferred_language text not null default 'Python',
  dsa_level text not null default 'Beginner' check (dsa_level in ('Beginner', 'Intermediate', 'Advanced')),
  python_level text not null default 'Intermediate' check (python_level in ('Beginner', 'Intermediate', 'Advanced')),
  aiml_level text not null default 'Basic' check (aiml_level in ('Basic', 'Beginner', 'Intermediate', 'Advanced')),
  career_goal text not null default 'Become an AI Engineer and prepare for software engineering and AI-related placement opportunities.',
  target_salary_range text not null default '₹8–12 LPA',
  job_location text not null default 'Anywhere in India',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. user_settings (configurable study preferences & schedule)
-- -----------------------------------------------------------------------------
create table if not exists public.user_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  daily_study_target_minutes integer not null default 120 check (daily_study_target_minutes > 0 and daily_study_target_minutes <= 960),
  preferred_start_time time not null default '18:00',
  learning_days integer[] not null default array[1,2,3,4,5,6] check (learning_days <@ array[1,2,3,4,5,6,7]),
  weekly_revision_day integer not null default 7 check (weekly_revision_day between 1 and 7),
  subject_durations jsonb not null default jsonb_build_object(
    'DSA with Python', 40,
    'Python / SQL / DBMS', 30,
    'Project Development', 35,
    'Aptitude / English', 15
  ),
  roadmap_start_date date not null default '2026-12-28',
  enable_spaced_repetition boolean not null default true,
  revision_intervals_days integer[] not null default array[1,3,7,14,30],
  reminders_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_settings_updated_at on public.user_settings;
create trigger trg_user_settings_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. subjects (user-editable subject catalog)
-- -----------------------------------------------------------------------------
create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  slug text not null,
  category text not null default 'Core',
  color text not null default '#14b8a6',
  default_duration_minutes integer not null default 30 check (default_duration_minutes > 0),
  description text not null default '',
  is_archived boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, slug)
);

create index if not exists idx_subjects_user_id on public.subjects(user_id);

drop trigger if exists trg_subjects_updated_at on public.subjects;
create trigger trg_subjects_updated_at
  before update on public.subjects
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. roadmap_weeks (expandable beyond 12 weeks)
-- -----------------------------------------------------------------------------
create table if not exists public.roadmap_weeks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_number integer not null check (week_number >= 1),
  title text not null,
  focus_summary text not null default '',
  start_date date not null,
  end_date date not null,
  phase text not null default 'Foundation',
  is_custom boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_number),
  check (end_date >= start_date)
);

create index if not exists idx_roadmap_weeks_user_dates on public.roadmap_weeks(user_id, start_date, end_date);

drop trigger if exists trg_roadmap_weeks_updated_at on public.roadmap_weeks;
create trigger trg_roadmap_weeks_updated_at
  before update on public.roadmap_weeks
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. roadmap_days (7 days per week)
-- -----------------------------------------------------------------------------
create table if not exists public.roadmap_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_id uuid not null references public.roadmap_weeks(id) on delete cascade,
  day_date date not null,
  day_of_week integer not null check (day_of_week between 1 and 7),
  day_name text not null,
  is_revision_day boolean not null default false,
  daily_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, day_date)
);

create index if not exists idx_roadmap_days_user_week on public.roadmap_days(user_id, week_id, day_date);

drop trigger if exists trg_roadmap_days_updated_at on public.roadmap_days;
create trigger trg_roadmap_days_updated_at
  before update on public.roadmap_days
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. topics (learning library items)
-- -----------------------------------------------------------------------------
create table if not exists public.topics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  name text not null,
  description text not null default '',
  difficulty text not null default 'Beginner' check (difficulty in ('Beginner', 'Intermediate', 'Advanced')),
  status text not null default 'Not Started' check (status in ('Not Started', 'In Progress', 'Completed', 'Pending', 'Needs Revision')),
  learning_objective text not null default '',
  date_started date,
  date_completed date,
  total_time_minutes integer not null default 0 check (total_time_minutes >= 0),
  understanding_rating integer check (understanding_rating is null or understanding_rating between 1 and 5),
  is_core_foundation boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_completed is null or date_started is null or date_completed >= date_started)
);

create index if not exists idx_topics_user_subject on public.topics(user_id, subject_id);
create index if not exists idx_topics_user_status on public.topics(user_id, status);

drop trigger if exists trg_topics_updated_at on public.topics;
create trigger trg_topics_updated_at
  before update on public.topics
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. tasks (daily planner & roadmap tasks with preserved original date)
-- -----------------------------------------------------------------------------
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  roadmap_week_id uuid references public.roadmap_weeks(id) on delete set null,
  roadmap_day_id uuid references public.roadmap_days(id) on delete set null,
  parent_task_id uuid references public.tasks(id) on delete set null,
  activity_slot text not null default 'DSA with Python',
  title text not null,
  description text not null default '',
  learning_objective text not null default '',
  original_scheduled_date date not null,
  scheduled_date date not null,
  planned_duration_minutes integer not null default 30 check (planned_duration_minutes > 0),
  actual_duration_minutes integer not null default 0 check (actual_duration_minutes >= 0),
  status text not null default 'Not Started' check (status in ('Not Started', 'In Progress', 'Completed', 'Pending', 'Needs Revision')),
  priority integer not null default 2 check (priority between 1 and 3),
  is_revision_day_task boolean not null default false,
  notes text not null default '',
  completed_at timestamptz,
  reschedule_count integer not null default 0 check (reschedule_count >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tasks_user_scheduled_date on public.tasks(user_id, scheduled_date);
create index if not exists idx_tasks_user_original_date on public.tasks(user_id, original_scheduled_date);
create index if not exists idx_tasks_user_status on public.tasks(user_id, status);
create index if not exists idx_tasks_user_week on public.tasks(user_id, roadmap_week_id);
create index if not exists idx_tasks_user_topic on public.tasks(user_id, topic_id);

drop trigger if exists trg_tasks_updated_at on public.tasks;
create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 8. task_reschedule_history (audit trail for smart pending task rescheduling)
-- -----------------------------------------------------------------------------
create table if not exists public.task_reschedule_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  original_date date not null,
  previous_scheduled_date date not null,
  new_scheduled_date date not null,
  reason text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_reschedule_history_user_task on public.task_reschedule_history(user_id, task_id);

-- -----------------------------------------------------------------------------
-- 9. study_sessions (timed or manually logged study durations)
-- -----------------------------------------------------------------------------
create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  subject_id uuid references public.subjects(id) on delete set null,
  session_date date not null default current_date,
  started_at timestamptz,
  ended_at timestamptz,
  duration_minutes integer not null check (duration_minutes > 0),
  notes text not null default '',
  created_at timestamptz not null default now(),
  check (ended_at is null or started_at is null or ended_at >= started_at)
);

create index if not exists idx_study_sessions_user_date on public.study_sessions(user_id, session_date);
create index if not exists idx_study_sessions_user_subject on public.study_sessions(user_id, subject_id);
create index if not exists idx_study_sessions_user_task on public.study_sessions(user_id, task_id);

-- -----------------------------------------------------------------------------
-- 10. learning_resources (docs, practice links, articles, repos)
-- -----------------------------------------------------------------------------
create table if not exists public.learning_resources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  task_id uuid references public.tasks(id) on delete set null,
  resource_type text not null default 'Documentation' check (resource_type in ('Documentation', 'Practice Question', 'Article', 'Repository', 'Book', 'PDF', 'Other')),
  title text not null,
  url text not null,
  description text not null default '',
  is_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_learning_resources_user_topic on public.learning_resources(user_id, topic_id);
create index if not exists idx_learning_resources_user_subject on public.learning_resources(user_id, subject_id);
create index if not exists idx_learning_resources_user_task on public.learning_resources(user_id, task_id);

drop trigger if exists trg_learning_resources_updated_at on public.learning_resources;
create trigger trg_learning_resources_updated_at
  before update on public.learning_resources
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 11. youtube_videos (dedicated YouTube library)
-- -----------------------------------------------------------------------------
create table if not exists public.youtube_videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  title text not null,
  youtube_url text not null,
  channel_name text not null default '',
  description text not null default '',
  duration_minutes integer check (duration_minutes is null or duration_minutes > 0),
  watched_status text not null default 'Not Watched' check (watched_status in ('Not Watched', 'Watching', 'Completed')),
  date_watched date,
  personal_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_youtube_videos_user_subject on public.youtube_videos(user_id, subject_id);
create index if not exists idx_youtube_videos_user_status on public.youtube_videos(user_id, watched_status);

drop trigger if exists trg_youtube_videos_updated_at on public.youtube_videos;
create trigger trg_youtube_videos_updated_at
  before update on public.youtube_videos
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 12. notes (topic-linked rich/markdown notes)
-- -----------------------------------------------------------------------------
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  title text not null,
  content text not null default '',
  tags text[] not null default '{}',
  resource_links text[] not null default '{}',
  is_pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_notes_user_subject on public.notes(user_id, subject_id);
create index if not exists idx_notes_user_topic on public.notes(user_id, topic_id);
create index if not exists idx_notes_user_pinned on public.notes(user_id, is_pinned);

drop trigger if exists trg_notes_updated_at on public.notes;
create trigger trg_notes_updated_at
  before update on public.notes
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 13. test_results (marks & assessments tracker with calculated percentage)
-- -----------------------------------------------------------------------------
create table if not exists public.test_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  test_name text not null,
  syllabus_covered text not null default '',
  test_date date not null default current_date,
  marks_obtained numeric(7,2) not null check (marks_obtained >= 0),
  total_marks numeric(7,2) not null check (total_marks > 0),
  percentage numeric(5,2) generated always as (round(((marks_obtained / total_marks) * 100.0)::numeric, 2)) stored,
  test_type text not null default 'Weekly Test' check (test_type in (
    'Weekly Test',
    'DSA Assessment',
    'Python Assessment',
    'SQL Assessment',
    'Aptitude Test',
    'Mock Interview',
    'Coding Contest',
    'Other'
  )),
  remarks text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (marks_obtained <= total_marks)
);

create index if not exists idx_test_results_user_date on public.test_results(user_id, test_date);
create index if not exists idx_test_results_user_subject on public.test_results(user_id, subject_id);

drop trigger if exists trg_test_results_updated_at on public.test_results;
create trigger trg_test_results_updated_at
  before update on public.test_results
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 14. revisions (spaced repetition & manual topic revisions)
-- -----------------------------------------------------------------------------
create table if not exists public.revisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  revision_number integer not null default 1 check (revision_number >= 1),
  scheduled_date date not null,
  completed_date date,
  status text not null default 'Scheduled' check (status in ('Scheduled', 'Completed', 'Skipped', 'Needs Another Review')),
  duration_minutes integer not null default 0 check (duration_minutes >= 0),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_revisions_user_date on public.revisions(user_id, scheduled_date);
create index if not exists idx_revisions_user_status on public.revisions(user_id, status);
create index if not exists idx_revisions_user_topic on public.revisions(user_id, topic_id);

drop trigger if exists trg_revisions_updated_at on public.revisions;
create trigger trg_revisions_updated_at
  before update on public.revisions
  for each row execute function public.set_updated_at();

-- =============================================================================
-- Row Level Security (RLS) Policies - strict per-user isolation via auth.uid()
-- =============================================================================

alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.subjects enable row level security;
alter table public.roadmap_weeks enable row level security;
alter table public.roadmap_days enable row level security;
alter table public.topics enable row level security;
alter table public.tasks enable row level security;
alter table public.task_reschedule_history enable row level security;
alter table public.study_sessions enable row level security;
alter table public.learning_resources enable row level security;
alter table public.youtube_videos enable row level security;
alter table public.notes enable row level security;
alter table public.test_results enable row level security;
alter table public.revisions enable row level security;

-- profiles (uses id = (select auth.uid()), explicitly scoped to authenticated role)
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using ((select auth.uid()) = id);

-- Helper DO block for user_id-scoped tables (explicitly scoped to authenticated role)
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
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
    execute format('drop policy if exists %1$I on public.%2$I', tbl || '_select_own', tbl);
    execute format('create policy %1$I on public.%2$I for select to authenticated using ((select auth.uid()) = user_id)', tbl || '_select_own', tbl);

    execute format('drop policy if exists %1$I on public.%2$I', tbl || '_insert_own', tbl);
    execute format('create policy %1$I on public.%2$I for insert to authenticated with check ((select auth.uid()) = user_id)', tbl || '_insert_own', tbl);

    execute format('drop policy if exists %1$I on public.%2$I', tbl || '_update_own', tbl);
    execute format('create policy %1$I on public.%2$I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', tbl || '_update_own', tbl);

    execute format('drop policy if exists %1$I on public.%2$I', tbl || '_delete_own', tbl);
    execute format('create policy %1$I on public.%2$I for delete to authenticated using ((select auth.uid()) = user_id)', tbl || '_delete_own', tbl);
  end loop;
end $$;

-- =============================================================================
-- Auto-create profile & user_settings when a new user signs up
-- =============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      ''
    )
  )
  on conflict (id) do nothing;

  insert into public.user_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

-- Prevent direct RPC invocation of the signup trigger function
revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
