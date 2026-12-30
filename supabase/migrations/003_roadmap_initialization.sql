-- Atomically initialize the existing 12-week roadmap data once per user.
-- Run after 001_initial_schema.sql and 002_grant_authenticated_privileges.sql.

create or replace function public.initialize_initial_roadmap(
  p_roadmap jsonb,
  p_subjects jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_week jsonb;
  v_day jsonb;
  v_task jsonb;
  v_subject jsonb;
  v_week_id uuid;
  v_day_id uuid;
  v_subject_id uuid;
  v_topic_id uuid;
  v_task_id uuid;
  v_week_number integer;
  v_task_index integer;
  v_task_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication is required to initialize a roadmap.';
  end if;

  if jsonb_typeof(p_roadmap) <> 'array' or jsonb_array_length(p_roadmap) <> 12 then
    raise exception 'The initial roadmap must contain exactly 12 weeks.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text, 0)
  );

  if exists (
    select 1
    from public.roadmap_weeks
    where user_id = v_user_id
      and week_number between 1 and 12
  ) then
    return jsonb_build_object(
      'initialized', false,
      'reason', 'A week in the initial roadmap already exists.'
    );
  end if;

  for v_subject in select value from jsonb_array_elements(p_subjects)
  loop
    insert into public.subjects (
      user_id, name, slug, category, color, default_duration_minutes
    )
    values (
      v_user_id,
      v_subject ->> 'name',
      v_subject ->> 'slug',
      v_subject ->> 'category',
      v_subject ->> 'color',
      (v_subject ->> 'default_duration_minutes')::integer
    )
    on conflict (user_id, slug) do nothing;
  end loop;

  for v_week in select value from jsonb_array_elements(p_roadmap)
  loop
    v_week_number := (v_week ->> 'week_number')::integer;

    insert into public.roadmap_weeks (
      user_id, week_number, title, focus_summary, start_date, end_date, phase
    )
    values (
      v_user_id,
      v_week_number,
      v_week ->> 'title',
      v_week ->> 'focus_summary',
      (v_week ->> 'start_date')::date,
      (v_week ->> 'end_date')::date,
      v_week ->> 'phase'
    );

    select id into strict v_week_id
    from public.roadmap_weeks
    where user_id = v_user_id
      and week_number = v_week_number;

    for v_day in select value from jsonb_array_elements(v_week -> 'days')
    loop
      insert into public.roadmap_days (
        user_id, week_id, day_date, day_of_week, day_name, is_revision_day, daily_note
      )
      values (
        v_user_id,
        v_week_id,
        (v_day ->> 'day_date')::date,
        (v_day ->> 'day_of_week')::integer,
        v_day ->> 'day_name',
        (v_day ->> 'is_revision_day')::boolean,
        coalesce(v_day ->> 'daily_note', '')
      );

      select id into strict v_day_id
      from public.roadmap_days
      where user_id = v_user_id
        and day_date = (v_day ->> 'day_date')::date;

      v_task_index := 0;
      for v_task in select value from jsonb_array_elements(v_day -> 'tasks')
      loop
        v_task_index := v_task_index + 1;

        select id into v_subject_id
        from public.subjects
        where user_id = v_user_id
          and slug = v_task ->> 'subject_slug';

        v_topic_id := md5(
          v_user_id::text || ':initial-roadmap:' || v_week_number::text || ':' ||
          (v_day ->> 'day_date') || ':' || v_task_index::text
        )::uuid;
        v_task_id := md5(
          v_user_id::text || ':initial-roadmap-task:' || v_week_number::text || ':' ||
          (v_day ->> 'day_date') || ':' || v_task_index::text
        )::uuid;

        insert into public.topics (
          id, user_id, subject_id, name, description, difficulty, status,
          learning_objective, is_core_foundation
        )
        values (
          v_topic_id,
          v_user_id,
          v_subject_id,
          v_task ->> 'title',
          v_task ->> 'description',
          coalesce(v_task ->> 'difficulty', 'Beginner'),
          'Not Started',
          coalesce(v_task ->> 'learning_objective', ''),
          coalesce((v_task ->> 'priority')::integer = 1, false)
        )
        on conflict (id) do nothing;

        insert into public.tasks (
          id, user_id, subject_id, topic_id, roadmap_week_id, roadmap_day_id,
          activity_slot, title, description, learning_objective,
          original_scheduled_date, scheduled_date, planned_duration_minutes,
          status, priority, is_revision_day_task, sort_order
        )
        values (
          v_task_id,
          v_user_id,
          v_subject_id,
          v_topic_id,
          v_week_id,
          v_day_id,
          v_task ->> 'activity_slot',
          v_task ->> 'title',
          coalesce(v_task ->> 'description', ''),
          coalesce(v_task ->> 'learning_objective', ''),
          (v_day ->> 'day_date')::date,
          (v_day ->> 'day_date')::date,
          (v_task ->> 'planned_duration_minutes')::integer,
          'Not Started',
          (v_task ->> 'priority')::integer,
          coalesce((v_task ->> 'is_revision_day_task')::boolean, false),
          v_task_index - 1
        )
        on conflict (id) do nothing;

        v_task_count := v_task_count + 1;
      end loop;
    end loop;
  end loop;

  return jsonb_build_object(
    'initialized', true,
    'weeks', 12,
    'tasks', v_task_count
  );
end;
$$;

revoke all on function public.initialize_initial_roadmap(jsonb, jsonb) from public, anon;
grant execute on function public.initialize_initial_roadmap(jsonb, jsonb) to authenticated;
