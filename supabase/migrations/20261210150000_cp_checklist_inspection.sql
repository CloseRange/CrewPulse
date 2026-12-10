-- Configurable responses and immutable response/evidence snapshots.
begin;

alter table public.cp_task_checklist_definition
  add column response_type text not null default 'checkbox',
  add column expected_answer boolean,
  add column photo_condition text not null default 'never',
  add column explanation_condition text not null default 'never';
alter table public.cp_task_checklist_requirement
  add column response_type text not null default 'checkbox',
  add column expected_answer boolean,
  add column photo_condition text not null default 'never',
  add column explanation_condition text not null default 'never';
update public.cp_task_checklist_definition set photo_condition='always' where requires_photo;
update public.cp_task_checklist_requirement set photo_condition='always' where requires_photo;
alter table public.cp_task_checklist_definition
  add constraint cp_checklist_definition_response_type check (response_type in ('checkbox','yes_no','text')),
  add constraint cp_checklist_definition_photo_condition check (photo_condition in ('never','always','yes','no','unexpected')),
  add constraint cp_checklist_definition_explanation_condition check (explanation_condition in ('never','always','yes','no','unexpected'));
alter table public.cp_task_checklist_requirement
  add constraint cp_checklist_requirement_response_type check (response_type in ('checkbox','yes_no','text')),
  add constraint cp_checklist_requirement_photo_condition check (photo_condition in ('never','always','yes','no','unexpected')),
  add constraint cp_checklist_requirement_explanation_condition check (explanation_condition in ('never','always','yes','no','unexpected'));

alter table public.cp_task_checklist_progress add column response_value jsonb, add column explanation text,
  add column is_complete boolean not null default true;
alter table public.cp_task_submission_checklist add column response_value jsonb, add column explanation text;
alter table public.cp_task_checklist_event add column response_value jsonb, add column explanation text;
alter table public.cp_task_checklist_event drop constraint cp_task_checklist_event_action_check;
alter table public.cp_task_checklist_event add constraint cp_task_checklist_event_action_check
  check (action in ('answered','completed','cleared','returned'));
update public.cp_task_checklist_progress set response_value='true'::jsonb;
update public.cp_task_submission_checklist set response_value='true'::jsonb;
update public.cp_task_checklist_event set response_value='true'::jsonb;

create function public.cp_checklist_step_config_internal(s jsonb) returns jsonb
language plpgsql immutable set search_path=pg_catalog,public as $$
declare typ text; photo text; explanation text; expected boolean;
begin
  if jsonb_typeof(s)<>'object'
    or (s ? 'responseType' and jsonb_typeof(s->'responseType') is distinct from 'string')
    or (s ? 'expectedAnswer' and jsonb_typeof(s->'expectedAnswer') not in ('boolean','null'))
    or (s ? 'photoCondition' and jsonb_typeof(s->'photoCondition') is distinct from 'string')
    or (s ? 'explanationCondition' and jsonb_typeof(s->'explanationCondition') is distinct from 'string')
    or jsonb_typeof(s->'requiresPhoto') is distinct from 'boolean'
    then raise exception 'Invalid checklist response configuration'; end if;
  typ:=coalesce(s->>'responseType','checkbox');
  expected:=(s->>'expectedAnswer')::boolean;
  photo:=coalesce(s->>'photoCondition',case when (s->>'requiresPhoto')::boolean then 'always' else 'never' end);
  explanation:=coalesce(s->>'explanationCondition','never');
  if typ not in ('checkbox','yes_no','text')
    or photo not in ('never','always','yes','no','unexpected')
    or explanation not in ('never','always','yes','no','unexpected')
    or ((s->>'requiresPhoto')::boolean and photo<>'always')
    or (typ<>'yes_no' and (expected is not null or photo in ('yes','no','unexpected')
      or explanation in ('yes','no','unexpected')))
    or (expected is null and (photo='unexpected' or explanation='unexpected'))
    then raise exception 'Invalid checklist response configuration'; end if;
  return jsonb_build_object('responseType',typ,'expectedAnswer',expected,
    'photoCondition',photo,'explanationCondition',explanation);
end $$;
revoke all on function public.cp_checklist_step_config_internal(jsonb) from public,anon,authenticated,service_role;

create function public.cp_checklist_condition_internal(condition text, answer jsonb, expected boolean)
returns boolean language sql immutable set search_path=pg_catalog as $$
  select case condition when 'always' then true when 'yes' then answer='true'::jsonb
    when 'no' then answer='false'::jsonb
    when 'unexpected' then answer is distinct from to_jsonb(expected)
    else false end
$$;
revoke all on function public.cp_checklist_condition_internal(text,jsonb,boolean) from public,anon,authenticated,service_role;

-- Browser maxlength counts UTF-16 code units, not PostgreSQL Unicode code points.
create function public.cp_checklist_text_length_internal(value text)
returns integer language sql immutable strict set search_path=pg_catalog as $$
  select 2*length(value)-length(regexp_replace(value,'[' || chr(65536) || '-' || chr(1114111) || ']','','g'))
$$;
revoke all on function public.cp_checklist_text_length_internal(text) from public,anon,authenticated,service_role;

create function public.cp_assigned_task_checklist_response_checked(
  p_actor bigint,p_store bigint,p_assignment bigint,p_requirement bigint,p_response jsonb,p_explanation text,p_photo text
) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare requirement public.cp_task_checklist_requirement%rowtype;
  prior public.cp_task_checklist_progress%rowtype;
  complete boolean;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_team_recipient, public.cp_task_checklist_requirement,
    public.cp_task_checklist_progress, public.cp_task_checklist_event in share row exclusive mode;
  if not public.cp_task_can_submit_internal(p_actor,p_store,p_assignment) then
    raise exception 'This task is not assigned to you or is no longer available'; end if;
  select r.* into requirement from public.cp_task_checklist_requirement r
    join public.cp_task_assignment a on a.store_id=r.store_id and a.instance_id=r.instance_id
    where a.id=p_assignment and a.store_id=p_store and a.status in (1,2,4) and r.id=p_requirement
    for update of a;
  if not found then raise exception 'The checklist step or task status changed'; end if;
  select * into prior from public.cp_task_checklist_progress where assignment_id=p_assignment and requirement_id=p_requirement;
  if p_response is null or p_response='null'::jsonb then
    if p_photo is not null or coalesce(p_explanation,'')<>'' then raise exception 'A cleared response cannot have evidence'; end if;
    if prior.requirement_id is null then raise exception 'This checklist step is not complete'; end if;
    delete from public.cp_task_checklist_progress where assignment_id=p_assignment and requirement_id=p_requirement;
    insert into public.cp_task_checklist_event(store_id,assignment_id,requirement_id,action,actor_id,
      completed_by,completed_at,photo,response_value,explanation)
      values(p_store,p_assignment,p_requirement,'cleared',p_actor,prior.completed_by,prior.completed_at,
        prior.photo,prior.response_value,prior.explanation);
    return;
  end if;
  if (requirement.response_type='checkbox' and p_response<>'true'::jsonb)
    or (requirement.response_type='yes_no' and jsonb_typeof(p_response)<>'boolean')
    or (requirement.response_type='text' and (jsonb_typeof(p_response)<>'string'
      or length(trim(p_response #>> '{}'))=0 or public.cp_checklist_text_length_internal(p_response #>> '{}')>5000))
    then raise exception 'Invalid checklist response'; end if;
  if p_explanation is not null and public.cp_checklist_text_length_internal(p_explanation)>5000 then raise exception 'Explanation is too long'; end if;
  if p_photo is not null and (p_photo !~ ('^' || p_store::text || '/' || p_assignment::text || '/' || p_actor::text || '/[0-9a-f-]{36}$')
    or not exists (select 1 from storage.objects o where o.bucket_id='cp-task-evidence' and o.name=p_photo))
    then raise exception 'Checklist photo evidence is unavailable or invalid'; end if;
  complete:=not (public.cp_checklist_condition_internal(requirement.explanation_condition,p_response,requirement.expected_answer)
    and (p_explanation is null or length(trim(p_explanation))=0))
    and not ((requirement.requires_photo or public.cp_checklist_condition_internal(requirement.photo_condition,p_response,requirement.expected_answer))
    and p_photo is null);
  insert into public.cp_task_checklist_progress(store_id,assignment_id,requirement_id,completed_by,completed_at,photo,response_value,explanation,is_complete)
    values(p_store,p_assignment,p_requirement,p_actor,now(),p_photo,p_response,p_explanation,complete)
    on conflict (assignment_id,requirement_id) do update set completed_by=excluded.completed_by,
      completed_at=excluded.completed_at,photo=excluded.photo,response_value=excluded.response_value,
      explanation=excluded.explanation,is_complete=excluded.is_complete;
  insert into public.cp_task_checklist_event(store_id,assignment_id,requirement_id,action,actor_id,
    completed_by,completed_at,photo,response_value,explanation)
    values(p_store,p_assignment,p_requirement,case when complete then 'completed' else 'answered' end,
      p_actor,p_actor,case when complete then now() else null end,p_photo,p_response,p_explanation);
end $$;
revoke all on function public.cp_assigned_task_checklist_response_checked(bigint,bigint,bigint,bigint,jsonb,text,text)
  from public,anon,authenticated;
grant execute on function public.cp_assigned_task_checklist_response_checked(bigint,bigint,bigint,bigint,jsonb,text,text)
  to service_role;

create or replace function public.cp_assigned_task_checklist_set_checked(
  p_actor bigint,p_store bigint,p_assignment bigint,p_requirement bigint,p_done boolean,p_photo text
) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_team_recipient, public.cp_task_checklist_requirement,
    public.cp_task_checklist_progress, public.cp_task_checklist_event in share row exclusive mode;
  if not public.cp_task_can_submit_internal(p_actor,p_store,p_assignment) then
    raise exception 'This task is not assigned to you or is no longer available'; end if;
  if p_done is null then raise exception 'The checklist step or task status changed'; end if;
  if not exists (select 1 from public.cp_task_checklist_requirement r
    join public.cp_task_assignment a on a.store_id=r.store_id and a.instance_id=r.instance_id
    where a.id=p_assignment and a.store_id=p_store and r.id=p_requirement and r.response_type='checkbox') then
    raise exception 'Use the checklist response RPC for this step'; end if;
  if p_done and exists (select 1 from public.cp_task_checklist_progress
    where assignment_id=p_assignment and requirement_id=p_requirement)
    then raise exception 'This checklist step is already complete'; end if;
  perform public.cp_assigned_task_checklist_response_checked(p_actor,p_store,p_assignment,p_requirement,
    case when p_done then 'true'::jsonb else 'null'::jsonb end,null,p_photo);
  if p_done and exists (select 1 from public.cp_task_checklist_progress
    where assignment_id=p_assignment and requirement_id=p_requirement and not is_complete) then
    raise exception 'A photo or explanation is required for this checklist step';
  end if;
end $$;

create or replace function public.cp_task_checklist_submission_internal()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if exists (
    select 1 from public.cp_task_assignment a
    join public.cp_task_checklist_requirement r on r.store_id=a.store_id and r.instance_id=a.instance_id
    left join public.cp_task_checklist_progress p on p.store_id=a.store_id and p.assignment_id=a.id and p.requirement_id=r.id
    where a.id=new.assignment_id and (p.requirement_id is null or not p.is_complete or p.response_value is null
      or p.response_value='null'::jsonb
      or (r.response_type='checkbox' and p.response_value<>'true'::jsonb)
      or (r.response_type='yes_no' and jsonb_typeof(p.response_value)<>'boolean')
      or (r.response_type='text' and (jsonb_typeof(p.response_value)<>'string'
        or length(trim(p.response_value #>> '{}'))=0 or public.cp_checklist_text_length_internal(p.response_value #>> '{}')>5000))
      or (p.explanation is not null and public.cp_checklist_text_length_internal(p.explanation)>5000)
      or (public.cp_checklist_condition_internal(r.explanation_condition,p.response_value,r.expected_answer)
        and (p.explanation is null or length(trim(p.explanation))=0))
      or ((r.requires_photo or public.cp_checklist_condition_internal(r.photo_condition,p.response_value,r.expected_answer))
        and p.photo is null)
      or (p.photo is not null and (p.photo !~ ('^' || a.store_id::text || '/' || a.id::text || '/' || p.completed_by::text || '/[0-9a-f-]{36}$')
        or not exists (select 1 from storage.objects o where o.bucket_id='cp-task-evidence' and o.name=p.photo))))
  ) then raise exception 'Complete every checklist step and required evidence before submitting'; end if;
  insert into public.cp_task_submission_checklist(submission_id,requirement_id,completed_by,completed_at,photo,response_value,explanation)
    select new.id,p.requirement_id,p.completed_by,p.completed_at,p.photo,p.response_value,p.explanation
    from public.cp_task_checklist_progress p join public.cp_task_assignment a on a.id=p.assignment_id and a.store_id=p.store_id
    join public.cp_task_checklist_requirement r on r.id=p.requirement_id and r.store_id=a.store_id and r.instance_id=a.instance_id
    where a.id=new.assignment_id;
  return new;
end $$;

-- Returned-step events are created by the existing review RPC before progress is removed.
create function public.cp_checklist_returned_event_internal() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if new.action='returned' then
    select p.response_value,p.explanation into new.response_value,new.explanation
      from public.cp_task_checklist_progress p
      where p.store_id=new.store_id and p.assignment_id=new.assignment_id and p.requirement_id=new.requirement_id;
  end if;
  return new;
end $$;
revoke all on function public.cp_checklist_returned_event_internal() from public,anon,authenticated,service_role;
create trigger cp_checklist_returned_event before insert on public.cp_task_checklist_event
  for each row execute function public.cp_checklist_returned_event_internal();

-- Explicit replacements preserve the authoritative checks and snapshot the configuration.

create or replace function public.cp_assigned_task_create_checklist_checked(
  p_actor bigint, p_store bigint, p_name text, p_description text, p_priority integer,
  p_business_date date, p_open time, p_immediate boolean, p_people bigint[], p_teams bigint[],
  p_team_mode integer, p_approval_required boolean, p_requires_photo boolean,
  p_applause integer, p_credits integer, p_steps jsonb
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  instance_id bigint;
  definition_id bigint;
begin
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
  instance_id := public.cp_assigned_task_create_business_checked(
    p_actor, p_store, p_name, p_description, p_priority, p_business_date, p_open, p_immediate,
    p_people, p_teams, p_team_mode, p_approval_required, p_requires_photo, p_applause, p_credits);
  select task_id into strict definition_id from public.cp_task_instance
    where id = instance_id and store_id = p_store;
  insert into public.cp_task_checklist_definition(store_id, task_id, position, name, instructions, requires_photo,
    response_type, expected_answer, photo_condition, explanation_condition)
    select p_store, definition_id, s.ordinality::integer, trim(s.value->>'name'),
      s.value->>'instructions', (s.value->>'requiresPhoto')::boolean,
      public.cp_checklist_step_config_internal(s.value)->>'responseType',
      (public.cp_checklist_step_config_internal(s.value)->>'expectedAnswer')::boolean,
      public.cp_checklist_step_config_internal(s.value)->>'photoCondition',
      public.cp_checklist_step_config_internal(s.value)->>'explanationCondition'
    from jsonb_array_elements(p_steps) with ordinality s(value, ordinality);
  insert into public.cp_task_checklist_requirement(store_id, instance_id, position, name, instructions, requires_photo,response_type,expected_answer,photo_condition,explanation_condition)
    select p_store, instance_id, d.position, d.name, d.instructions, d.requires_photo,
      d.response_type,d.expected_answer,d.photo_condition,d.explanation_condition
    from public.cp_task_checklist_definition d where d.store_id = p_store and d.task_id = definition_id;
  return instance_id;
end;
$$;

create or replace function public.cp_assigned_task_create_custom_window_checked(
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
  insert into public.cp_task_checklist_definition(store_id, task_id, position, name, instructions, requires_photo,
    response_type, expected_answer, photo_condition, explanation_condition)
    select p_store, v_definition_id, s.ordinality::integer, trim(s.value->>'name'),
      s.value->>'instructions', (s.value->>'requiresPhoto')::boolean,
      public.cp_checklist_step_config_internal(s.value)->>'responseType',
      (public.cp_checklist_step_config_internal(s.value)->>'expectedAnswer')::boolean,
      public.cp_checklist_step_config_internal(s.value)->>'photoCondition',
      public.cp_checklist_step_config_internal(s.value)->>'explanationCondition'
    from jsonb_array_elements(p_steps) with ordinality s(value, ordinality);
  insert into public.cp_task_checklist_requirement(store_id, instance_id, position, name, instructions, requires_photo,response_type,expected_answer,photo_condition,explanation_condition)
    select p_store, v_instance_id, d.position, d.name, d.instructions, d.requires_photo,
      d.response_type,d.expected_answer,d.photo_condition,d.explanation_condition
    from public.cp_task_checklist_definition d where d.store_id = p_store and d.task_id = v_definition_id;
  return v_instance_id;
end;
$$;

create or replace function public.cp_cleaning_pool_save_checked(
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
  if p_task is not null and exists (
    select 1 from public.cp_task_checklist_definition d where d.store_id=p_store and d.task_id=p_task
      and (d.response_type<>'checkbox' or d.expected_answer is not null
        or d.photo_condition<>case when d.requires_photo then 'always' else 'never' end
        or d.explanation_condition<>'never')
  ) and exists (
    select 1 from jsonb_array_elements(p_steps) s(value)
    where not (s.value ?& array['responseType','expectedAnswer','photoCondition','explanationCondition'])
  ) then raise exception 'Explicit checklist response configuration is required when editing this task'; end if;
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
  insert into public.cp_task_checklist_definition(store_id, task_id, position, name, instructions, requires_photo,
    response_type, expected_answer, photo_condition, explanation_condition)
    select p_store, v_task_id, s.ordinality::integer, trim(s.value->>'name'), s.value->>'instructions',
      (s.value->>'requiresPhoto')::boolean,
      public.cp_checklist_step_config_internal(s.value)->>'responseType',
      (public.cp_checklist_step_config_internal(s.value)->>'expectedAnswer')::boolean,
      public.cp_checklist_step_config_internal(s.value)->>'photoCondition',
      public.cp_checklist_step_config_internal(s.value)->>'explanationCondition' from jsonb_array_elements(p_steps) with ordinality s(value, ordinality);
  return v_task_id;
end;
$$;

create or replace function public.cp_task_generate_recurrence_internal(p_schedule bigint, p_date date, p_slot integer)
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
  insert into public.cp_task_checklist_requirement(store_id,instance_id,position,name,instructions,requires_photo,response_type,expected_answer,photo_condition,explanation_condition)
    select schedule.store_id,v_instance_id,d.position,d.name,d.instructions,d.requires_photo,
      d.response_type,d.expected_answer,d.photo_condition,d.explanation_condition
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

create or replace function public.cp_cleaning_assign_internal(p_actor bigint,p_store bigint,p_date date,p_team bigint,p_task bigint)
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
  insert into public.cp_task_checklist_requirement(store_id,instance_id,position,name,instructions,requires_photo,response_type,expected_answer,photo_condition,explanation_condition)
    select p_store,instance_id,d.position,d.name,d.instructions,d.requires_photo,
      d.response_type,d.expected_answer,d.photo_condition,d.explanation_condition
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

create or replace function public.cp_assigned_task_missed_action_checked(
  p_actor bigint,p_store bigint,p_assignment bigint,p_operation text,p_reason text,p_due_local timestamp
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare old_assignment public.cp_task_assignment%rowtype;
  original public.cp_task_instance%rowtype;
  store_timezone text;
  store_start time;
  deadline timestamptz;
  business_date date;
  new_instance bigint;
  new_assignment bigint;
  permission_key text;
  previous_due timestamptz;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_submission, public.cp_task_team_recipient, public.cp_task_checklist_requirement,
    public.cp_task_role_exclusion in share row exclusive mode;
  permission_key := case p_operation when 'reissue' then 'tasks.assign'
    when 'exempt' then 'tasks.exempt' when 'cancel' then 'tasks.cancel' else null end;
  if permission_key is null or not public.cp_task_actor_has_permission_internal(p_actor,p_store,permission_key)
    or (p_operation='reissue' and not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.create'))
    or not public.cp_task_can_manage_assignment_internal(p_actor,p_store,p_assignment) then
    raise exception 'This missed task action is not authorized'; end if;
  if p_reason is null or length(trim(p_reason)) not between 1 and 2000 then
    raise exception 'Provide a reason for this missed task action'; end if;
  select * into old_assignment from public.cp_task_assignment
    where id=p_assignment and store_id=p_store for update;
  if not found then raise exception 'This occurrence is not missed'; end if;
  select * into strict original from public.cp_task_instance where id=old_assignment.instance_id and store_id=p_store;
  previous_due := coalesce(old_assignment.due_at,original.due_at);
  if old_assignment.status<>7 and not (old_assignment.status in (1,2,4)
    and previous_due is not null and previous_due<=clock_timestamp())
    then raise exception 'This occurrence is not missed'; end if;
  if old_assignment.status<>7 then
    perform set_config('crewpulse.task_actor',p_actor::text,true);
    update public.cp_task_assignment set status=7 where id=p_assignment and store_id=p_store;
    perform set_config('crewpulse.task_actor','',true);
  end if;
  if p_operation='reissue' then
    if original.is_optional then raise exception 'Optional cleaning tasks must be reassigned from the cleaning pool'; end if;
    if (original.applause_points>0 and not public.cp_task_actor_has_permission_internal(p_actor,p_store,'points.award_applause'))
      or (original.crew_credits>0 and not public.cp_task_actor_has_permission_internal(p_actor,p_store,'points.award_credits'))
      then raise exception 'Task rewards are not authorized'; end if;
    if old_assignment.assignee_type=0 and not public.cp_task_can_assign_person_internal(p_actor,p_store,old_assignment.user_id)
      then raise exception 'The assigned employee is no longer eligible'; end if;
    if old_assignment.assignee_type=2 and not public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign_store')
      then raise exception 'Store-wide assignment is not authorized'; end if;
    if old_assignment.assignee_type=1 and (not exists (
      select 1 from public.cp_team t where t.id=old_assignment.team_id and t.store_id=p_store and t.is_active)
      or not exists (select 1 from public.cp_team_user tm join public.cp_store_user m
        on m.store_id=tm.store_id and m.user_id=tm.user_id join public.cp_user u on u.id=m.user_id
        where tm.store_id=p_store and tm.team_id=old_assignment.team_id and m.is_active and u.status=1)
      or exists (select 1 from public.cp_team_user tm join public.cp_store_user m
        on m.store_id=tm.store_id and m.user_id=tm.user_id join public.cp_user u on u.id=m.user_id
        where tm.store_id=p_store and tm.team_id=old_assignment.team_id and m.is_active and u.status=1
          and not public.cp_task_can_assign_person_internal(p_actor,p_store,tm.user_id)))
      then raise exception 'The assigned team is no longer eligible'; end if;
    select timezone,business_day_start into strict store_timezone,store_start from public.cp_store where id=p_store;
    deadline := public.cp_task_local_instant_internal(p_due_local,store_timezone);
    if deadline is null or deadline<=clock_timestamp() then raise exception 'Choose a future deadline'; end if;
    business_date := (clock_timestamp() at time zone store_timezone)::date -
      case when (clock_timestamp() at time zone store_timezone)::time<store_start then 1 else 0 end;
    insert into public.cp_task_instance(store_id,task_id,name,description,category,subcategory,priority,is_optional,
      completion_mode,approval_mode,requires_photo,applause_points,crew_credits,config,available_at,due_at,business_date,created_by)
      values(p_store,original.task_id,original.name,original.description,original.category,original.subcategory,original.priority,
        original.is_optional,original.completion_mode,original.approval_mode,original.requires_photo,original.applause_points,
        original.crew_credits,original.config,clock_timestamp(),deadline,business_date,p_actor)
      returning id into new_instance;
    insert into public.cp_task_checklist_requirement(store_id,instance_id,position,name,instructions,requires_photo,response_type,expected_answer,photo_condition,explanation_condition)
      select p_store,new_instance,r.position,r.name,r.instructions,r.requires_photo,
      r.response_type,r.expected_answer,r.photo_condition,r.explanation_condition from public.cp_task_checklist_requirement r
      where r.store_id=p_store and r.instance_id=original.id;
    insert into public.cp_task_role_exclusion(store_id,instance_id,role_id)
      select p_store,new_instance,e.role_id from public.cp_task_role_exclusion e where e.store_id=p_store and e.instance_id=original.id;
    insert into public.cp_task_assignment(store_id,instance_id,assignee_type,user_id,team_id,status,assigned_by,due_at)
      values(p_store,new_instance,old_assignment.assignee_type,old_assignment.user_id,old_assignment.team_id,1,p_actor,deadline)
      returning id into new_assignment;
    if old_assignment.assignee_type=1 then
      insert into public.cp_task_team_recipient(store_id,assignment_id,user_id)
        select p_store,new_assignment,tm.user_id from public.cp_team_user tm
        join public.cp_store_user m on m.store_id=tm.store_id and m.user_id=tm.user_id
        join public.cp_user u on u.id=m.user_id where tm.store_id=p_store
          and tm.team_id=old_assignment.team_id and m.is_active and u.status=1;
    end if;
  end if;
  insert into public.cp_task_deadline_event(store_id,assignment_id,event,previous_due_at,due_at,actor_id,reason,new_assignment_id)
    values(p_store,p_assignment,case p_operation when 'reissue' then 'reissued' when 'exempt' then 'exempted' else 'cancelled' end,
      previous_due,deadline,p_actor,trim(p_reason),new_assignment);
  return new_assignment;
end;
$$;

create or replace function public.cp_cleaning_pool_view_checked(p_actor bigint,p_store bigint)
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
        'requiresPhoto',d.requires_photo,'responseType',d.response_type,'expectedAnswer',d.expected_answer,
        'photoCondition',d.photo_condition,'explanationCondition',d.explanation_condition) order by d.position) from public.cp_task_checklist_definition d
        where d.store_id=p_store and d.task_id=t.id),'[]'::jsonb)) order by t.name,t.id)
      from public.cp_task t where t.store_id=p_store and t.category=0 and t.is_optional and t.completion_mode=1), '[]'::jsonb),
    'assignments',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'instanceId',i.id,'taskId',i.task_id,
      'name',i.name,'teamId',a.team_id,'teamName',coalesce(team.name,'Unavailable team'),
      'businessDate',i.business_date,'dueAt',coalesce(a.due_at,i.due_at),'completedAt',a.completed_at,
      'status',case when a.status in (1,2,4) and coalesce(a.due_at,i.due_at)<=clock_timestamp() then 7 else a.status end,
      'completedSteps',(select count(*) from public.cp_task_checklist_progress p where p.assignment_id=a.id and p.is_complete),
      'totalSteps',(select count(*) from public.cp_task_checklist_requirement r where r.instance_id=i.id),
      'applause',i.applause_points) order by i.business_date desc,a.id desc)
      from public.cp_task_instance i join public.cp_task_assignment a on a.store_id=i.store_id and a.instance_id=i.id
      left join public.cp_team team on team.id=a.team_id and team.store_id=a.store_id
      where i.store_id=p_store and i.generation_key like 'cleaning:%'), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

notify pgrst, 'reload schema';
commit;
