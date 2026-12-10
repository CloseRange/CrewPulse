create function public.cp_training_trainer_reopen_checked(p_actor bigint, p_store bigint, p_assignment bigint)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_training_assignment,
    public.cp_training_event in share row exclusive mode;
  perform public.cp_training_actor(p_actor, p_store, false);
  update public.cp_training_assignment set status='available', conducted_at=null
  where id=p_assignment and store_id=p_store and trainer_id=p_actor and user_id<>p_actor
    and status='disputed';
  if not found then raise exception 'Training dispute is not assigned to you or its status changed'; end if;
  insert into public.cp_training_event(assignment_id,actor_id,operation)
  values(p_assignment,p_actor,'trainer_reopen');
end;
$$;
revoke all on function public.cp_training_trainer_reopen_checked(bigint,bigint,bigint) from public, anon, authenticated;
grant execute on function public.cp_training_trainer_reopen_checked(bigint,bigint,bigint) to service_role;
