-- Independent one-time availability windows. Existing scheduling RPCs remain unchanged.
begin;

create function public.cp_task_custom_window_internal(
  p_start_date date, p_due_date date, p_start_mode text, p_open time,
  p_end_mode text, p_end time, p_store_start time, p_store_end time, p_timezone text
) returns table(available_at timestamptz, due_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  local_start timestamp;
  local_due timestamp;
begin
  if p_start_date is null or p_due_date is null or p_due_date < p_start_date
    or p_store_start is null or p_store_end is null or p_timezone is null
    or p_start_mode is null or p_start_mode not in ('immediate', 'business', 'specific')
    or p_end_mode is null or p_end_mode not in ('business', 'specific')
    or (p_start_mode = 'specific') <> (p_open is not null)
    or (p_end_mode = 'specific') <> (p_end is not null) then
    raise exception 'Choose valid schedule dates, store hours and availability times';
  end if;
  local_start := p_start_date + case when p_start_mode = 'specific' then p_open else p_store_start end;
  if p_end_mode = 'business' then
    local_due := (p_due_date + case when p_store_end <= p_store_start then 1 else 0 end) + p_store_end;
  else
    local_due := p_due_date + p_end;
    if p_start_mode <> 'immediate' and p_due_date = p_start_date and local_due <= local_start then
      local_due := local_due + interval '1 day';
    end if;
  end if;
  available_at := case when p_start_mode = 'immediate' then now()
    else public.cp_task_local_instant_internal(local_start, p_timezone) end;
  due_at := public.cp_task_local_instant_internal(local_due, p_timezone);
  if available_at >= due_at or due_at <= now() then
    raise exception 'Availability must be before a future deadline';
  end if;
  return next;
end;
$$;
revoke all on function public.cp_task_custom_window_internal(date,date,text,time,text,time,time,time,text)
  from public, anon, authenticated, service_role;

create function public.cp_assigned_task_custom_window_checked(
  p_actor bigint, p_store bigint, p_start_date date, p_due_date date,
  p_start_mode text, p_open time, p_end_mode text, p_end time
) returns table(available_at timestamptz, due_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  store_start time;
  store_end time;
  store_timezone text;
begin
  if not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.create')
    or not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.assign') then
    raise exception 'Creating and assigning tasks is not authorized';
  end if;
  select s.business_day_start, s.buisness_day_end, s.timezone
    into store_start, store_end, store_timezone from public.cp_store s where s.id = p_store;
  if not found or store_start is null or store_end is null or store_timezone is null then
    raise exception 'The selected store must have business hours and a time zone';
  end if;
  return query select * from public.cp_task_custom_window_internal(
    p_start_date, p_due_date, p_start_mode, p_open, p_end_mode, p_end,
    store_start, store_end, store_timezone);
end;
$$;
revoke all on function public.cp_assigned_task_custom_window_checked(bigint,bigint,date,date,text,time,text,time)
  from public, anon, authenticated;
grant execute on function public.cp_assigned_task_custom_window_checked(bigint,bigint,date,date,text,time,text,time)
  to service_role;

create function public.cp_assigned_task_create_custom_window_checked(
  p_actor bigint, p_store bigint, p_name text, p_description text, p_priority integer,
  p_start_date date, p_due_date date, p_start_mode text, p_open time, p_end_mode text, p_end time,
  p_people bigint[], p_teams bigint[], p_team_mode integer, p_store_wide boolean, p_shared_store boolean,
  p_approval_required boolean, p_requires_photo boolean, p_applause integer, p_credits integer, p_steps jsonb
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  task_window record;
  recipients bigint[];
  v_instance_id bigint;
  v_definition_id bigint;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission,
    public.cp_role_permission in share row exclusive mode;
  if p_store_wide is null or p_shared_store is null or (p_store_wide and p_shared_store)
    or p_people is null or p_teams is null
    or ((p_store_wide or p_shared_store) and (cardinality(p_people) > 0 or cardinality(p_teams) > 0)) then
    raise exception 'Choose either the entire store or specific assignees';
  end if;
  if (p_store_wide or p_shared_store)
    and not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.assign_store') then
    raise exception 'Store-wide assignment is not authorized';
  end if;
  if p_steps is null or jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) > 50 then
    raise exception 'Provide at most 50 checklist steps';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_steps) s(value)
    where jsonb_typeof(s.value) <> 'object'
      or jsonb_typeof(s.value->'name') is distinct from 'string'
      or length(trim(s.value->>'name')) not between 1 and 150
      or jsonb_typeof(s.value->'instructions') is distinct from 'string'
      or length(s.value->>'instructions') > 5000
      or jsonb_typeof(s.value->'requiresPhoto') is distinct from 'boolean'
  ) then raise exception 'Provide valid checklist step details'; end if;
  select * into task_window from public.cp_assigned_task_custom_window_checked(
    p_actor, p_store, p_start_date, p_due_date, p_start_mode, p_open, p_end_mode, p_end);
  if p_store_wide then
    select array_agg(m.user_id order by m.user_id) into recipients
      from public.cp_store_user m join public.cp_user u on u.id = m.user_id
      where m.store_id = p_store and m.is_active is true and u.status = 1;
    if recipients is null or cardinality(recipients) > 500 then
      raise exception 'Store-wide assignment requires between 1 and 500 active employees';
    end if;
  elsif p_shared_store then
    recipients := array[p_actor];
  else
    recipients := p_people;
  end if;
  v_instance_id := public.cp_assigned_task_create_checked(
    p_actor, p_store, p_name, p_description, p_priority, task_window.due_at,
    recipients, p_teams, case when p_store_wide then 0 when p_shared_store then 1 else p_team_mode end,
    p_approval_required, p_requires_photo, p_applause, p_credits);
  if p_shared_store then
    update public.cp_task_assignment set assignee_type = 2, user_id = null
      where store_id = p_store and instance_id = v_instance_id and assignee_type = 0 and user_id = p_actor;
    if not found then raise exception 'Shared store assignment could not be created'; end if;
  end if;
  update public.cp_task_instance set available_at = task_window.available_at, business_date = p_start_date
    where id = v_instance_id and store_id = p_store returning task_id into strict v_definition_id;
  insert into public.cp_task_checklist_definition(store_id, task_id, position, name, instructions, requires_photo)
    select p_store, v_definition_id, s.ordinality::integer, trim(s.value->>'name'),
      s.value->>'instructions', (s.value->>'requiresPhoto')::boolean
    from jsonb_array_elements(p_steps) with ordinality s(value, ordinality);
  insert into public.cp_task_checklist_requirement(store_id, instance_id, position, name, instructions, requires_photo)
    select p_store, v_instance_id, d.position, d.name, d.instructions, d.requires_photo
    from public.cp_task_checklist_definition d where d.store_id = p_store and d.task_id = v_definition_id;
  return v_instance_id;
end;
$$;
revoke all on function public.cp_assigned_task_create_custom_window_checked(
  bigint,bigint,text,text,integer,date,date,text,time,text,time,bigint[],bigint[],integer,boolean,boolean,
  boolean,boolean,integer,integer,jsonb
) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_create_custom_window_checked(
  bigint,bigint,text,text,integer,date,date,text,time,text,time,bigint[],bigint[],integer,boolean,boolean,
  boolean,boolean,integer,integer,jsonb
) to service_role;

notify pgrst, 'reload schema';
commit;
