-- Employee mutations recheck authorization under the same locks as the write.
create or replace function public.cp_employee_check_target(
  p_actor_id bigint, p_store_id bigint, p_target_id bigint,
  p_permission text, p_allow_inactive_membership boolean default false
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_rank integer;
  actor_role bigint;
  target_rank integer;
  target_active boolean;
  in_scope boolean;
begin
  select r.rank, r.id into actor_rank, actor_role
  from public.cp_user u
  join public.cp_store_user m on m.user_id = u.id
  join public.cp_role r on r.id = m.role_id
  where u.id = p_actor_id and u.status = 1
    and m.store_id = p_store_id and m.is_active is true;
  if actor_rank is null or not exists (
    select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = actor_role and p.key = p_permission
  ) then raise exception 'Employee operation is not authorized'; end if;

  select r.rank, m.is_active into target_rank, target_active
  from public.cp_store_user m join public.cp_role r on r.id = m.role_id
  where m.user_id = p_target_id and m.store_id = p_store_id;
  if p_target_id = p_actor_id or target_rank is null or target_rank >= actor_rank
    or (not p_allow_inactive_membership and target_active is distinct from true) then
    raise exception 'Employee is outside your management scope';
  end if;

  if exists (
    select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = actor_role and p.key = 'employees.manage_all'
  ) then return; end if;

  with recursive reports(user_id, path) as (
    select m.user_id, array[p_actor_id, m.user_id]
    from public.cp_store_user m
    where m.store_id = p_store_id and m.leader_id = p_actor_id
      and (m.is_active is true or m.user_id = p_target_id)
    union all
    select m.user_id, reports.path || m.user_id
    from reports join public.cp_store_user m
      on m.store_id = p_store_id and m.leader_id = reports.user_id
    where not m.user_id = any(reports.path)
      and (m.is_active is true or m.user_id = p_target_id)
  )
  select exists (select 1 from reports where user_id = p_target_id) into in_scope;
  if not in_scope then raise exception 'Employee is outside your management scope'; end if;
end;
$$;
revoke all on function public.cp_employee_check_target(bigint, bigint, bigint, text, boolean)
  from public, anon, authenticated;

create or replace function public.cp_manage_employee_checked(
  p_actor_id bigint, p_store_id bigint, p_operation text,
  p_target_id bigint, p_data jsonb
) returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_rank integer;
  actor_role bigint;
  actor_global boolean;
  target_primary boolean;
  target_status smallint;
  new_role bigint;
  new_rank integer;
  new_leader bigint;
  target_id bigint;
  ids bigint[];
  permission_key text;
  username_value text;
  pin_value text;
  first_value text;
  last_value text;
  removes_permission_admin boolean := false;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role,
    public.cp_permission, public.cp_role_permission in share row exclusive mode;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'Invalid employee input'; end if;
  select r.rank, r.id, u.is_global_admin into actor_rank, actor_role, actor_global
  from public.cp_user u join public.cp_store_user m on m.user_id = u.id
  join public.cp_role r on r.id = m.role_id
  where u.id = p_actor_id and u.status = 1
    and m.store_id = p_store_id and m.is_active is true;
  if actor_rank is null then raise exception 'Employee operation is not authorized'; end if;

  if p_operation = 'create' then
    if p_target_id is not null then raise exception 'Invalid new employee'; end if;
    if not exists (
      select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
      where rp.role_id = actor_role and p.key = 'employees.create'
    ) then raise exception 'Employee operation is not authorized'; end if;
    username_value := trim(p_data ->> 'username');
    pin_value := p_data ->> 'pin';
    first_value := trim(p_data ->> 'first_name');
    last_value := trim(p_data ->> 'last_name');
    if username_value is null or length(username_value) not between 1 and 200
      or pin_value is null or length(pin_value) not between 1 and 200
      or first_value is null or length(first_value) not between 1 and 100
      or last_value is null or length(last_value) not between 1 and 100 then
      raise exception 'Invalid employee details';
    end if;
    if exists (select 1 from public.cp_user where lower(trim(username)) = lower(username_value)) then
      raise exception 'Username is already in use';
    end if;
    new_role := (p_data ->> 'role_id')::bigint;
    new_leader := nullif(p_data ->> 'leader_id', '')::bigint;
  else
    permission_key := case p_operation
      when 'edit' then 'employees.edit'
      when 'username' then 'employees.change_username'
      when 'pin' then 'employees.reset_pin'
      when 'role' then 'employees.assign_role'
      when 'leader' then 'employees.assign_leader'
      when 'bulk_leader' then 'employees.assign_leader'
      when 'deactivate_membership' then 'employees.deactivate'
      when 'reactivate_membership' then 'employees.reactivate'
      when 'deactivate_account' then 'employees.deactivate'
      when 'reactivate_account' then 'employees.reactivate'
      else null end;
    if permission_key is null then raise exception 'Invalid employee operation'; end if;
    if p_operation = 'bulk_leader' then
      if jsonb_typeof(p_data -> 'target_ids') is distinct from 'array' then raise exception 'Invalid employee selection'; end if;
      select array_agg(value::bigint) into ids from jsonb_array_elements_text(p_data -> 'target_ids') value;
      if coalesce(cardinality(ids), 0) not between 1 and 100
        or cardinality(ids) <> (select count(distinct value) from unnest(ids) value) then
        raise exception 'Invalid employee selection';
      end if;
      foreach target_id in array ids loop
        perform public.cp_employee_check_target(p_actor_id, p_store_id, target_id, permission_key, false);
      end loop;
    else
      if p_target_id is null then raise exception 'Employee is required'; end if;
      perform public.cp_employee_check_target(p_actor_id, p_store_id, p_target_id, permission_key,
        p_operation in ('reactivate_membership', 'leader'));
    end if;
    if p_operation in ('edit', 'username', 'pin', 'deactivate_account', 'reactivate_account') then
      select m.is_primary, u.status into target_primary, target_status
      from public.cp_store_user m join public.cp_user u on u.id = m.user_id
      where m.user_id = p_target_id and m.store_id = p_store_id;
      if not actor_global and target_primary is distinct from true then
        raise exception 'Account changes require the primary store or a global administrator';
      end if;
    end if;
    if p_operation in ('deactivate_membership', 'deactivate_account') then
      select exists (
        select 1 from public.cp_user u join public.cp_store_user m on m.user_id = u.id
        join public.cp_role_permission rp on rp.role_id = m.role_id
        join public.cp_permission p on p.id = rp.permission_id
        where u.id = p_target_id and u.status = 1 and u.is_global_admin
          and m.is_active is true and p.key = 'roles.manage_permissions'
          and (p_operation = 'deactivate_account' or m.store_id = p_store_id)
      ) into removes_permission_admin;
    end if;
    if p_operation = 'role' then new_role := (p_data ->> 'role_id')::bigint; end if;
    if p_operation in ('leader', 'bulk_leader') then new_leader := nullif(p_data ->> 'leader_id', '')::bigint; end if;
  end if;

  if p_operation in ('create', 'role') then
    if not exists (
      select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
      where rp.role_id = actor_role and p.key = 'employees.assign_role'
    ) then raise exception 'Role assignment is not authorized'; end if;
    select rank into new_rank from public.cp_role where id = new_role;
    if new_rank is null or new_rank >= actor_rank or exists (
      select 1 from public.cp_role_permission proposed where proposed.role_id = new_role
        and not exists (select 1 from public.cp_role_permission own
          where own.role_id = actor_role and own.permission_id = proposed.permission_id)
    ) then raise exception 'Cannot assign this role'; end if;
  end if;

  if p_operation = 'create' and new_leader is not null and not exists (
    select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = actor_role and p.key = 'employees.assign_leader'
  ) then raise exception 'Leader assignment is not authorized'; end if;
  if p_operation = 'create' and not exists (
    select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = actor_role and p.key = 'employees.manage_all'
  ) and new_leader is distinct from p_actor_id then
    if new_leader is null then raise exception 'New employee must report within your scope'; end if;
    -- The proposed leader must already be in the actor's reporting tree.
    with recursive reports(user_id, path) as (
      select m.user_id, array[p_actor_id, m.user_id] from public.cp_store_user m
      where m.store_id = p_store_id and m.leader_id = p_actor_id and m.is_active is true
      union all
      select m.user_id, reports.path || m.user_id from reports join public.cp_store_user m
        on m.store_id = p_store_id and m.leader_id = reports.user_id
      where m.is_active is true and not m.user_id = any(reports.path)
    )
    select exists (select 1 from reports where user_id = new_leader) into target_primary;
    if not target_primary then raise exception 'New employee must report within your scope'; end if;
  end if;
  if p_operation in ('create', 'leader', 'bulk_leader') and new_leader is not null and not exists (
    select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    where m.store_id = p_store_id and m.user_id = new_leader and m.is_active is true and u.status = 1
  ) then raise exception 'The leader must be an active member of the same store'; end if;

  case p_operation
    when 'create' then
      insert into public.cp_user (username, pin, first_name, last_name, hire_date, created_by, status)
      values (username_value, pin_value, first_value, last_value,
        nullif(p_data ->> 'hire_date', '')::timestamptz, p_actor_id, 1)
      returning id into target_id;
      insert into public.cp_store_user (user_id, store_id, role_id, leader_id, is_primary, is_active)
      values (target_id, p_store_id, new_role, new_leader, true, true);
      return target_id;
    when 'edit' then
      first_value := trim(p_data ->> 'first_name');
      last_value := trim(p_data ->> 'last_name');
      if first_value is null or length(first_value) not between 1 and 100
        or last_value is null or length(last_value) not between 1 and 100 then raise exception 'Invalid employee details'; end if;
      update public.cp_user set first_name = first_value, last_name = last_value,
        hire_date = nullif(p_data ->> 'hire_date', '')::timestamptz where id = p_target_id;
    when 'username' then
      username_value := trim(p_data ->> 'username');
      if username_value is null or length(username_value) not between 1 and 200 then raise exception 'Invalid username'; end if;
      if exists (select 1 from public.cp_user where id <> p_target_id and lower(trim(username)) = lower(username_value)) then
        raise exception 'Username is already in use';
      end if;
      update public.cp_user set username = username_value where id = p_target_id;
    when 'pin' then
      pin_value := p_data ->> 'pin';
      if pin_value is null or length(pin_value) not between 1 and 200 then raise exception 'Invalid PIN'; end if;
      update public.cp_user set pin = pin_value where id = p_target_id;
    when 'role' then
      update public.cp_store_user set role_id = new_role where user_id = p_target_id and store_id = p_store_id;
    when 'leader' then
      update public.cp_store_user set leader_id = new_leader where user_id = p_target_id and store_id = p_store_id;
    when 'bulk_leader' then
      update public.cp_store_user set leader_id = new_leader where user_id = any(ids) and store_id = p_store_id;
    when 'deactivate_membership' then
      if exists (select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
        where m.store_id = p_store_id and m.leader_id = p_target_id and m.is_active is true and u.status = 1) then
        raise exception 'Reassign active direct reports before deactivation';
      end if;
      update public.cp_store_user set is_active = false where user_id = p_target_id and store_id = p_store_id;
    when 'reactivate_membership' then
      if exists (
        select 1 from public.cp_store_user target
        where target.user_id = p_target_id and target.store_id = p_store_id and target.leader_id is not null
          and not exists (
            select 1 from public.cp_store_user leader join public.cp_user u on u.id = leader.user_id
            where leader.store_id = p_store_id and leader.user_id = target.leader_id
              and leader.is_active is true and u.status = 1
          )
      ) then raise exception 'Assign an active leader before reactivating this membership'; end if;
      update public.cp_store_user set is_active = true where user_id = p_target_id and store_id = p_store_id;
    when 'deactivate_account' then
      if target_status is distinct from 1 then raise exception 'Only active accounts can be deactivated'; end if;
      if exists (select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
        where m.leader_id = p_target_id and m.is_active is true and u.status = 1) then
        raise exception 'Reassign active direct reports in all stores before account deactivation';
      end if;
      update public.cp_user set status = 0 where id = p_target_id;
    when 'reactivate_account' then
      if target_status is distinct from 0 then raise exception 'Only inactive accounts can be reactivated'; end if;
      if exists (
        select 1 from public.cp_store_user target
        where target.user_id = p_target_id and target.is_active is true and target.leader_id is not null
          and not exists (
            select 1 from public.cp_store_user leader join public.cp_user u on u.id = leader.user_id
            where leader.store_id = target.store_id and leader.user_id = target.leader_id
              and leader.is_active is true and u.status = 1
          )
      ) then raise exception 'Assign an active leader before reactivating this account'; end if;
      update public.cp_user set status = 1 where id = p_target_id;
  end case;

  if removes_permission_admin and not exists (
    select 1 from public.cp_user u join public.cp_store_user m on m.user_id = u.id
    join public.cp_role_permission rp on rp.role_id = m.role_id
    join public.cp_permission p on p.id = rp.permission_id
    where u.status = 1 and u.is_global_admin and m.is_active is true and p.key = 'roles.manage_permissions'
  ) then raise exception 'Cannot remove the last permission administrator'; end if;
  return p_target_id;
end;
$$;
revoke all on function public.cp_manage_employee_checked(bigint, bigint, text, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.cp_manage_employee_checked(bigint, bigint, text, bigint, jsonb)
  to service_role;
