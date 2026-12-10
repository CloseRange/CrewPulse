-- Store-wide role exclusions follow the employee's current store role.
begin;

create table public.cp_task_role_exclusion (
  store_id bigint not null,
  instance_id bigint not null,
  role_id bigint not null references public.cp_role(id),
  primary key (store_id, instance_id, role_id),
  foreign key (store_id, instance_id) references public.cp_task_instance(store_id, id)
);
alter table public.cp_task_role_exclusion enable row level security;
revoke all on public.cp_task_role_exclusion from public, anon, authenticated, service_role;
grant select on public.cp_task_role_exclusion to service_role;
create trigger cp_block_browser_authorization_writes before insert or update or delete
  on public.cp_task_role_exclusion for each row execute function public.cp_block_browser_authorization_writes();

create function public.cp_task_actor_excluded_internal(p_actor bigint,p_store bigint,p_instance bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from public.cp_task_role_exclusion e
    join public.cp_store_user m on m.store_id=e.store_id and m.user_id=p_actor and m.role_id=e.role_id
    where e.store_id=p_store and e.instance_id=p_instance);
$$;
revoke all on function public.cp_task_actor_excluded_internal(bigint,bigint,bigint)
  from public, anon, authenticated, service_role;

create or replace function public.cp_task_can_submit_internal(p_actor bigint, p_store bigint, p_assignment bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.submit') and exists (
    select 1 from public.cp_task_assignment a
    join public.cp_task_instance i on i.id = a.instance_id and i.store_id = a.store_id
    join public.cp_store_user m on m.store_id = a.store_id and m.user_id = p_actor
    join public.cp_user u on u.id = m.user_id
    where a.id = p_assignment and a.store_id = p_store and i.category = 4 and i.available_at <= now()
      and m.is_active is true and u.status = 1
      and (i.generation_key is null or i.generation_key not like 'assigned:%' or a.due_at is null or a.due_at > now())
      and not exists (select 1 from public.cp_task_role_exclusion e
        where e.store_id = a.store_id and e.instance_id = a.instance_id and e.role_id = m.role_id)
      and (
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
revoke all on function public.cp_task_can_submit_internal(bigint,bigint,bigint)
  from public, anon, authenticated, service_role;

create or replace function public.cp_task_can_manage_assignment_internal(p_actor bigint,p_store bigint,p_assignment bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (
    select 1 from public.cp_task_assignment a join public.cp_task_instance i
      on i.id=a.instance_id and i.store_id=a.store_id
    where a.id=p_assignment and a.store_id=p_store and i.category=4
      and not public.cp_task_actor_excluded_internal(p_actor,p_store,i.id) and (
        (a.assignee_type=0 and public.cp_task_can_manage_person_internal(p_actor,p_store,a.user_id)) or
        (a.assignee_type=2 and public.cp_task_actor_has_permission_internal(p_actor,p_store,'tasks.assign_store')) or
        (a.assignee_type=1 and exists (select 1 from public.cp_task_team_recipient r
          where r.store_id=p_store and r.assignment_id=a.id) and not exists (
          select 1 from public.cp_task_team_recipient r where r.store_id=p_store and r.assignment_id=a.id
            and not public.cp_task_can_manage_person_internal(p_actor,p_store,r.user_id)))
      )
  );
$$;

create or replace function public.cp_assigned_task_review_checked(
  p_actor bigint,p_store bigint,p_submission bigint,p_approve boolean,p_feedback text
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare submission public.cp_task_submission%rowtype;
  task_assignment public.cp_task_assignment%rowtype;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_submission, public.cp_task_team_recipient, public.cp_task_reward_grant in share row exclusive mode;
  if p_approve is null or p_feedback is null or length(p_feedback)>10000
    or (not p_approve and length(trim(p_feedback))=0) then
    raise exception 'Provide a correction message when requesting changes'; end if;
  select s.* into submission from public.cp_task_submission s join public.cp_task_assignment a on a.id=s.assignment_id
    join public.cp_task_instance i on i.id=a.instance_id and i.store_id=a.store_id
    where s.id=p_submission and a.store_id=p_store and i.category=4 for update of s;
  if not found then raise exception 'The submission was not found in the selected store'; end if;
  select * into task_assignment from public.cp_task_assignment where id=submission.assignment_id and store_id=p_store for update;
  if submission.status<>0 or task_assignment.status<>3 then raise exception 'The submission status changed; refresh and try again'; end if;
  if public.cp_task_actor_excluded_internal(p_actor,p_store,task_assignment.instance_id)
    or not public.cp_task_can_approve_internal(p_actor,p_store,submission.submitted_by) then
    raise exception 'You are not authorized to review this submission'; end if;
  update public.cp_task_submission set status=case when p_approve then 1 else 2 end,
    reviewed_by=p_actor,reviewed_at=now(),review_notes=p_feedback where id=submission.id;
  if p_approve then
    update public.cp_task_assignment set status=5,completed_by=submission.submitted_by,
      completed_at=now(),verified_by=p_actor,verified_at=now() where id=task_assignment.id;
    perform public.cp_task_grant_reward_internal(p_store,task_assignment.id);
  else
    update public.cp_task_assignment set status=4,completed_by=null,completed_at=null,
      verified_by=p_actor,verified_at=now() where id=task_assignment.id;
  end if;
end;
$$;

create or replace function public.cp_assigned_task_notifications_checked(p_actor bigint,p_store bigint)
returns table(my_count bigint,overdue_count bigint,approval_count bigint)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not exists (select 1 from public.cp_store_user m join public.cp_user u on u.id=m.user_id
    where m.store_id=p_store and m.user_id=p_actor and m.is_active is true and u.status=1)
    then raise exception 'An active store membership is required'; end if;
  return query select counts.my_count,counts.overdue_count,
    (select count(*) from public.cp_task_submission s join public.cp_task_assignment a on a.id=s.assignment_id
      join public.cp_task_instance i on i.id=a.instance_id and i.store_id=a.store_id
      where a.store_id=p_store and i.category=4 and a.status=3 and s.status=0
        and not public.cp_task_actor_excluded_internal(p_actor,p_store,i.id)
        and public.cp_task_can_approve_internal(p_actor,p_store,s.submitted_by))
  from (
    select count(*) as my_count,count(*) filter (where a.due_at is not null and a.due_at<now()) as overdue_count
    from public.cp_task_assignment a join public.cp_task_instance i on i.id=a.instance_id and i.store_id=a.store_id
    where a.store_id=p_store and i.category=4 and a.status in (1,2,4)
      and public.cp_task_can_submit_internal(p_actor,p_store,a.id)
  ) counts;
end;
$$;

create function public.cp_assigned_task_create_filtered_checked(
  p_actor bigint, p_store bigint, p_name text, p_description text, p_priority integer,
  p_start_date date, p_due_date date, p_start_mode text, p_open time, p_end_mode text, p_end time,
  p_people bigint[], p_teams bigint[], p_team_mode integer, p_store_wide boolean, p_shared_store boolean,
  p_approval_required boolean, p_requires_photo boolean, p_applause integer, p_credits integer,
  p_steps jsonb, p_excluded_roles bigint[]
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_instance bigint;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission,
    public.cp_role_permission in share row exclusive mode;
  if p_excluded_roles is null or cardinality(p_excluded_roles) > 500
    or exists (select 1 from unnest(p_excluded_roles) r where r is null or r <= 0)
    or (select count(distinct r) from unnest(p_excluded_roles) r) <> cardinality(p_excluded_roles)
    or exists (select 1 from unnest(p_excluded_roles) r where not exists (select 1 from public.cp_role where id = r))
    or (cardinality(p_excluded_roles) > 0 and not (p_store_wide or p_shared_store)) then
    raise exception 'Choose valid role exclusions for a store-wide task';
  end if;
  if (p_store_wide or p_shared_store) and not exists (
    select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    where m.store_id = p_store and m.is_active is true and u.status = 1
      and (m.role_id is null or not m.role_id = any(p_excluded_roles))
  ) then raise exception 'At least one active employee must be eligible'; end if;
  v_instance := public.cp_assigned_task_create_custom_window_checked(
    p_actor, p_store, p_name, p_description, p_priority, p_start_date, p_due_date,
    p_start_mode, p_open, p_end_mode, p_end, p_people, p_teams, p_team_mode,
    p_store_wide, p_shared_store, p_approval_required, p_requires_photo, p_applause, p_credits, p_steps);
  insert into public.cp_task_role_exclusion(store_id, instance_id, role_id)
    select p_store, v_instance, r from unnest(p_excluded_roles) r;
  return v_instance;
end;
$$;
revoke all on function public.cp_assigned_task_create_filtered_checked(
  bigint,bigint,text,text,integer,date,date,text,time,text,time,bigint[],bigint[],integer,boolean,boolean,
  boolean,boolean,integer,integer,jsonb,bigint[]
) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_create_filtered_checked(
  bigint,bigint,text,text,integer,date,date,text,time,text,time,bigint[],bigint[],integer,boolean,boolean,
  boolean,boolean,integer,integer,jsonb,bigint[]
) to service_role;

notify pgrst, 'reload schema';
commit;
