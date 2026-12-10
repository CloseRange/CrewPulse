-- Run as the owner of the cleaning functions after enabling pg_cron.
create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from cron.job where jobname='crewpulse-cleaning-pool'
    and (command <> 'select public.cp_cleaning_run_internal()'
      or schedule <> '* * * * *' or username <> current_user)) then
    raise exception 'A conflicting CrewPulse cleaning job already exists; inspect it before continuing';
  end if;
  if not exists (select 1 from cron.job where jobname='crewpulse-cleaning-pool' and username=current_user) then
    perform cron.schedule('crewpulse-cleaning-pool','* * * * *',
      'select public.cp_cleaning_run_internal()');
  end if;
  if exists (select 1 from cron.job where jobname='crewpulse-cleaning-pool' and not active) then
    raise exception 'The CrewPulse cleaning job is paused; resume it in Supabase Cron';
  end if;
end;
$$;
