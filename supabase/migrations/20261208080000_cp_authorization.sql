alter table public.cp_user
  add column if not exists is_global_admin boolean not null default false;
update public.cp_user set is_global_admin = false where is_global_admin is null;
alter table public.cp_user
  alter column is_global_admin set default false,
  alter column is_global_admin set not null;

-- These tables are accessed by the server, not directly by browser roles.
revoke all on public.cp_user, public.cp_store_user, public.cp_role,
  public.cp_permission, public.cp_role_permission from public, anon, authenticated;
grant select on public.cp_user, public.cp_store_user, public.cp_role,
  public.cp_permission, public.cp_role_permission to service_role;

do $$
declare
  column_record record;
  function_record record;
begin
  for column_record in
    select table_name, column_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name in ('cp_user', 'cp_store_user', 'cp_role', 'cp_permission', 'cp_role_permission')
  loop
    execute format('revoke all (%I) on public.%I from public, anon, authenticated',
      column_record.column_name, column_record.table_name);
  end loop;

  for function_record in
    select p.oid::regprocedure as signature
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('cp_grant_permissions', 'cp_seed_permissions',
        'cp_seed_default_role_permissions', 'cp_seed_employees')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', function_record.signature);
  end loop;
end $$;

create or replace function public.cp_block_browser_authorization_writes()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  request_role text;
begin
  request_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    nullif(current_setting('role', true), 'none')
  );
  if request_role in ('anon', 'authenticated') then
    raise exception 'Browser roles cannot modify authorization tables';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['cp_user', 'cp_store_user', 'cp_role', 'cp_permission', 'cp_role_permission']
  loop
    execute format('drop trigger if exists cp_block_browser_authorization_writes on public.%I', table_name);
    execute format(
      'create trigger cp_block_browser_authorization_writes before insert or update or delete on public.%I for each row execute function public.cp_block_browser_authorization_writes()',
      table_name
    );
  end loop;
end $$;
revoke all on function public.cp_block_browser_authorization_writes() from public, anon, authenticated;

create or replace function public.cp_check_reporting_cycle()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  has_cycle boolean;
begin
  if new.leader_id is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('cp-store-hierarchy:' || new.store_id::text, 0));
  if new.leader_id = new.user_id then
    raise exception 'A user cannot report to themselves';
  end if;
  if not exists (
    select 1 from public.cp_store_user m
    join public.cp_user u on u.id = m.user_id
    where m.store_id = new.store_id and m.user_id = new.leader_id
      and m.is_active is true and u.status = 1
  ) then
    raise exception 'The leader must be an active member of the same store';
  end if;
  with recursive leaders(user_id, leader_id, path, cycle) as (
    select m.user_id, m.leader_id, array[m.user_id], false
    from public.cp_store_user m
    where m.store_id = new.store_id and m.user_id = new.leader_id
    union all
    select m.user_id, m.leader_id, l.path || m.user_id, m.user_id = any(l.path)
    from leaders l
    join public.cp_store_user m on m.store_id = new.store_id and m.user_id = l.leader_id
    where not l.cycle
  )
  select coalesce(bool_or(user_id = new.user_id or cycle), false) into has_cycle from leaders;
  if has_cycle then raise exception 'Circular reporting relationships are not allowed'; end if;
  return new;
end;
$$;

drop trigger if exists cp_check_reporting_cycle on public.cp_store_user;
create trigger cp_check_reporting_cycle
before insert or update of user_id, store_id, leader_id on public.cp_store_user
for each row execute function public.cp_check_reporting_cycle();
revoke all on function public.cp_check_reporting_cycle() from public, anon, authenticated;

create or replace function public.cp_replace_role_permissions_checked(
  p_actor_id bigint,
  p_store_id bigint,
  p_role_id bigint,
  p_permission_ids bigint[]
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_rank integer;
  target_rank integer;
  requested_count integer;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role,
    public.cp_permission, public.cp_role_permission in share row exclusive mode;

  select r.rank into actor_rank
  from public.cp_user u
  join public.cp_store_user m on m.user_id = u.id
  join public.cp_role r on r.id = m.role_id
  where u.id = p_actor_id and u.status = 1 and u.is_global_admin
    and m.store_id = p_store_id and m.is_active is true
    and exists (
      select 1 from public.cp_role_permission rp
      join public.cp_permission p on p.id = rp.permission_id
      where rp.role_id = r.id and p.key = 'roles.manage_permissions'
    );
  if actor_rank is null then
    raise exception 'Global permission management is not authorized';
  end if;

  select rank into target_rank from public.cp_role where id = p_role_id;
  if target_rank is null or target_rank >= actor_rank or exists (
    select 1 from public.cp_store_user
    where user_id = p_actor_id and role_id = p_role_id and is_active is true
  ) then
    raise exception 'Cannot modify this role';
  end if;

  if p_permission_ids is null then
    raise exception 'Permission selection is required';
  end if;
  select count(distinct value) into requested_count from unnest(p_permission_ids) value;
  if requested_count <> cardinality(p_permission_ids) or requested_count <> (
    select count(*) from public.cp_permission where id = any(p_permission_ids)
  ) then
    raise exception 'Invalid permission selection';
  end if;

  if exists (
    select 1 from public.cp_permission p
    where p.id = any(p_permission_ids)
      and not exists (select 1 from public.cp_role_permission existing
        where existing.role_id = p_role_id and existing.permission_id = p.id)
      and not exists (
        select 1 from public.cp_store_user m
        join public.cp_role_permission own on own.role_id = m.role_id
        where m.user_id = p_actor_id and m.store_id = p_store_id
          and m.is_active is true and own.permission_id = p.id
      )
  ) then
    raise exception 'Cannot grant a permission the actor does not possess';
  end if;

  delete from public.cp_role_permission
  where role_id = p_role_id and not (permission_id = any(p_permission_ids));
  insert into public.cp_role_permission (role_id, permission_id)
  select p_role_id, value from unnest(p_permission_ids) value
  on conflict (role_id, permission_id) do nothing;

  if not exists (
    select 1 from public.cp_user u
    join public.cp_store_user m on m.user_id = u.id
    join public.cp_role_permission rp on rp.role_id = m.role_id
    join public.cp_permission p on p.id = rp.permission_id
    where u.status = 1 and u.is_global_admin and m.is_active is true
      and p.key = 'roles.manage_permissions'
  ) then
    raise exception 'Cannot remove the last permission administrator';
  end if;
end;
$$;

revoke all on function public.cp_replace_role_permissions_checked(bigint, bigint, bigint, bigint[])
  from public, anon, authenticated;
grant execute on function public.cp_replace_role_permissions_checked(bigint, bigint, bigint, bigint[])
  to service_role;

create or replace function public.cp_manage_role_checked(
  p_actor_id bigint,
  p_store_id bigint,
  p_operation text,
  p_role_id bigint,
  p_name text,
  p_rank integer
) returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_rank integer;
  actor_role_id bigint;
  target_rank integer;
  result_id bigint;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role,
    public.cp_permission, public.cp_role_permission in share row exclusive mode;
  if p_operation is null or p_operation not in ('create', 'edit', 'delete') then
    raise exception 'Invalid role operation';
  end if;
  select r.rank, r.id into actor_rank, actor_role_id
  from public.cp_user u
  join public.cp_store_user m on m.user_id = u.id
  join public.cp_role r on r.id = m.role_id
  where u.id = p_actor_id and u.status = 1 and u.is_global_admin
    and m.store_id = p_store_id and m.is_active is true
    and exists (
      select 1 from public.cp_role_permission rp
      join public.cp_permission p on p.id = rp.permission_id
      where rp.role_id = r.id and p.key = 'roles.' || p_operation
    );
  if actor_rank is null then raise exception 'Global role management is not authorized'; end if;

  if p_operation <> 'delete' and (
    p_name is null or length(trim(p_name)) not between 1 and 80
      or p_rank is null or p_rank < 0 or p_rank >= actor_rank
  ) then
    raise exception 'Invalid role name or rank';
  end if;
  if p_operation <> 'delete' and exists (
    select 1 from public.cp_role
    where lower(trim(name)) = lower(trim(p_name)) and id is distinct from p_role_id
  ) then
    raise exception 'A role with that name already exists';
  end if;

  if p_operation = 'create' then
    if p_role_id is not null then raise exception 'A new role cannot have an existing id'; end if;
    insert into public.cp_role (name, rank) values (trim(p_name), p_rank) returning id into result_id;
    return result_id;
  end if;

  select rank into target_rank from public.cp_role where id = p_role_id;
  if target_rank is null or target_rank >= actor_rank or exists (
    select 1 from public.cp_store_user
    where user_id = p_actor_id and role_id = p_role_id and is_active is true
  ) then
    raise exception 'Cannot modify this role';
  end if;
  if exists (
    select 1 from public.cp_role_permission target
    where target.role_id = p_role_id and not exists (
      select 1 from public.cp_role_permission own
      where own.role_id = actor_role_id and own.permission_id = target.permission_id
    )
  ) then
    raise exception 'Cannot manage a role with permissions the actor does not possess';
  end if;
  if p_operation = 'edit' then
    update public.cp_role set name = trim(p_name), rank = p_rank where id = p_role_id;
  else
    if exists (select 1 from public.cp_store_user where role_id = p_role_id) then
      raise exception 'Cannot delete a role assigned to an employee';
    end if;
    delete from public.cp_role_permission where role_id = p_role_id;
    delete from public.cp_role where id = p_role_id;
  end if;
  return p_role_id;
end;
$$;

revoke all on function public.cp_manage_role_checked(bigint, bigint, text, bigint, text, integer)
  from public, anon, authenticated;
grant execute on function public.cp_manage_role_checked(bigint, bigint, text, bigint, text, integer)
  to service_role;
