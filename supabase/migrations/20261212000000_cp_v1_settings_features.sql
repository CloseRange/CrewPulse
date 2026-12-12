-- V1 settings and application-wide feature availability.
begin;

insert into public.cp_permission(key,name,description,category) values
 ('features.manage','Manage feature availability','Change application-wide feature availability','settings'),
 ('features.preview','Preview features','Access administrator-only feature previews','settings'),
 ('settings.manage_application','Manage application settings','Change application information','settings')
on conflict (key) do nothing;

create table public.cp_feature_availability (
  key text primary key,
  state text not null check (state in ('enabled','coming_soon','hidden','admin_preview')),
  updated_at timestamptz not null default now(),
  updated_by bigint references public.cp_user(id),
  check (key not in ('overview','settings') or state = 'enabled')
);
insert into public.cp_feature_availability(key,state) values
 ('overview','enabled'),('tasks','enabled'),('approvals','enabled'),('employees','enabled'),
 ('teams','enabled'),('training','enabled'),('time_off','enabled'),('events','enabled'),
 ('settings','enabled'),('recognition','coming_soon'),('communication','hidden'),('reports','hidden'),
 ('achievements','hidden'),('rewards_shop','hidden')
on conflict (key) do nothing;

create table public.cp_feature_availability_audit (
  id bigint generated always as identity primary key,
  feature_key text not null references public.cp_feature_availability(key),
  old_state text not null, new_state text not null,
  changed_by bigint not null references public.cp_user(id),
  changed_at timestamptz not null default now()
);
create table public.cp_personal_preferences (
  user_id bigint primary key references public.cp_user(id),
  theme text not null default 'system' check (theme in ('system','light','dark')),
  default_store_id bigint references public.cp_store(id)
);
create table public.cp_application_config (
  id boolean primary key default true check (id),
  name text not null check (length(trim(name)) between 1 and 100),
  version text not null check (length(trim(version)) between 1 and 50),
  release_channel text not null check (release_channel in ('Development','Beta','Stable')),
  release_notes text not null default '' check (length(release_notes) <= 10000)
);
insert into public.cp_application_config(id,name,version,release_channel) values(true,'CrewPulse','0.1.0','Development')
on conflict (id) do nothing;

alter table public.cp_feature_availability enable row level security;
alter table public.cp_feature_availability_audit enable row level security;
alter table public.cp_personal_preferences enable row level security;
alter table public.cp_application_config enable row level security;
revoke all on public.cp_feature_availability, public.cp_feature_availability_audit,
 public.cp_personal_preferences, public.cp_application_config from public,anon,authenticated,service_role;

create function public.cp_v1_access_internal(p_actor bigint,p_store bigint,p_permission text,p_global boolean)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select public.cp_time_off_active_internal(p_actor,p_store)
   and (not p_global or exists(select 1 from public.cp_user where id=p_actor and is_global_admin))
   and (p_permission is null or public.cp_task_actor_has_permission_internal(p_actor,p_store,p_permission))
$$;
revoke all on function public.cp_v1_access_internal(bigint,bigint,text,boolean) from public,anon,authenticated,service_role;

create function public.cp_v1_read_checked(p_actor bigint,p_store bigint)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if not public.cp_v1_access_internal(p_actor,p_store,null,false) then raise exception 'Active store membership is required'; end if;
 return jsonb_build_object(
  'features',(select jsonb_object_agg(key,state) from public.cp_feature_availability),
  'preferences',coalesce((select jsonb_build_object('theme',theme,'defaultStoreId',default_store_id)
    from public.cp_personal_preferences where user_id=p_actor),jsonb_build_object('theme','system','defaultStoreId',null)),
  'application',(select jsonb_build_object('name',name,'version',version,'releaseChannel',release_channel,'releaseNotes',release_notes)
    from public.cp_application_config where id));
end $$;
revoke all on function public.cp_v1_read_checked(bigint,bigint) from public,anon,authenticated;
grant execute on function public.cp_v1_read_checked(bigint,bigint) to service_role;

create function public.cp_v1_preference_checked(p_actor bigint,p_store bigint,p_theme text,p_default bigint,p_set_default boolean)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not public.cp_v1_access_internal(p_actor,p_store,null,false) then raise exception 'Active store membership is required'; end if;
 if p_set_default is null or (p_theme is not null and p_theme not in ('system','light','dark')) or
   (not p_set_default and p_theme is null) or
   (p_set_default and p_default is not null and not public.cp_time_off_active_internal(p_actor,p_default))
   then raise exception 'Invalid personal preference'; end if;
 insert into public.cp_personal_preferences(user_id,theme,default_store_id) values(p_actor,coalesce(p_theme,'system'),case when p_set_default then p_default end)
 on conflict(user_id) do update set theme=coalesce(p_theme,cp_personal_preferences.theme),
   default_store_id=case when p_set_default then p_default else cp_personal_preferences.default_store_id end;
end $$;
revoke all on function public.cp_v1_preference_checked(bigint,bigint,text,bigint,boolean) from public,anon,authenticated;
grant execute on function public.cp_v1_preference_checked(bigint,bigint,text,bigint,boolean) to service_role;

create function public.cp_v1_feature_change_checked(p_actor bigint,p_store bigint,p_key text,p_state text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare previous text;
begin
 if not public.cp_v1_access_internal(p_actor,p_store,'features.manage',true) then raise exception 'Feature management is not authorized'; end if;
 if p_state is null or p_state not in ('enabled','coming_soon','hidden','admin_preview')
   or p_key in ('overview','settings') then raise exception 'Invalid feature state'; end if;
 select state into previous from public.cp_feature_availability where key=p_key for update;
 if not found then raise exception 'Feature not found'; end if;
 if previous <> p_state then
  update public.cp_feature_availability set state=p_state,updated_at=now(),updated_by=p_actor where key=p_key;
  insert into public.cp_feature_availability_audit(feature_key,old_state,new_state,changed_by) values(p_key,previous,p_state,p_actor);
 end if;
end $$;
revoke all on function public.cp_v1_feature_change_checked(bigint,bigint,text,text) from public,anon,authenticated;
grant execute on function public.cp_v1_feature_change_checked(bigint,bigint,text,text) to service_role;

create function public.cp_v1_application_change_checked(p_actor bigint,p_store bigint,p_name text,p_version text,p_channel text,p_notes text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not public.cp_v1_access_internal(p_actor,p_store,'settings.manage_application',true) then raise exception 'Application settings are not authorized'; end if;
 if p_name is null or length(trim(p_name)) not between 1 and 100 or p_version is null or length(trim(p_version)) not between 1 and 50
   or p_channel is null or p_channel not in ('Development','Beta','Stable') or p_notes is null or length(p_notes)>10000
   then raise exception 'Invalid application settings'; end if;
 update public.cp_application_config set name=trim(p_name),version=trim(p_version),release_channel=p_channel,release_notes=p_notes where id;
end $$;
revoke all on function public.cp_v1_application_change_checked(bigint,bigint,text,text,text,text) from public,anon,authenticated;
grant execute on function public.cp_v1_application_change_checked(bigint,bigint,text,text,text,text) to service_role;

create function public.cp_v1_store_change_checked(p_actor bigint,p_store bigint,p_name text,p_number text,p_address text,p_timezone text,p_start time,p_end time)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not public.cp_v1_access_internal(p_actor,p_store,'stores.settings',false) then raise exception 'Store settings are not authorized'; end if;
 if p_name is null or length(trim(p_name)) not between 1 and 100 or p_number is null or length(p_number)>40
  or p_address is null or length(p_address)>500 or p_start is null or p_end is null or p_timezone is null
  or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_timezone)
  then raise exception 'Invalid store settings'; end if;
 update public.cp_store set name=trim(p_name),number=nullif(trim(p_number),''),address=nullif(trim(p_address),''),
   timezone=p_timezone,business_day_start=p_start,buisness_day_end=p_end where id=p_store;
end $$;
revoke all on function public.cp_v1_store_change_checked(bigint,bigint,text,text,text,text,time,time) from public,anon,authenticated;
grant execute on function public.cp_v1_store_change_checked(bigint,bigint,text,text,text,text,time,time) to service_role;
notify pgrst,'reload schema';
commit;
