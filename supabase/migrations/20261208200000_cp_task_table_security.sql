-- Task reads and writes go through the CrewPulse server and checked functions.
-- Preserve existing task records while preventing direct browser-role access.
revoke all on public.cp_task, public.cp_task_instance, public.cp_task_assignment, public.cp_task_submission
  from public, anon, authenticated;
grant select on public.cp_task, public.cp_task_instance, public.cp_task_assignment, public.cp_task_submission
  to service_role;

do $$
declare
  v_table text;
  column_record record;
begin
  for column_record in
    select c.table_name, c.column_name from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name in ('cp_task','cp_task_instance','cp_task_assignment','cp_task_submission')
  loop
    execute format('revoke select (%I), insert (%I), update (%I), references (%I) on public.%I from public, anon, authenticated',
      column_record.column_name, column_record.column_name, column_record.column_name, column_record.column_name, column_record.table_name);
  end loop;
  foreach v_table in array array['cp_task','cp_task_instance','cp_task_assignment','cp_task_submission'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('create or replace trigger cp_block_browser_authorization_writes before insert or update or delete on public.%I for each row execute function public.cp_block_browser_authorization_writes()', v_table);
  end loop;
end $$;
