-- Align only the authenticated user's original 12-week roadmap.
-- This preserves week/day/topic/task IDs, completion fields, custom weeks,
-- reschedule history, and any task that has been manually rescheduled.

alter table public.user_settings
  alter column roadmap_start_date set default date '2027-01-01';

create or replace function public.align_initial_roadmap_dates()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_week_count integer;
  v_old_week_count integer;
  v_aligned_week_count integer;
  v_day_count integer;
  v_valid_day_count integer;
  v_task_count integer := 0;
  v_settings_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication is required to align a roadmap.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text, 0)
  );

  select count(*)
  into v_week_count
  from public.roadmap_weeks
  where user_id = v_user_id
    and not is_custom
    and week_number between 1 and 12;

  if v_week_count = 0 then
    return jsonb_build_object('status', 'not_initialized');
  end if;

  if v_week_count <> 12 then
    raise exception 'Expected all 12 original roadmap weeks; no dates were changed.';
  end if;

  select count(*)
  into v_aligned_week_count
  from public.roadmap_weeks
  where user_id = v_user_id
    and not is_custom
    and week_number between 1 and 12
    and start_date = date '2027-01-01' + ((week_number - 1) * 7)
    and end_date = date '2027-01-01' + ((week_number - 1) * 7) + 6;

  if v_aligned_week_count = 12 then
    select count(*),
           count(*) filter (
             where d.day_date =
               date '2027-01-01'
               + ((w.week_number - 1) * 7)
               + case d.day_of_week
                   when 1 then 3
                   when 2 then 4
                   when 3 then 5
                   when 4 then 6
                   when 5 then 0
                   when 6 then 1
                   when 7 then 2
                 end
           )
    into v_day_count, v_valid_day_count
    from public.roadmap_days d
    join public.roadmap_weeks w on w.id = d.week_id
    where d.user_id = v_user_id
      and w.user_id = v_user_id
      and not w.is_custom
      and w.week_number between 1 and 12;

    if v_day_count <> 84 or v_valid_day_count <> 84 then
      raise exception 'Week dates are aligned but their days are not; no further changes were made.';
    end if;
    return jsonb_build_object('status', 'already_aligned', 'weeks', 12);
  end if;

  select count(*)
  into v_old_week_count
  from public.roadmap_weeks
  where user_id = v_user_id
    and not is_custom
    and week_number between 1 and 12
    and start_date = date '2026-12-28' + ((week_number - 1) * 7)
    and end_date = date '2026-12-28' + ((week_number - 1) * 7) + 6;

  if v_old_week_count <> 12 then
    raise exception 'The original roadmap dates do not match the known Dec 28, 2026 plan; no dates were changed.';
  end if;

  select count(*),
         count(*) filter (
           where d.day_of_week between 1 and 7
             and d.day_date = w.start_date + (d.day_of_week - 1)
         )
  into v_day_count, v_valid_day_count
  from public.roadmap_days d
  join public.roadmap_weeks w on w.id = d.week_id
  where d.user_id = v_user_id
    and w.user_id = v_user_id
    and not w.is_custom
    and w.week_number between 1 and 12;

  if v_day_count <> 84 or v_valid_day_count <> 84 then
    raise exception 'Expected the original 84 roadmap days; no dates were changed.';
  end if;

  if exists (
    select 1
    from public.roadmap_days target_day
    join generate_series(0, 83) as target_offset(day_offset)
      on target_day.user_id = v_user_id
     and target_day.day_date = date '2027-01-01' + target_offset.day_offset
    where not exists (
      select 1
      from public.roadmap_days original_day
      join public.roadmap_weeks original_week on original_week.id = original_day.week_id
      where original_day.id = target_day.id
        and original_day.user_id = v_user_id
        and not original_week.is_custom
        and original_week.week_number between 1 and 12
    )
  ) then
    raise exception 'A non-roadmap day already uses a target date; no dates were changed.';
  end if;

  if exists (
    select 1
    from public.roadmap_days staged_day
    join generate_series(0, 83) as target_offset(day_offset)
      on staged_day.user_id = v_user_id
     and staged_day.day_date = date '2026-12-28' + target_offset.day_offset + 10000
    where not exists (
      select 1
      from public.roadmap_days original_day
      join public.roadmap_weeks original_week on original_week.id = original_day.week_id
      where original_day.id = staged_day.id
        and original_day.user_id = v_user_id
        and not original_week.is_custom
        and original_week.week_number between 1 and 12
    )
  ) then
    raise exception 'A roadmap day conflicts with the safe date-update staging range; no dates were changed.';
  end if;

  -- Move the 84 unique dates aside inside this transaction to avoid collisions
  -- while target dates overlap some existing dates.
  update public.roadmap_days d
  set day_date = d.day_date + 10000
  from public.roadmap_weeks w
  where d.week_id = w.id
    and d.user_id = v_user_id
    and w.user_id = v_user_id
    and not w.is_custom
    and w.week_number between 1 and 12;

  update public.roadmap_weeks
  set start_date = date '2027-01-01' + ((week_number - 1) * 7),
      end_date = date '2027-01-01' + ((week_number - 1) * 7) + 6
  where user_id = v_user_id
    and not is_custom
    and week_number between 1 and 12;

  update public.roadmap_days d
  set day_date =
    date '2027-01-01'
    + ((w.week_number - 1) * 7)
    + case d.day_of_week
        when 1 then 3
        when 2 then 4
        when 3 then 5
        when 4 then 6
        when 5 then 0
        when 6 then 1
        when 7 then 2
      end
  from public.roadmap_weeks w
  where d.week_id = w.id
    and d.user_id = v_user_id
    and w.user_id = v_user_id
    and not w.is_custom
    and w.week_number between 1 and 12;

  update public.tasks t
  set scheduled_date = d.day_date,
      original_scheduled_date = d.day_date
  from public.roadmap_days d
  join public.roadmap_weeks w on w.id = d.week_id
  where t.user_id = v_user_id
    and d.user_id = v_user_id
    and w.user_id = v_user_id
    and t.roadmap_day_id = d.id
    and t.roadmap_week_id = w.id
    and not w.is_custom
    and w.week_number between 1 and 12
    and t.reschedule_count = 0
    and t.scheduled_date =
      date '2026-12-28'
      + ((w.week_number - 1) * 7)
      + (d.day_of_week - 1)
    and t.original_scheduled_date =
      date '2026-12-28'
      + ((w.week_number - 1) * 7)
      + (d.day_of_week - 1);

  get diagnostics v_task_count = row_count;

  update public.user_settings
  set roadmap_start_date = date '2027-01-01'
  where user_id = v_user_id
    and roadmap_start_date = date '2026-12-28';

  get diagnostics v_settings_count = row_count;

  return jsonb_build_object(
    'status', 'aligned',
    'weeks', 12,
    'days', 84,
    'tasks_rescheduled_by_alignment', v_task_count,
    'default_settings_updated', v_settings_count
  );
end;
$$;

revoke all on function public.align_initial_roadmap_dates() from public, anon;
grant execute on function public.align_initial_roadmap_dates() to authenticated;
