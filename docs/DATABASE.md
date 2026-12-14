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

Apply `20261214040000_cp_case_insensitive_signin.sql` before deploying the
corresponding application code. Usernames are matched case-insensitively while PINs
remain case-sensitive. If existing usernames differ only in case, those accounts
cannot sign in until an administrator gives them distinct usernames. The checked
sign-in function is accessible only to the application service role.

Apply `20261212000000_cp_v1_settings_features.sql` after the simple time-off and
calendar migrations. It installs service-role-only checked settings operations,
personal theme/default-store preferences, application metadata, feature availability,
and an audit trail. The application requires this migration to load authenticated
workspaces. Provision `features.manage` and `features.preview` for the appropriate
global administrator's role, and `settings.manage_application` for administrators
who maintain release information; `is_global_admin` alone does not grant these
permissions. Store configuration requires the existing `stores.settings` permission.
The new permission keys are not automatically granted to any role.
For example, after deciding which existing global-administrator role should manage
these settings, grant its role ID explicitly (replace `YOUR_ROLE_ID`):

```sql
insert into public.cp_role_permission(role_id, permission_id)
select YOUR_ROLE_ID, id from public.cp_permission
where key in ('features.manage','features.preview','settings.manage_application')
on conflict (role_id, permission_id) do nothing;
```

Overview and Settings cannot be disabled. Feature state controls interface and
request access independently from role permissions. The Recognition page setting
does not disable task reward credits. Existing recurring-task and cleaning
schedulers continue to preserve operational workflows when a feature is hidden;
changing a feature state does not delete records or pause scheduled occurrences.
Store-hour changes affect future scheduling calculations, not saved task timestamps.
An inactive preferred-store membership is ignored on the next sign-in.

Apply `20261214010000_cp_checklist_auto_start.sql` after the checklist inspection
migration to start an available task atomically when a checklist response is saved or
the task is submitted directly.
Existing task availability, authorization, and submission rules still apply.

Apply `20261214020000_cp_store_creation_transfers.sql` after the authorization,
employee management, team management, inactive-team-membership, and V1 settings
migrations. Active global administrators can create stores from Settings; the creator
is added with their current role. New stores use the database's default time zone and
start time, with a 5:00 AM end time; configure their hours after creation.
The migration grants `stores.manage_memberships` to existing roles named `GM` or
`General Manager`. Other roles can be granted it explicitly; a shared role grant
applies to every member of that role.

An authorized manager can transfer an active employee within their management scope
from the selected store to another store, choosing a lower-ranked role whose permissions
they already hold. Existing active destination memberships must be managed separately.
The source membership is deactivated, unrelated memberships are unchanged, and the
primary designation follows the move if the source was primary. The destination
leader is unassigned. Store balances and historical records remain in their original
stores; existing inactive destination balances are retained. Active direct reports and
team leadership must be reassigned before transfer.

Apply `20261214030000_cp_training_logins.sql` after `cp_authorization`. It stores
an optional shared training password separately from the CrewPulse PIN. Active
employees can view and edit training login notes for active employees in their
selected store, regardless of role; the username comes from `cp_user.username`.
The note belongs to the employee, so employees sharing any of their active stores
can access the same value. It is intentionally stored in readable form and is not
suitable for personal passwords or CrewPulse PINs. Browser database roles cannot
access the table or checked RPCs directly.

Apply `20261212010000_cp_support.sql` after `20261212000000_cp_v1_settings_features.sql`
and the task and time-off migrations. It creates private application-support submissions,
responses, attachments, links, status history, and a private Storage bucket. It grants
`support.create` and `support.view_own` to existing roles, and grants `support.manage`
and `support.respond` to roles currently assigned to active global administrators.
Newly created roles receive those personal grants automatically; active members without
a role retain personal support access. The latter administrative operations also require the acting user to be a global administrator in an
active store membership; managers do not receive access merely from their rank. New roles
and future administrators must receive the appropriate administrative grants when provisioned.
The submission limit is ten per employee per hour; up to three JPEG, PNG, or WebP
attachments of at most 5 MB each are accepted. Support updates appear as an in-app
Help Center badge; no push delivery is installed. Deploy the migration before the new
application code. Run it on the project used by `SUPABASE_URL`, not another project.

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
Apply `20261208150000_cp_training.sql` after the preceding `cp_` migrations to install
independent training definitions, material links, rollouts, assignments, audit events,
and checked service-role operations. The migration copies existing `tasks.manage_training`
role grants to the new `training.manage` permission without removing the legacy key.
Material records are HTTP(S) links, not file uploads. Existing task category identifiers
and data are unchanged. Review this migration against an isolated copy before deployment.
Apply `20261208160000_cp_training_trainer_dispute.sql` after the training migration to
allow an active assigned trainer to reopen their own disputed claims; completion still
requires the recipient's confirmation. The selected store's `cp_store.timezone` must
contain a valid IANA time zone for training deadlines.
Apply `20261208170000_cp_training_cascade.sql` to enable automatic cascading
previews and launches. This migration is independent of Training Groups; it checks
the current hierarchy and exclusions again under lock at launch.
Apply `20261208180000_cp_training_groups.sql` afterward for Training Groups, group
assignments, immutable training versions, and individual training requirements.
Existing rollouts are backfilled to version 1 of their current definition; later
edits create a new version. Group assignments snapshot group metadata and link each
ordered requirement to its exact training version and an existing or new assignment.
New individual requirements use the qualified trainer's existing completed assignment
as their parent and do not cascade. A group assignment can reuse an equivalent active
or completed requirement, unless retraining is explicitly requested.
The Training Library calculates completion from distinct employees with completed
assignments for the current version, including both cascade and individual assignments.
Its denominator excludes inactive accounts and store memberships. Before versioning is
installed, completion is calculated from legacy rollouts for the training definition.
Apply `20261208190000_cp_inactive_team_memberships.sql` after the team management
migrations. It removes existing team links for inactive accounts and store memberships,
and removes those links on future deactivation. Reactivation does not restore team
membership; an authorized manager must add the employee again. Active team leaders
must still be reassigned or their teams deactivated before offboarding. Existing
training assignments and history are not changed.
Apply `20261208200000_cp_task_table_security.sql` after `cp_authorization` to
protect the existing task, instance, assignment and submission tables. The migration
enables RLS and revokes direct browser-role access; task operations must use the
authorized server. It does not create the Assigned Tasks workflow.
Apply `20261208201000_cp_assigned_tasks_foundation.sql` afterward to install the
Assigned Tasks checked operations, collective-recipient snapshots, reward ledger,
and private `cp-task-evidence` Storage bucket. It runs in a transaction and does
not modify existing task or training records. Review and test it in an isolated
environment before deployment; Supabase Storage must be installed with RLS enabled.
Evidence is accessed through authorized server routes, not public bucket URLs.
Rewards are credited atomically once per completed assignment; a collective task
rewards its submitter only. Null balances cannot receive nonzero rewards.
Reassignment retains the prior cancelled assignment and its submission history.
Only original collective recipients who remain active members can act or receive
rewards, and new team members do not inherit an existing assignment.
Apply `20261209110000_cp_task_availability.sql` to enforce the existing task instance's
`available_at` timestamp for starts, submissions, and actionable notifications.
It preserves existing deadlines and adds internal business-day calculations using the
live `cp_store.business_day_start`, `cp_store.buisness_day_end` (existing spelling),
and `cp_store.timezone` columns. Equal start and end times represent a 24-hour day;
nonexistent DST times shift forward and repeated local times use the later occurrence.
The checked one-time creation and preview operations use those store hours and
the selected business date, saving the resolved timestamps and business date on
the instance. Immediate or store-local scheduled availability is supported.
Recurring task creation is not installed by this migration.
Apply `20261209120000_cp_task_checklists.sql` after the availability migration to
enable optional ordered checklists and individual store-wide assignments. Definitions
are copied into occurrence requirements; progress is stored per assignment, while
events and submission snapshots retain completion attribution and evidence history.
Checklist writes and selective returns use checked server-only operations, and a
submission trigger rejects incomplete requirements. Individual store-wide creation
requires `tasks.assign_store` and snapshots active employees in the selected store;
the existing 500-recipient limit applies.
`20261209130000_cp_shared_store_tasks.sql` adds one shared assignment per store task.
Active members of that store with `tasks.submit` and `tasks.complete_shared` can
contribute or submit; the submitter receives the one-time reward. Unlike team
assignments, eligibility follows current active store membership rather than a
recipient snapshot. The migration requires the availability and checklist migrations.
If the shared-store migration is already installed but the scheduling functions are
missing or absent from the PostgREST schema cache, apply
`20261209140000_cp_task_scheduling_repair.sql` after the shared-store migration.
It reinstalls the scheduling functions and refreshes the API schema cache without
replacing shared-store submission eligibility or changing existing task timestamps.
Do not reapply the availability migration after the shared-store migration: it replaces
the submission eligibility function with an older version.
`20261209150000_cp_task_custom_windows.sql` adds checked one-time task windows with
independent start and due business dates and business-boundary or specific times.
Specific starts stay on the selected calendar date even before the store opens. For a
scheduled start, a specific due time at or before the start on the same date falls on
the next calendar date; different due dates are used as selected. Business-day-end
deadlines retain the store's overnight convention. Immediate starts require a future
deadline and do not roll a past specific deadline forward. Preview and creation use the
same store-time-zone calculation. Until this migration is installed, legacy-compatible
windows continue using the earlier checked functions; other windows report the
missing migration. This migration does not implement recurrence or a scheduler.
Apply `20261209160000_cp_task_role_exclusions.sql` after the custom-window migration.
Store-wide tasks can exclude roles, and eligibility follows each member's current store
role. Excluded members cannot view task details or evidence, submit, manage, or review
the task. Individual store-wide assignments retain their records but are omitted from
active progress counts while the assignee has an excluded role.

Apply `20261209170000_cp_recurring_assigned_tasks.sql` next. It reuses
`cp_task_schedule`, creates independent instances and checklist snapshots, and
enforces occurrence uniqueness. Daily, selected-weekday weekly, monthly (using the
last day of shorter months), and custom hour/day/week/month intervals are supported.
Both business dates move by the same number of calendar days. Hourly schedules use
a daily window and an individual time allowance; occurrences that would exceed the
window are not generated. Time calculations use the store's timezone and existing DST
policy. Editing a schedule cancels only unstarted future assignments and uses a new
generation revision; current and historical occurrences remain intact. Paused dates
are skipped on resume. Overdue unfinished occurrences become expired, and managers
with `tasks.override_deadline` can reopen them with a future store-local deadline.

Finally, enable Supabase Cron (`pg_cron`) and run the complete
`20261209180000_cp_recurring_task_cron.sql` as the owner of the recurring functions,
normally `postgres`. It installs a named, every-minute job without replacing a
conflicting job. The scheduler generates up to two store-local days ahead and catches
up missed runs in batches of 100 per schedule per invocation. New recurring tasks
are disabled until the job has completed successfully within the last five minutes;
wait for the first successful run after installation. Keep Cron run logging enabled.
Check the Supabase Cron dashboard or `cron.job_run_details` for failures. A schedule
that encounters an authorization or generation error retains its cursor, records the
error, and retries; the management view flags it for attention. The creator must
retain the permissions and assignment scope required by the schedule. These migrations
must be applied and the job verified on the target database; running the application
alone does not install them.

After the preceding task migrations, apply these complete files in order to an
isolated test database:

1. `20261210100000_cp_cleaning_pool_foundation.sql`
2. `20261210110000_cp_task_expiration.sql`
3. `20261210120000_cp_task_expiration_cron.sql`
4. `20261210130000_cp_cleaning_pool_generation.sql`
5. `20261210140000_cp_cleaning_pool_cron.sql`
6. `20261210150000_cp_checklist_inspection.sql`

Run the Cron files as the owner of the task functions after enabling `pg_cron`.
They install separate every-minute expiration and cleaning jobs and reject conflicting
jobs. Keep Cron run logging enabled and verify both jobs in the Supabase Cron dashboard
or `cron.job_run_details`. The cleaning scheduler must have a successful recent run
before automatic assignments can be enabled in store settings. Schedulers run without
an application session; the existing recurring-task job remains separate.

Cleaning definitions use store-scoped category 0 `cp_task` records and checklist
definitions. Generated optional collective assignments reuse category 4 instances,
checklist snapshots, submissions, approvals and reward grants. Missed occurrences
increase selection priority; successful completions impose the snapshotted cooldown.
Pending approval blocks reuse until review. Editing or disabling a definition does not
rewrite historical requirements.

The inspection migration extends the existing checklist definition and occurrence
snapshots with checkbox, yes/no, and written responses. Existing steps remain
checkboxes; their existing photo settings are preserved. Responses, explanations,
and evidence remain scoped to each assignment and are copied into submission
history. A response may be saved before its conditional evidence is complete, but
the checked submission operation rejects incomplete evidence. Expected answers
identify issues without blocking task completion or changing rewards. Inspection
scores exclude informational questions and unanswered expected-answer questions.
Apply the migration before deploying the matching application code.

**Time off:** Apply `20261210230000_cp_time_off_requests_simple.sql` after the
preceding `cp_` task migrations. The migration expects no existing
`cp_time_off_request` or `cp_time_off_policy` tables. If an earlier attempt was
applied, inspect its schema and data before proceeding; this migration deliberately
does not drop or replace them.

Active store members can create, edit, and delete their own requests. Grant
`time_off.view_store` to the GM and other roles authorized to view store requests;
grant `time_off.manage_policy` to roles allowed to change the notice warning.
The migration creates those permission definitions but does not automatically grant
them. Managers see requests with at least one day remaining, including today; their
past requests are excluded unless they are the manager's own. There is no approval
or denial. The default warning is 14 calendar days, calculated using the original
submission date in the store's time zone; changing the policy recalculates warnings.
Checked service-role RPCs enforce ownership and store access. Test on an isolated
database before applying to a deployed environment.

**Calendar:** Apply `20261211000000_cp_calendar_events.sql` after the simple
time-off migration; migrations are not applied by the application. Grant the new
`calendar.manage_events` permission to the GM and other roles permitted to create,
edit, and delete store events. Grant `time_off.view_store` to roles allowed to see
other employees' time off. The calendar includes historical requests for these roles;
other active members see only their own requests and shared store events. Events are
all-day, scoped to one store, and have an optional description. Checked server-only
RPCs enforce membership and permissions. The store must have a valid IANA time zone.
Test the migration on an isolated database before deploying.

Apply `20261211010000_cp_calendar_event_appearance.sql` afterward to add event
icons and colors and enforce one event per store per day. Existing events receive
a default appearance. If multiple events already exist for a store date, the migration
stops without deleting data; resolve those duplicates before retrying. The application
requires this migration for event appearance.

Apply `20261211020000_cp_dashboard_upcoming_events.sql` after the calendar migrations
to enable the dashboard's bounded, store-scoped upcoming-events query. The checked
server-only function requires an active store membership.

Unsubmitted tasks expire at their resolved deadline and are removed from actionable
counts. Timely submissions remain reviewable after the deadline; a late return for
correction is missed until explicitly reopened. `cp_task_deadline_event` records
missed, deadline and recovery events. Managers can reopen or reissue eligible missed
tasks and record reasoned exemptions and cancellations.

These migrations and interfaces still require end-to-end verification against an
authorized test deployment before production use. Do not apply an unfinished
migration to production.

The employee directory hides inactive employees by default; its account status and
store membership filters can display them for authorized reactivation.
Run each complete migration in order against an isolated copy first. The application
can display the library before the group migration is installed; group management
and individual group assignments require it.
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
