-- Training passwords are shared notes, separate from CrewPulse account PINs.
begin;

create table public.cp_training_login (
  user_id bigint primary key references public.cp_user(id),
  training_password text not null check (length(training_password) between 1 and 200)
);
revoke all on public.cp_training_login from public, anon, authenticated;
create trigger cp_block_browser_authorization_writes before insert or update or delete on public.cp_training_login
  for each row execute function public.cp_block_browser_authorization_writes();

create function public.cp_training_logins_read_checked(p_actor bigint, p_store bigint)
returns table(user_id bigint, username text, first_name text, last_name text, training_password text)
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not exists (
    select 1 from public.cp_user u join public.cp_store_user m on m.user_id = u.id
    where u.id = p_actor and u.status = 1 and m.store_id = p_store and m.is_active is true
  ) then raise exception 'An active store membership is required'; end if;
  return query
    select u.id, u.username, u.first_name, u.last_name, l.training_password
    from public.cp_store_user m join public.cp_user u on u.id = m.user_id
    left join public.cp_training_login l on l.user_id = u.id
    where m.store_id = p_store and m.is_active is true and u.status = 1
    order by u.last_name, u.first_name, u.id;
end;
$$;

create function public.cp_training_login_save_checked(p_actor bigint, p_store bigint, p_user bigint, p_password text)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  lock table public.cp_user, public.cp_store_user, public.cp_training_login in share row exclusive mode;
  if not exists (
    select 1 from public.cp_user u join public.cp_store_user m on m.user_id = u.id
    where u.id = p_actor and u.status = 1 and m.store_id = p_store and m.is_active is true
  ) or not exists (
    select 1 from public.cp_user u join public.cp_store_user m on m.user_id = u.id
    where u.id = p_user and u.status = 1 and m.store_id = p_store and m.is_active is true
  ) then raise exception 'An active shared store membership is required'; end if;
  if p_password is null or length(p_password) > 200 then raise exception 'Invalid training password'; end if;
  if p_password = '' then
    delete from public.cp_training_login where user_id = p_user;
  else
    insert into public.cp_training_login(user_id, training_password) values (p_user, p_password)
    on conflict (user_id) do update set training_password = excluded.training_password;
  end if;
end;
$$;
revoke all on function public.cp_training_logins_read_checked(bigint, bigint) from public, anon, authenticated;
revoke all on function public.cp_training_login_save_checked(bigint, bigint, bigint, text) from public, anon, authenticated;
grant execute on function public.cp_training_logins_read_checked(bigint, bigint) to service_role;
grant execute on function public.cp_training_login_save_checked(bigint, bigint, bigint, text) to service_role;
commit;
