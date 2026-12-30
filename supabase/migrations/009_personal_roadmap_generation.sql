-- Atomically initialize the existing 12-week roadmap with per-user preferences.
-- Apply after 003_roadmap_initialization.sql.
create or replace function public.initialize_personal_roadmap(
  p_start_date date,
  p_daily_study_target_minutes integer,
  p_weekly_revision_day integer,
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
  v_result jsonb;
  v_week_number integer;
  v_day_index integer;
  v_week_count integer := 0;
  v_expected_date date;
  v_day_date date;
begin
  if v_user_id is null then
    raise exception 'Authentication is required to initialize a roadmap.';
  end if;

  if p_start_date is null then
    raise exception 'A preparation start date is required.';
  end if;
  if p_daily_study_target_minutes is null
    or p_daily_study_target_minutes < 1
    or p_daily_study_target_minutes > 960 then
    raise exception 'Daily study goal must be between 1 and 960 minutes.';
  end if;
  if p_weekly_revision_day is null or p_weekly_revision_day not between 1 and 7 then
    raise exception 'Preferred revision day must be between 1 and 7.';
  end if;
  if pg_catalog.jsonb_typeof(p_roadmap) is distinct from 'array'
    or pg_catalog.jsonb_array_length(p_roadmap) <> 12 then
    raise exception 'The roadmap must contain exactly 12 weeks.';
  end if;
  if pg_catalog.jsonb_typeof(p_subjects) is distinct from 'array' then
    raise exception 'Subjects must be provided as an array.';
  end if;

  for v_week in select value from pg_catalog.jsonb_array_elements(p_roadmap)
  loop
    v_week_count := v_week_count + 1;
    v_week_number := (v_week ->> 'week_number')::integer;
    v_expected_date := p_start_date + ((v_week_number - 1) * 7);
    if v_week_number is distinct from v_week_count
      or (v_week ->> 'start_date')::date is distinct from v_expected_date
      or (v_week ->> 'end_date')::date is distinct from v_expected_date + 6
      or pg_catalog.jsonb_typeof(v_week -> 'days') is distinct from 'array'
      or pg_catalog.jsonb_array_length(v_week -> 'days') <> 7 then
      raise exception 'Roadmap weeks must be sequential, contiguous, and contain exactly seven days.';
    end if;

    v_day_index := 0;
    for v_day in select value from pg_catalog.jsonb_array_elements(v_week -> 'days')
    loop
      v_day_date := (v_day ->> 'day_date')::date;
      if v_day_date is distinct from v_expected_date + v_day_index
        or (v_day ->> 'day_of_week')::integer is distinct from extract(isodow from v_day_date)::integer
        or (v_day ->> 'is_revision_day')::boolean is distinct from
          (extract(isodow from v_day_date)::integer = p_weekly_revision_day)
        or pg_catalog.jsonb_typeof(v_day -> 'tasks') is distinct from 'array' then
        raise exception 'Roadmap days must match their calendar dates and selected revision day.';
      end if;
      v_day_index := v_day_index + 1;
    end loop;
  end loop;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text, 0)
  );

  v_result := public.initialize_initial_roadmap(p_roadmap, p_subjects);

  if coalesce((v_result ->> 'initialized')::boolean, false) then
    insert into public.user_settings (
      user_id,
      roadmap_start_date,
      daily_study_target_minutes,
      weekly_revision_day
    )
    values (
      v_user_id,
      p_start_date,
      p_daily_study_target_minutes,
      p_weekly_revision_day
    )
    on conflict (user_id) do update
      set roadmap_start_date = excluded.roadmap_start_date,
          daily_study_target_minutes = excluded.daily_study_target_minutes,
          weekly_revision_day = excluded.weekly_revision_day;

    return v_result || pg_catalog.jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_start_date + 83
    );
  end if;

  return v_result;
end;
$$;

revoke all on function public.initialize_personal_roadmap(date, integer, integer, jsonb, jsonb)
  from public, anon;
grant execute on function public.initialize_personal_roadmap(date, integer, integer, jsonb, jsonb)
  to authenticated;
