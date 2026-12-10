-- Assigned Tasks workflow. Apply the task table security migration first.
-- Existing task and training records are not changed.

begin;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('cp-task-evidence', 'cp-task-evidence', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
do $$
begin
  if not (select relrowsecurity from pg_catalog.pg_class where oid = 'storage.objects'::regclass) then
    raise exception 'Storage object row-level security must be enabled';
  end if;
  if not exists (
    select 1 from storage.buckets where id = 'cp-task-evidence' and public is false
      and file_size_limit between 1 and 5242880
      and allowed_mime_types @> array['image/jpeg','image/png','image/webp']::text[]
      and allowed_mime_types <@ array['image/jpeg','image/png','image/webp']::text[]
  ) then raise exception 'The task evidence bucket already exists with incompatible settings'; end if;
end $$;
create policy cp_task_evidence_no_browser_access on storage.objects as restrictive
  for all to anon, authenticated using (bucket_id <> 'cp-task-evidence')
  with check (bucket_id <> 'cp-task-evidence');

create unique index if not exists cp_task_assignment_store_id_id
  on public.cp_task_assignment(store_id, id);

-- Membership at assignment time is retained even when a team member later leaves.
create table public.cp_task_team_recipient (
  store_id bigint not null,
  assignment_id bigint not null,
  user_id bigint not null,
  exempted_at timestamptz,
  exempted_by bigint references public.cp_user(id),
  check ((exempted_at is null) = (exempted_by is null)),
  primary key (assignment_id, user_id),
  foreign key (store_id, assignment_id) references public.cp_task_assignment(store_id, id),
  foreign key (store_id, user_id) references public.cp_store_user(store_id, user_id)
);

-- One immutable reward record per assignment prevents duplicate crediting.
create table public.cp_task_reward_grant (
  assignment_id bigint primary key,
  store_id bigint not null,
  user_id bigint not null,
  applause_points integer not null check (applause_points >= 0),
  crew_credits integer not null check (crew_credits >= 0),
  granted_at timestamptz not null default now(),
  foreign key (store_id, assignment_id) references public.cp_task_assignment(store_id, id),
  foreign key (store_id, user_id) references public.cp_store_user(store_id, user_id)
);

revoke all on public.cp_task_team_recipient, public.cp_task_reward_grant from public, anon, authenticated, service_role;
grant select on public.cp_task_team_recipient, public.cp_task_reward_grant to service_role;
alter table public.cp_task_team_recipient enable row level security;
alter table public.cp_task_reward_grant enable row level security;
create trigger cp_block_browser_authorization_writes before insert or update or delete
  on public.cp_task_team_recipient for each row execute function public.cp_block_browser_authorization_writes();
create trigger cp_block_browser_authorization_writes before insert or update or delete
  on public.cp_task_reward_grant for each row execute function public.cp_block_browser_authorization_writes();

-- A checked approval RPC must lock the relevant membership and permission tables
-- before calling this helper, so the approval policy cannot change concurrently.
create function public.cp_task_can_approve_internal(p_actor bigint, p_store bigint, p_submitter bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  with recursive
  actor as (
    select m.role_id, r.rank from public.cp_store_user m
    join public.cp_user u on u.id = m.user_id
    join public.cp_role r on r.id = m.role_id
    where m.store_id = p_store and m.user_id = p_actor and m.is_active is true and u.status = 1
  ),
  submitter as (
    select m.leader_id, r.rank from public.cp_store_user m
    join public.cp_user u on u.id = m.user_id
    join public.cp_role r on r.id = m.role_id
    where m.store_id = p_store and m.user_id = p_submitter and m.is_active is true and u.status = 1
  ),
  leaders(user_id, visited) as (
    select s.leader_id, array[p_submitter, s.leader_id] from submitter s where s.leader_id is not null
    union all
    select m.leader_id, l.visited || m.leader_id
    from leaders l join public.cp_store_user m on m.store_id = p_store and m.user_id = l.user_id
    join public.cp_user u on u.id = m.user_id
    where m.is_active is true and u.status = 1 and m.leader_id is not null and not m.leader_id = any(l.visited)
  )
  select p_actor <> p_submitter and exists (
    select 1 from actor a cross join submitter s
    where a.rank > s.rank and exists (
      select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
      where rp.role_id = a.role_id and (p.key = 'tasks.verify_all' or
        (p.key = 'tasks.verify' and exists (select 1 from leaders l where l.user_id = p_actor)))
    )
  );
$$;
revoke all on function public.cp_task_can_approve_internal(bigint, bigint, bigint) from public, anon, authenticated, service_role;

create function public.cp_task_actor_has_permission_internal(p_actor bigint, p_store bigint, p_permission text)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (
    select 1 from public.cp_user u join public.cp_store_user m on m.user_id = u.id
    join public.cp_role_permission rp on rp.role_id = m.role_id
    join public.cp_permission p on p.id = rp.permission_id
    where u.id = p_actor and u.status = 1 and m.store_id = p_store
      and m.is_active is true and p.key = p_permission
  );
$$;
revoke all on function public.cp_task_actor_has_permission_internal(bigint, bigint, text) from public, anon, authenticated, service_role;

-- Store-wide task assignment permission expands reporting scope, not store membership.
create function public.cp_task_can_assign_person_internal(p_actor bigint, p_store bigint, p_target bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  with recursive
  actor as (
    select r.rank from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    join public.cp_role r on r.id = m.role_id
    where m.user_id = p_actor and m.store_id = p_store and m.is_active is true and u.status = 1
  ),
  target as (
    select r.rank, m.leader_id from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    join public.cp_role r on r.id = m.role_id
    where m.user_id = p_target and m.store_id = p_store and m.is_active is true and u.status = 1
  ),
  leaders(user_id, visited) as (
    select t.leader_id, array[p_target, t.leader_id] from target t where t.leader_id is not null
    union all
    select m.leader_id, l.visited || m.leader_id
    from leaders l join public.cp_store_user m on m.store_id = p_store and m.user_id = l.user_id
    join public.cp_user u on u.id = m.user_id
    where m.is_active is true and u.status = 1 and m.leader_id is not null and not m.leader_id = any(l.visited)
  )
  select exists (
    select 1 from actor a cross join target t
    where p_actor = p_target
      or public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.assign_store')
      or (a.rank > t.rank and exists (select 1 from leaders l where l.user_id = p_actor))
  );
$$;
revoke all on function public.cp_task_can_assign_person_internal(bigint, bigint, bigint) from public, anon, authenticated, service_role;

create function public.cp_assigned_task_create_checked(
  p_actor bigint, p_store bigint, p_name text, p_description text, p_priority integer,
  p_due_at timestamptz, p_people bigint[], p_teams bigint[], p_team_mode integer,
  p_approval_required boolean, p_requires_photo boolean, p_applause integer, p_credits integer
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_definition_id bigint;
  v_instance_id bigint;
  v_assignment_id bigint;
  person bigint;
  team bigint;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission,
    public.cp_role_permission, public.cp_team, public.cp_team_user, public.cp_task,
    public.cp_task_instance, public.cp_task_assignment, public.cp_task_team_recipient
    in share row exclusive mode;
  if not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.create')
    or not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.assign') then
    raise exception 'Creating and assigning tasks is not authorized';
  end if;
  if p_name is null or length(trim(p_name)) not between 1 and 100
    or p_description is null or length(p_description) > 10000
    or p_priority is null or p_priority not between 0 and 3 or p_due_at is null or p_due_at <= now()
    or p_team_mode is null or p_team_mode not in (0,1)
    or p_approval_required is null or p_requires_photo is null
    or p_applause is null or p_applause not between 0 and 100000
    or p_credits is null or p_credits not between 0 and 100000
    or p_people is null or p_teams is null
    or cardinality(p_people) + cardinality(p_teams) not between 1 and 500
    or exists (select 1 from unnest(p_people) x where x is null)
    or exists (select 1 from unnest(p_teams) x where x is null)
    or (select count(distinct x) from unnest(p_people) x) <> cardinality(p_people)
    or (select count(distinct x) from unnest(p_teams) x) <> cardinality(p_teams)
  then raise exception 'Enter valid task details and distinct assignees'; end if;
  if (p_applause > 0 and not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'points.award_applause'))
    or (p_credits > 0 and not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'points.award_credits')) then
    raise exception 'Configuring the selected rewards is not authorized';
  end if;
  if exists (select 1 from unnest(p_people) x where not public.cp_task_can_assign_person_internal(p_actor, p_store, x)) then
    raise exception 'An employee is outside your active store or assignment scope';
  end if;
  foreach team in array p_teams loop
    if not exists (select 1 from public.cp_team t where t.id = team and t.store_id = p_store and t.is_active is true) then
      raise exception 'Each team must be active in the selected store';
    end if;
    if not exists (
      select 1 from public.cp_team_user tm join public.cp_store_user m on m.store_id = tm.store_id and m.user_id = tm.user_id
      join public.cp_user u on u.id = tm.user_id
      where tm.store_id = p_store and tm.team_id = team and m.is_active is true and u.status = 1
    ) then raise exception 'Each team must have at least one active employee'; end if;
    if exists (
      select 1 from public.cp_team_user tm join public.cp_store_user m on m.store_id = tm.store_id and m.user_id = tm.user_id
      join public.cp_user u on u.id = tm.user_id
      where tm.store_id = p_store and tm.team_id = team and m.is_active is true and u.status = 1
        and not public.cp_task_can_assign_person_internal(p_actor, p_store, tm.user_id)
    ) then raise exception 'A team contains employees outside your assignment scope; assign eligible employees individually instead'; end if;
  end loop;
  if p_team_mode = 1 and exists (
    select tm.user_id from public.cp_team_user tm
    join public.cp_store_user m on m.store_id = tm.store_id and m.user_id = tm.user_id
    join public.cp_user u on u.id = tm.user_id
    where tm.store_id = p_store and tm.team_id = any(p_teams) and m.is_active is true and u.status = 1
    group by tm.user_id having count(distinct tm.team_id) > 1 or tm.user_id = any(p_people)
  ) then raise exception 'A collective task cannot include the same employee through multiple assignees'; end if;

  insert into public.cp_task(store_id, name, description, category, priority, is_optional, completion_mode,
    approval_mode, requires_photo, applause_points, crew_credits, created_by)
  values(p_store, trim(p_name), p_description, 4, p_priority, false, p_team_mode,
    case when p_approval_required then 3 else 0 end, p_requires_photo, p_applause, p_credits, p_actor)
  returning id into v_definition_id;
  insert into public.cp_task_instance(store_id, task_id, name, description, category, priority, is_optional,
    completion_mode, approval_mode, requires_photo, applause_points, crew_credits, due_at, created_by)
  values(p_store, v_definition_id, trim(p_name), p_description, 4, p_priority, false,
    p_team_mode, case when p_approval_required then 3 else 0 end, p_requires_photo, p_applause, p_credits, p_due_at, p_actor)
  returning id into v_instance_id;
  foreach person in array p_people loop
    insert into public.cp_task_assignment(store_id, instance_id, assignee_type, user_id, status, assigned_by, due_at)
      values(p_store, v_instance_id, 0, person, 1, p_actor, p_due_at);
  end loop;
  foreach team in array p_teams loop
    if p_team_mode = 1 then
      insert into public.cp_task_assignment(store_id, instance_id, assignee_type, team_id, status, assigned_by, due_at)
        values(p_store, v_instance_id, 1, team, 1, p_actor, p_due_at) returning id into v_assignment_id;
      insert into public.cp_task_team_recipient(store_id, assignment_id, user_id)
        select p_store, v_assignment_id, tm.user_id from public.cp_team_user tm
        join public.cp_store_user m on m.store_id = tm.store_id and m.user_id = tm.user_id
        join public.cp_user u on u.id = tm.user_id
        where tm.store_id = p_store and tm.team_id = team and m.is_active is true and u.status = 1;
    else
      insert into public.cp_task_assignment(store_id, instance_id, assignee_type, user_id, status, assigned_by, due_at)
        select p_store, v_instance_id, 0, tm.user_id, 1, p_actor, p_due_at from public.cp_team_user tm
        join public.cp_store_user m on m.store_id = tm.store_id and m.user_id = tm.user_id
        join public.cp_user u on u.id = tm.user_id
        where tm.store_id = p_store and tm.team_id = team and m.is_active is true and u.status = 1
          and not exists (select 1 from public.cp_task_assignment a where a.store_id = p_store
            and a.instance_id = v_instance_id and a.assignee_type = 0 and a.user_id = tm.user_id);
    end if;
  end loop;
  return v_instance_id;
end;
$$;
revoke all on function public.cp_assigned_task_create_checked(bigint, bigint, text, text, integer, timestamptz, bigint[], bigint[], integer, boolean, boolean, integer, integer)
  from public, anon, authenticated;
grant execute on function public.cp_assigned_task_create_checked(bigint, bigint, text, text, integer, timestamptz, bigint[], bigint[], integer, boolean, boolean, integer, integer)
  to service_role;

-- Called only by a checked completion/approval RPC, in the same transaction.
-- It is deliberately not exposed to the service-role API.
create function public.cp_task_grant_reward_internal(p_store bigint, p_assignment bigint)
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

  select * into assignment from public.cp_task_assignment
    where id = p_assignment and store_id = p_store for update;
  if not found or assignment.status <> 5 or assignment.completed_by is null then
    raise exception 'A completed assignment is required for task rewards';
  end if;
  select * into task_instance from public.cp_task_instance
    where id = assignment.instance_id and store_id = p_store;
  if not found or task_instance.category <> 4 then
    raise exception 'An assigned task in the selected store is required';
  end if;
  if exists (select 1 from public.cp_task_reward_grant where assignment_id = assignment.id) then
    return false;
  end if;
  if assignment.rewards_granted_at is not null then
    raise exception 'Task rewards have already been recorded without a reward ledger entry';
  end if;
  if not exists (
    select 1 from public.cp_task_submission s
    where s.assignment_id = assignment.id and s.submitted_by = assignment.completed_by and s.status = 1
  ) then raise exception 'An approved submission is required for task rewards'; end if;

  select u.status, m.is_active, m.applause_points, u.crew_credits
    into recipient_status, membership_active, current_applause, current_credits
  from public.cp_user u join public.cp_store_user m on m.user_id = u.id
  where u.id = assignment.completed_by and m.store_id = p_store;
  if not found or recipient_status is distinct from 1 or membership_active is distinct from true then
    raise exception 'The reward recipient must be an active store member';
  end if;
  if assignment.assignee_type = 0 then
    if assignment.user_id is distinct from assignment.completed_by then
      raise exception 'The reward recipient is not the assigned employee';
    end if;
  elsif assignment.assignee_type = 1 then
    if not exists (
      select 1 from public.cp_task_team_recipient r
      join public.cp_team_user tm on tm.store_id = r.store_id and tm.user_id = r.user_id
      join public.cp_team t on t.id = tm.team_id and t.store_id = tm.store_id
      where r.store_id = p_store and r.assignment_id = assignment.id and r.user_id = assignment.completed_by and r.exempted_at is null
        and tm.team_id = assignment.team_id and t.is_active is true
    ) then raise exception 'The reward recipient is not an eligible team member'; end if;
  else
    raise exception 'Only assigned individual and team tasks can grant rewards';
  end if;
  if task_instance.applause_points < 0 or task_instance.crew_credits < 0
    or task_instance.applause_points is null or task_instance.crew_credits is null then
    raise exception 'Task reward amounts must be nonnegative';
  end if;
  if (task_instance.applause_points > 0 and current_applause is null)
    or (task_instance.crew_credits > 0 and current_credits is null) then
    raise exception 'The recipient has an unavailable reward balance';
  end if;
  if task_instance.applause_points > 0 then
    update public.cp_store_user set applause_points = applause_points + task_instance.applause_points
      where store_id = p_store and user_id = assignment.completed_by;
  end if;
  if task_instance.crew_credits > 0 then
    update public.cp_user set crew_credits = crew_credits + task_instance.crew_credits
      where id = assignment.completed_by;
  end if;
  insert into public.cp_task_reward_grant(assignment_id, store_id, user_id, applause_points, crew_credits)
    values(assignment.id, p_store, assignment.completed_by, task_instance.applause_points, task_instance.crew_credits);
  update public.cp_task_assignment set rewards_granted_at = now() where id = assignment.id and store_id = p_store;
  return true;
end;
$$;
revoke all on function public.cp_task_grant_reward_internal(bigint, bigint) from public, anon, authenticated, service_role;

-- Eligible collective recipients must both be in the original snapshot and still
-- be active members of that team when they act.
create function public.cp_task_can_submit_internal(p_actor bigint, p_store bigint, p_assignment bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.submit') and exists (
    select 1 from public.cp_task_assignment a
    join public.cp_task_instance i on i.id = a.instance_id and i.store_id = a.store_id
    join public.cp_store_user m on m.store_id = a.store_id and m.user_id = p_actor
    join public.cp_user u on u.id = m.user_id
    where a.id = p_assignment and a.store_id = p_store and i.category = 4
      and m.is_active is true and u.status = 1 and (
        (a.assignee_type = 0 and a.user_id = p_actor) or
        (a.assignee_type = 1
          and public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.complete_shared')
          and exists (
            select 1 from public.cp_task_team_recipient r
            join public.cp_team_user tm on tm.store_id = r.store_id and tm.user_id = r.user_id and tm.team_id = a.team_id
            join public.cp_team t on t.id = tm.team_id and t.store_id = tm.store_id
            where r.store_id = p_store and r.assignment_id = a.id and r.user_id = p_actor and r.exempted_at is null and t.is_active is true
          ))
      )
  );
$$;
revoke all on function public.cp_task_can_submit_internal(bigint, bigint, bigint) from public, anon, authenticated, service_role;

create function public.cp_assigned_task_can_submit_checked(p_actor bigint, p_store bigint, p_assignment bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select public.cp_task_can_submit_internal(p_actor, p_store, p_assignment) and exists (
    select 1 from public.cp_task_assignment
    where id = p_assignment and store_id = p_store and status in (1,2,4)
  );
$$;
revoke all on function public.cp_assigned_task_can_submit_checked(bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_can_submit_checked(bigint, bigint, bigint) to service_role;

create function public.cp_assigned_task_start_checked(p_actor bigint, p_store bigint, p_assignment bigint)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_team_recipient in share row exclusive mode;
  if not public.cp_task_can_submit_internal(p_actor, p_store, p_assignment) then
    raise exception 'This task is not assigned to you or is no longer available';
  end if;
  update public.cp_task_assignment set status = 2, claimed_by = p_actor, claimed_at = now()
    where id = p_assignment and store_id = p_store and status = 1;
  if not found then raise exception 'The task status changed; refresh and try again'; end if;
end;
$$;
revoke all on function public.cp_assigned_task_start_checked(bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_start_checked(bigint, bigint, bigint) to service_role;

create function public.cp_assigned_task_submit_checked(
  p_actor bigint, p_store bigint, p_assignment bigint, p_notes text, p_photos text[]
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  task_assignment public.cp_task_assignment%rowtype;
  task_instance public.cp_task_instance%rowtype;
  submission_id bigint;
  photo text;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_submission, public.cp_task_team_recipient, public.cp_task_reward_grant in share row exclusive mode;
  if not public.cp_task_can_submit_internal(p_actor, p_store, p_assignment) then
    raise exception 'This task is not assigned to you or is no longer available';
  end if;
  select * into task_assignment from public.cp_task_assignment where id = p_assignment and store_id = p_store for update;
  if not found or task_assignment.status not in (1,2,4) then
    raise exception 'The task status changed; refresh and try again';
  end if;
  select * into task_instance from public.cp_task_instance where id = task_assignment.instance_id and store_id = p_store;
  if p_notes is null or length(p_notes) > 10000 or p_photos is null or cardinality(p_photos) > 4
    or (task_instance.requires_photo and cardinality(p_photos) = 0)
    or (select count(distinct value) from unnest(p_photos) value) <> cardinality(p_photos)
  then raise exception 'Provide valid notes and the required photo evidence'; end if;
  foreach photo in array p_photos loop
    if photo is null or photo !~ ('^' || p_store::text || '/' || p_assignment::text || '/' || p_actor::text || '/[0-9a-f-]{36}$')
      or not exists (select 1 from storage.objects o where o.bucket_id = 'cp-task-evidence' and o.name = photo) then
      raise exception 'Photo evidence is unavailable or does not belong to this submission';
    end if;
  end loop;
  insert into public.cp_task_submission(assignment_id, submitted_by, notes, photos, status)
    values(p_assignment, p_actor, p_notes, p_photos, case when task_instance.approval_mode = 0 then 1 else 0 end)
    returning id into submission_id;
  if task_instance.approval_mode = 0 then
    update public.cp_task_assignment set status = 5, submitted_at = now(), completed_by = p_actor, completed_at = now()
      where id = p_assignment and store_id = p_store;
    perform public.cp_task_grant_reward_internal(p_store, p_assignment);
  else
    update public.cp_task_assignment set status = 3, submitted_at = now(), completed_by = null, completed_at = null
      where id = p_assignment and store_id = p_store;
  end if;
  return submission_id;
end;
$$;
revoke all on function public.cp_assigned_task_submit_checked(bigint, bigint, bigint, text, text[]) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_submit_checked(bigint, bigint, bigint, text, text[]) to service_role;

create function public.cp_assigned_task_review_checked(
  p_actor bigint, p_store bigint, p_submission bigint, p_approve boolean, p_feedback text
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  submission public.cp_task_submission%rowtype;
  task_assignment public.cp_task_assignment%rowtype;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_submission, public.cp_task_team_recipient, public.cp_task_reward_grant in share row exclusive mode;
  if p_approve is null or p_feedback is null or length(p_feedback) > 10000
    or (not p_approve and length(trim(p_feedback)) = 0) then
    raise exception 'Provide a correction message when requesting changes';
  end if;
  select s.* into submission from public.cp_task_submission s
    join public.cp_task_assignment a on a.id = s.assignment_id
    join public.cp_task_instance i on i.id = a.instance_id and i.store_id = a.store_id
    where s.id = p_submission and a.store_id = p_store and i.category = 4 for update of s;
  if not found then raise exception 'The submission was not found in the selected store'; end if;
  select * into task_assignment from public.cp_task_assignment
    where id = submission.assignment_id and store_id = p_store for update;
  if submission.status <> 0 or task_assignment.status <> 3 then
    raise exception 'The submission status changed; refresh and try again';
  end if;
  if not public.cp_task_can_approve_internal(p_actor, p_store, submission.submitted_by) then
    raise exception 'You are not authorized to review this submission';
  end if;
  update public.cp_task_submission set status = case when p_approve then 1 else 2 end,
    reviewed_by = p_actor, reviewed_at = now(), review_notes = p_feedback where id = submission.id;
  if p_approve then
    update public.cp_task_assignment set status = 5, completed_by = submission.submitted_by,
      completed_at = now(), verified_by = p_actor, verified_at = now() where id = task_assignment.id;
    perform public.cp_task_grant_reward_internal(p_store, task_assignment.id);
  else
    update public.cp_task_assignment set status = 4, completed_by = null, completed_at = null,
      verified_by = p_actor, verified_at = now() where id = task_assignment.id;
  end if;
end;
$$;
revoke all on function public.cp_assigned_task_review_checked(bigint, bigint, bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_review_checked(bigint, bigint, bigint, boolean, text) to service_role;

-- Managers may still manage a former employee's assignment if the stored
-- reporting path and rank remain in their scope.
create function public.cp_task_can_manage_person_internal(p_actor bigint, p_store bigint, p_target bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  with recursive
  actor as (
    select r.rank from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    join public.cp_role r on r.id = m.role_id
    where m.user_id = p_actor and m.store_id = p_store and m.is_active is true and u.status = 1
  ),
  target as (
    select r.rank, m.leader_id from public.cp_store_user m
    join public.cp_role r on r.id = m.role_id
    where m.user_id = p_target and m.store_id = p_store
  ),
  leaders(user_id, visited) as (
    select t.leader_id, array[p_target, t.leader_id] from target t where t.leader_id is not null
    union all
    select m.leader_id, l.visited || m.leader_id
    from leaders l join public.cp_store_user m on m.store_id = p_store and m.user_id = l.user_id
    join public.cp_user u on u.id = m.user_id
    where m.is_active is true and u.status = 1 and m.leader_id is not null and not m.leader_id = any(l.visited)
  )
  select exists (
    select 1 from actor a cross join target t
    where p_actor = p_target
      or public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.assign_store')
      or (a.rank > t.rank and exists (select 1 from leaders l where l.user_id = p_actor))
  );
$$;
revoke all on function public.cp_task_can_manage_person_internal(bigint, bigint, bigint) from public, anon, authenticated, service_role;

create function public.cp_task_can_manage_assignment_internal(p_actor bigint, p_store bigint, p_assignment bigint)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (
    select 1 from public.cp_task_assignment a join public.cp_task_instance i
      on i.id = a.instance_id and i.store_id = a.store_id
    where a.id = p_assignment and a.store_id = p_store and i.category = 4 and (
      (a.assignee_type = 0 and public.cp_task_can_manage_person_internal(p_actor, p_store, a.user_id)) or
      (a.assignee_type = 1 and exists (
        select 1 from public.cp_task_team_recipient r where r.store_id = p_store and r.assignment_id = a.id
      ) and not exists (
        select 1 from public.cp_task_team_recipient r where r.store_id = p_store and r.assignment_id = a.id
          and not public.cp_task_can_manage_person_internal(p_actor, p_store, r.user_id)
      ))
    )
  );
$$;
revoke all on function public.cp_task_can_manage_assignment_internal(bigint, bigint, bigint) from public, anon, authenticated, service_role;

create function public.cp_assigned_task_manage_checked(
  p_actor bigint, p_store bigint, p_assignment bigint, p_operation text, p_target bigint, p_due_at timestamptz
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  task_assignment public.cp_task_assignment%rowtype;
  permission_key text;
  replacement_id bigint;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_submission, public.cp_task_team_recipient in share row exclusive mode;
  permission_key := case p_operation when 'cancel' then 'tasks.cancel' when 'exempt' then 'tasks.exempt'
    when 'reassign' then 'tasks.reassign' when 'deadline' then 'tasks.override_deadline' else null end;
  if permission_key is null or not public.cp_task_actor_has_permission_internal(p_actor, p_store, permission_key)
    or not public.cp_task_can_manage_assignment_internal(p_actor, p_store, p_assignment) then
    raise exception 'This task change is not authorized';
  end if;
  select * into task_assignment from public.cp_task_assignment
    where id = p_assignment and store_id = p_store for update;
  if not found or (task_assignment.status not in (1,2,4)
    and not (task_assignment.status = 3 and p_operation in ('cancel','exempt'))) then
    raise exception 'The task status changed; refresh and try again';
  end if;
  if p_operation = 'cancel' or p_operation = 'exempt' then
    update public.cp_task_submission set status = 3
      where assignment_id = p_assignment and status = 0;
    update public.cp_task_assignment set status = case when p_operation = 'cancel' then 8 else 6 end
      where id = p_assignment and store_id = p_store;
  elsif p_operation = 'deadline' then
    if p_due_at is null or p_due_at <= now() or (task_assignment.due_at is not null and p_due_at <= task_assignment.due_at) then
      raise exception 'Choose a later future deadline';
    end if;
    update public.cp_task_assignment set due_at = p_due_at where id = p_assignment and store_id = p_store;
  else
    if p_target is null then raise exception 'Choose an eligible replacement assignee'; end if;
    if task_assignment.assignee_type = 0 then
      if p_target = task_assignment.user_id or not public.cp_task_can_assign_person_internal(p_actor, p_store, p_target)
        or exists (select 1 from public.cp_task_assignment a where a.store_id = p_store
          and a.instance_id = task_assignment.instance_id and a.id <> p_assignment and a.status not in (6,8)
          and (a.user_id = p_target or exists (select 1 from public.cp_task_team_recipient r
            where r.assignment_id = a.id and r.user_id = p_target and r.exempted_at is null))) then
        raise exception 'Choose an eligible employee without another assignment for this task';
      end if;
      update public.cp_task_assignment set status = 8 where id = p_assignment and store_id = p_store;
      insert into public.cp_task_assignment(store_id, instance_id, assignee_type, user_id, status, assigned_by, due_at)
        values(p_store, task_assignment.instance_id, 0, p_target, 1, p_actor, task_assignment.due_at);
    elsif task_assignment.assignee_type = 1 then
      if p_target = task_assignment.team_id
        or not exists (select 1 from public.cp_team t where t.id = p_target and t.store_id = p_store and t.is_active is true)
        or not exists (select 1 from public.cp_team_user tm join public.cp_store_user m
            on m.store_id = tm.store_id and m.user_id = tm.user_id join public.cp_user u on u.id = tm.user_id
          where tm.team_id = p_target and tm.store_id = p_store and m.is_active is true and u.status = 1)
        or exists (select 1 from public.cp_team_user tm join public.cp_store_user m
            on m.store_id = tm.store_id and m.user_id = tm.user_id join public.cp_user u on u.id = tm.user_id
          where tm.team_id = p_target and tm.store_id = p_store and m.is_active is true and u.status = 1
            and (not public.cp_task_can_assign_person_internal(p_actor, p_store, tm.user_id)
              or exists (select 1 from public.cp_task_assignment a where a.instance_id = task_assignment.instance_id
                and a.store_id = p_store and a.id <> p_assignment and a.status not in (6,8)
                and (a.user_id = tm.user_id or exists (select 1 from public.cp_task_team_recipient r
                  where r.assignment_id = a.id and r.user_id = tm.user_id and r.exempted_at is null))))) then
        raise exception 'Choose an active team whose members are in scope without other assignments for this task';
      end if;
      update public.cp_task_assignment set status = 8 where id = p_assignment and store_id = p_store;
      insert into public.cp_task_assignment(store_id, instance_id, assignee_type, team_id, status, assigned_by, due_at)
        values(p_store, task_assignment.instance_id, 1, p_target, 1, p_actor, task_assignment.due_at)
        returning id into replacement_id;
      insert into public.cp_task_team_recipient(store_id, assignment_id, user_id)
        select p_store, replacement_id, tm.user_id from public.cp_team_user tm join public.cp_store_user m
          on m.store_id = tm.store_id and m.user_id = tm.user_id join public.cp_user u on u.id = tm.user_id
        where tm.team_id = p_target and tm.store_id = p_store and m.is_active is true and u.status = 1;
    else
      raise exception 'Only assigned employees or teams can be reassigned';
    end if;
  end if;
end;
$$;
revoke all on function public.cp_assigned_task_manage_checked(bigint, bigint, bigint, text, bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_manage_checked(bigint, bigint, bigint, text, bigint, timestamptz) to service_role;

create function public.cp_assigned_task_exempt_recipient_checked(
  p_actor bigint, p_store bigint, p_assignment bigint, p_target bigint
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  task_assignment public.cp_task_assignment%rowtype;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_submission, public.cp_task_team_recipient in share row exclusive mode;
  if not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.exempt')
    or not public.cp_task_can_manage_assignment_internal(p_actor, p_store, p_assignment) then
    raise exception 'Exempting this employee is not authorized';
  end if;
  select * into task_assignment from public.cp_task_assignment
    where id = p_assignment and store_id = p_store for update;
  if not found or task_assignment.assignee_type <> 1 or task_assignment.status not in (1,2,3,4) then
    raise exception 'The task status changed; refresh and try again';
  end if;
  update public.cp_task_team_recipient set exempted_at = now(), exempted_by = p_actor
    where assignment_id = p_assignment and store_id = p_store and user_id = p_target and exempted_at is null;
  if not found then raise exception 'That employee is not an eligible team recipient'; end if;
  update public.cp_task_submission set status = 3
    where assignment_id = p_assignment and submitted_by = p_target and status = 0;
  if not exists (
    select 1 from public.cp_task_team_recipient where assignment_id = p_assignment and exempted_at is null
  ) then
    update public.cp_task_submission set status = 3 where assignment_id = p_assignment and status = 0;
    update public.cp_task_assignment set status = 6 where id = p_assignment and store_id = p_store;
  elsif (task_assignment.status = 3 and not exists (
      select 1 from public.cp_task_submission where assignment_id = p_assignment and status = 0
    )) or (task_assignment.status = 2 and task_assignment.claimed_by = p_target)
    or (task_assignment.status = 4 and p_target = (
      select submitted_by from public.cp_task_submission where assignment_id = p_assignment and status = 2
      order by created_at desc, id desc limit 1
    )) then
    update public.cp_task_assignment set status = 1, claimed_by = null, claimed_at = null, submitted_at = null
      where id = p_assignment and store_id = p_store;
  end if;
end;
$$;
revoke all on function public.cp_assigned_task_exempt_recipient_checked(bigint, bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_exempt_recipient_checked(bigint, bigint, bigint, bigint) to service_role;

create function public.cp_assigned_task_cancel_checked(p_actor bigint, p_store bigint, p_instance bigint)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_submission, public.cp_task_team_recipient in share row exclusive mode;
  if not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.cancel')
    or not exists (select 1 from public.cp_task_instance i
      where i.id = p_instance and i.store_id = p_store and i.category = 4 and i.status = 0)
    or not exists (select 1 from public.cp_task_assignment a
      where a.instance_id = p_instance and a.store_id = p_store and a.status in (1,2,3,4))
    or exists (select 1 from public.cp_task_assignment a where a.instance_id = p_instance and a.store_id = p_store
      and not public.cp_task_can_manage_assignment_internal(p_actor, p_store, a.id)) then
    raise exception 'Cancelling this task is not authorized or it is no longer active';
  end if;
  update public.cp_task_submission s set status = 3 from public.cp_task_assignment a
    where s.assignment_id = a.id and a.instance_id = p_instance and a.store_id = p_store and s.status = 0;
  update public.cp_task_assignment set status = 8 where instance_id = p_instance and store_id = p_store and status in (1,2,3,4);
  update public.cp_task_instance set status = 2, closed_at = now() where id = p_instance and store_id = p_store;
end;
$$;
revoke all on function public.cp_assigned_task_cancel_checked(bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_cancel_checked(bigint, bigint, bigint) to service_role;

create function public.cp_assigned_task_edit_checked(
  p_actor bigint, p_store bigint, p_instance bigint, p_name text, p_description text, p_priority integer
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  task_instance public.cp_task_instance%rowtype;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission, public.cp_role_permission,
    public.cp_team, public.cp_team_user, public.cp_task, public.cp_task_instance, public.cp_task_assignment,
    public.cp_task_submission, public.cp_task_team_recipient in share row exclusive mode;
  if not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.edit') then
    raise exception 'Editing tasks is not authorized';
  end if;
  if p_name is null or length(trim(p_name)) not between 1 and 100 or p_description is null
    or length(p_description) > 10000 or p_priority is null or p_priority not between 0 and 3 then
    raise exception 'Enter valid task details';
  end if;
  select * into task_instance from public.cp_task_instance
    where id = p_instance and store_id = p_store and category = 4 for update;
  if not found or not exists (select 1 from public.cp_task_assignment a where a.store_id = p_store and a.instance_id = p_instance)
    or exists (select 1 from public.cp_task_assignment a where a.store_id = p_store and a.instance_id = p_instance
      and not public.cp_task_can_manage_assignment_internal(p_actor, p_store, a.id)) then
    raise exception 'This task is outside your management scope';
  end if;
  if task_instance.status <> 0 or exists (
    select 1 from public.cp_task_assignment a where a.store_id = p_store and a.instance_id = p_instance and a.status in (5,6,8)
  ) or exists (
    select 1 from public.cp_task_assignment a join public.cp_task_submission s on s.assignment_id = a.id
    where a.store_id = p_store and a.instance_id = p_instance
  ) then raise exception 'Tasks with submission history or closed assignments cannot be edited'; end if;
  update public.cp_task_instance set name = trim(p_name), description = p_description, priority = p_priority
    where id = p_instance and store_id = p_store;
  update public.cp_task set name = trim(p_name), description = p_description, priority = p_priority, updated_at = now()
    where id = task_instance.task_id and store_id = p_store;
end;
$$;
revoke all on function public.cp_assigned_task_edit_checked(bigint, bigint, bigint, text, text, integer) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_edit_checked(bigint, bigint, bigint, text, text, integer) to service_role;

create function public.cp_assigned_task_notifications_checked(p_actor bigint, p_store bigint)
returns table(my_count bigint, overdue_count bigint, approval_count bigint)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not exists (
    select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    where m.store_id = p_store and m.user_id = p_actor and m.is_active is true and u.status = 1
  ) then raise exception 'An active store membership is required'; end if;
  return query select counts.my_count, counts.overdue_count,
    (select count(*) from public.cp_task_submission s join public.cp_task_assignment a on a.id = s.assignment_id
      join public.cp_task_instance i on i.id = a.instance_id and i.store_id = a.store_id
      where a.store_id = p_store and i.category = 4 and a.status = 3 and s.status = 0
        and public.cp_task_can_approve_internal(p_actor, p_store, s.submitted_by))
  from (
    select count(*) as my_count, count(*) filter (where a.due_at is not null and a.due_at < now()) as overdue_count
    from public.cp_task_assignment a join public.cp_task_instance i on i.id = a.instance_id and i.store_id = a.store_id
    where a.store_id = p_store and i.category = 4 and a.status in (1,2,4)
      and public.cp_task_can_submit_internal(p_actor, p_store, a.id)
  ) counts;
end;
$$;
revoke all on function public.cp_assigned_task_notifications_checked(bigint, bigint) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_notifications_checked(bigint, bigint) to service_role;

commit;
