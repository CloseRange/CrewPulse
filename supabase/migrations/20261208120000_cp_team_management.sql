-- Repair legacy teams without changing reporting relationships or account status.
lock table public.cp_user, public.cp_store_user, public.cp_team, public.cp_team_user
  in share row exclusive mode;

update public.cp_team t set is_active = false
where t.is_active is true and not exists (
  select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
  where m.store_id = t.store_id and m.user_id = t.leader_id
    and m.is_active is true and u.status = 1
);
insert into public.cp_team_user (team_id, store_id, user_id)
select t.id, t.store_id, t.leader_id from public.cp_team t
where t.is_active is true and not exists (
  select 1 from public.cp_team_user tm
  where tm.team_id = t.id and tm.store_id = t.store_id and tm.user_id = t.leader_id
);

revoke insert, update, delete, truncate on public.cp_team, public.cp_team_user
  from public, anon, authenticated;
do $$
declare column_record record;
begin
  for column_record in
    select table_name, column_name from information_schema.columns
    where table_schema = 'public' and table_name in ('cp_team', 'cp_team_user')
  loop
    execute format('revoke insert (%I), update (%I) on public.%I from public, anon, authenticated',
      column_record.column_name, column_record.column_name, column_record.table_name);
  end loop;
end $$;
create trigger cp_block_browser_authorization_writes before insert or update or delete on public.cp_team
  for each row execute function public.cp_block_browser_authorization_writes();
create trigger cp_block_browser_authorization_writes before insert or update or delete on public.cp_team_user
  for each row execute function public.cp_block_browser_authorization_writes();

-- These guards also protect writes outside the team RPC, including employee offboarding.
create or replace function public.cp_team_leader_guard() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  lock table public.cp_user, public.cp_store_user, public.cp_team, public.cp_team_user
    in share row exclusive mode;
  if tg_table_name = 'cp_team' then
    if new.is_active is true and not exists (
      select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
      where m.store_id = new.store_id and m.user_id = new.leader_id
        and m.is_active is true and u.status = 1
    ) then raise exception 'An active team requires an active leader in the same store'; end if;
    return new;
  elsif tg_table_name = 'cp_user' then
    if new.status is distinct from 1 and exists (
      select 1 from public.cp_team where leader_id = old.id and is_active is true
    ) then raise exception 'Reassign or deactivate active teams before deactivating their leader'; end if;
    return new;
  elsif tg_table_name = 'cp_store_user' then
    if (tg_op = 'DELETE' or new.is_active is distinct from true
      or new.user_id is distinct from old.user_id or new.store_id is distinct from old.store_id)
      and exists (select 1 from public.cp_team where leader_id = old.user_id
        and store_id = old.store_id and is_active is true) then
      raise exception 'Reassign or deactivate active teams before deactivating their leader';
    end if;
  elsif tg_table_name = 'cp_team_user' then
    if (tg_op = 'DELETE' or new.user_id is distinct from old.user_id
      or new.store_id is distinct from old.store_id or new.team_id is distinct from old.team_id)
      and exists (select 1 from public.cp_team where id = old.team_id and store_id = old.store_id
        and leader_id = old.user_id and is_active is true) then
      raise exception 'The leader cannot be removed from an active team';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.cp_team_add_leader_member() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.is_active is true then
    insert into public.cp_team_user (team_id, store_id, user_id)
    values (new.id, new.store_id, new.leader_id)
    on conflict (team_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

create trigger cp_team_leader_guard before insert or update on public.cp_team
  for each row execute function public.cp_team_leader_guard();
create trigger cp_team_add_leader_member after insert or update on public.cp_team
  for each row execute function public.cp_team_add_leader_member();
create trigger cp_team_user_leader_guard before update or delete on public.cp_team_user
  for each row execute function public.cp_team_leader_guard();
create trigger cp_team_store_leader_guard before update or delete on public.cp_store_user
  for each row execute function public.cp_team_leader_guard();
create trigger cp_team_account_leader_guard before update of status on public.cp_user
  for each row execute function public.cp_team_leader_guard();
revoke all on function public.cp_team_leader_guard() from public, anon, authenticated;
revoke all on function public.cp_team_add_leader_member() from public, anon, authenticated;

create or replace function public.cp_team_check_person(
  p_actor_id bigint, p_store_id bigint, p_person_id bigint, p_actor_rank integer, p_manage_all boolean,
  p_allow_inactive boolean default false
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare person_rank integer; in_scope boolean;
begin
  select r.rank into person_rank
  from public.cp_store_user m join public.cp_user u on u.id = m.user_id
  join public.cp_role r on r.id = m.role_id
  where m.store_id = p_store_id and m.user_id = p_person_id
    and (p_allow_inactive or (m.is_active is true and u.status = 1));
  if person_rank is null then
    raise exception 'Employee must have an eligible store membership and active account when required';
  end if;
  if p_person_id = p_actor_id then return; end if;
  if person_rank >= p_actor_rank then raise exception 'Employee is outside your management scope or rank'; end if;
  if p_manage_all then return; end if;
  with recursive reports(user_id, path) as (
    select m.user_id, array[p_actor_id, m.user_id]
    from public.cp_store_user m where m.store_id = p_store_id
      and m.leader_id = p_actor_id and (m.is_active is true or (p_allow_inactive and m.user_id = p_person_id))
    union all
    select m.user_id, reports.path || m.user_id
    from reports join public.cp_store_user m on m.store_id = p_store_id and m.leader_id = reports.user_id
    where (m.is_active is true or (p_allow_inactive and m.user_id = p_person_id)) and not m.user_id = any(reports.path)
  )
  select exists (select 1 from reports where user_id = p_person_id) into in_scope;
  if not in_scope then raise exception 'Employee is outside your management scope or rank'; end if;
end;
$$;
revoke all on function public.cp_team_check_person(bigint, bigint, bigint, integer, boolean, boolean)
  from public, anon, authenticated;

create or replace function public.cp_manage_team_checked(
  p_actor_id bigint, p_store_id bigint, p_operation text, p_team_id bigint, p_data jsonb
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  actor_rank integer; actor_role bigint; manage_all boolean; permission_key text;
  current_leader bigint; current_icon text; current_color text; team_active boolean; proposed_leader bigint; result_team_id bigint; person_id bigint;
  ids bigint[]; name_value text; description_value text; color_value text; icon_value text;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission,
    public.cp_role_permission, public.cp_team, public.cp_team_user in share row exclusive mode;
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid team input'; end if;
  permission_key := case p_operation
    when 'create' then 'teams.create' when 'edit' then 'teams.edit'
    when 'deactivate' then 'teams.deactivate' when 'assign_leader' then 'teams.assign_leader'
    when 'add_members' then 'teams.manage_members' when 'remove_members' then 'teams.manage_members'
    when 'add_direct_reports' then 'teams.manage_members' else null end;
  if permission_key is null then raise exception 'Invalid team operation'; end if;
  select r.rank, r.id into actor_rank, actor_role
  from public.cp_user u join public.cp_store_user m on m.user_id = u.id
  join public.cp_role r on r.id = m.role_id
  where u.id = p_actor_id and u.status = 1 and m.store_id = p_store_id and m.is_active is true;
  if actor_rank is null or not exists (
    select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = actor_role and p.key = permission_key
  ) then raise exception 'Team operation is not authorized'; end if;
  select exists (select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = actor_role and p.key = 'employees.manage_all') into manage_all;

  if p_operation = 'create' then
    if p_team_id is not null then raise exception 'Invalid new team'; end if;
  else
    select t.leader_id, t.icon, t.color, t.is_active into current_leader, current_icon, current_color, team_active
    from public.cp_team t where t.id = p_team_id and t.store_id = p_store_id;
    if current_leader is null or (team_active is not true and not (
      p_operation = 'assign_leader' and not exists (
        select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
        where m.user_id = current_leader and m.store_id = p_store_id and m.is_active is true and u.status = 1
      )
    )) then raise exception 'Active team not found in the selected store'; end if;
    perform public.cp_team_check_person(p_actor_id, p_store_id, current_leader, actor_rank, manage_all,
      p_operation = 'assign_leader');
  end if;
  if p_operation in ('create', 'assign_leader') then
    proposed_leader := nullif(p_data ->> 'leader_id', '')::bigint;
    if proposed_leader is null or proposed_leader <= 0 then raise exception 'Choose a valid team leader'; end if;
    perform public.cp_team_check_person(p_actor_id, p_store_id, proposed_leader, actor_rank, manage_all);
  end if;
  if p_operation in ('create', 'edit') then
    name_value := trim(p_data ->> 'name');
    description_value := trim(p_data ->> 'description');
    color_value := p_data ->> 'color';
    icon_value := p_data ->> 'icon';
    if name_value is null or length(name_value) not between 1 and 100
      or description_value is null or length(description_value) > 500
      or (coalesce(color_value ~ '^#[0-9A-Fa-f]{6}$', false) is false and not (
        p_operation = 'edit' and color_value is not distinct from current_color))
      or (coalesce(icon_value in ('users', 'star', 'shield', 'target',
        'flag', 'award', 'heart', 'sparkles', 'zap'), false) is false and not (
          p_operation = 'edit' and icon_value is not distinct from current_icon)) then
      raise exception 'Enter a valid team name, description, color (#RRGGBB), and Lucide icon identifier';
    end if;
    if exists (select 1 from public.cp_team t where t.store_id = p_store_id
      and t.name = name_value and t.id is distinct from p_team_id) then
      raise exception 'A team with this name already exists in the selected store';
    end if;
  end if;
  if p_operation in ('add_members', 'remove_members') then
    if jsonb_typeof(p_data -> 'user_ids') is distinct from 'array' then raise exception 'Choose valid team members'; end if;
    select array_agg(value::bigint) into ids from jsonb_array_elements_text(p_data -> 'user_ids') value;
    if coalesce(cardinality(ids), 0) not between 1 and 100 or array_position(ids, null) is not null
      or exists (select 1 from unnest(ids) i where i <= 0)
      or cardinality(ids) <> (select count(distinct i) from unnest(ids) i) then
      raise exception 'Choose 1 to 100 distinct team members';
    end if;
  elsif p_operation = 'add_direct_reports' then
    select coalesce(array_agg(m.user_id), array[]::bigint[]) into ids
    from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    where m.store_id = p_store_id and m.leader_id = current_leader and m.is_active is true and u.status = 1
      and not exists (select 1 from public.cp_team_user tm where tm.team_id = p_team_id and tm.user_id = m.user_id);
  end if;
  if ids is not null then
    foreach person_id in array ids loop
      perform public.cp_team_check_person(p_actor_id, p_store_id, person_id, actor_rank, manage_all,
        p_operation = 'remove_members');
      if p_operation = 'remove_members' and person_id = current_leader then
        raise exception 'The leader cannot be removed from an active team';
      end if;
    end loop;
  end if;
  case p_operation
    when 'create' then
      insert into public.cp_team (store_id, leader_id, name, description, color, icon, is_active)
      values (p_store_id, proposed_leader, name_value, description_value, color_value, icon_value, true)
      returning id into result_team_id;
    when 'edit' then
      update public.cp_team set name = name_value, description = description_value, color = color_value, icon = icon_value where id = p_team_id;
      result_team_id := p_team_id;
    when 'deactivate' then
      update public.cp_team set is_active = false where id = p_team_id;
      result_team_id := p_team_id;
    when 'assign_leader' then
      update public.cp_team set leader_id = proposed_leader where id = p_team_id;
      insert into public.cp_team_user (team_id, store_id, user_id)
      values (p_team_id, p_store_id, proposed_leader) on conflict (team_id, user_id) do nothing;
      result_team_id := p_team_id;
    when 'remove_members' then
      delete from public.cp_team_user where team_id = p_team_id and store_id = p_store_id and user_id = any(ids);
      result_team_id := p_team_id;
    else
      insert into public.cp_team_user (team_id, store_id, user_id)
      select p_team_id, p_store_id, i from unnest(ids) i
      on conflict (team_id, user_id) do nothing;
      result_team_id := p_team_id;
  end case;
  return result_team_id;
end;
$$;
revoke all on function public.cp_manage_team_checked(bigint, bigint, text, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.cp_manage_team_checked(bigint, bigint, text, bigint, jsonb) to service_role;
