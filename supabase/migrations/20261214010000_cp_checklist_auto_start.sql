-- Start an available assignment atomically when its first response is saved.
begin;

create function public.cp_checklist_auto_start_internal()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if new.response_value is not null and new.response_value <> 'null'::jsonb then
    update public.cp_task_assignment
      set status=2, claimed_by=new.completed_by, claimed_at=coalesce(claimed_at,now())
      where id=new.assignment_id and store_id=new.store_id and status=1;
  end if;
  return new;
end $$;
revoke all on function public.cp_checklist_auto_start_internal() from public,anon,authenticated,service_role;
create trigger cp_checklist_auto_start
  after insert or update on public.cp_task_checklist_progress
  for each row execute function public.cp_checklist_auto_start_internal();

create function public.cp_submission_auto_start_internal()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if exists(select 1 from public.cp_task_assignment where id=new.assignment_id and status=1)
    and public.cp_task_can_submit_internal(new.submitted_by,
      (select store_id from public.cp_task_assignment where id=new.assignment_id),new.assignment_id) then
    update public.cp_task_assignment set status=2,claimed_by=new.submitted_by,claimed_at=coalesce(claimed_at,now())
      where id=new.assignment_id and status=1;
  end if;
  return new;
end $$;
revoke all on function public.cp_submission_auto_start_internal() from public,anon,authenticated,service_role;
create trigger cp_submission_auto_start
  before insert on public.cp_task_submission
  for each row execute function public.cp_submission_auto_start_internal();

commit;
