-- Recurring assigned tasks use the existing schedule, instance and assignment tables.
begin;

create unique index if not exists cp_task_instance_generation_unique
  on public.cp_task_instance(store_id, generation_key);
revoke all on public.cp_task_schedule from public, anon, authenticated;
grant select on public.cp_task_schedule to service_role;
alter table public.cp_task_schedule enable row level security;
do $$
declare column_record record;
begin
  for column_record in select column_name from information_schema.columns
    where table_schema='public' and table_name='cp_task_schedule'
  loop
    execute format('revoke select (%I), insert (%I), update (%I), references (%I) on public.cp_task_schedule from public, anon, authenticated',
      column_record.column_name,column_record.column_name,column_record.column_name,column_record.column_name);
  end loop;
end $$;
create trigger cp_block_browser_authorization_writes before insert or update or delete
  on public.cp_task_schedule for each row execute function public.cp_block_browser_authorization_writes();
create table public.cp_task_schedule_paused_assignment (
  schedule_id bigint not null references public.cp_task_schedule(id),
  assignment_id bigint not null references public.cp_task_assignment(id),
  previous_status smallint not null,
  primary key (schedule_id,assignment_id)
);
alter table public.cp_task_schedule_paused_assignment enable row level security;
revoke all on public.cp_task_schedule_paused_assignment from public, anon, authenticated, service_role;
create trigger cp_block_browser_authorization_writes before insert or update or delete
  on public.cp_task_schedule_paused_assignment for each row execute function public.cp_block_browser_authorization_writes();

create function public.cp_task_recurrence_next_date_internal(
  p_first date, p_current date, p_unit text, p_interval integer, p_weekdays integer[]
) returns date language plpgsql immutable set search_path = pg_catalog, public as $$
declare
  candidate date := p_current;
  first_week date := p_first - (extract(isodow from p_first)::integer - 1);
  month_delta integer;
begin
  if p_first is null or p_current is null or p_current < p_first or p_unit is null or p_unit not in ('day','week','month')
    or p_interval is null or p_interval not between 1 and 365 or p_weekdays is null
    or (p_unit='week' and cardinality(p_weekdays)=0) then
    raise exception 'Invalid recurrence interval';
  end if;
  loop
    candidate := candidate + 1;
    if p_unit = 'day' and (candidate - p_first) % p_interval = 0 then return candidate; end if;
    if p_unit = 'week' and ((candidate - first_week) / 7) % p_interval = 0
      and extract(dow from candidate)::integer = any(p_weekdays) then return candidate; end if;
    month_delta := (extract(year from candidate)::integer - extract(year from p_first)::integer) * 12
      + extract(month from candidate)::integer - extract(month from p_first)::integer;
    if p_unit = 'month' and month_delta > 0 and month_delta % p_interval = 0
      and extract(day from candidate)::integer = least(extract(day from p_first)::integer,
        extract(day from (date_trunc('month', candidate::timestamp) + interval '1 month - 1 day'))::integer)
      then return candidate; end if;
  end loop;
end;
$$;
revoke all on function public.cp_task_recurrence_next_date_internal(date,date,text,integer,integer[])
  from public, anon, authenticated, service_role;

create function public.cp_task_recurrence_window_internal(
  p_store bigint, p_start_date date, p_due_date date,
  p_start_mode text, p_open time, p_end_mode text, p_end time
) returns table(available_at timestamptz, due_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  store_start time;
  store_end time;
  zone text;
  local_start timestamp;
  local_due timestamp;
begin
  select business_day_start, buisness_day_end, timezone into store_start, store_end, zone
    from public.cp_store where id = p_store;
  if not found or store_start is null or store_end is null or zone is null
    or p_start_date is null or p_due_date is null or p_due_date < p_start_date
    or p_start_mode is null or p_start_mode not in ('business','specific')
    or p_end_mode is null or p_end_mode not in ('business','specific')
    or (p_start_mode = 'specific') <> (p_open is not null)
    or (p_end_mode = 'specific') <> (p_end is not null) then
    raise exception 'Invalid recurring task dates, store hours or availability';
  end if;
  local_start := p_start_date + case when p_start_mode = 'specific' then p_open else store_start end;
  if p_end_mode = 'business' then
    local_due := (p_due_date + case when store_end <= store_start then 1 else 0 end) + store_end;
  else
    local_due := p_due_date + p_end;
    if p_due_date = p_start_date and local_due <= local_start then local_due := local_due + interval '1 day'; end if;
  end if;
  available_at := public.cp_task_local_instant_internal(local_start, zone);
  due_at := public.cp_task_local_instant_internal(local_due, zone);
  if available_at >= due_at then raise exception 'Recurring availability must be before its deadline'; end if;
  return next;
end;
$$;
revoke all on function public.cp_task_recurrence_window_internal(bigint,date,date,text,time,text,time)
  from public, anon, authenticated, service_role;

create function public.cp_assigned_task_scheduler_checked(p_actor bigint,p_store bigint)
returns boolean language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare ready boolean;
begin
  if not exists (select 1 from public.cp_store_user m join public.cp_user u on u.id=m.user_id
    where m.store_id=p_store and m.user_id=p_actor and m.is_active and u.status=1) then
    raise exception 'An active store membership is required';
  end if;
  if to_regclass('cron.job') is null or to_regclass('cron.job_run_details') is null then return false; end if;
  execute 'select exists(select 1 from cron.job j where j.jobname=$1 and j.active and j.command=$2
    and j.schedule=$3 and j.username=current_user and exists (select 1 from cron.job_run_details r
      where r.jobid=j.jobid and r.status=$4 and r.end_time>now()-interval ''5 minutes''))'
    into ready using 'crewpulse-assigned-tasks', 'select public.cp_assigned_task_run_recurring_internal()', '* * * * *', 'succeeded';
  return ready;
end;
$$;
revoke all on function public.cp_assigned_task_scheduler_checked(bigint,bigint) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_scheduler_checked(bigint,bigint) to service_role;

create function public.cp_assigned_task_create_recurring_checked(
  p_actor bigint, p_store bigint, p_name text, p_description text, p_priority integer,
  p_start_date date, p_due_date date, p_start_mode text, p_open time, p_end_mode text, p_end time,
  p_people bigint[], p_teams bigint[], p_team_mode integer, p_store_wide boolean, p_shared_store boolean,
  p_approval_required boolean, p_requires_photo boolean, p_applause integer, p_credits integer,
  p_steps jsonb, p_excluded_roles bigint[], p_unit text, p_interval integer, p_weekdays integer[], p_until date,
  p_allowance integer
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_instance_id bigint;
  definition_id bigint;
  schedule_id bigint;
  next_date date;
  next_window record;
  first_window record;
  next_slot integer := 0;
begin
  if p_start_mode is null or p_start_mode not in ('business','specific') or p_unit is null or p_unit not in ('hour','day','week','month')
    or p_interval is null or p_interval not between 1 and 365 or p_weekdays is null
    or exists (select 1 from unnest(p_weekdays) d where d is null or d not between 0 and 6)
    or (select count(distinct d) from unnest(p_weekdays) d) <> cardinality(p_weekdays)
    or (p_unit = 'week' and (cardinality(p_weekdays) = 0
      or not extract(dow from p_start_date)::integer = any(p_weekdays)))
    or (p_unit <> 'week' and cardinality(p_weekdays) <> 0)
    or (p_until is not null and p_until < p_start_date)
    or (p_unit = 'hour' and (p_due_date <> p_start_date or p_allowance is null or p_allowance not between 1 and 21900
      or p_allowance > p_interval * 60))
    or (p_unit <> 'hour' and p_allowance is not null) then
    raise exception 'Choose a valid recurrence and first business date';
  end if;
  if not public.cp_assigned_task_scheduler_checked(p_actor,p_store) then
    raise exception 'Recurring task scheduler is not installed or active';
  end if;
  v_instance_id := public.cp_assigned_task_create_filtered_checked(
    p_actor, p_store, p_name, p_description, p_priority, p_start_date, p_due_date,
    p_start_mode, p_open, p_end_mode, p_end, p_people, p_teams, p_team_mode, p_store_wide,
    p_shared_store, p_approval_required, p_requires_photo, p_applause, p_credits, p_steps, p_excluded_roles);
  select task_id into strict definition_id from public.cp_task_instance where id = v_instance_id and store_id = p_store;
  if p_unit = 'hour' then
    select * into first_window from public.cp_task_recurrence_window_internal(p_store,p_start_date,p_due_date,
      p_start_mode,p_open,p_end_mode,p_end);
    if first_window.available_at + make_interval(mins=>p_allowance) > first_window.due_at
      or first_window.available_at + make_interval(mins=>p_allowance) <= now() then
      raise exception 'The occurrence time allowance must fit in the daily availability window and end in the future';
    end if;
    update public.cp_task_instance set due_at=first_window.available_at+make_interval(mins=>p_allowance)
      where id=v_instance_id and store_id=p_store;
    update public.cp_task_assignment set due_at=first_window.available_at+make_interval(mins=>p_allowance)
      where instance_id=v_instance_id and store_id=p_store;
    next_date := p_start_date;
    next_slot := 1;
    if first_window.available_at + make_interval(hours=>p_interval,mins=>p_allowance) > first_window.due_at then
      next_date := next_date+1;
      next_slot := 0;
    end if;
  else
    next_date := public.cp_task_recurrence_next_date_internal(p_start_date,p_start_date,p_unit,p_interval,p_weekdays);
  end if;
  select * into next_window from public.cp_task_recurrence_window_internal(p_store,next_date,
    next_date + (p_due_date - p_start_date),p_start_mode,p_open,p_end_mode,p_end);
  insert into public.cp_task_schedule(store_id,task_id,schedule_type,config,next_run_at,is_active,created_by)
  values(p_store,definition_id,case p_unit when 'hour' then 0 when 'day' then 0 when 'week' then 1 else 2 end,
    jsonb_build_object('kind','assigned-v1','unit',p_unit,'interval',p_interval,'weekdays',to_jsonb(p_weekdays),
      'firstDate',p_start_date,'anchorInstance',v_instance_id,'revision',0,
      'dueOffset',p_due_date-p_start_date,'until',p_until,'nextDate',next_date,
      'nextSlot',next_slot,'allowance',p_allowance,
      'startMode',p_start_mode,'openTime',p_open,'endMode',p_end_mode,'endTime',p_end,
      'people',to_jsonb(p_people),'teams',to_jsonb(p_teams),'teamMode',p_team_mode,
      'storeWide',p_store_wide,'sharedStore',p_shared_store,'excludedRoles',to_jsonb(p_excluded_roles)),
    case when p_until is null or next_date <= p_until then next_window.available_at +
      case when p_unit='hour' then make_interval(hours=>next_slot*p_interval) else interval '0' end else null end,
    p_until is null or next_date <= p_until,p_actor) returning id into schedule_id;
  update public.cp_task_instance set generation_key = 'assigned:' || schedule_id || ':' || p_start_date::text ||
    case when p_unit='hour' then ':0' else '' end
    where id = v_instance_id and store_id = p_store;
  return schedule_id;
end;
$$;
revoke all on function public.cp_assigned_task_create_recurring_checked(
  bigint,bigint,text,text,integer,date,date,text,time,text,time,bigint[],bigint[],integer,boolean,boolean,
  boolean,boolean,integer,integer,jsonb,bigint[],text,integer,integer[],date,integer
) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_create_recurring_checked(
  bigint,bigint,text,text,integer,date,date,text,time,text,time,bigint[],bigint[],integer,boolean,boolean,
  boolean,boolean,integer,integer,jsonb,bigint[],text,integer,integer[],date,integer
) to service_role;

create function public.cp_task_generate_recurrence_internal(p_schedule bigint, p_date date, p_slot integer)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  schedule public.cp_task_schedule%rowtype;
  definition public.cp_task%rowtype;
  window_value record;
  v_instance_id bigint;
  assignment_id bigint;
  team bigint;
  people bigint[];
  teams bigint[];
  role_ids bigint[];
  store_wide boolean;
  shared_store boolean;
  team_mode integer;
  new_status integer;
  closing_at timestamptz;
begin
  select * into strict schedule from public.cp_task_schedule where id = p_schedule for update;
  select * into strict definition from public.cp_task where id = schedule.task_id and store_id = schedule.store_id;
  if schedule.config->>'kind' <> 'assigned-v1' or definition.category <> 4 then raise exception 'Invalid recurring task schedule'; end if;
  if not public.cp_task_actor_has_permission_internal(schedule.created_by,schedule.store_id,'tasks.create')
    or not public.cp_task_actor_has_permission_internal(schedule.created_by,schedule.store_id,'tasks.assign')
    or ((schedule.config->>'storeWide')::boolean or (schedule.config->>'sharedStore')::boolean)
      and not public.cp_task_actor_has_permission_internal(schedule.created_by,schedule.store_id,'tasks.assign_store')
    or (definition.applause_points > 0 and not public.cp_task_actor_has_permission_internal(schedule.created_by,schedule.store_id,'points.award_applause'))
    or (definition.crew_credits > 0 and not public.cp_task_actor_has_permission_internal(schedule.created_by,schedule.store_id,'points.award_credits'))
    then raise exception 'Schedule creator no longer has the required task permissions'; end if;
  select coalesce(array_agg(value::bigint),array[]::bigint[]) into people from jsonb_array_elements_text(schedule.config->'people');
  select coalesce(array_agg(value::bigint),array[]::bigint[]) into teams from jsonb_array_elements_text(schedule.config->'teams');
  select coalesce(array_agg(value::bigint),array[]::bigint[]) into role_ids from jsonb_array_elements_text(schedule.config->'excludedRoles');
  store_wide := (schedule.config->>'storeWide')::boolean;
  shared_store := (schedule.config->>'sharedStore')::boolean;
  team_mode := (schedule.config->>'teamMode')::integer;
  if exists (select 1 from unnest(people) person
    where exists (select 1 from public.cp_store_user m join public.cp_user u on u.id=m.user_id
      where m.store_id=schedule.store_id and m.user_id=person and m.is_active and u.status=1)
      and not public.cp_task_can_assign_person_internal(schedule.created_by,schedule.store_id,person))
    then raise exception 'A scheduled employee is outside the creator''s assignment scope'; end if;
  if exists (select 1 from unnest(teams) team_id where not exists (
    select 1 from public.cp_team t where t.id=team_id and t.store_id=schedule.store_id and t.is_active))
    then raise exception 'A scheduled team is no longer active'; end if;
  if exists (select 1 from public.cp_team_user tm
    join public.cp_store_user m on m.store_id=tm.store_id and m.user_id=tm.user_id
    join public.cp_user u on u.id=m.user_id
    where tm.store_id=schedule.store_id and tm.team_id=any(teams) and m.is_active and u.status=1
      and not public.cp_task_can_assign_person_internal(schedule.created_by,schedule.store_id,tm.user_id))
    then raise exception 'A scheduled team contains employees outside the creator''s assignment scope'; end if;
  if team_mode=1 and exists (
    select tm.user_id from public.cp_team_user tm
    join public.cp_store_user m on m.store_id=tm.store_id and m.user_id=tm.user_id
    join public.cp_user u on u.id=m.user_id
    where tm.store_id=schedule.store_id and tm.team_id=any(teams) and m.is_active and u.status=1
    group by tm.user_id having count(distinct tm.team_id)>1 or tm.user_id=any(people))
    then raise exception 'A scheduled collective task has overlapping assignees'; end if;
  if store_wide and (select count(*) from public.cp_store_user m join public.cp_user u on u.id=m.user_id
    where m.store_id=schedule.store_id and m.is_active and u.status=1)>500 then
    raise exception 'Store-wide assignment exceeds 500 active employees'; end if;
  select * into window_value from public.cp_task_recurrence_window_internal(schedule.store_id,p_date,
    p_date+(schedule.config->>'dueOffset')::integer,schedule.config->>'startMode',
    (schedule.config->>'openTime')::time,schedule.config->>'endMode',(schedule.config->>'endTime')::time);
  if schedule.config->>'unit'='hour' then
    closing_at := window_value.due_at;
    window_value.available_at := window_value.available_at +
      make_interval(hours=>p_slot*(schedule.config->>'interval')::integer);
    window_value.due_at := window_value.available_at + make_interval(mins=>(schedule.config->>'allowance')::integer);
    if p_slot < 0 or window_value.due_at > closing_at then raise exception 'Occurrence is outside its operating window'; end if;
  elsif p_slot <> 0 then raise exception 'Invalid recurring occurrence'; end if;
  new_status := case when window_value.due_at <= now() then 7 else 1 end;
  insert into public.cp_task_instance(store_id,task_id,name,description,category,priority,is_optional,
    completion_mode,approval_mode,requires_photo,applause_points,crew_credits,available_at,due_at,business_date,created_by,generation_key)
  values(schedule.store_id,definition.id,definition.name,definition.description,definition.category,definition.priority,
    definition.is_optional,definition.completion_mode,definition.approval_mode,definition.requires_photo,
    definition.applause_points,definition.crew_credits,window_value.available_at,window_value.due_at,p_date,
    schedule.created_by,'assigned:' || schedule.id || ':' || p_date::text ||
      case when schedule.config->>'unit'='hour' then ':' || p_slot else '' end ||
      case when coalesce((schedule.config->>'revision')::integer,0)>0
        then ':r' || (schedule.config->>'revision') else '' end)
  on conflict (store_id,generation_key) do nothing returning id into v_instance_id;
  if v_instance_id is null then return; end if;
  insert into public.cp_task_role_exclusion(store_id,instance_id,role_id)
    select schedule.store_id,v_instance_id,r from unnest(role_ids) r;
  insert into public.cp_task_checklist_requirement(store_id,instance_id,position,name,instructions,requires_photo)
    select schedule.store_id,v_instance_id,d.position,d.name,d.instructions,d.requires_photo
    from public.cp_task_checklist_definition d where d.store_id=schedule.store_id and d.task_id=definition.id;
  if shared_store then
    insert into public.cp_task_assignment(store_id,instance_id,assignee_type,user_id,status,assigned_by,due_at)
      values(schedule.store_id,v_instance_id,2,null,new_status,schedule.created_by,window_value.due_at);
  elsif store_wide then
    insert into public.cp_task_assignment(store_id,instance_id,assignee_type,user_id,status,assigned_by,due_at)
      select schedule.store_id,v_instance_id,0,m.user_id,new_status,schedule.created_by,window_value.due_at
      from public.cp_store_user m join public.cp_user u on u.id=m.user_id
      where m.store_id=schedule.store_id and m.is_active and u.status=1;
  else
    insert into public.cp_task_assignment(store_id,instance_id,assignee_type,user_id,status,assigned_by,due_at)
      select schedule.store_id,v_instance_id,0,m.user_id,new_status,schedule.created_by,window_value.due_at
      from public.cp_store_user m join public.cp_user u on u.id=m.user_id
      where m.store_id=schedule.store_id and m.user_id=any(people) and m.is_active and u.status=1;
    foreach team in array teams loop
      if team_mode=1 then
        insert into public.cp_task_assignment(store_id,instance_id,assignee_type,team_id,status,assigned_by,due_at)
          values(schedule.store_id,v_instance_id,1,team,new_status,schedule.created_by,window_value.due_at)
          returning id into assignment_id;
        insert into public.cp_task_team_recipient(store_id,assignment_id,user_id)
          select schedule.store_id,assignment_id,tm.user_id from public.cp_team_user tm
          join public.cp_store_user m on m.store_id=tm.store_id and m.user_id=tm.user_id
          join public.cp_user u on u.id=m.user_id where tm.store_id=schedule.store_id
            and tm.team_id=team and m.is_active and u.status=1;
      else
        insert into public.cp_task_assignment(store_id,instance_id,assignee_type,user_id,status,assigned_by,due_at)
          select schedule.store_id,v_instance_id,0,tm.user_id,new_status,schedule.created_by,window_value.due_at
          from public.cp_team_user tm join public.cp_store_user m on m.store_id=tm.store_id and m.user_id=tm.user_id
          join public.cp_user u on u.id=m.user_id where tm.store_id=schedule.store_id
            and tm.team_id=team and m.is_active and u.status=1 and not exists (
              select 1 from public.cp_task_assignment a where a.store_id=schedule.store_id
                and a.instance_id=v_instance_id and a.assignee_type=0 and a.user_id=tm.user_id);
      end if;
    end loop;
  end if;
end;
$$;
revoke all on function public.cp_task_generate_recurrence_internal(bigint,date,integer)
  from public, anon, authenticated, service_role;

create function public.cp_assigned_task_run_recurring_internal()
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  schedule public.cp_task_schedule%rowtype;
  next_date date;
  until_date date;
  horizon date;
  weekdays integer[];
  next_window record;
  next_slot integer;
  processed integer;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_team_recipient, public.cp_task_checklist_definition, public.cp_task_checklist_requirement,
    public.cp_task_role_exclusion, public.cp_task_schedule in share row exclusive mode;
  update public.cp_task_assignment a set status=7
    from public.cp_task_instance i
    where a.instance_id=i.id and a.store_id=i.store_id and i.generation_key like 'assigned:%'
      and a.status in (1,2,4) and a.due_at <= now();
  for schedule in select * from public.cp_task_schedule
    where is_active and config->>'kind'='assigned-v1' order by id for update skip locked
  loop
    begin
      select (now() at time zone s.timezone)::date + 2 into strict horizon from public.cp_store s where s.id=schedule.store_id;
      next_date := (schedule.config->>'nextDate')::date;
      next_slot := coalesce((schedule.config->>'nextSlot')::integer,0);
      until_date := (schedule.config->>'until')::date;
      select coalesce(array_agg(value::integer),array[]::integer[]) into weekdays
        from jsonb_array_elements_text(schedule.config->'weekdays');
      processed := 0;
      while next_date <= horizon and (until_date is null or next_date <= until_date) and processed < 100 loop
        if schedule.config->>'unit'='hour' then
          select * into next_window from public.cp_task_recurrence_window_internal(schedule.store_id,next_date,next_date,
            schedule.config->>'startMode',(schedule.config->>'openTime')::time,
            schedule.config->>'endMode',(schedule.config->>'endTime')::time);
          if next_window.available_at + make_interval(hours=>next_slot*(schedule.config->>'interval')::integer,
              mins=>(schedule.config->>'allowance')::integer) > next_window.due_at then
            next_date := next_date+1;
            next_slot := 0;
          else
            if schedule.config->>'skipBefore' is null or next_window.available_at +
              make_interval(hours=>next_slot*(schedule.config->>'interval')::integer) >
                (schedule.config->>'skipBefore')::timestamptz then
              perform public.cp_task_generate_recurrence_internal(schedule.id,next_date,next_slot);
            end if;
            next_slot := next_slot+1;
          end if;
        else
          select * into next_window from public.cp_task_recurrence_window_internal(schedule.store_id,next_date,
            next_date+(schedule.config->>'dueOffset')::integer,schedule.config->>'startMode',
            (schedule.config->>'openTime')::time,schedule.config->>'endMode',(schedule.config->>'endTime')::time);
          if schedule.config->>'skipBefore' is null or next_window.available_at > (schedule.config->>'skipBefore')::timestamptz then
            perform public.cp_task_generate_recurrence_internal(schedule.id,next_date,0);
          end if;
          next_date := public.cp_task_recurrence_next_date_internal((schedule.config->>'firstDate')::date,
            next_date,schedule.config->>'unit',(schedule.config->>'interval')::integer,weekdays);
        end if;
        processed := processed + 1;
      end loop;
      if until_date is not null and next_date > until_date then
        update public.cp_task_schedule set config=jsonb_set(jsonb_set(config - 'lastError','{nextDate}',to_jsonb(next_date)),'{nextSlot}',to_jsonb(next_slot)),
          last_run_at=now(),next_run_at=null,is_active=false where id=schedule.id;
      else
        select * into next_window from public.cp_task_recurrence_window_internal(schedule.store_id,next_date,
          next_date+(schedule.config->>'dueOffset')::integer,schedule.config->>'startMode',
          (schedule.config->>'openTime')::time,schedule.config->>'endMode',(schedule.config->>'endTime')::time);
        update public.cp_task_schedule set config=jsonb_set(jsonb_set(config - 'lastError','{nextDate}',to_jsonb(next_date)),'{nextSlot}',to_jsonb(next_slot)),
          last_run_at=now(),next_run_at=next_window.available_at +
            case when schedule.config->>'unit'='hour' then make_interval(hours=>next_slot*(schedule.config->>'interval')::integer)
              else interval '0' end where id=schedule.id;
      end if;
    exception when others then
      raise warning 'Recurring task schedule % failed: %', schedule.id, sqlerrm;
      update public.cp_task_schedule set config=jsonb_set(config,'{lastError}',to_jsonb(sqlerrm)),
        last_run_at=now() where id=schedule.id;
    end;
  end loop;
end;
$$;
revoke all on function public.cp_assigned_task_run_recurring_internal() from public, anon, authenticated, service_role;

create function public.cp_task_can_manage_schedule_internal(p_actor bigint,p_store bigint,p_schedule bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.edit') and exists (
    select 1 from public.cp_task_schedule s
    join public.cp_task_instance i on i.store_id=s.store_id and i.task_id=s.task_id
      and i.id=(s.config->>'anchorInstance')::bigint
    where s.id=p_schedule and s.store_id=p_store and s.config->>'kind'='assigned-v1'
      and not exists (select 1 from public.cp_task_role_exclusion e
        join public.cp_store_user m on m.store_id=e.store_id and m.user_id=p_actor and m.role_id=e.role_id
        where e.store_id=p_store and e.instance_id=i.id)
      and exists (select 1 from public.cp_task_assignment a where a.store_id=p_store and a.instance_id=i.id)
      and not exists (select 1 from public.cp_task_assignment a where a.store_id=p_store and a.instance_id=i.id
        and not public.cp_task_can_manage_assignment_internal(p_actor,p_store,a.id))
  );
$$;
revoke all on function public.cp_task_can_manage_schedule_internal(bigint,bigint,bigint)
  from public, anon, authenticated, service_role;

create function public.cp_assigned_task_schedules_checked(p_actor bigint,p_store bigint)
returns table(id bigint,name text,status text,unit text,frequency integer,weekdays jsonb,
  start_mode text,open_time text,end_mode text,end_time text,allowance integer,
  audience text,next_occurrence timestamptz,needs_attention boolean,first_date date,due_offset integer,until_date date)
language sql stable security definer set search_path = pg_catalog, public as $$
  select s.id,t.name,case when coalesce((s.config->>'paused')::boolean,false) then 'paused'
    when s.is_active then 'active' else 'ended' end,
    s.config->>'unit',(s.config->>'interval')::integer,s.config->'weekdays',
    s.config->>'startMode',s.config->>'openTime',s.config->>'endMode',s.config->>'endTime',
    (s.config->>'allowance')::integer,
    case when (s.config->>'sharedStore')::boolean then 'Anyone in the store'
      when (s.config->>'storeWide')::boolean then 'Every employee' else 'Selected employees or teams' end,
    coalesce((select min(i.available_at) from public.cp_task_instance i
      where i.store_id=s.store_id and i.task_id=s.task_id and i.generation_key like 'assigned:' || s.id || ':%'
        and i.available_at>now() and exists (select 1 from public.cp_task_assignment a
          where a.instance_id=i.id and a.store_id=i.store_id and a.status in (1,2,4))),s.next_run_at),
    s.config ? 'lastError',(s.config->>'firstDate')::date,(s.config->>'dueOffset')::integer,(s.config->>'until')::date
  from public.cp_task_schedule s join public.cp_task t on t.id=s.task_id and t.store_id=s.store_id
  where s.store_id=p_store and public.cp_task_can_manage_schedule_internal(p_actor,p_store,s.id)
  order by s.id;
$$;
revoke all on function public.cp_assigned_task_schedules_checked(bigint,bigint) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_schedules_checked(bigint,bigint) to service_role;

create function public.cp_assigned_task_schedule_window_checked(
  p_actor bigint,p_store bigint,p_schedule bigint,p_start_date date,p_due_date date,
  p_start_mode text,p_open time,p_end_mode text,p_end time
) returns table(available_at timestamptz,due_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare task_window record;
begin
  if not public.cp_task_can_manage_schedule_internal(p_actor,p_store,p_schedule) then
    raise exception 'Editing this recurring schedule is not authorized'; end if;
  select * into task_window from public.cp_task_recurrence_window_internal(p_store,p_start_date,p_due_date,
    p_start_mode,p_open,p_end_mode,p_end);
  if task_window.available_at<=now() then raise exception 'The edited schedule must start in the future'; end if;
  return query select task_window.available_at,task_window.due_at;
end;
$$;
revoke all on function public.cp_assigned_task_schedule_window_checked(bigint,bigint,bigint,date,date,text,time,text,time)
  from public, anon, authenticated;
grant execute on function public.cp_assigned_task_schedule_window_checked(bigint,bigint,bigint,date,date,text,time,text,time)
  to service_role;

create function public.cp_assigned_task_schedule_edit_checked(
  p_actor bigint,p_store bigint,p_schedule bigint,p_start_date date,p_due_date date,
  p_start_mode text,p_open time,p_end_mode text,p_end time,p_unit text,p_interval integer,
  p_weekdays integer[],p_until date,p_allowance integer
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare schedule public.cp_task_schedule%rowtype;
  task_window record;
  revision integer;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_team_recipient, public.cp_task_role_exclusion, public.cp_task_schedule,
    public.cp_task_schedule_paused_assignment in share row exclusive mode;
  if not public.cp_task_can_manage_schedule_internal(p_actor,p_store,p_schedule) then
    raise exception 'Editing this recurring schedule is not authorized'; end if;
  select * into strict schedule from public.cp_task_schedule where id=p_schedule and store_id=p_store for update;
  if not schedule.is_active and not coalesce((schedule.config->>'paused')::boolean,false)
    then raise exception 'This schedule has already ended'; end if;
  if schedule.is_active and not public.cp_assigned_task_scheduler_checked(p_actor,p_store) then
    raise exception 'Recurring task scheduler is not installed or active'; end if;
  if p_start_date is null or p_due_date is null or p_start_mode is null or p_start_mode not in ('business','specific')
    or p_unit is null or p_unit not in ('hour','day','week','month') or p_interval is null or p_interval not between 1 and 365
    or p_weekdays is null or exists (select 1 from unnest(p_weekdays) d where d is null or d not between 0 and 6)
    or (select count(distinct d) from unnest(p_weekdays) d)<>cardinality(p_weekdays)
    or (p_unit='week' and (cardinality(p_weekdays)=0 or not extract(dow from p_start_date)::integer=any(p_weekdays)))
    or (p_unit<>'week' and cardinality(p_weekdays)<>0) or (p_until is not null and p_until<p_start_date)
    or (p_unit='hour' and (p_due_date<>p_start_date or p_allowance is null or p_allowance not between 1 and 21900
      or p_allowance>p_interval*60)) or (p_unit<>'hour' and p_allowance is not null)
    then raise exception 'Choose a valid recurrence and first business date'; end if;
  select * into task_window from public.cp_task_recurrence_window_internal(p_store,p_start_date,p_due_date,
    p_start_mode,p_open,p_end_mode,p_end);
  if task_window.available_at<=now() then raise exception 'The edited schedule must start in the future'; end if;
  if p_unit='hour' and task_window.available_at+make_interval(mins=>p_allowance)>task_window.due_at then
    raise exception 'The occurrence time allowance must fit in the daily availability window'; end if;
  if exists (select 1 from public.cp_task_assignment a join public.cp_task_instance i
    on i.store_id=a.store_id and i.id=a.instance_id
    where i.store_id=p_store and i.task_id=schedule.task_id and i.generation_key like 'assigned:' || p_schedule || ':%'
      and i.available_at>now() and a.status=3) then
    raise exception 'A future occurrence has submission history and cannot be changed'; end if;
  update public.cp_task_assignment a set status=8 from public.cp_task_instance i
    where a.instance_id=i.id and a.store_id=i.store_id and i.store_id=p_store and i.task_id=schedule.task_id
      and i.generation_key like 'assigned:' || p_schedule || ':%' and i.available_at>now() and a.status in (1,2,4);
  delete from public.cp_task_schedule_paused_assignment where schedule_id=p_schedule;
  revision := coalesce((schedule.config->>'revision')::integer,0)+1;
  update public.cp_task_schedule set schedule_type=case p_unit when 'hour' then 0 when 'day' then 0 when 'week' then 1 else 2 end,
    config=(config - 'lastError' - 'skipBefore') || jsonb_build_object(
      'firstDate',p_start_date,'dueOffset',p_due_date-p_start_date,'until',p_until,'nextDate',p_start_date,
      'nextSlot',0,'revision',revision,'unit',p_unit,'interval',p_interval,'weekdays',to_jsonb(p_weekdays),
      'allowance',p_allowance,'startMode',p_start_mode,'openTime',p_open,'endMode',p_end_mode,'endTime',p_end),
    next_run_at=task_window.available_at where id=p_schedule;
end;
$$;
revoke all on function public.cp_assigned_task_schedule_edit_checked(
  bigint,bigint,bigint,date,date,text,time,text,time,text,integer,integer[],date,integer) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_schedule_edit_checked(
  bigint,bigint,bigint,date,date,text,time,text,time,text,integer,integer[],date,integer) to service_role;

create function public.cp_assigned_task_schedule_manage_checked(p_actor bigint,p_store bigint,p_schedule bigint,p_operation text)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare schedule public.cp_task_schedule%rowtype;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_team_recipient, public.cp_task_role_exclusion, public.cp_task_schedule,
    public.cp_task_schedule_paused_assignment in share row exclusive mode;
  if p_operation is null or p_operation not in ('pause','resume','end') or not public.cp_task_can_manage_schedule_internal(p_actor,p_store,p_schedule)
    then raise exception 'Managing this recurring schedule is not authorized'; end if;
  select * into strict schedule from public.cp_task_schedule where id=p_schedule and store_id=p_store for update;
  if p_operation='pause' and not schedule.is_active then raise exception 'This schedule is not active'; end if;
  if p_operation='resume' and not coalesce((schedule.config->>'paused')::boolean,false)
    then raise exception 'This schedule is not paused'; end if;
  if p_operation='end' and not schedule.is_active and not coalesce((schedule.config->>'paused')::boolean,false)
    then raise exception 'This schedule has already ended'; end if;
  if p_operation in ('pause','end') then
    insert into public.cp_task_schedule_paused_assignment(schedule_id,assignment_id,previous_status)
      select p_schedule,a.id,a.status from public.cp_task_assignment a join public.cp_task_instance i
        on i.store_id=a.store_id and i.id=a.instance_id
      where i.store_id=p_store and i.task_id=schedule.task_id and i.generation_key like 'assigned:' || p_schedule || ':%'
        and i.available_at>now() and a.status in (1,2,4) on conflict do nothing;
    update public.cp_task_assignment a set status=8 from public.cp_task_schedule_paused_assignment p
      where p.schedule_id=p_schedule and p.assignment_id=a.id and a.store_id=p_store and a.status in (1,2,4);
    update public.cp_task_schedule set is_active=false,
      config=jsonb_set(config,'{paused}',to_jsonb(p_operation='pause')) where id=p_schedule;
    if p_operation='end' then delete from public.cp_task_schedule_paused_assignment where schedule_id=p_schedule; end if;
  else
    if not public.cp_assigned_task_scheduler_checked(p_actor,p_store) then
      raise exception 'Recurring task scheduler is not installed or active'; end if;
    update public.cp_task_assignment a set status=p.previous_status
      from public.cp_task_schedule_paused_assignment p,public.cp_task_instance i
      where p.schedule_id=p_schedule and p.assignment_id=a.id and a.store_id=p_store and a.status=8
        and i.id=a.instance_id and i.store_id=a.store_id and i.available_at>now();
    delete from public.cp_task_schedule_paused_assignment where schedule_id=p_schedule;
    update public.cp_task_schedule set is_active=true,
      config=jsonb_set(jsonb_set(config - 'lastError','{paused}','false'::jsonb),'{skipBefore}',to_jsonb(now()))
      where id=p_schedule;
  end if;
end;
$$;
revoke all on function public.cp_assigned_task_schedule_manage_checked(bigint,bigint,bigint,text) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_schedule_manage_checked(bigint,bigint,bigint,text) to service_role;

create function public.cp_assigned_task_reopen_missed_checked(p_actor bigint,p_store bigint,p_assignment bigint,p_due_local timestamp)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare task_assignment public.cp_task_assignment%rowtype;
  store_timezone text;
  v_due_at timestamptz;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_submission, public.cp_task_team_recipient in share row exclusive mode;
  if not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.override_deadline')
    or not public.cp_task_can_manage_assignment_internal(p_actor,p_store,p_assignment) then
    raise exception 'Reopening this task is not authorized'; end if;
  select a.* into task_assignment from public.cp_task_assignment a join public.cp_task_instance i
    on i.id=a.instance_id and i.store_id=a.store_id where a.id=p_assignment and a.store_id=p_store
    and i.generation_key like 'assigned:%' for update of a;
  if not found or task_assignment.status<>7 then raise exception 'This occurrence is not missed'; end if;
  select timezone into strict store_timezone from public.cp_store where id=p_store;
  v_due_at := public.cp_task_local_instant_internal(p_due_local,store_timezone);
  if v_due_at<=now() or v_due_at<=task_assignment.due_at then raise exception 'Choose a later future deadline'; end if;
  update public.cp_task_assignment set due_at=v_due_at,
    status=case when exists (select 1 from public.cp_task_submission s where s.assignment_id=p_assignment and s.status=2)
      then 4 else 1 end where id=p_assignment and store_id=p_store;
end;
$$;
revoke all on function public.cp_assigned_task_reopen_missed_checked(bigint,bigint,bigint,timestamp) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_reopen_missed_checked(bigint,bigint,bigint,timestamp) to service_role;

notify pgrst, 'reload schema';
commit;
