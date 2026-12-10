-- Remove inactive employees from teams without changing historical training records.
lock table public.cp_user, public.cp_store_user, public.cp_team, public.cp_team_user
  in share row exclusive mode;

delete from public.cp_team_user tm
where not exists (
  select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
  where m.store_id = tm.store_id and m.user_id = tm.user_id
    and m.is_active is true and u.status = 1
);

create function public.cp_remove_inactive_team_memberships() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if tg_table_name = 'cp_user' then
    if new.status is distinct from 1 then
      delete from public.cp_team_user where user_id = old.id;
    end if;
  elsif tg_op = 'DELETE' then
    delete from public.cp_team_user where user_id = old.user_id and store_id = old.store_id;
    return old;
  elsif new.is_active is distinct from true or new.user_id is distinct from old.user_id
    or new.store_id is distinct from old.store_id then
    delete from public.cp_team_user where user_id = old.user_id and store_id = old.store_id;
  end if;
  return new;
end;
$$;

create trigger cp_remove_inactive_team_memberships
  before update of is_active, user_id, store_id or delete on public.cp_store_user
  for each row execute function public.cp_remove_inactive_team_memberships();
create trigger cp_remove_inactive_team_memberships
  after update of status on public.cp_user
  for each row execute function public.cp_remove_inactive_team_memberships();
revoke all on function public.cp_remove_inactive_team_memberships() from public, anon, authenticated;

create function public.cp_require_active_team_member() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  lock table public.cp_user, public.cp_store_user, public.cp_team, public.cp_team_user
    in share row exclusive mode;
  if not exists (
    select 1 from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    where m.store_id = new.store_id and m.user_id = new.user_id
      and m.is_active is true and u.status = 1
  ) then raise exception 'Team members must have an active account and store membership'; end if;
  return new;
end;
$$;
create trigger cp_require_active_team_member before insert or update on public.cp_team_user
  for each row execute function public.cp_require_active_team_member();
revoke all on function public.cp_require_active_team_member() from public, anon, authenticated;
