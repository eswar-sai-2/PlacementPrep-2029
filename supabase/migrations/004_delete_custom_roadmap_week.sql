-- Delete one authenticated user's custom week and only the roadmap records linked
-- to that week. Run after 003_roadmap_initialization.sql.

create or replace function public.delete_custom_roadmap_week(p_week_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_week_number integer;
  v_is_custom boolean;
  v_topic_ids uuid[];
  v_deleted_topic_ids uuid[];
  v_deleted_tasks integer := 0;
  v_deleted_topics integer := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication is required to delete a roadmap week.';
  end if;

  select week_number, is_custom
  into v_week_number, v_is_custom
  from public.roadmap_weeks
  where id = p_week_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'The selected roadmap week was not found for this account.';
  end if;

  if not v_is_custom or v_week_number <= 12 then
    raise exception 'Only custom weeks after Week 12 can be deleted.';
  end if;

  select coalesce(
    array_agg(distinct topic_id) filter (where topic_id is not null),
    array[]::uuid[]
  )
  into v_topic_ids
  from public.tasks
  where user_id = v_user_id
    and (
      roadmap_week_id = p_week_id
      or roadmap_day_id in (
        select id
        from public.roadmap_days
        where user_id = v_user_id
          and week_id = p_week_id
      )
    );

  delete from public.tasks
  where user_id = v_user_id
    and (
      roadmap_week_id = p_week_id
      or roadmap_day_id in (
        select id
        from public.roadmap_days
        where user_id = v_user_id
          and week_id = p_week_id
      )
    );
  get diagnostics v_deleted_tasks = row_count;

  -- Keep a topic if it is still used by a task outside the selected week.
  select coalesce(array_agg(topic.id), array[]::uuid[])
  into v_deleted_topic_ids
  from public.topics topic
  where topic.user_id = v_user_id
    and topic.id = any(v_topic_ids)
    and not exists (
      select 1
      from public.tasks remaining_task
      where remaining_task.user_id = v_user_id
        and remaining_task.topic_id = topic.id
    );

  delete from public.topics
  where user_id = v_user_id
    and id = any(v_deleted_topic_ids);
  get diagnostics v_deleted_topics = row_count;

  delete from public.roadmap_weeks
  where id = p_week_id
    and user_id = v_user_id
    and is_custom
    and week_number > 12;

  if not found then
    raise exception 'The selected week could not be deleted.';
  end if;

  return jsonb_build_object(
    'deleted', true,
    'week_number', v_week_number,
    'deleted_tasks', v_deleted_tasks,
    'deleted_topics', v_deleted_topics,
    'deleted_topic_ids', to_jsonb(v_deleted_topic_ids)
  );
end;
$$;

revoke all on function public.delete_custom_roadmap_week(uuid) from public, anon;
grant execute on function public.delete_custom_roadmap_week(uuid) to authenticated;
