-- Preserve existing events. Resolve duplicate dates before applying this migration.
begin;

do $$
begin
  if exists (select 1 from public.cp_calendar_event group by store_id,event_date having count(*) > 1) then
    raise exception 'Calendar has multiple events on the same store date. Resolve duplicates before applying this migration.';
  end if;
end $$;

alter table public.cp_calendar_event
  add column icon text not null default 'star' check (icon ~ '^[a-z0-9][a-z0-9 ()-]{0,63}$'),
  add column color text not null default '#6366F1' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  add constraint cp_calendar_event_one_per_day unique (store_id,event_date);

alter function public.cp_calendar_view_checked(bigint,bigint,date) rename to cp_calendar_view_base_internal;
revoke all on function public.cp_calendar_view_base_internal(bigint,bigint,date) from public,anon,authenticated,service_role;

create function public.cp_calendar_view_checked(p_actor bigint,p_store bigint,p_month date)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
  result := public.cp_calendar_view_base_internal(p_actor,p_store,p_month);
  return jsonb_set(result,'{events}',coalesce((
    select jsonb_agg(item || jsonb_build_object('icon',e.icon,'color',e.color) order by e.event_date,e.id)
    from jsonb_array_elements(result->'events') item
    join public.cp_calendar_event e on e.id=(item->>'id')::bigint and e.store_id=p_store
  ),'[]'::jsonb));
end $$;
revoke all on function public.cp_calendar_view_checked(bigint,bigint,date) from public,anon,authenticated;
grant execute on function public.cp_calendar_view_checked(bigint,bigint,date) to service_role;

create function public.cp_calendar_event_save_checked(p_actor bigint,p_store bigint,p_event bigint,p_date date,
  p_title text,p_description text,p_icon text,p_color text)
returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare result bigint;
begin
  if p_icon is null or p_icon !~ '^[a-z0-9][a-z0-9 ()-]{0,63}$'
    or p_color is null or p_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'Provide a valid event icon and color';
  end if;
  result := public.cp_calendar_event_save_checked(p_actor,p_store,p_event,p_date,p_title,p_description);
  update public.cp_calendar_event set icon=p_icon,color=upper(p_color) where id=result and store_id=p_store;
  return result;
end $$;
revoke all on function public.cp_calendar_event_save_checked(bigint,bigint,bigint,date,text,text,text,text) from public,anon,authenticated;
grant execute on function public.cp_calendar_event_save_checked(bigint,bigint,bigint,date,text,text,text,text) to service_role;

notify pgrst,'reload schema';
commit;
