# CrewPulse Database

## Current `cp_` schema

The existing CrewPulse database uses bigint identifiers and the `cp_user`, `cp_store`,
`cp_store_user`, `cp_role`, `cp_permission`, and `cp_role_permission` tables described
in [schema.dbml](../supabase/schema.dbml). `cp_role.rank` restricts delegation and
does not grant functionality. `cp_user.is_global_admin` identifies global administrators;
it defaults to false and does not by itself grant permissions.

`cp_user.status` values are 0 (inactive), 1 (active), 2 (suspended), and 3
(terminated). Only 1 grants application access; NULL and other values are inactive.
Store access also requires `cp_store_user.is_active = true`; NULL is inactive.
`cp_store_user.leader_id` identifies a user's direct leader in that store. Profile
picture numbers are reserved for a future predefined picture catalog.

Apply the `cp_authorization` migration to the existing `cp_` database before using
the new workspace. It adds the global-administrator flag, protects privileged
tables and functions from browser roles, validates reporting relationships, and
provides a server-only transactional permission update function. Provision at least
one global administrator directly in the database with an active membership whose
role grants `roles.manage_permissions`. Apply the subsequent `cp_employee_management`
migration to enable employee writes; it adds service-role-only transactional functions
without creating or replacing employee tables. Authorized creation inserts an account
and its primary store membership together. Apply `cp_employee_role_assignment` and then
`cp_employee_role_rpc` to enable role changes with transactional bulk updates and
reporting-rank validation, including on databases where employee management was already installed.
Apply `20261208120000_cp_team_management.sql` after those migrations to enable team
management using the existing `cp_team` and `cp_team_user` tables. Before applying it,
review existing team data: the migration deactivates active teams whose leaders lack an
active account or active membership in that store, and adds missing team memberships for
valid active leaders. It also prevents offboarding an active team leader until their
teams are reassigned or deactivated. Teams deactivated during repair remain inactive after a leader is reassigned.
Apply `20261208130000_cp_team_icons.sql` afterward to enable the complete team icon catalog.
Apply `20261208140000_cp_team_reactivation.sql` to enable authorized team reactivation.
Review and apply migrations to an isolated environment first.
PINs continue to use the existing plaintext
login architecture and must not be sent back to clients.
`SUPABASE_ANON_KEY` must be corrected for browser-role access verification; it is
not used for PIN login or server-side database access.
See [PERMISSIONS.md](./PERMISSIONS.md) for the authorization rules and catalog.

## Legacy prototype schema

The sections below describe the earlier Supabase Auth prototype and its separate
migration; they are not the authorization model used by the `cp_` workspace.

## Conventions

- PostgreSQL UUID primary keys and UTC `timestamptz` audit fields.
- `created_at` and `updated_at` on mutable records; triggers maintain `updated_at`.
- Deactivate organizations, stores, memberships, roles, and teams to preserve historical references.
- Foreign keys and indexes protect tenant references, memberships, reporting lookups, and recent audit history.
- All application tables enable RLS. Session-bound clients use the anon key; no browser code uses a service-role key.

## Initial schema

| Table | Purpose |
| --- | --- |
| `organizations` | Independent tenant and stable URL slug. |
| `stores` | Organization-owned operating locations, time zone, and business-day start. |
| `profiles` | Auth-linked display name and private avatar path; profile metadata grants no permissions. |
| `permissions` | Data-driven permission keys and descriptions. |
| `roles` | Organization- or store-scoped role definitions, including seeded templates. |
| `role_permissions` | Permission assignments for roles. |
| `role_grants` | Which role templates a manager may assign when inviting a store member. |
| `organization_memberships` | User-to-organization membership and organization role. |
| `store_memberships` | User-to-store membership, store role, and optional direct supervisor. |
| `teams` | Store-scoped teams and optional leader membership. |
| `team_members` | Independent many-to-many team membership. |
| `invitations` | Expiring store invitation with a one-way token hash and pending/accepted state. |
| `audit_log` | Append-oriented record of important organization, team, and invitation actions. |

## Authorization functions

- `has_org_permission` / `has_store_permission` resolve membership and role grants in Postgres.
- `can_view_store_membership` allows self-view, authorized all-store employee access, or a manager's reporting subtree.
- `get_my_permissions` and `get_my_stores` return navigation/workspace context; these functions do not replace RLS.
- `create_organization` creates the organization, first store, administrator membership, store manager membership, and audit entry in one transaction.
- `create_team` validates the caller's store permission and records its audit event.
- `create_store_invitation` validates the target role against the data-driven role delegation, blocks self-invites and existing active members, then stores only a hashed token.
- `accept_invitation` checks the signed-in email, expiration, and one-time state before creating membership.

Membership tables intentionally have no direct authenticated insert/update/delete grants. Their sensitive mutations are performed through controlled functions. Role definitions and permission mappings are readable to authenticated users but not writable from the client.

## RLS rules

- Organizations and stores are visible only through authorized memberships.
- Profiles are visible to their owner and appropriately authorized employee managers.
- Store membership visibility is limited to the member, managers with all-employee permission, and managers in the reporting subtree.
- Teams can be read by store members; management mutations require `teams.manage`. A non-null team leader must be an active member of that team.
- Invitations and audit history are limited to managers with relevant permissions.
- Reporting triggers reject circular supervisor chains and serialize hierarchy edits within a store.

## Schema changes and tests

Create a new timestamped migration for every schema change. Update `src/lib/database.types.ts` using `npx supabase gen types typescript --local` after applying local migrations. Add pgTAP tests under `supabase/tests/database/` for new permission and tenant-boundary behavior. Run `supabase db reset` followed by `supabase test db`.

Task assignments/submissions, reward ledgers, achievements/events, and private storage policies are intentionally absent from this first migration.
