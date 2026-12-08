create extension if not exists pgcrypto with schema extensions;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 100),
  slug text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 120),
  avatar_path text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 2 and 100),
  time_zone text not null default 'UTC',
  business_day_starts_at time not null default '00:00',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, name),
  unique (id, organization_id)
);

create table public.permissions (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  description text not null
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  name text not null,
  key text not null,
  scope text not null check (scope in ('organization', 'store')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((organization_id is null and scope in ('organization', 'store')) or organization_id is not null)
);

create unique index roles_global_key_unique
  on public.roles (key) where organization_id is null;
create unique index roles_organization_key_unique
  on public.roles (organization_id, key) where organization_id is not null;

create table public.role_permissions (
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  primary key (role_id, permission_id)
);

create table public.role_grants (
  granting_role_id uuid not null references public.roles(id) on delete cascade,
  grantable_role_id uuid not null references public.roles(id) on delete cascade,
  primary key (granting_role_id, grantable_role_id),
  check (granting_role_id <> grantable_role_id)
);

create table public.organization_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role_id uuid not null references public.roles(id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id),
  unique (organization_id, id)
);

create table public.store_memberships (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role_id uuid not null references public.roles(id) on delete restrict,
  supervisor_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, user_id),
  unique (store_id, id),
  constraint store_memberships_supervisor_fk
    foreign key (store_id, supervisor_id)
    references public.store_memberships(store_id, id)
    on delete restrict
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text check (description is null or char_length(description) <= 500),
  color text not null default '#6366F1' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  icon text not null default 'users',
  leader_membership_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, name),
  unique (id, store_id),
  constraint teams_leader_membership_fk
    foreign key (store_id, leader_membership_id)
    references public.store_memberships(store_id, id)
    on delete restrict
);

create table public.team_members (
  team_id uuid not null,
  store_id uuid not null,
  store_membership_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (team_id, store_membership_id),
  constraint team_members_team_fk
    foreign key (team_id, store_id)
    references public.teams(id, store_id)
    on delete cascade,
  constraint team_members_store_membership_fk
    foreign key (store_id, store_membership_id)
    references public.store_memberships(store_id, id)
    on delete restrict
);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  store_id uuid,
  email text not null check (email = lower(email)),
  role_id uuid not null references public.roles(id) on delete restrict,
  supervisor_id uuid,
  token_hash bytea not null unique,
  invited_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint invitations_store_fk
    foreign key (store_id, organization_id)
    references public.stores(id, organization_id)
    on delete restrict,
  constraint invitations_supervisor_fk
    foreign key (store_id, supervisor_id)
    references public.store_memberships(store_id, id)
    on delete restrict
);

create unique index invitations_pending_email_store_unique
  on public.invitations (organization_id, coalesce(store_id, '00000000-0000-0000-0000-000000000000'::uuid), email)
  where accepted_at is null and revoked_at is null;

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  store_id uuid references public.stores(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_table text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index stores_organization_id_idx on public.stores (organization_id);
create index organization_memberships_user_id_idx on public.organization_memberships (user_id, active);
create index store_memberships_user_id_idx on public.store_memberships (user_id, active);
create index store_memberships_supervisor_id_idx on public.store_memberships (store_id, supervisor_id);
create index team_members_store_membership_id_idx on public.team_members (store_membership_id);
create index audit_log_organization_created_at_idx on public.audit_log (organization_id, created_at desc);
create index audit_log_store_created_at_idx on public.audit_log (store_id, created_at desc);

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger organizations_set_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger stores_set_updated_at before update on public.stores
  for each row execute function public.set_updated_at();
create trigger organization_memberships_set_updated_at before update on public.organization_memberships
  for each row execute function public.set_updated_at();
create trigger store_memberships_set_updated_at before update on public.store_memberships
  for each row execute function public.set_updated_at();
create trigger teams_set_updated_at before update on public.teams
  for each row execute function public.set_updated_at();

create function public.validate_store_time_zone()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names tz where tz.name = new.time_zone) then
    raise exception 'Store time zone must be a valid IANA time zone.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger stores_validate_time_zone
  before insert or update of time_zone on public.stores
  for each row execute function public.validate_store_time_zone();

create function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      split_part(coalesce(new.email, ''), '@', 1)
    ), 120)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger auth_user_created_profile
  after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

create function public.validate_organization_membership_role()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (
    select 1 from public.roles r
    where r.id = new.role_id
      and r.scope = 'organization'
      and r.active
      and (r.organization_id is null or r.organization_id = new.organization_id)
  ) then
    raise exception 'Role is not valid for this organization membership.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger organization_membership_role_valid
  before insert or update of organization_id, role_id on public.organization_memberships
  for each row execute function public.validate_organization_membership_role();

create function public.validate_store_membership_role()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  target_organization_id uuid;
begin
  select s.organization_id into target_organization_id
  from public.stores s
  where s.id = new.store_id;

  if not exists (
    select 1 from public.roles r
    where r.id = new.role_id
      and r.scope = 'store'
      and r.active
      and (r.organization_id is null or r.organization_id = target_organization_id)
  ) then
    raise exception 'Role is not valid for this store membership.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger store_membership_role_valid
  before insert or update of store_id, role_id on public.store_memberships
  for each row execute function public.validate_store_membership_role();

create function public.prevent_reporting_cycles()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  would_cycle boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.store_id::text, 0));

  if new.supervisor_id is null then
    return new;
  end if;

  if new.supervisor_id = new.id then
    raise exception 'Reporting relationships cannot be circular.' using errcode = '23514';
  end if;

  with recursive ancestors(id, supervisor_id) as (
    select sm.id, sm.supervisor_id
    from public.store_memberships sm
    where sm.store_id = new.store_id and sm.id = new.supervisor_id
    union all
    select parent.id, parent.supervisor_id
    from public.store_memberships parent
    join ancestors child on parent.id = child.supervisor_id
    where parent.store_id = new.store_id
  )
  select exists (select 1 from ancestors where id = new.id) into would_cycle;

  if would_cycle then
    raise exception 'Reporting relationships cannot be circular.' using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger store_memberships_prevent_reporting_cycle
  before insert or update of store_id, supervisor_id on public.store_memberships
  for each row execute function public.prevent_reporting_cycles();

create function public.validate_team_leader_membership()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.leader_membership_id is not null and not exists (
    select 1
    from public.team_members tm
    where tm.team_id = new.id
      and tm.store_id = new.store_id
      and tm.store_membership_id = new.leader_membership_id
  ) then
    raise exception 'A team leader must be an active member of that team.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger teams_validate_leader
  before insert or update of leader_membership_id, store_id on public.teams
  for each row execute function public.validate_team_leader_membership();

create function public.prevent_removing_team_leader()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if exists (
    select 1 from public.teams t
    where t.id = old.team_id
      and t.store_id = old.store_id
      and t.leader_membership_id = old.store_membership_id
  ) then
    raise exception 'A team leader must remain a member of that team.' using errcode = '23514';
  end if;
  return old;
end;
$$;

create trigger team_members_prevent_leader_removal
  before delete on public.team_members
  for each row execute function public.prevent_removing_team_leader();

create function public.validate_team_member_is_active()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if not exists (
    select 1 from public.store_memberships sm
    where sm.id = new.store_membership_id
      and sm.store_id = new.store_id
      and sm.active
  ) then
    raise exception 'Team members must have an active store membership.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger team_members_require_active_membership
  before insert or update on public.team_members
  for each row execute function public.validate_team_member_is_active();

create function public.is_org_member(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select auth.uid() is not null and exists (
    select 1 from public.organization_memberships om
    where om.organization_id = target_organization_id
      and om.user_id = auth.uid()
      and om.active
  );
$$;

create function public.has_org_permission(target_organization_id uuid, required_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.organization_memberships om
    join public.roles r on r.id = om.role_id and r.active
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions p on p.id = rp.permission_id
    where om.organization_id = target_organization_id
      and om.user_id = auth.uid()
      and om.active
      and p.key = required_permission
  );
$$;

create function public.is_store_member(target_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select auth.uid() is not null and exists (
    select 1 from public.store_memberships sm
    where sm.store_id = target_store_id
      and sm.user_id = auth.uid()
      and sm.active
  );
$$;

create function public.has_store_permission(target_store_id uuid, required_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select auth.uid() is not null and (
    exists (
      select 1
      from public.store_memberships sm
      join public.roles r on r.id = sm.role_id and r.active
      join public.role_permissions rp on rp.role_id = r.id
      join public.permissions p on p.id = rp.permission_id
      where sm.store_id = target_store_id
        and sm.user_id = auth.uid()
        and sm.active
        and p.key = required_permission
    )
    or exists (
      select 1
      from public.stores s
      join public.organization_memberships om on om.organization_id = s.organization_id
      join public.roles r on r.id = om.role_id and r.active
      join public.role_permissions rp on rp.role_id = r.id
      join public.permissions p on p.id = rp.permission_id
      where s.id = target_store_id
        and om.user_id = auth.uid()
        and om.active
        and p.key = required_permission
    )
  );
$$;

create function public.can_view_store_membership(target_store_id uuid, target_membership_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.store_memberships target
      where target.id = target_membership_id
        and target.store_id = target_store_id
        and target.user_id = auth.uid()
    )
    or public.has_store_permission(target_store_id, 'employees.read.all')
    or (
      public.has_store_permission(target_store_id, 'employees.read.reports')
      and exists (
      with recursive reports(id, supervisor_id) as (
        select own.id, own.supervisor_id
        from public.store_memberships own
        where own.store_id = target_store_id
          and own.user_id = auth.uid()
          and own.active
        union all
        select child.id, child.supervisor_id
        from public.store_memberships child
        join reports manager on child.supervisor_id = manager.id
        where child.store_id = target_store_id
          and child.active
      )
      select 1 from reports where id = target_membership_id
      )
    )
  );
$$;

create function public.get_my_permissions()
returns setof text
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select distinct p.key
  from public.permissions p
  join public.role_permissions rp on rp.permission_id = p.id
  join public.roles r on r.id = rp.role_id and r.active
  where auth.uid() is not null
    and (
      exists (
        select 1 from public.organization_memberships om
        where om.user_id = auth.uid() and om.active and om.role_id = r.id
      )
      or exists (
        select 1 from public.store_memberships sm
        where sm.user_id = auth.uid() and sm.active and sm.role_id = r.id
      )
    )
  order by p.key;
$$;

create function public.get_my_stores()
returns table (
  store_id uuid,
  store_name text,
  organization_id uuid,
  organization_name text
)
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select s.id, s.name, o.id, o.name
  from public.stores s
  join public.organizations o on o.id = s.organization_id and o.active
  where s.active and auth.uid() is not null
    and (
      public.is_store_member(s.id)
      or public.has_org_permission(o.id, 'stores.read.all')
    )
  order by o.name, s.name;
$$;

create function public.get_assignable_store_roles(p_store_id uuid)
returns table (role_id uuid, role_name text)
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select target.id, target.name
  from public.stores s
  join public.roles target
    on target.scope = 'store'
    and target.active
    and (target.organization_id is null or target.organization_id = s.organization_id)
  where s.id = p_store_id
    and auth.uid() is not null
    and public.has_store_permission(s.id, 'employees.manage')
    and exists (
      select 1
      from public.role_grants rg
      where rg.grantable_role_id = target.id
        and rg.granting_role_id in (
          select sm.role_id from public.store_memberships sm
          where sm.store_id = s.id and sm.user_id = auth.uid() and sm.active
          union
          select om.role_id from public.organization_memberships om
          where om.organization_id = s.organization_id and om.user_id = auth.uid() and om.active
        )
    )
  order by target.name;
$$;

create function public.create_organization(p_name text, p_first_store_name text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth, extensions
as $$
declare
  current_user_id uuid := auth.uid();
  new_organization_id uuid;
  new_store_id uuid;
  organization_admin_role_id uuid;
  general_manager_role_id uuid;
  safe_slug text;
begin
  if current_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 100
    or char_length(btrim(coalesce(p_first_store_name, ''))) not between 2 and 100 then
    raise exception 'Organization and store names must be between 2 and 100 characters.' using errcode = '22023';
  end if;

  select id into organization_admin_role_id
  from public.roles where key = 'organization_admin' and organization_id is null and active;
  select id into general_manager_role_id
  from public.roles where key = 'general_manager' and organization_id is null and active;
  if organization_admin_role_id is null or general_manager_role_id is null then
    raise exception 'Default organization roles are missing.' using errcode = '55000';
  end if;

  safe_slug := left(regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '-', 'g'), 60);
  safe_slug := trim(both '-' from safe_slug);
  if safe_slug = '' then safe_slug := 'organization'; end if;
  safe_slug := safe_slug || '-' || substr(gen_random_uuid()::text, 1, 8);

  insert into public.organizations (name, slug)
  values (btrim(p_name), safe_slug)
  returning id into new_organization_id;

  insert into public.organization_memberships (organization_id, user_id, role_id)
  values (new_organization_id, current_user_id, organization_admin_role_id);

  insert into public.stores (organization_id, name)
  values (new_organization_id, btrim(p_first_store_name))
  returning id into new_store_id;

  insert into public.store_memberships (store_id, user_id, role_id)
  values (new_store_id, current_user_id, general_manager_role_id);

  insert into public.audit_log (organization_id, store_id, actor_user_id, action, entity_table, entity_id)
  values (new_organization_id, new_store_id, current_user_id, 'organization.created', 'organizations', new_organization_id);

  return new_organization_id;
end;
$$;

create function public.create_team(
  p_store_id uuid,
  p_name text,
  p_description text default null,
  p_color text default '#6366F1'
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  new_team_id uuid;
  current_membership_id uuid;
  target_organization_id uuid;
begin
  if current_user_id is null or not public.has_store_permission(p_store_id, 'teams.manage') then
    raise exception 'You do not have permission to create teams in this store.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 80 then
    raise exception 'Team name must be between 2 and 80 characters.' using errcode = '22023';
  end if;
  if p_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'Team color must be a six-digit hex color.' using errcode = '22023';
  end if;

  select s.organization_id into target_organization_id
  from public.stores s where s.id = p_store_id and s.active;
  if target_organization_id is null then
    raise exception 'Store not found or inactive.' using errcode = 'P0002';
  end if;

  insert into public.teams (store_id, name, description, color)
  values (p_store_id, btrim(p_name), nullif(btrim(coalesce(p_description, '')), ''), p_color)
  returning id into new_team_id;

  select sm.id into current_membership_id
  from public.store_memberships sm
  where sm.store_id = p_store_id and sm.user_id = current_user_id and sm.active;

  if current_membership_id is not null then
    insert into public.team_members (team_id, store_id, store_membership_id)
    values (new_team_id, p_store_id, current_membership_id);
    update public.teams set leader_membership_id = current_membership_id
    where id = new_team_id;
  end if;

  insert into public.audit_log (organization_id, store_id, actor_user_id, action, entity_table, entity_id)
  values (target_organization_id, p_store_id, current_user_id, 'team.created', 'teams', new_team_id);

  return new_team_id;
end;
$$;

create function public.create_store_invitation(
  p_store_id uuid,
  p_email text,
  p_role_id uuid,
  p_supervisor_id uuid default null
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, auth, extensions
as $$
declare
  current_user_id uuid := auth.uid();
  store_organization_id uuid;
  invitation_token text := encode(gen_random_bytes(32), 'hex');
begin
  if current_user_id is null or not public.has_store_permission(p_store_id, 'employees.manage') then
    raise exception 'You do not have permission to invite employees to this store.' using errcode = '42501';
  end if;
  if p_email is null or length(btrim(p_email)) not between 3 and 320 or position('@' in p_email) < 2 then
    raise exception 'A valid invitation email is required.' using errcode = '22023';
  end if;
  if lower(btrim(p_email)) = lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'You cannot create an invitation for your own account.' using errcode = '42501';
  end if;

  select s.organization_id into store_organization_id
  from public.stores s where s.id = p_store_id and s.active;
  if store_organization_id is null then
    raise exception 'Store not found or inactive.' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.roles r
    where r.id = p_role_id and r.scope = 'store' and r.active
      and (r.organization_id is null or r.organization_id = store_organization_id)
  ) then
    raise exception 'Role is not valid for this store.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.store_memberships sm
    where sm.store_id = p_store_id
      and sm.user_id = (select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)))
      and sm.active
  ) then
    raise exception 'This person is already an active store member.' using errcode = '23505';
  end if;
  if not exists (
    select 1
    from public.role_grants rg
    where rg.grantable_role_id = p_role_id
      and rg.granting_role_id in (
        select sm.role_id from public.store_memberships sm
        where sm.store_id = p_store_id and sm.user_id = current_user_id and sm.active
        union
        select om.role_id from public.organization_memberships om
        where om.organization_id = store_organization_id and om.user_id = current_user_id and om.active
      )
  ) then
    raise exception 'You are not allowed to assign that role.' using errcode = '42501';
  end if;
  if p_supervisor_id is not null and not exists (
    select 1 from public.store_memberships sm
    where sm.id = p_supervisor_id and sm.store_id = p_store_id and sm.active
  ) then
    raise exception 'Supervisor must be an active member of the same store.' using errcode = '22023';
  end if;
  if p_supervisor_id is not null then
    if not public.can_view_store_membership(p_store_id, p_supervisor_id) then
      raise exception 'You cannot assign a supervisor outside your reporting scope.' using errcode = '42501';
    end if;
  end if;

  update public.invitations
  set revoked_at = now()
  where organization_id = store_organization_id
    and store_id = p_store_id
    and email = lower(btrim(p_email))
    and accepted_at is null
    and revoked_at is null
    and expires_at <= now();

  insert into public.invitations (
    organization_id, store_id, email, role_id, supervisor_id,
    token_hash, invited_by, expires_at
  )
  values (
    store_organization_id, p_store_id, lower(btrim(p_email)), p_role_id, p_supervisor_id,
    extensions.digest(invitation_token, 'sha256'), current_user_id, now() + interval '7 days'
  );
  insert into public.audit_log (organization_id, store_id, actor_user_id, action, entity_table)
  values (store_organization_id, p_store_id, current_user_id, 'employee.invited', 'invitations');

  return invitation_token;
end;
$$;

create function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth, extensions
as $$
declare
  current_user_id uuid := auth.uid();
  current_email text := lower(auth.jwt() ->> 'email');
  invitation public.invitations%rowtype;
  membership_id uuid;
begin
  if current_user_id is null or current_email is null then
    raise exception 'Sign in with the invited email address to accept this invitation.' using errcode = '42501';
  end if;

  select * into invitation
  from public.invitations i
  where i.token_hash = extensions.digest(p_token, 'sha256')
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now()
  for update;

  if not found or invitation.email <> current_email then
    raise exception 'Invitation is invalid, expired, or belongs to another email address.' using errcode = '22023';
  end if;

  if invitation.store_id is null then
    insert into public.organization_memberships (organization_id, user_id, role_id)
    values (invitation.organization_id, current_user_id, invitation.role_id)
    on conflict (organization_id, user_id) do update set active = true
    returning id into membership_id;
  else
    insert into public.store_memberships (store_id, user_id, role_id, supervisor_id)
    values (invitation.store_id, current_user_id, invitation.role_id, invitation.supervisor_id)
    on conflict (store_id, user_id) do update set
      active = true,
      role_id = excluded.role_id,
      supervisor_id = excluded.supervisor_id
    returning id into membership_id;

    insert into public.organization_memberships (organization_id, user_id, role_id)
    select invitation.organization_id, current_user_id, r.id
    from public.roles r
    where r.organization_id is null
      and r.scope = 'organization'
      and r.key = 'organization_member'
    on conflict (organization_id, user_id) do nothing;
  end if;

  update public.invitations set accepted_at = now() where id = invitation.id;
  insert into public.audit_log (organization_id, store_id, actor_user_id, action, entity_table, entity_id)
  values (invitation.organization_id, invitation.store_id, current_user_id, 'invitation.accepted', 'invitations', invitation.id);

  return membership_id;
end;
$$;

create function public.revoke_store_invitation(p_token text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, extensions
as $$
declare
  invitation public.invitations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  select * into invitation
  from public.invitations i
  where i.token_hash = extensions.digest(p_token, 'sha256')
    and i.accepted_at is null
    and i.revoked_at is null
  for update;

  if not found or (
    invitation.invited_by <> auth.uid()
    and not public.has_store_permission(invitation.store_id, 'employees.manage')
  ) then
    raise exception 'Invitation not found or cannot be revoked.' using errcode = '42501';
  end if;

  update public.invitations set revoked_at = now() where id = invitation.id;
  insert into public.audit_log (organization_id, store_id, actor_user_id, action, entity_table, entity_id)
  values (invitation.organization_id, invitation.store_id, auth.uid(), 'invitation.revoked', 'invitations', invitation.id);
end;
$$;

insert into public.permissions (key, description) values
  ('organizations.read', 'Read organization details'),
  ('organizations.manage', 'Manage organization settings'),
  ('stores.read', 'Read assigned store information'),
  ('stores.read.all', 'Read every store in the organization'),
  ('stores.manage', 'Manage assigned store settings'),
  ('employees.read', 'See store employee directory'),
  ('employees.read.all', 'Read all employee memberships in authorized stores'),
  ('employees.read.reports', 'Read direct and indirect reports'),
  ('employees.manage', 'Manage store employee memberships and invitations'),
  ('teams.read', 'Read store teams'),
  ('teams.manage', 'Create and manage store teams'),
  ('tasks.read', 'Read task assignments'),
  ('tasks.verify', 'Verify task completions'),
  ('training.read', 'Read training assignments'),
  ('communication.read', 'Read store communication'),
  ('recognition.read', 'Read employee recognition'),
  ('reports.read', 'Read store reports'),
  ('settings.manage', 'Manage workspace settings')
on conflict (key) do nothing;

insert into public.roles (organization_id, name, key, scope) values
  (null, 'Organization Administrator', 'organization_admin', 'organization'),
  (null, 'Organization Member', 'organization_member', 'organization'),
  (null, 'Multi-Store Leader', 'multi_store_leader', 'store'),
  (null, 'General Manager', 'general_manager', 'store'),
  (null, 'Assistant General Manager', 'assistant_general_manager', 'store'),
  (null, 'Shift Leader', 'shift_leader', 'store'),
  (null, 'Crew Member', 'crew_member', 'store')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.organization_id is null
  and (
    r.key = 'organization_admin'
    or (r.key = 'organization_member' and p.key in ('organizations.read'))
    or (r.key = 'multi_store_leader' and p.key in (
      'stores.read', 'stores.read.all', 'stores.manage', 'employees.read', 'employees.read.all',
      'employees.manage', 'teams.read', 'teams.manage', 'tasks.read', 'tasks.verify',
      'training.read', 'communication.read', 'recognition.read', 'reports.read', 'settings.manage'
    ))
    or (r.key = 'general_manager' and p.key in (
      'stores.read', 'stores.manage', 'employees.read', 'employees.read.all', 'employees.manage',
      'teams.read', 'teams.manage', 'tasks.read', 'tasks.verify', 'training.read',
      'communication.read', 'recognition.read', 'reports.read', 'settings.manage'
    ))
    or (r.key = 'assistant_general_manager' and p.key in (
      'stores.read', 'employees.read', 'employees.read.reports', 'employees.manage',
      'teams.read', 'teams.manage', 'tasks.read', 'tasks.verify', 'training.read',
      'communication.read', 'recognition.read', 'reports.read'
    ))
    or (r.key = 'shift_leader' and p.key in (
      'stores.read', 'employees.read', 'employees.read.reports', 'teams.read',
      'tasks.read', 'tasks.verify', 'training.read', 'communication.read', 'recognition.read'
    ))
    or (r.key = 'crew_member' and p.key in (
      'stores.read', 'teams.read', 'tasks.read', 'training.read', 'communication.read', 'recognition.read'
    ))
  )
on conflict do nothing;

insert into public.role_grants (granting_role_id, grantable_role_id)
select granter.id, assignable.id
from public.roles granter
join public.roles assignable on assignable.organization_id is null and assignable.scope = 'store'
where granter.organization_id is null
  and (
    granter.key in ('organization_admin', 'multi_store_leader')
    or (granter.key = 'general_manager' and assignable.key in ('assistant_general_manager', 'shift_leader', 'crew_member'))
    or (granter.key = 'assistant_general_manager' and assignable.key in ('shift_leader', 'crew_member'))
    or (granter.key = 'shift_leader' and assignable.key = 'crew_member')
  )
on conflict do nothing;

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.store_memberships enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.invitations enable row level security;
alter table public.audit_log enable row level security;

create policy "organization members can read their organizations"
  on public.organizations for select to authenticated
  using (public.is_org_member(id) or public.has_org_permission(id, 'organizations.read'));
create policy "organization administrators can update organizations"
  on public.organizations for update to authenticated
  using (public.has_org_permission(id, 'organizations.manage'))
  with check (public.has_org_permission(id, 'organizations.manage'));

create policy "users can read their own profile or permitted employees"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.store_memberships target
      where target.user_id = profiles.id
        and public.can_view_store_membership(target.store_id, target.id)
    )
    or exists (
      select 1 from public.organization_memberships target
      where target.user_id = profiles.id
        and public.has_org_permission(target.organization_id, 'employees.read.all')
    )
  );
create policy "users can update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "store members can read their stores"
  on public.stores for select to authenticated
  using (public.has_store_permission(id, 'stores.read') or public.has_store_permission(id, 'stores.read.all'));
create policy "authorized managers can update stores"
  on public.stores for update to authenticated
  using (public.has_store_permission(id, 'stores.manage'))
  with check (public.has_store_permission(id, 'stores.manage'));

create policy "authenticated users can read permission definitions"
  on public.permissions for select to authenticated using (true);
create policy "members can read applicable roles"
  on public.roles for select to authenticated
  using (
    (organization_id is null)
    or public.is_org_member(organization_id)
  );
create policy "members can read role permission mappings"
  on public.role_permissions for select to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id));
create policy "members can read role delegation rules"
  on public.role_grants for select to authenticated
  using (exists (select 1 from public.roles r where r.id = granting_role_id));

create policy "users and authorized managers can read organization memberships"
  on public.organization_memberships for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.has_org_permission(organization_id, 'employees.read.all')
  );

create policy "users and authorized managers can read store memberships"
  on public.store_memberships for select to authenticated
  using (public.can_view_store_membership(store_id, id));

create policy "store members can read teams"
  on public.teams for select to authenticated
  using (public.is_store_member(store_id) or public.has_store_permission(store_id, 'teams.read'));
create policy "authorized managers can create teams"
  on public.teams for insert to authenticated
  with check (public.has_store_permission(store_id, 'teams.manage'));
create policy "authorized managers can update teams"
  on public.teams for update to authenticated
  using (public.has_store_permission(store_id, 'teams.manage'))
  with check (public.has_store_permission(store_id, 'teams.manage'));
create policy "store members can read team membership"
  on public.team_members for select to authenticated
  using (public.is_store_member(store_id));
create policy "authorized managers can add team members"
  on public.team_members for insert to authenticated
  with check (public.has_store_permission(store_id, 'teams.manage'));
create policy "authorized managers can remove team members"
  on public.team_members for delete to authenticated
  using (public.has_store_permission(store_id, 'teams.manage'));

create policy "managers can read store invitations"
  on public.invitations for select to authenticated
  using (public.has_store_permission(store_id, 'employees.manage'));

create policy "authorized managers can read audit history"
  on public.audit_log for select to authenticated
  using (
    public.has_org_permission(organization_id, 'reports.read')
    or (store_id is not null and public.has_store_permission(store_id, 'reports.read'))
  );

revoke all on table
  public.organizations,
  public.profiles,
  public.stores,
  public.permissions,
  public.roles,
  public.role_permissions,
  public.role_grants,
  public.organization_memberships,
  public.store_memberships,
  public.teams,
  public.team_members,
  public.invitations,
  public.audit_log
from anon, authenticated;

grant select on public.organizations to authenticated;
grant update (name) on public.organizations to authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, avatar_path) on public.profiles to authenticated;
grant select on public.stores to authenticated;
grant update (name, time_zone, business_day_starts_at, active) on public.stores to authenticated;
grant select on public.permissions, public.roles, public.role_permissions, public.role_grants to authenticated;
grant select on public.organization_memberships, public.store_memberships to authenticated;
grant select, insert on public.teams to authenticated;
grant update (name, description, color, icon, leader_membership_id, active) on public.teams to authenticated;
grant select, insert, delete on public.team_members to authenticated;
grant select on public.invitations, public.audit_log to authenticated;

revoke all on function public.is_org_member(uuid) from public;
revoke all on function public.has_org_permission(uuid, text) from public;
revoke all on function public.is_store_member(uuid) from public;
revoke all on function public.has_store_permission(uuid, text) from public;
revoke all on function public.can_view_store_membership(uuid, uuid) from public;
revoke all on function public.get_my_permissions() from public;
revoke all on function public.get_my_stores() from public;
revoke all on function public.get_assignable_store_roles(uuid) from public;
revoke all on function public.create_organization(text, text) from public;
revoke all on function public.create_team(uuid, text, text, text) from public;
revoke all on function public.create_store_invitation(uuid, text, uuid, uuid) from public;
revoke all on function public.accept_invitation(text) from public;
revoke all on function public.revoke_store_invitation(text) from public;

grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.has_org_permission(uuid, text) to authenticated;
grant execute on function public.is_store_member(uuid) to authenticated;
grant execute on function public.has_store_permission(uuid, text) to authenticated;
grant execute on function public.can_view_store_membership(uuid, uuid) to authenticated;
grant execute on function public.get_my_permissions() to authenticated;
grant execute on function public.get_my_stores() to authenticated;
grant execute on function public.get_assignable_store_roles(uuid) to authenticated;
grant execute on function public.create_organization(text, text) to authenticated;
grant execute on function public.create_team(uuid, text, text, text) to authenticated;
grant execute on function public.create_store_invitation(uuid, text, uuid, uuid) to authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.revoke_store_invitation(text) to authenticated;
