-- Shared store tasks use one assignment and current active store membership.
begin;

create function public.cp_assigned_task_create_store_shared_checked(
  p_actor bigint, p_store bigint, p_name text, p_description text, p_priority integer,
  p_business_date date, p_open time, p_immediate boolean,
  p_approval_required boolean, p_requires_photo boolean, p_applause integer, p_credits integer, p_steps jsonb
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_instance_id bigint;
begin
  if not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.assign_store') then
    raise exception 'Store-wide assignment is not authorized';
  end if;
  v_instance_id := public.cp_assigned_task_create_checklist_checked(
    p_actor, p_store, p_name, p_description, p_priority, p_business_date, p_open, p_immediate,
    array[p_actor], array[]::bigint[], 1, p_approval_required, p_requires_photo, p_applause, p_credits, p_steps);
  update public.cp_task_assignment set assignee_type = 2, user_id = null
    where store_id = p_store and instance_id = v_instance_id and assignee_type = 0 and user_id = p_actor;
  if not found then raise exception 'Shared store assignment could not be created'; end if;
  return v_instance_id;
end;
$$;
revoke all on function public.cp_assigned_task_create_store_shared_checked(
  bigint,bigint,text,text,integer,date,time,boolean,boolean,boolean,integer,integer,jsonb
) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_create_store_shared_checked(
  bigint,bigint,text,text,integer,date,time,boolean,boolean,boolean,integer,integer,jsonb
) to service_role;

create or replace function public.cp_task_can_submit_internal(p_actor bigint, p_store bigint, p_assignment bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.submit') and exists (
    select 1 from public.cp_task_assignment a
    join public.cp_task_instance i on i.id = a.instance_id and i.store_id = a.store_id
    join public.cp_store_user m on m.store_id = a.store_id and m.user_id = p_actor
    join public.cp_user u on u.id = m.user_id
    where a.id = p_assignment and a.store_id = p_store and i.category = 4 and i.available_at <= now()
      and m.is_active is true and u.status = 1 and (
        (a.assignee_type = 0 and a.user_id = p_actor) or
        (a.assignee_type = 2 and public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.complete_shared')) or
        (a.assignee_type = 1 and public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.complete_shared')
          and exists (
            select 1 from public.cp_task_team_recipient r
            join public.cp_team_user tm on tm.store_id = r.store_id and tm.user_id = r.user_id and tm.team_id = a.team_id
            join public.cp_team t on t.id = tm.team_id and t.store_id = tm.store_id
            where r.store_id = p_store and r.assignment_id = a.id and r.user_id = p_actor
              and r.exempted_at is null and t.is_active is true
          ))
      )
  );
$$;

create or replace function public.cp_task_can_manage_assignment_internal(p_actor bigint, p_store bigint, p_assignment bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (
    select 1 from public.cp_task_assignment a join public.cp_task_instance i
      on i.id = a.instance_id and i.store_id = a.store_id
    where a.id = p_assignment and a.store_id = p_store and i.category = 4 and (
      (a.assignee_type = 0 and public.cp_task_can_manage_person_internal(p_actor, p_store, a.user_id)) or
      (a.assignee_type = 2 and public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.assign_store')) or
      (a.assignee_type = 1 and exists (
        select 1 from public.cp_task_team_recipient r where r.store_id = p_store and r.assignment_id = a.id
      ) and not exists (
        select 1 from public.cp_task_team_recipient r where r.store_id = p_store and r.assignment_id = a.id
          and not public.cp_task_can_manage_person_internal(p_actor, p_store, r.user_id)
      ))
    )
  );
$$;

create or replace function public.cp_task_grant_reward_internal(p_store bigint, p_assignment bigint)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  assignment public.cp_task_assignment%rowtype;
  task_instance public.cp_task_instance%rowtype;
  recipient_status integer;
  membership_active boolean;
  current_applause integer;
  current_credits integer;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_team, public.cp_team_user,
    public.cp_task_instance, public.cp_task_assignment, public.cp_task_submission,
    public.cp_task_team_recipient, public.cp_task_reward_grant in share row exclusive mode;
  select * into assignment from public.cp_task_assignment where id = p_assignment and store_id = p_store for update;
  if not found or assignment.status <> 5 or assignment.completed_by is null then
    raise exception 'A completed assignment is required for task rewards';
  end if;
  select * into task_instance from public.cp_task_instance where id = assignment.instance_id and store_id = p_store;
  if not found or task_instance.category <> 4 then raise exception 'An assigned task in the selected store is required'; end if;
  if exists (select 1 from public.cp_task_reward_grant where assignment_id = assignment.id) then return false; end if;
  if assignment.rewards_granted_at is not null then raise exception 'Task rewards have already been recorded without a reward ledger entry'; end if;
  if not exists (select 1 from public.cp_task_submission s where s.assignment_id = assignment.id
    and s.submitted_by = assignment.completed_by and s.status = 1) then
    raise exception 'An approved submission is required for task rewards';
  end if;
  select u.status, m.is_active, m.applause_points, u.crew_credits
    into recipient_status, membership_active, current_applause, current_credits
    from public.cp_user u join public.cp_store_user m on m.user_id = u.id
    where u.id = assignment.completed_by and m.store_id = p_store;
  if not found or recipient_status is distinct from 1 or membership_active is distinct from true then
    raise exception 'The reward recipient must be an active store member';
  end if;
  if assignment.assignee_type = 0 then
    if assignment.user_id is distinct from assignment.completed_by then raise exception 'The reward recipient is not the assigned employee'; end if;
  elsif assignment.assignee_type = 1 then
    if not exists (
      select 1 from public.cp_task_team_recipient r join public.cp_team_user tm
        on tm.store_id = r.store_id and tm.user_id = r.user_id
      join public.cp_team t on t.id = tm.team_id and t.store_id = tm.store_id
      where r.store_id = p_store and r.assignment_id = assignment.id and r.user_id = assignment.completed_by
        and r.exempted_at is null and tm.team_id = assignment.team_id and t.is_active is true
    ) then raise exception 'The reward recipient is not an eligible team member'; end if;
  elsif assignment.assignee_type <> 2 then
    raise exception 'The task assignment type cannot grant rewards';
  end if;
  if task_instance.applause_points is null or task_instance.applause_points < 0
    or task_instance.crew_credits is null or task_instance.crew_credits < 0 then raise exception 'Task reward amounts must be nonnegative'; end if;
  if (task_instance.applause_points > 0 and current_applause is null)
    or (task_instance.crew_credits > 0 and current_credits is null) then
    raise exception 'The recipient has an unavailable reward balance';
  end if;
  if task_instance.applause_points > 0 then
    update public.cp_store_user set applause_points = applause_points + task_instance.applause_points
      where store_id = p_store and user_id = assignment.completed_by;
  end if;
  if task_instance.crew_credits > 0 then
    update public.cp_user set crew_credits = crew_credits + task_instance.crew_credits where id = assignment.completed_by;
  end if;
  insert into public.cp_task_reward_grant(assignment_id, store_id, user_id, applause_points, crew_credits)
    values(assignment.id, p_store, assignment.completed_by, task_instance.applause_points, task_instance.crew_credits);
  update public.cp_task_assignment set rewards_granted_at = now() where id = assignment.id and store_id = p_store;
  return true;
end;
$$;

commit;
