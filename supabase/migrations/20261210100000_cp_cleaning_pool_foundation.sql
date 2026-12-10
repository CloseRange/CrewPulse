-- Cleaning definitions and settings only. This migration does not enable generation.
begin;

create table public.cp_cleaning_pool_settings (
  store_id bigint primary key references public.cp_store(id),
  assignments_enabled boolean not null default false,
  tasks_per_team integer not null default 3 check (tasks_per_team between 0 and 100),
  available_time time,
  deadline_time time,
  default_applause integer not null default 0 check (default_applause between 0 and 100000),
  default_cooldown integer not null default 0 check (default_cooldown between 0 and 3650),
  updated_by bigint not null references public.cp_user(id),
  updated_at timestamptz not null default now()
);

alter table public.cp_cleaning_pool_settings enable row level security;
revoke all on public.cp_cleaning_pool_settings from public, anon, authenticated, service_role;
grant select on public.cp_cleaning_pool_settings to service_role;
create trigger cp_block_browser_authorization_writes before insert or update or delete
  on public.cp_cleaning_pool_settings for each row execute function public.cp_block_browser_authorization_writes();

create function public.cp_cleaning_pool_save_checked(
  p_actor bigint, p_store bigint, p_task bigint, p_name text, p_instructions text,
  p_area text, p_estimated_minutes integer, p_requires_photo boolean, p_applause integer,
  p_credits integer, p_approval_required boolean, p_cooldown integer, p_active boolean, p_steps jsonb
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_task_id bigint;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission,
    public.cp_role_permission, public.cp_task, public.cp_task_checklist_definition in share row exclusive mode;
  if not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.create')
    or (p_task is not null and not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.edit'))
    or (p_applause > 0 and not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'points.award_applause'))
    or (p_credits > 0 and not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'points.award_credits'))
    then raise exception 'Cleaning pool management is not authorized'; end if;
  if p_name is null or length(trim(p_name)) not between 1 and 100
    or p_instructions is null or length(p_instructions) > 10000
    or p_area is null or length(trim(p_area)) not between 1 and 100
    or p_estimated_minutes is null or p_estimated_minutes not between 1 and 1440
    or p_requires_photo is null or p_approval_required is null or p_active is null
    or p_applause is null or p_applause not between 0 and 100000
    or p_credits is null or p_credits not between 0 and 100000
    or p_cooldown is null or p_cooldown not between 0 and 3650
    or p_steps is null or jsonb_typeof(p_steps) <> 'array' then
    raise exception 'Provide valid cleaning task details';
  end if;
  if jsonb_array_length(p_steps) > 50 or exists (
    select 1 from jsonb_array_elements(p_steps) s(value)
    where jsonb_typeof(s.value) <> 'object'
      or jsonb_typeof(s.value->'name') is distinct from 'string'
      or length(trim(s.value->>'name')) not between 1 and 150
      or jsonb_typeof(s.value->'instructions') is distinct from 'string'
      or length(s.value->>'instructions') > 5000
      or jsonb_typeof(s.value->'requiresPhoto') is distinct from 'boolean'
  ) then raise exception 'Provide valid checklist step details'; end if;
  if p_task is null then
    insert into public.cp_task(store_id, name, description, category, subcategory, priority,
      is_optional, completion_mode, approval_mode, requires_photo, applause_points, crew_credits,
      estimated_minutes, config, is_active, created_by)
    values(p_store, trim(p_name), p_instructions, 0, trim(p_area), 1, true, 1,
      case when p_approval_required then 3 else 0 end, p_requires_photo, p_applause, p_credits,
      p_estimated_minutes, jsonb_build_object('cleaningCooldown', p_cooldown), p_active, p_actor)
    returning id into v_task_id;
  else
    update public.cp_task set name=trim(p_name), description=p_instructions, subcategory=trim(p_area),
      estimated_minutes=p_estimated_minutes, requires_photo=p_requires_photo, applause_points=p_applause,
      crew_credits=p_credits, approval_mode=case when p_approval_required then 3 else 0 end,
      config=jsonb_set(coalesce(config, '{}'::jsonb), '{cleaningCooldown}', to_jsonb(p_cooldown)),
      is_active=p_active, updated_at=now()
    where id=p_task and store_id=p_store and category=0 and is_optional and completion_mode=1
    returning id into v_task_id;
    if not found then raise exception 'Cleaning task not found in this store'; end if;
    delete from public.cp_task_checklist_definition where store_id=p_store and task_id=v_task_id;
  end if;
  insert into public.cp_task_checklist_definition(store_id, task_id, position, name, instructions, requires_photo)
    select p_store, v_task_id, s.ordinality::integer, trim(s.value->>'name'), s.value->>'instructions',
      (s.value->>'requiresPhoto')::boolean from jsonb_array_elements(p_steps) with ordinality s(value, ordinality);
  return v_task_id;
end;
$$;
revoke all on function public.cp_cleaning_pool_save_checked(bigint,bigint,bigint,text,text,text,integer,boolean,integer,integer,boolean,integer,boolean,jsonb)
  from public, anon, authenticated;
grant execute on function public.cp_cleaning_pool_save_checked(bigint,bigint,bigint,text,text,text,integer,boolean,integer,integer,boolean,integer,boolean,jsonb)
  to service_role;

create function public.cp_cleaning_pool_settings_checked(
  p_actor bigint, p_store bigint, p_tasks_per_team integer, p_available_time time,
  p_deadline_time time, p_default_applause integer, p_default_cooldown integer
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission,
    public.cp_role_permission in share row exclusive mode;
  if not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign_store')
    or not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.create')
    or (p_default_applause > 0 and not public.cp_task_actor_has_permission_internal(p_actor,p_store,'points.award_applause'))
    then raise exception 'Cleaning pool settings are not authorized'; end if;
  if p_tasks_per_team is null or p_tasks_per_team not between 0 and 100
    or p_default_applause is null or p_default_applause not between 0 and 100000
    or p_default_cooldown is null or p_default_cooldown not between 0 and 3650
    then raise exception 'Provide valid cleaning pool settings'; end if;
  insert into public.cp_cleaning_pool_settings(store_id,tasks_per_team,available_time,deadline_time,
    default_applause,default_cooldown,updated_by)
  values(p_store,p_tasks_per_team,p_available_time,p_deadline_time,p_default_applause,p_default_cooldown,p_actor)
  on conflict (store_id) do update set tasks_per_team=excluded.tasks_per_team,
    available_time=excluded.available_time, deadline_time=excluded.deadline_time,
    default_applause=excluded.default_applause, default_cooldown=excluded.default_cooldown,
    updated_by=excluded.updated_by, updated_at=now();
end;
$$;
revoke all on function public.cp_cleaning_pool_settings_checked(bigint,bigint,integer,time,time,integer,integer)
  from public, anon, authenticated;
grant execute on function public.cp_cleaning_pool_settings_checked(bigint,bigint,integer,time,time,integer,integer)
  to service_role;

notify pgrst, 'reload schema';
commit;
