-- Efficient, store-scoped upcoming event list for the dashboard.
begin;

create function public.cp_dashboard_upcoming_events_checked(p_actor bigint,p_store bigint,p_limit integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare zone text; today date;
begin
  if not public.cp_time_off_active_internal(p_actor,p_store) then
    raise exception 'Active store membership is required';
  end if;
  if p_limit is null or p_limit not between 1 and 20 then
    raise exception 'Choose a valid event limit';
  end if;
  select timezone into strict zone from public.cp_store where id=p_store;
  if zone is null then raise exception 'Store time zone is required'; end if;
  today := (now() at time zone zone)::date;
  return coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'date',e.event_date,'title',e.title)
    order by e.event_date,e.id) from (
      select id,event_date,title from public.cp_calendar_event
      where store_id=p_store and event_date>=today order by event_date,id limit p_limit
    ) e),'[]'::jsonb);
end $$;
revoke all on function public.cp_dashboard_upcoming_events_checked(bigint,bigint,integer) from public,anon,authenticated;
grant execute on function public.cp_dashboard_upcoming_events_checked(bigint,bigint,integer) to service_role;
notify pgrst,'reload schema';
commit;
