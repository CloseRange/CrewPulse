-- Repair scheduling functions without replacing shared-store task eligibility.
-- Apply after the assigned-task foundation, availability, and shared-task migrations.
begin;

create or replace function public.cp_task_local_instant_internal(p_local timestamp, p_timezone text)
returns timestamptz language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  base timestamptz;
  resolved timestamptz;
begin
  if p_local is null or p_timezone is null or not exists (
    select 1 from pg_catalog.pg_timezone_names where name = p_timezone
  ) then raise exception 'A valid local time and store time zone are required'; end if;
  base := p_local at time zone p_timezone;
  select max(candidate) into resolved
  from generate_series(base - interval '3 hours', base + interval '3 hours', interval '1 minute') candidate
  where candidate at time zone p_timezone = p_local;
  return coalesce(resolved, base);
end;
$$;
revoke all on function public.cp_task_local_instant_internal(timestamp, text) from public, anon, authenticated, service_role;

create or replace function public.cp_task_business_window_internal(
  p_date date, p_start time, p_end time, p_open time, p_timezone text
) returns table(available_at timestamptz, due_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  opening time := coalesce(p_open, p_start);
begin
  if p_date is null or p_start is null or p_end is null or p_timezone is null then
    raise exception 'A business date, store hours and time zone are required';
  end if;
  available_at := public.cp_task_local_instant_internal(
    (p_date + case when opening < p_start then 1 else 0 end) + opening, p_timezone);
  due_at := public.cp_task_local_instant_internal(
    (p_date + case when p_end <= p_start then 1 else 0 end) + p_end, p_timezone);
  if available_at >= due_at then raise exception 'Availability must be before the business-day deadline'; end if;
  return next;
end;
$$;
revoke all on function public.cp_task_business_window_internal(date, time, time, time, text)
  from public, anon, authenticated, service_role;

create or replace function public.cp_assigned_task_window_checked(
  p_actor bigint, p_store bigint, p_date date, p_open time, p_immediate boolean
) returns table(available_at timestamptz, due_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  store_start time;
  store_end time;
  store_timezone text;
  calculated record;
begin
  if not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.create')
    or not public.cp_task_actor_has_permission_internal(p_actor, p_store, 'tasks.assign') then
    raise exception 'Creating and assigning tasks is not authorized';
  end if;
  if p_date is null or p_immediate is null
    or (p_immediate and p_open is not null) or (not p_immediate and p_open is null) then
    raise exception 'Choose a business date and valid availability';
  end if;
  select s.business_day_start, s.buisness_day_end, s.timezone
    into store_start, store_end, store_timezone from public.cp_store s where s.id = p_store;
  if not found or store_start is null or store_end is null or store_timezone is null then
    raise exception 'The selected store must have business hours and a time zone';
  end if;
  select * into calculated from public.cp_task_business_window_internal(
    p_date, store_start, store_end, p_open, store_timezone);
  available_at := case when p_immediate then now() else calculated.available_at end;
  due_at := calculated.due_at;
  if available_at >= due_at or due_at <= now() then
    raise exception 'Availability must be before a future business-day deadline';
  end if;
  return next;
end;
$$;
revoke all on function public.cp_assigned_task_window_checked(bigint, bigint, date, time, boolean)
  from public, anon, authenticated;
grant execute on function public.cp_assigned_task_window_checked(bigint, bigint, date, time, boolean)
  to service_role;

create or replace function public.cp_assigned_task_create_business_checked(
  p_actor bigint, p_store bigint, p_name text, p_description text, p_priority integer,
  p_business_date date, p_open time, p_immediate boolean, p_people bigint[], p_teams bigint[],
  p_team_mode integer, p_approval_required boolean, p_requires_photo boolean,
  p_applause integer, p_credits integer
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  task_window record;
  v_instance_id bigint;
begin
  select * into task_window from public.cp_assigned_task_window_checked(
    p_actor, p_store, p_business_date, p_open, p_immediate);
  v_instance_id := public.cp_assigned_task_create_checked(
    p_actor, p_store, p_name, p_description, p_priority, task_window.due_at,
    p_people, p_teams, p_team_mode, p_approval_required, p_requires_photo, p_applause, p_credits);
  update public.cp_task_instance
    set available_at = task_window.available_at, business_date = p_business_date
    where id = v_instance_id and store_id = p_store;
  return v_instance_id;
end;
$$;
revoke all on function public.cp_assigned_task_create_business_checked(
  bigint, bigint, text, text, integer, date, time, boolean, bigint[], bigint[],
  integer, boolean, boolean, integer, integer
) from public, anon, authenticated;
grant execute on function public.cp_assigned_task_create_business_checked(
  bigint, bigint, text, text, integer, date, time, boolean, bigint[], bigint[],
  integer, boolean, boolean, integer, integer
) to service_role;

notify pgrst, 'reload schema';
commit;
