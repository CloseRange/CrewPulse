-- Run as the owner of the recurring-task functions after enabling pg_cron.
create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from cron.job where jobname='crewpulse-assigned-tasks'
    and (command <> 'select public.cp_assigned_task_run_recurring_internal()'
      or schedule <> '* * * * *' or username <> current_user)) then
    raise exception 'A conflicting CrewPulse cron job already exists; inspect it before continuing';
  end if;
  if not exists (select 1 from cron.job where jobname='crewpulse-assigned-tasks' and username=current_user) then
    perform cron.schedule('crewpulse-assigned-tasks','* * * * *',
      'select public.cp_assigned_task_run_recurring_internal()');
  end if;
  if exists (select 1 from cron.job where jobname='crewpulse-assigned-tasks' and not active) then
    raise exception 'The CrewPulse cron job exists but is paused; resume it in Supabase Cron';
  end if;
end;
$$;
