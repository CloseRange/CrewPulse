-- Store creation and transfers use the existing global-admin and role permissions.
begin;

revoke insert on public.cp_store from public, anon, authenticated;
do $$
declare column_name text;
begin
  for column_name in select c.column_name from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'cp_store'
  loop
    execute format('revoke insert (%I) on public.cp_store from public, anon, authenticated', column_name);
  end loop;
end $$;
create trigger cp_block_browser_store_creation before insert on public.cp_store
  for each row execute function public.cp_block_browser_authorization_writes();

insert into public.cp_permission(key, name, description, category)
values ('stores.manage_memberships', 'Manage store memberships', 'Transfer manageable employees between stores', 'stores')
on conflict (key) do nothing;

insert into public.cp_role_permission(role_id, permission_id)
select r.id, p.id from public.cp_role r cross join public.cp_permission p
where lower(trim(r.name)) in ('gm', 'general manager') and p.key = 'stores.manage_memberships'
on conflict (role_id, permission_id) do nothing;

create function public.cp_create_store_checked(p_actor bigint, p_store bigint, p_name text, p_number text, p_address text)
returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare actor_role bigint; result_id bigint;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_store in share row exclusive mode;
  select m.role_id into actor_role from public.cp_user u
  join public.cp_store_user m on m.user_id = u.id
  where u.id = p_actor and u.status = 1 and u.is_global_admin
    and m.store_id = p_store and m.is_active is true;
  if actor_role is null then raise exception 'Store creation is not authorized'; end if;
  p_name := trim(p_name); p_number := nullif(trim(p_number), ''); p_address := nullif(trim(p_address), '');
  if p_name is null or length(p_name) not between 1 and 100
    or length(p_number) > 40 or length(p_address) > 500 then raise exception 'Invalid store details'; end if;
  if p_number is not null and exists (select 1 from public.cp_store where lower(trim(number)) = lower(p_number)) then
    raise exception 'Store number is already in use';
  end if;
  insert into public.cp_store(name, number, address, buisness_day_end)
  values (p_name, p_number, p_address, '05:00') returning id into result_id;
  insert into public.cp_store_user(user_id, store_id, role_id, leader_id, is_primary, is_active)
  values (p_actor, result_id, actor_role, null, false, true);
  return result_id;
end;
$$;
revoke all on function public.cp_create_store_checked(bigint, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.cp_create_store_checked(bigint, bigint, text, text, text) to service_role;

create function public.cp_transfer_employee_checked(p_actor bigint, p_source bigint, p_target bigint, p_destination bigint, p_role bigint)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare actor_role bigint; actor_rank integer; new_rank integer; was_primary boolean; was_admin boolean;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_team, public.cp_team_user,
    public.cp_store, public.cp_role, public.cp_permission, public.cp_role_permission in share row exclusive mode;
  perform public.cp_employee_check_target(p_actor, p_source, p_target, 'stores.manage_memberships', false);
  select m.role_id, r.rank into actor_role, actor_rank from public.cp_store_user m
  join public.cp_role r on r.id = m.role_id where m.user_id = p_actor and m.store_id = p_source;
  if p_destination is null or p_destination = p_source or not exists (select 1 from public.cp_store where id = p_destination)
    then raise exception 'Choose a different destination store'; end if;
  if not exists (select 1 from public.cp_user where id = p_target and status = 1)
    then raise exception 'Only active employees can be transferred'; end if;
  if exists (select 1 from public.cp_store_user where user_id = p_target and store_id = p_destination and is_active is true)
    then raise exception 'Employee already has access to the destination store'; end if;
  select rank into new_rank from public.cp_role where id = p_role;
  if new_rank is null or new_rank >= actor_rank or exists (
    select 1 from public.cp_role_permission proposed where proposed.role_id = p_role
    and not exists (select 1 from public.cp_role_permission own
      where own.role_id = actor_role and own.permission_id = proposed.permission_id)
  ) then raise exception 'Cannot assign this role'; end if;
  if exists (select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    where m.store_id = p_source and m.leader_id = p_target and m.is_active is true and u.status = 1)
    then raise exception 'Reassign active direct reports before transfer'; end if;
  if exists (select 1 from public.cp_team where store_id = p_source and leader_id = p_target and is_active is true)
    then raise exception 'Reassign or deactivate active teams before transferring their leader'; end if;
  if exists (select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    where m.store_id = p_destination and m.leader_id = p_target and m.is_active is true and u.status = 1)
    then raise exception 'Resolve existing destination reporting relationships before transfer'; end if;
  select exists (select 1 from public.cp_user u join public.cp_store_user m on m.user_id = u.id
    join public.cp_role_permission rp on rp.role_id = m.role_id
    join public.cp_permission p on p.id = rp.permission_id
    where u.id = p_target and u.is_global_admin and m.store_id = p_source
      and m.is_active is true and p.key = 'roles.manage_permissions') into was_admin;
  select is_primary is true into was_primary from public.cp_store_user where user_id = p_target and store_id = p_source;
  update public.cp_store_user set is_active = false, is_primary = false where user_id = p_target and store_id = p_source;
  insert into public.cp_store_user(user_id, store_id, role_id, leader_id, is_primary, is_active)
  values (p_target, p_destination, p_role, null, was_primary, true)
  on conflict (user_id, store_id) do update set role_id = excluded.role_id, leader_id = null,
    is_primary = excluded.is_primary, is_active = true;
  if was_admin and not exists (
    select 1 from public.cp_user u join public.cp_store_user m on m.user_id = u.id
    join public.cp_role_permission rp on rp.role_id = m.role_id
    join public.cp_permission p on p.id = rp.permission_id
    where u.status = 1 and u.is_global_admin and m.is_active is true and p.key = 'roles.manage_permissions'
  ) then raise exception 'Cannot remove the last permission administrator'; end if;
end;
$$;
revoke all on function public.cp_transfer_employee_checked(bigint, bigint, bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.cp_transfer_employee_checked(bigint, bigint, bigint, bigint, bigint) to service_role;
commit;
