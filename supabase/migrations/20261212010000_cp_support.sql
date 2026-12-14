-- Application support only. Apply after the V1 settings migration.
begin;

insert into public.cp_permission(key,name,description,category) values
 ('support.create','Create support submissions','Report application bugs and suggest features','support'),
 ('support.view_own','View own support submissions','View personal application support submissions','support'),
 ('support.manage','Manage application support','Review and manage application support submissions','support'),
 ('support.respond','Respond to application support','Respond to application support submissions','support')
on conflict (key) do nothing;

-- Support is available to every existing role. Administration remains explicitly granted.
insert into public.cp_role_permission(role_id,permission_id)
select r.id,p.id from public.cp_role r cross join public.cp_permission p
where p.key in ('support.create','support.view_own')
on conflict (role_id,permission_id) do nothing;
insert into public.cp_role_permission(role_id,permission_id)
select distinct m.role_id,p.id from public.cp_store_user m join public.cp_user u on u.id=m.user_id
cross join public.cp_permission p
where u.is_global_admin and u.status=1 and m.is_active is true and m.role_id is not null
 and p.key in ('support.manage','support.respond')
on conflict (role_id,permission_id) do nothing;

create function public.cp_support_default_role_internal()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 insert into public.cp_role_permission(role_id,permission_id)
 select new.id,id from public.cp_permission where key in ('support.create','support.view_own')
 on conflict (role_id,permission_id) do nothing;
 return new;
end $$;
revoke all on function public.cp_support_default_role_internal() from public,anon,authenticated,service_role;
create trigger cp_support_default_role after insert on public.cp_role
 for each row execute function public.cp_support_default_role_internal();

create table public.cp_support_submission (
 id bigint generated always as identity primary key,
 user_id bigint not null references public.cp_user(id),
 store_id bigint not null references public.cp_store(id),
 type text not null check (type in ('bug','feature')),
 title text not null check (length(trim(title)) between 1 and 150),
 description text not null check (length(trim(description)) between 1 and 10000),
 steps text not null default '' check (length(steps)<=5000),
 expected text not null default '' check (length(expected)<=5000),
 benefit text not null default '' check (length(benefit)<=5000),
 status text not null default 'new' check (status in ('new','under_review','planned','in_progress','resolved','closed')),
 priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
 app_version text not null check (length(app_version)<=50),
 route text not null check (length(route)<=100),
 browser text not null check (length(browser)<=80),
 os text not null check (length(os)<=80),
 device text not null check (length(device)<=30),
 fix_version text not null default '' check (length(fix_version)<=50),
 duplicate_of bigint references public.cp_support_submission(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 seen_at timestamptz not null default now(),
 check (duplicate_of is null or duplicate_of<>id)
);
create index cp_support_submission_user_idx on public.cp_support_submission(user_id,created_at desc);
create index cp_support_submission_status_idx on public.cp_support_submission(status,created_at desc);

create table public.cp_support_attachment (
 id bigint generated always as identity primary key,
 submission_id bigint not null references public.cp_support_submission(id),
 storage_path text not null unique,
 mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp'))
);
create table public.cp_support_response (
 id bigint generated always as identity primary key,
 submission_id bigint not null references public.cp_support_submission(id),
 author_id bigint not null references public.cp_user(id),
 body text not null check (length(trim(body)) between 1 and 5000),
 is_private boolean not null,
 created_at timestamptz not null default now()
);
create table public.cp_support_history (
 id bigint generated always as identity primary key,
 submission_id bigint not null references public.cp_support_submission(id),
 actor_id bigint not null references public.cp_user(id),
 old_status text,
 new_status text not null,
 explanation text not null default '' check (length(explanation)<=5000),
 created_at timestamptz not null default now()
);
create table public.cp_support_related (
 submission_id bigint not null references public.cp_support_submission(id),
 related_id bigint not null references public.cp_support_submission(id),
 primary key(submission_id,related_id),
 check (submission_id<related_id)
);

alter table public.cp_support_submission enable row level security;
alter table public.cp_support_attachment enable row level security;
alter table public.cp_support_response enable row level security;
alter table public.cp_support_history enable row level security;
alter table public.cp_support_related enable row level security;
revoke all on public.cp_support_submission,public.cp_support_attachment,public.cp_support_response,
 public.cp_support_history,public.cp_support_related from public,anon,authenticated,service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('cp-support-evidence','cp-support-evidence',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
do $$
begin
 if not (select relrowsecurity from pg_catalog.pg_class where oid='storage.objects'::regclass) then
  raise exception 'Storage object row-level security must be enabled';
 end if;
 if not exists(select 1 from storage.buckets where id='cp-support-evidence' and public is false
  and file_size_limit between 1 and 5242880
  and allowed_mime_types @> array['image/jpeg','image/png','image/webp']::text[]
  and allowed_mime_types <@ array['image/jpeg','image/png','image/webp']::text[]) then
  raise exception 'The support evidence bucket already exists with incompatible settings';
 end if;
end $$;
create policy cp_support_evidence_no_browser_access on storage.objects as restrictive
 for all to anon,authenticated using (bucket_id<>'cp-support-evidence')
 with check (bucket_id<>'cp-support-evidence');

create function public.cp_support_can_internal(p_actor bigint,p_store bigint,p_permission text,p_admin boolean)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select public.cp_time_off_active_internal(p_actor,p_store)
   and (not p_admin or exists(select 1 from public.cp_user where id=p_actor and is_global_admin))
   and (public.cp_task_actor_has_permission_internal(p_actor,p_store,p_permission)
     or (p_permission in ('support.create','support.view_own') and exists(
       select 1 from public.cp_store_user where user_id=p_actor and store_id=p_store
       and is_active is true and role_id is null)))
$$;
revoke all on function public.cp_support_can_internal(bigint,bigint,text,boolean) from public,anon,authenticated,service_role;

create function public.cp_support_create_checked(p_actor bigint,p_store bigint,p_type text,p_title text,p_description text,
 p_steps text,p_expected text,p_benefit text,p_route text,p_browser text,p_os text,p_device text,p_attachments jsonb)
returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare result bigint; item jsonb; version text;
begin
 if not public.cp_support_can_internal(p_actor,p_store,'support.create',false) then raise exception 'Support submission is not authorized'; end if;
 if p_type not in ('bug','feature') or p_title is null or length(trim(p_title)) not between 1 and 150
   or p_description is null or length(trim(p_description)) not between 1 and 10000
   or p_steps is null or length(p_steps)>5000 or p_expected is null or length(p_expected)>5000
   or p_benefit is null or length(p_benefit)>5000 or (p_type='feature' and length(trim(p_benefit))=0)
   or p_route is null or length(p_route)>100 or p_browser is null or length(p_browser)>80
   or p_os is null or length(p_os)>80 or p_device is null or length(p_device)>30
   or p_attachments is null or jsonb_typeof(p_attachments)<>'array' or jsonb_array_length(p_attachments)>3
 then raise exception 'Invalid support submission'; end if;
 perform pg_advisory_xact_lock(hashtextextended('cp-support:'||p_actor::text,0));
 if (select count(*) from public.cp_support_submission where user_id=p_actor and created_at>now()-interval '1 hour')>=10
 then raise exception 'Support submission limit reached; try again later'; end if;
 select c.version into strict version from public.cp_application_config c where c.id;
 insert into public.cp_support_submission(user_id,store_id,type,title,description,steps,expected,benefit,
  app_version,route,browser,os,device)
 values(p_actor,p_store,p_type,trim(p_title),trim(p_description),p_steps,p_expected,p_benefit,
  version,p_route,p_browser,p_os,p_device) returning id into result;
 for item in select value from jsonb_array_elements(p_attachments) loop
  if jsonb_typeof(item)<>'object' or item->>'path' is null or
   item->>'path' !~ ('^'||p_actor::text||'/[0-9a-f-]{36}$')
   or item->>'mime' is null or item->>'mime' not in ('image/jpeg','image/png','image/webp')
   or not exists(select 1 from storage.objects where bucket_id='cp-support-evidence' and name=item->>'path')
  then raise exception 'Invalid support attachment'; end if;
  insert into public.cp_support_attachment(submission_id,storage_path,mime_type)
   values(result,item->>'path',item->>'mime');
 end loop;
 insert into public.cp_support_history(submission_id,actor_id,old_status,new_status) values(result,p_actor,null,'new');
 return result;
end $$;
revoke all on function public.cp_support_create_checked(bigint,bigint,text,text,text,text,text,text,text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.cp_support_create_checked(bigint,bigint,text,text,text,text,text,text,text,text,text,text,jsonb) to service_role;

create function public.cp_support_read_checked(p_actor bigint,p_store bigint,p_admin boolean,p_id bigint)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare admin boolean; result jsonb;
begin
 admin := coalesce(p_admin,false);
 if not public.cp_support_can_internal(p_actor,p_store,case when admin then 'support.manage' else 'support.view_own' end,admin)
 then raise exception 'Support access is not authorized'; end if;
 if p_id is not null and not exists(select 1 from public.cp_support_submission s where s.id=p_id and (admin or s.user_id=p_actor))
 then raise exception 'Support submission not found'; end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',s.id,'type',s.type,'title',s.title,'description',s.description,'steps',s.steps,'expected',s.expected,
   'benefit',s.benefit,'status',s.status,'createdAt',s.created_at,'updatedAt',s.updated_at,
   'unread',s.updated_at>s.seen_at,
   'employee',case when admin then coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),'Crew member') end,
   'store',case when admin then coalesce(st.name,'Store') end,
   'storeId',case when admin then s.store_id end,
   'priority',case when admin then s.priority end,
   'version',case when admin then s.app_version end,
   'route',case when admin then s.route end,'browser',case when admin then s.browser end,
   'os',case when admin then s.os end,'device',case when admin then s.device end,
   'fixVersion',s.fix_version,'duplicateOf',case when admin then s.duplicate_of end,
   'attachments',coalesce((select jsonb_agg(jsonb_build_object('id',a.id)) from public.cp_support_attachment a where a.submission_id=s.id),'[]'::jsonb),
   'responses',coalesce((select jsonb_agg(jsonb_build_object('body',r.body,'private',r.is_private,'createdAt',r.created_at) order by r.created_at,r.id)
     from public.cp_support_response r where r.submission_id=s.id and (admin or not r.is_private)),'[]'::jsonb),
   'history',coalesce((select jsonb_agg(jsonb_build_object('status',h.new_status,'explanation',h.explanation,'createdAt',h.created_at) order by h.created_at,h.id)
     from public.cp_support_history h where h.submission_id=s.id),'[]'::jsonb),
   'related',case when admin then coalesce((select jsonb_agg(case when l.submission_id=s.id then l.related_id else l.submission_id end)
     from public.cp_support_related l where l.submission_id=s.id or l.related_id=s.id),'[]'::jsonb) else '[]'::jsonb end
 ) order by s.created_at desc,s.id desc),'[]'::jsonb) into result
 from public.cp_support_submission s join public.cp_user u on u.id=s.user_id join public.cp_store st on st.id=s.store_id
 where (admin or s.user_id=p_actor) and (p_id is null or s.id=p_id);
 return result;
end $$;
revoke all on function public.cp_support_read_checked(bigint,bigint,boolean,bigint) from public,anon,authenticated;
grant execute on function public.cp_support_read_checked(bigint,bigint,boolean,bigint) to service_role;

create function public.cp_support_attachment_checked(p_actor bigint,p_store bigint,p_attachment bigint)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if not public.cp_time_off_active_internal(p_actor,p_store) then raise exception 'Active store membership is required'; end if;
 select jsonb_build_object('path',a.storage_path,'mime',a.mime_type) into result
 from public.cp_support_attachment a join public.cp_support_submission s on s.id=a.submission_id
 where a.id=p_attachment and
  ((s.user_id=p_actor and public.cp_support_can_internal(p_actor,p_store,'support.view_own',false))
   or public.cp_support_can_internal(p_actor,p_store,'support.manage',true));
 if result is null then raise exception 'Attachment not found'; end if;
 return result;
end $$;
revoke all on function public.cp_support_attachment_checked(bigint,bigint,bigint) from public,anon,authenticated;
grant execute on function public.cp_support_attachment_checked(bigint,bigint,bigint) to service_role;

create function public.cp_support_change_checked(p_actor bigint,p_store bigint,p_id bigint,p_action text,p_value text,p_extra text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare previous text; other bigint;
begin
 if p_action='seen' then
  if not public.cp_support_can_internal(p_actor,p_store,'support.view_own',false) then raise exception 'Support access is not authorized'; end if;
  if p_value is null or length(p_value)>50 then raise exception 'Invalid notification timestamp'; end if;
  update public.cp_support_submission set seen_at=greatest(seen_at,least(p_value::timestamptz,now())) where id=p_id and user_id=p_actor;
  if not found then raise exception 'Support submission not found'; end if;
  return;
 end if;
 if not public.cp_support_can_internal(p_actor,p_store,case when p_action in ('public','private') then 'support.respond' else 'support.manage' end,true)
 then raise exception 'Support management is not authorized'; end if;
 select status into previous from public.cp_support_submission where id=p_id for update;
 if not found then raise exception 'Support submission not found'; end if;
 if p_action='status' then
  if p_value is null or p_value not in ('new','under_review','planned','in_progress','resolved','closed')
   or p_extra is null or length(p_extra)>5000 or (p_value='closed' and length(trim(p_extra))=0)
  then raise exception 'Invalid status or explanation'; end if;
  if previous<>p_value then
   update public.cp_support_submission set status=p_value,updated_at=now() where id=p_id;
   insert into public.cp_support_history(submission_id,actor_id,old_status,new_status,explanation)
    values(p_id,p_actor,previous,p_value,p_extra);
  end if;
 elsif p_action in ('public','private') then
  if p_value is null or length(trim(p_value)) not between 1 and 5000 then raise exception 'Invalid response'; end if;
  insert into public.cp_support_response(submission_id,author_id,body,is_private)
   values(p_id,p_actor,trim(p_value),p_action='private');
  if p_action='public' then update public.cp_support_submission set updated_at=now() where id=p_id; end if;
 elsif p_action='priority' then
  if p_value is null or p_value not in ('low','normal','high','urgent') then raise exception 'Invalid priority'; end if;
  update public.cp_support_submission set priority=p_value where id=p_id;
 elsif p_action='version' then
  if p_value is null or length(p_value)>50 then raise exception 'Invalid version'; end if;
  update public.cp_support_submission set fix_version=trim(p_value) where id=p_id;
 elsif p_action in ('related','duplicate') then
  if p_value is null or p_value !~ '^[1-9][0-9]{0,17}$' then raise exception 'Invalid related submission'; end if;
  other:=p_value::bigint;
  if other=p_id or not exists(select 1 from public.cp_support_submission where id=other) then raise exception 'Related submission not found'; end if;
  insert into public.cp_support_related values(least(p_id,other),greatest(p_id,other)) on conflict do nothing;
  if p_action='duplicate' then
   if p_extra is null or length(trim(p_extra))=0 or length(p_extra)>5000 then raise exception 'Explain the duplicate'; end if;
   update public.cp_support_submission set duplicate_of=other,status='closed',updated_at=now() where id=p_id;
   insert into public.cp_support_response(submission_id,author_id,body,is_private)
    values(p_id,p_actor,trim(p_extra),false);
   if previous<>'closed' then
    insert into public.cp_support_history(submission_id,actor_id,old_status,new_status,explanation)
     values(p_id,p_actor,previous,'closed',p_extra);
   end if;
  end if;
 else raise exception 'Invalid support operation';
 end if;
end $$;
revoke all on function public.cp_support_change_checked(bigint,bigint,bigint,text,text,text) from public,anon,authenticated;
grant execute on function public.cp_support_change_checked(bigint,bigint,bigint,text,text,text) to service_role;

create function public.cp_support_counts_checked(p_actor bigint,p_store bigint)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if not public.cp_time_off_active_internal(p_actor,p_store) then raise exception 'Active store membership is required'; end if;
 return jsonb_build_object(
  'unread',case when public.cp_support_can_internal(p_actor,p_store,'support.view_own',false)
   then (select count(*) from public.cp_support_submission where user_id=p_actor and updated_at>seen_at) else 0 end,
  'new',case when public.cp_support_can_internal(p_actor,p_store,'support.manage',true)
   then (select count(*) from public.cp_support_submission where status='new') else 0 end);
end $$;
revoke all on function public.cp_support_counts_checked(bigint,bigint) from public,anon,authenticated;
grant execute on function public.cp_support_counts_checked(bigint,bigint) to service_role;

notify pgrst,'reload schema';
commit;
