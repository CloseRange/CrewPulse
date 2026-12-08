begin;

select plan(7);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_user_meta_data
) values
  ('10000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'admin@example.test', '', now(), now(), now(), '{"display_name":"Alex Manager"}'),
  ('10000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'crew@example.test', '', now(), now(), now(), '{"display_name":"Casey Crew"}'),
  ('20000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'other@example.test', '', now(), now(), now(), '{"display_name":"Taylor Other"}')
on conflict (id) do nothing;

create temporary table authorization_test_ids (
  organization_id uuid,
  store_id uuid,
  admin_membership_id uuid,
  crew_membership_id uuid,
  admin_role_id uuid
) on commit drop;
grant select, insert, update on authorization_test_ids to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin@example.test"}', true);

insert into authorization_test_ids (organization_id)
values (public.create_organization('Example Restaurant Group', 'Downtown Store'));

reset role;

update authorization_test_ids t
set store_id = s.id,
    admin_membership_id = sm.id,
    admin_role_id = sm.role_id
from public.stores s
join public.store_memberships sm on sm.store_id = s.id
where s.organization_id = t.organization_id
  and sm.user_id = '10000000-0000-0000-0000-000000000001';

insert into public.store_memberships (store_id, user_id, role_id, supervisor_id)
select t.store_id, '10000000-0000-0000-0000-000000000002', r.id, t.admin_membership_id
from authorization_test_ids t
join public.roles r on r.key = 'crew_member' and r.organization_id is null;

update authorization_test_ids t
set crew_membership_id = sm.id
from public.store_memberships sm
where sm.user_id = '10000000-0000-0000-0000-000000000002'
  and sm.store_id = t.store_id;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin@example.test"}', true);

select is(
  (select count(*) from public.organizations),
  1::bigint,
  'an organization administrator can read their own organization'
);
select ok(
  public.can_view_store_membership(
    (select store_id from authorization_test_ids),
    (select crew_membership_id from authorization_test_ids)
  ),
  'a manager can see a subordinate in their reporting hierarchy'
);

select throws_ok(
  $$ update public.store_memberships
     set role_id = (select role_id from authorization_test_ids)
     where id = (select admin_membership_id from authorization_test_ids) $$,
  '42501',
  'permission denied for table store_memberships',
  'authenticated users cannot change store membership roles'
);
select is(
  (select role_id from public.store_memberships where id = (select admin_membership_id from authorization_test_ids)),
  (select admin_role_id from authorization_test_ids),
  'users cannot grant themselves a different role'
);

reset role;
select throws_ok(
  format(
    'update public.store_memberships set supervisor_id = %L where id = %L',
    (select crew_membership_id from authorization_test_ids),
    (select admin_membership_id from authorization_test_ids)
  ),
  '23514',
  'Reporting relationships cannot be circular.',
  'reporting hierarchy rejects circular relationships'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated","email":"other@example.test"}', true);

select is(
  (select count(*) from public.organizations),
  0::bigint,
  'a user outside the tenant cannot read its organization'
);
select is(
  (select count(*) from public.store_memberships),
  0::bigint,
  'a user outside the tenant cannot read store memberships'
);

select * from finish();
rollback;
