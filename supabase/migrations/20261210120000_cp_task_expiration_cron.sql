-- Run as the owner of the task functions after enabling pg_cron.
create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from cron.job where jobname='crewpulse-task-expiration'
    and (command <> 'select public.cp_assigned_task_expire_internal()'
      or schedule <> '* * * * *' or username <> current_user)) then
    raise exception 'A conflicting CrewPulse task expiration job already exists; inspect it before continuing';
  end if;
  if not exists (select 1 from cron.job where jobname='crewpulse-task-expiration' and username=current_user) then
    perform cron.schedule('crewpulse-task-expiration','* * * * *',
      'select public.cp_assigned_task_expire_internal()');
  end if;
  if exists (select 1 from cron.job where jobname='crewpulse-task-expiration' and not active) then
    raise exception 'The CrewPulse task expiration job is paused; resume it in Supabase Cron';
  end if;
end;
$$;
