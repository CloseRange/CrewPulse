-- Extend team icon choices without changing team authorization.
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
      or (coalesce(icon_value in (
        'accessibility', 'activity', 'amphora', 'angry', 'annoyed', 'arrow-big-left', 'arrow-big-right', 'banana',
        'beef', 'biceps-flexed', 'bird', 'bone', 'book-open', 'book-user', 'bow-arrow', 'brain',
        'bug-off', 'bug', 'camera', 'cannabis', 'castle', 'cat', 'chart-bar', 'chart-column',
        'chart-line', 'chess-king', 'chess-queen', 'club', 'diamond', 'dog', 'dumbbell', 'ear',
        'ellipis', 'ellipsis', 'fan', 'fence', 'fingerprint-pattern', 'fish-symbol', 'fish', 'flag-triangle-right',
        'flame-kindling', 'flower-2', 'footprints', 'frown', 'funnel', 'gem', 'ghost', 'git-compare',
        'heart-crack', 'heart-minus', 'heart-plus', 'heart-pulse', 'heart', 'hourglass', 'house', 'info',
        'laugh', 'layers', 'layout-arrow-right', 'log-out', 'mail-open', 'mail', 'map-pin-check-inside', 'map-pin',
        'mars-stroke', 'mars', 'meh', 'milestone', 'mountain', 'music-2', 'music-4', 'music',
        'navigation', 'nfc', 'origami', 'package', 'palette', 'panda', 'paw-print', 'pencil-ruler',
        'pencil', 'pin', 'plus', 'puzzle', 'rabbit', 'rat', 'rose', 'scan-barcode',
        'scroll-text', 'scroll', 'settings', 'ship-wheel', 'shirt', 'shrub', 'signpost-big', 'skull',
        'smile', 'snail', 'sprout', 'squirrel', 'star (1)', 'star', 'store', 'sword',
        'swords', 'syringe', 'tent', 'thumbs-down', 'thumbs-up', 'toolbox', 'transgender', 'trash-2',
        'trophy', 'turtle', 'user', 'utensils', 'vault', 'venetian-mask', 'venus-and-mars', 'venus',
        'volleyball', 'volume-2', 'volume-x', 'volume', 'waves-horizontal', 'waypoints', 'worm', 'wrench',
        'zap', 'zodiac-cancer', 'users', 'shield', 'target', 'flag', 'award', 'sparkles'),
        false) is false and not (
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
