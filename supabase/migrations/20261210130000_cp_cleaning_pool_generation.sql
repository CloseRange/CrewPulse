-- Cleaning occurrences use the existing assigned-task workflow and checklist snapshots.
begin;

alter table public.cp_cleaning_pool_settings add column last_error text;
create unique index cp_cleaning_one_task_per_business_day
  on public.cp_task_instance(store_id,task_id,business_date)
  where generation_key like 'cleaning:%';

create function public.cp_cleaning_business_date_internal(p_store bigint,p_at timestamptz)
returns date language sql stable security definer set search_path = pg_catalog, public as $$
  select (p_at at time zone s.timezone)::date -
    case when (p_at at time zone s.timezone)::time < s.business_day_start then 1 else 0 end
  from public.cp_store s where s.id=p_store;
$$;
revoke all on function public.cp_cleaning_business_date_internal(bigint,timestamptz)
  from public, anon, authenticated, service_role;

create function public.cp_cleaning_window_internal(p_store bigint,p_date date,p_open time,p_close time)
returns table(available_at timestamptz,due_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare store_start time;
  store_end time;
  zone text;
  opening time;
  closing time;
begin
  select business_day_start,buisness_day_end,timezone into store_start,store_end,zone
    from public.cp_store where id=p_store;
  if not found or p_date is null or store_start is null or store_end is null or zone is null
    then raise exception 'Store business hours and time zone are required'; end if;
  opening := coalesce(p_open,store_start);
  closing := coalesce(p_close,store_end);
  available_at := public.cp_task_local_instant_internal(
    (p_date + case when opening<store_start then 1 else 0 end) + opening,zone);
  due_at := public.cp_task_local_instant_internal(
    (p_date + case when closing<store_start or (p_close is null and closing=store_start) then 1 else 0 end) + closing,zone);
  if available_at>=due_at then raise exception 'Cleaning availability must be before its deadline'; end if;
  return next;
end;
$$;
revoke all on function public.cp_cleaning_window_internal(bigint,date,time,time)
  from public, anon, authenticated, service_role;

create function public.cp_cleaning_scheduler_ready_internal()
returns boolean language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare ready boolean;
begin
  if to_regclass('cron.job') is null or to_regclass('cron.job_run_details') is null then return false; end if;
  execute 'select exists(select 1 from cron.job j where j.jobname=$1 and j.active and j.command=$2
    and j.schedule=$3 and j.username=current_user and exists (select 1 from cron.job_run_details r
      where r.jobid=j.jobid and r.status=$4 and r.end_time>now()-interval ''5 minutes''))'
    into ready using 'crewpulse-cleaning-pool','select public.cp_cleaning_run_internal()','* * * * *','succeeded';
  return ready;
end;
$$;
revoke all on function public.cp_cleaning_scheduler_ready_internal() from public, anon, authenticated, service_role;

create function public.cp_cleaning_configure_checked(
  p_actor bigint,p_store bigint,p_enabled boolean,p_tasks_per_team integer,p_available_time time,
  p_deadline_time time,p_default_applause integer,p_default_cooldown integer
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission,
    public.cp_role_permission in share row exclusive mode;
  if p_enabled is null or not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign')
    then raise exception 'Cleaning pool settings are not authorized'; end if;
  if p_enabled and not public.cp_cleaning_scheduler_ready_internal()
    then raise exception 'The cleaning pool scheduler is unavailable'; end if;
  perform public.cp_cleaning_window_internal(p_store,
    public.cp_cleaning_business_date_internal(p_store,clock_timestamp()),p_available_time,p_deadline_time);
  perform public.cp_cleaning_pool_settings_checked(p_actor,p_store,p_tasks_per_team,p_available_time,
    p_deadline_time,p_default_applause,p_default_cooldown);
  update public.cp_cleaning_pool_settings set assignments_enabled=p_enabled where store_id=p_store;
end;
$$;
revoke all on function public.cp_cleaning_configure_checked(bigint,bigint,boolean,integer,time,time,integer,integer)
  from public, anon, authenticated;
grant execute on function public.cp_cleaning_configure_checked(bigint,bigint,boolean,integer,time,time,integer,integer)
  to service_role;

create function public.cp_cleaning_missed_count_internal(p_store bigint,p_task bigint)
returns integer language sql stable security definer set search_path = pg_catalog, public as $$
  select count(*)::integer from public.cp_task_instance i
  join public.cp_task_assignment a on a.store_id=i.store_id and a.instance_id=i.id
  where i.store_id=p_store and i.task_id=p_task and i.generation_key like 'cleaning:%'
    and (a.status=7 or (a.status in (1,2,4) and coalesce(a.due_at,i.due_at)<=clock_timestamp()))
    and i.business_date > coalesce((
      select max(previous.business_date) from public.cp_task_instance previous
      join public.cp_task_assignment completed on completed.store_id=previous.store_id and completed.instance_id=previous.id
      where previous.store_id=p_store and previous.task_id=p_task and previous.generation_key like 'cleaning:%'
        and completed.status=5
    ), '-infinity'::date);
$$;
revoke all on function public.cp_cleaning_missed_count_internal(bigint,bigint)
  from public, anon, authenticated, service_role;

create function public.cp_cleaning_eligible_internal(p_store bigint,p_task bigint,p_date date)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from public.cp_task t where t.id=p_task and t.store_id=p_store
    and t.category=0 and t.is_optional and t.completion_mode=1 and t.is_active)
  and not exists (select 1 from public.cp_task_instance i
    where i.store_id=p_store and i.task_id=p_task and i.business_date=p_date
      and i.generation_key like 'cleaning:%')
  and not exists (select 1 from public.cp_task_instance i
    join public.cp_task_assignment a on a.store_id=i.store_id and a.instance_id=i.id
    where i.store_id=p_store and i.task_id=p_task and i.generation_key like 'cleaning:%'
      and (a.status=3 or (a.status in (1,2,4) and coalesce(a.due_at,i.due_at)>clock_timestamp())))
  and not exists (select 1 from public.cp_task_instance i
    join public.cp_task_assignment a on a.store_id=i.store_id and a.instance_id=i.id
    where i.store_id=p_store and i.task_id=p_task and i.generation_key like 'cleaning:%' and a.status=5
      and p_date <= public.cp_cleaning_business_date_internal(p_store,a.completed_at)
        + coalesce((i.config->>'cleaningCooldown')::integer,0));
$$;
revoke all on function public.cp_cleaning_eligible_internal(bigint,bigint,date)
  from public, anon, authenticated, service_role;

create function public.cp_cleaning_assign_internal(p_actor bigint,p_store bigint,p_date date,p_team bigint,p_task bigint)
returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  settings public.cp_cleaning_pool_settings%rowtype;
  definition public.cp_task%rowtype;
  task_window record;
  instance_id bigint;
  assignment_id bigint;
begin
  select * into strict settings from public.cp_cleaning_pool_settings where store_id=p_store for update;
  if not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.create')
    or not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign')
    or not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign_store')
    then raise exception 'Cleaning assignment is not authorized'; end if;
  if p_date is distinct from public.cp_cleaning_business_date_internal(p_store,clock_timestamp()) then
    raise exception 'Cleaning assignments must use the current business date'; end if;
  if not exists (select 1 from public.cp_team t where t.id=p_team and t.store_id=p_store and t.is_active)
    or not exists (select 1 from public.cp_team_user tm
      join public.cp_store_user m on m.store_id=tm.store_id and m.user_id=tm.user_id
      join public.cp_user u on u.id=m.user_id
      where tm.store_id=p_store and tm.team_id=p_team and m.is_active and u.status=1)
    then raise exception 'Choose an active team with active store members'; end if;
  select * into definition from public.cp_task where id=p_task and store_id=p_store for update;
  if not found or not public.cp_cleaning_eligible_internal(p_store,p_task,p_date) then
    raise exception 'This cleaning task is not currently eligible'; end if;
  if (definition.applause_points>0 and not public.cp_task_actor_has_permission_internal(p_actor,p_store,'points.award_applause'))
    or (definition.crew_credits>0 and not public.cp_task_actor_has_permission_internal(p_actor,p_store,'points.award_credits'))
    then raise exception 'Cleaning rewards are not authorized'; end if;
  select * into task_window from public.cp_cleaning_window_internal(p_store,p_date,settings.available_time,settings.deadline_time);
  if task_window.due_at<=clock_timestamp() then raise exception 'The cleaning assignment window has ended'; end if;
  insert into public.cp_task_instance(store_id,task_id,name,description,category,subcategory,priority,is_optional,
    completion_mode,approval_mode,requires_photo,applause_points,crew_credits,config,available_at,due_at,
    business_date,created_by,generation_key)
  values(p_store,p_task,definition.name,definition.description,4,definition.subcategory,definition.priority,true,
    1,definition.approval_mode,definition.requires_photo,definition.applause_points,definition.crew_credits,
    jsonb_build_object('cleaningCooldown',coalesce((definition.config->>'cleaningCooldown')::integer,0),
      'estimatedMinutes',definition.estimated_minutes),task_window.available_at,task_window.due_at,
    p_date,p_actor,'cleaning:' || p_task || ':' || p_date::text)
  returning id into instance_id;
  insert into public.cp_task_checklist_requirement(store_id,instance_id,position,name,instructions,requires_photo)
    select p_store,instance_id,d.position,d.name,d.instructions,d.requires_photo
    from public.cp_task_checklist_definition d where d.store_id=p_store and d.task_id=p_task;
  insert into public.cp_task_assignment(store_id,instance_id,assignee_type,team_id,status,assigned_by,due_at)
    values(p_store,instance_id,1,p_team,1,p_actor,task_window.due_at) returning id into assignment_id;
  insert into public.cp_task_team_recipient(store_id,assignment_id,user_id)
    select p_store,assignment_id,tm.user_id from public.cp_team_user tm
    join public.cp_store_user m on m.store_id=tm.store_id and m.user_id=tm.user_id
    join public.cp_user u on u.id=m.user_id
    where tm.store_id=p_store and tm.team_id=p_team and m.is_active and u.status=1;
  return assignment_id;
end;
$$;
revoke all on function public.cp_cleaning_assign_internal(bigint,bigint,date,bigint,bigint)
  from public, anon, authenticated, service_role;

create function public.cp_cleaning_assign_checked(p_actor bigint,p_store bigint,p_team bigint,p_task bigint)
returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_team_recipient, public.cp_task_checklist_definition, public.cp_task_checklist_requirement,
    public.cp_cleaning_pool_settings in share row exclusive mode;
  return public.cp_cleaning_assign_internal(p_actor,p_store,
    public.cp_cleaning_business_date_internal(p_store,clock_timestamp()),p_team,p_task);
end;
$$;
revoke all on function public.cp_cleaning_assign_checked(bigint,bigint,bigint,bigint) from public, anon, authenticated;
grant execute on function public.cp_cleaning_assign_checked(bigint,bigint,bigint,bigint) to service_role;

create function public.cp_cleaning_replace_checked(p_actor bigint,p_store bigint,p_assignment bigint,p_task bigint)
returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare old_assignment public.cp_task_assignment%rowtype;
  business_date date;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_team_recipient, public.cp_task_checklist_definition, public.cp_task_checklist_requirement,
    public.cp_task_checklist_progress, public.cp_task_submission, public.cp_cleaning_pool_settings in share row exclusive mode;
  if not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign_store')
    or not public.cp_task_can_manage_assignment_internal(p_actor,p_store,p_assignment) then
    raise exception 'Replacing this cleaning assignment is not authorized'; end if;
  select a.* into old_assignment from public.cp_task_assignment a
    join public.cp_task_instance i on i.store_id=a.store_id and i.id=a.instance_id
    where a.id=p_assignment and a.store_id=p_store and a.assignee_type=1
      and i.generation_key like 'cleaning:%' for update of a;
  if not found or old_assignment.status<>1 or old_assignment.claimed_at is not null
    or exists (select 1 from public.cp_task_checklist_progress where assignment_id=p_assignment)
    or exists (select 1 from public.cp_task_submission where assignment_id=p_assignment) then
    raise exception 'Only an unstarted cleaning assignment can be replaced'; end if;
  select i.business_date into strict business_date from public.cp_task_instance i
    where i.id=old_assignment.instance_id and i.store_id=p_store;
  update public.cp_task_assignment set status=8 where id=p_assignment and store_id=p_store;
  return public.cp_cleaning_assign_internal(p_actor,p_store,business_date,old_assignment.team_id,p_task);
end;
$$;
revoke all on function public.cp_cleaning_replace_checked(bigint,bigint,bigint,bigint) from public, anon, authenticated;
grant execute on function public.cp_cleaning_replace_checked(bigint,bigint,bigint,bigint) to service_role;

create function public.cp_cleaning_generate_checked(p_actor bigint,p_store bigint)
returns integer language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  settings public.cp_cleaning_pool_settings%rowtype;
  v_business_date date;
  v_team_id bigint;
  v_task_id bigint;
  round_number integer;
  generated integer := 0;
  task_window record;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_team_recipient, public.cp_task_checklist_definition, public.cp_task_checklist_requirement,
    public.cp_cleaning_pool_settings in share row exclusive mode;
  if not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.create')
    or not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign')
    or not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign_store')
    then raise exception 'Cleaning assignment is not authorized'; end if;
  select * into settings from public.cp_cleaning_pool_settings where store_id=p_store for update;
  if not found then raise exception 'Configure cleaning pool settings first'; end if;
  v_business_date := public.cp_cleaning_business_date_internal(p_store,clock_timestamp());
  select * into task_window from public.cp_cleaning_window_internal(
    p_store,v_business_date,settings.available_time,settings.deadline_time);
  if task_window.due_at<=clock_timestamp() then raise exception 'The cleaning assignment window has ended'; end if;
  for round_number in 1..settings.tasks_per_team loop
    for v_team_id in select t.id from public.cp_team t where t.store_id=p_store and t.is_active
      and exists (select 1 from public.cp_team_user tm join public.cp_store_user m
        on m.store_id=tm.store_id and m.user_id=tm.user_id join public.cp_user u on u.id=m.user_id
        where tm.store_id=p_store and tm.team_id=t.id and m.is_active and u.status=1)
      order by random()
    loop
      if (select count(*) from public.cp_task_instance i join public.cp_task_assignment a
        on a.store_id=i.store_id and a.instance_id=i.id where i.store_id=p_store
        and i.business_date=v_business_date and i.generation_key like 'cleaning:%'
        and a.team_id=v_team_id and a.status<>8) >= round_number then continue; end if;
      select t.id into v_task_id from public.cp_task t where t.store_id=p_store
        and public.cp_cleaning_eligible_internal(p_store,t.id,v_business_date)
        order by public.cp_cleaning_missed_count_internal(p_store,t.id) desc,random() limit 1;
      if v_task_id is null then return generated; end if;
      perform public.cp_cleaning_assign_internal(p_actor,p_store,v_business_date,v_team_id,v_task_id);
      generated := generated+1;
    end loop;
  end loop;
  return generated;
end;
$$;
revoke all on function public.cp_cleaning_generate_checked(bigint,bigint) from public, anon, authenticated;
grant execute on function public.cp_cleaning_generate_checked(bigint,bigint) to service_role;

create function public.cp_cleaning_pool_view_checked(p_actor bigint,p_store bigint)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare v_business_date date;
  result jsonb;
begin
  if not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.create')
    or not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign')
    or not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign_store')
    then raise exception 'Cleaning pool management is not authorized'; end if;
  v_business_date := public.cp_cleaning_business_date_internal(p_store,clock_timestamp());
  select jsonb_build_object(
    'businessDate',v_business_date,
    'schedulerReady',public.cp_cleaning_scheduler_ready_internal(),
    'settings',(select jsonb_build_object('enabled',s.assignments_enabled,'tasksPerTeam',s.tasks_per_team,
      'availableTime',s.available_time,'deadlineTime',s.deadline_time,'defaultApplause',s.default_applause,
      'defaultCooldown',s.default_cooldown,'lastError',s.last_error)
      from public.cp_cleaning_pool_settings s where s.store_id=p_store),
    'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,
      'instructions',coalesce(t.description,''),'area',coalesce(t.subcategory,''),'minutes',t.estimated_minutes,
      'requiresPhoto',t.requires_photo,'applause',t.applause_points,'credits',t.crew_credits,
      'approval',t.approval_mode<>0,'cooldown',coalesce((t.config->>'cleaningCooldown')::integer,0),
      'active',t.is_active,'eligible',public.cp_cleaning_eligible_internal(p_store,t.id,v_business_date),
      'availability',case when not t.is_active then 'Inactive'
        when exists(select 1 from public.cp_task_instance i join public.cp_task_assignment a
          on a.store_id=i.store_id and a.instance_id=i.id where i.store_id=p_store and i.task_id=t.id
          and i.generation_key like 'cleaning:%' and a.status=3) then 'Awaiting approval'
        when exists(select 1 from public.cp_task_instance i where i.store_id=p_store and i.task_id=t.id
          and i.generation_key like 'cleaning:%' and i.business_date=v_business_date) then 'Assigned today'
        when exists(select 1 from public.cp_task_instance i join public.cp_task_assignment a
          on a.store_id=i.store_id and a.instance_id=i.id where i.store_id=p_store and i.task_id=t.id
          and i.generation_key like 'cleaning:%' and a.status in (1,2,4)
          and coalesce(a.due_at,i.due_at)>clock_timestamp()) then 'Active assignment'
        when public.cp_cleaning_eligible_internal(p_store,t.id,v_business_date) then 'Available'
        else 'Cooldown' end,
      'missedCount',public.cp_cleaning_missed_count_internal(p_store,t.id),
      'pending',exists(select 1 from public.cp_task_instance i join public.cp_task_assignment a
        on a.store_id=i.store_id and a.instance_id=i.id where i.store_id=p_store and i.task_id=t.id
        and i.generation_key like 'cleaning:%' and a.status=3),
      'steps',coalesce((select jsonb_agg(jsonb_build_object('name',d.name,'instructions',d.instructions,
        'requiresPhoto',d.requires_photo) order by d.position) from public.cp_task_checklist_definition d
        where d.store_id=p_store and d.task_id=t.id),'[]'::jsonb)) order by t.name,t.id)
      from public.cp_task t where t.store_id=p_store and t.category=0 and t.is_optional and t.completion_mode=1), '[]'::jsonb),
    'assignments',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'instanceId',i.id,'taskId',i.task_id,
      'name',i.name,'teamId',a.team_id,'teamName',coalesce(team.name,'Unavailable team'),
      'businessDate',i.business_date,'dueAt',coalesce(a.due_at,i.due_at),'completedAt',a.completed_at,
      'status',case when a.status in (1,2,4) and coalesce(a.due_at,i.due_at)<=clock_timestamp() then 7 else a.status end,
      'completedSteps',(select count(*) from public.cp_task_checklist_progress p where p.assignment_id=a.id),
      'totalSteps',(select count(*) from public.cp_task_checklist_requirement r where r.instance_id=i.id),
      'applause',i.applause_points) order by i.business_date desc,a.id desc)
      from public.cp_task_instance i join public.cp_task_assignment a on a.store_id=i.store_id and a.instance_id=i.id
      left join public.cp_team team on team.id=a.team_id and team.store_id=a.store_id
      where i.store_id=p_store and i.generation_key like 'cleaning:%'), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.cp_cleaning_pool_view_checked(bigint,bigint) from public, anon, authenticated;
grant execute on function public.cp_cleaning_pool_view_checked(bigint,bigint) to service_role;

create function public.cp_cleaning_run_internal()
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare settings public.cp_cleaning_pool_settings%rowtype;
  business_date date;
  task_window record;
begin
  for settings in select * from public.cp_cleaning_pool_settings where assignments_enabled order by store_id loop
    begin
      business_date := public.cp_cleaning_business_date_internal(settings.store_id,clock_timestamp());
      select * into task_window from public.cp_cleaning_window_internal(
        settings.store_id,business_date,settings.available_time,settings.deadline_time);
      if task_window.available_at<=clock_timestamp() and task_window.due_at>clock_timestamp() then
        perform public.cp_cleaning_generate_checked(settings.updated_by,settings.store_id);
      end if;
      update public.cp_cleaning_pool_settings set last_error=null where store_id=settings.store_id and last_error is not null;
    exception when others then
      raise warning 'Cleaning generation failed for store %: %',settings.store_id,sqlerrm;
      update public.cp_cleaning_pool_settings set last_error=sqlerrm where store_id=settings.store_id;
    end;
  end loop;
end;
$$;
revoke all on function public.cp_cleaning_run_internal() from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
