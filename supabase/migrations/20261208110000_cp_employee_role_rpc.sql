create or replace function public.cp_manage_employee_role_checked(
  p_actor_id bigint, p_store_id bigint, p_operation text,
  p_target_id bigint, p_data jsonb
) returns bigint
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if p_operation is null or p_operation not in ('role', 'bulk_role') then
    raise exception 'Invalid employee role operation';
  end if;
  return public.cp_manage_employee_checked(p_actor_id, p_store_id, p_operation, p_target_id, p_data);
end;
$$;
revoke all on function public.cp_manage_employee_role_checked(bigint, bigint, text, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.cp_manage_employee_role_checked(bigint, bigint, text, bigint, jsonb)
  to service_role;
