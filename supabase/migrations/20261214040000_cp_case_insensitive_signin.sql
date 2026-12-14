-- Match usernames without regard to case while keeping PINs exact.
begin;

create index if not exists cp_user_username_lower_idx on public.cp_user (lower(username));

create function public.cp_sign_in_checked(p_username text, p_pin text)
returns table(id bigint, status smallint)
language sql security invoker set search_path = pg_catalog, public as $$
  select u.id, u.status
  from public.cp_user u
  where lower(u.username) = lower(p_username)
    and u.pin collate "C" = p_pin collate "C"
    and not exists (
      select 1 from public.cp_user other
      where other.id <> u.id and lower(other.username) = lower(p_username)
    )
  limit 2;
$$;
revoke all on function public.cp_sign_in_checked(text, text) from public, anon, authenticated;
grant execute on function public.cp_sign_in_checked(text, text) to service_role;
commit;
