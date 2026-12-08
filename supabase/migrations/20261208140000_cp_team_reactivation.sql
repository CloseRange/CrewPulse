create or replace function public.cp_reactivate_team_checked(
  p_actor_id bigint, p_store_id bigint, p_team_id bigint
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  actor_rank integer; actor_role bigint; manage_all boolean; leader bigint; team_active boolean;
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission,
    public.cp_role_permission, public.cp_team, public.cp_team_user in share row exclusive mode;
  select r.rank, r.id into actor_rank, actor_role
  from public.cp_user u join public.cp_store_user m on m.user_id = u.id
  join public.cp_role r on r.id = m.role_id
  where u.id = p_actor_id and u.status = 1 and m.store_id = p_store_id and m.is_active is true;
  if actor_rank is null or not exists (
    select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = actor_role and p.key = 'teams.deactivate'
  ) then raise exception 'Team operation is not authorized'; end if;
  select exists (
    select 1 from public.cp_role_permission rp join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = actor_role and p.key = 'employees.manage_all'
  ) into manage_all;
  select t.leader_id, t.is_active into leader, team_active
  from public.cp_team t where t.id = p_team_id and t.store_id = p_store_id;
  if leader is null or team_active is distinct from false then
    raise exception 'Inactive team not found in the selected store';
  end if;
  perform public.cp_team_check_person(p_actor_id, p_store_id, leader, actor_rank, manage_all);
  update public.cp_team set is_active = true where id = p_team_id and store_id = p_store_id;
  return p_team_id;
end;
$$;
revoke all on function public.cp_reactivate_team_checked(bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.cp_reactivate_team_checked(bigint, bigint, bigint) to service_role;
