# CrewPulse permissions

## Authorization contract

PIN login creates a signed session containing the account ID. On each server request, the application reloads the account, active memberships, selected store, roles, and current permission assignments. Only account status 1 (active) grants access: 0 is inactive, 2 suspended, 3 terminated, and NULL or other values are inactive. Membership `is_active` must be true. Primary active membership is selected initially; switching stores rechecks membership.

The typed key registry and shared checks deny unknown keys. Navigation and client guards improve the interface only; future pages, actions, and APIs must derive the actor from the session and perform fresh server-side account, store, permission, and resource-scope checks. Service-role credentials and PINs must never reach the browser. UI state and caller-supplied actor IDs are not authorization.

A management action also requires its specific action permission. `employees.manage_all` extends the action scope to eligible lower-ranked employees in the selected store; without it, scope is direct and indirect reports. `employees.view` provides the basic store directory, while `employees.view_all` extends management-record visibility. Self-management, equal/higher-ranked targets, cross-store management and unauthorized role delegation are denied. A role assignment additionally requires `employees.assign_role`; both current and proposed roles must rank below the actor, and proposed permissions must be a subset of the actor's current-store permissions. The reporting trigger rejects self-reporting and cycles.

Rank is only a hierarchy restriction, not a feature grant: Crew Member 0, Shift Leader 10, AGM 20, GM 30, Multi-Store Leader 40, Administrator 100. Actual role names in the catalog may differ. `roles.manage_permissions` plus `cp_user.is_global_admin` is required for global permission edits. Actors cannot edit their own roles or equal/higher ranks, or newly grant permissions they lack. Creating, editing, or deleting a role likewise requires global administrator status and the respective `roles.create`, `roles.edit`, or `roles.delete` permission. Role definitions must stay below the actor's rank, and assigned roles cannot be deleted. The server-only database functions serialize updates and protect the last active global permission administrator. Role definitions and permission assignments are global, so edits affect every store. The existing migration must be applied and the initial global administrator provisioned by a database administrator.

The employee and transfer role pickers compare actual database permission grants,
including keys not recognized by the current UI, with the selected store role. They
use the same lower-rank and permission-subset rules as the checked database operations;
global administrator status alone does not bypass those rules.

Employee mutations use the `cp_employee_management` migration's server-only transactional function. Creating an employee requires `employees.create` and `employees.assign_role`; assigning a leader also requires `employees.assign_leader`. A creator without `employees.manage_all` must place the employee within their reporting tree. Account name, hire date, username, PIN, and account-wide activation changes require the relevant permission and management scope in the selected store, plus either the employee's primary store or global administrator status. Account reactivation applies only to inactive status 0; suspended and terminated accounts are not automatically restored.

The `cp_employee_role_assignment` and `cp_employee_role_rpc` migrations enable role changes that validate existing reporting relationships: a leader must rank above their reports. Bulk role and leader changes validate up to 100 selected employees in one transaction; a rejected target leaves all selections unchanged. Directory management and crew counts use the visible employees' role ranks (above zero and zero respectively); unknown ranks are excluded.

Store activation changes only the selected membership. Account deactivation disables access to every store. Active direct reports must be reassigned before their leader's store membership is deactivated, and in every store before their leader's account is deactivated. Reactivation requires an active assigned leader where one is set. Profiles show management details only for the employee, their reporting hierarchy, or actors with `employees.view_all`; store memberships are limited to stores the actor may view.

Employees may open their own profile without `employees.view`; viewing another employee's profile requires that permission. Each displayed store membership uses that store's visibility and reporting scope, including for Applause balances. Team details require `teams.view`, and profile team changes use the same checked team operations as the Teams page.

Team reads require `teams.view`. Team mutations require the relevant `teams.create`,
`teams.edit`, `teams.deactivate`, `teams.assign_leader`, or `teams.manage_members`
permission and an active selected-store membership. A manager can manage a team they
lead or one whose leader is in their management scope; other leaders must have lower
rank. Each affected employee must independently be in scope and lower-ranked, except
that a manager may select themselves. Leaders and added members must have an active
account and store membership. Team leaders are automatically added to their team and
cannot be removed while it is active. Removing inactive members requires provable
same-store scope and rank. Bulk changes and adding a leader's direct reports are checked
transactionally. Team memberships neither change reporting relationships nor grant
management authority. Before deactivating an account or store membership, reassign or
deactivate any active teams led by that employee. The migration and its handling of
legacy teams are described in [DATABASE.md](./DATABASE.md).
Reactivation requires `teams.deactivate`, the same team scope, and an active leader.
Team and store Applause totals are unavailable if any included balance is hidden by
employee visibility rules or is NULL. These totals are current balances, not competition scores.

Training is separate from task assignments. Active store members can access only their
own learning and trainee assignments; `training.manage` grants creation, launch, and
management within the actor's current reporting scope and rank. The migration copies
existing `tasks.manage_training` grants to `training.manage`. Rollouts snapshot authorized
reporting paths, including intermediate supervisors; each recipient must confirm training
before their children unlock. Excluded supervisors with included descendants and missing
reporting roots must be resolved before launch. Deadlines start on unlock. The assigned
trainer or an authorized manager can reopen disputes; exempt or cancelled assignments do
not unlock descendants. A pending
assignment can be explicitly reassigned only to an active, completed trainer within the
manager's scope; its earlier trainer and state remain in the audit event. Store switching
and account status are rechecked for every mutation.

`training.manage` also controls Training Group management and employee assignment.
The target must be an active lower-ranked employee in the manager's reporting scope
(or `employees.manage_all` scope). The trainer must be an active higher-ranked
manager with `training.manage`, in the target's reporting chain, who completed every
exact training version in the group. Individual requirements use the same
trainer-conducts / recipient-confirms workflow and do not unlock subordinates.

The Training Library completion indicator counts distinct active employees with a
completed assignment for the current training version. Employees with an active account
and store membership are included even if they have no assignment. Managers with
`employees.view_all` see store-wide totals; other training managers see themselves and
employees they can manage. Older versions do not count toward the current version.

Assigned Tasks use the existing task permissions and the selected active store.
Creating requires both `tasks.create` and `tasks.assign`; individual recipients must
be the actor or lower-ranked reports unless `tasks.assign_store` expands scope.
Team assignment is rejected if any active team member is outside that scope. Collective
completion also requires `tasks.complete_shared`, and only original, non-exempt
recipients who remain active members can submit. Configuring nonzero rewards requires
the corresponding `points.award_applause` or `points.award_credits` permission.
Individual store-wide creation requires `tasks.assign_store` and assigns active
members of the selected store. Checklist updates require current task submission
eligibility, and a submitted checklist is locked until returned for correction.
Shared store task creation also requires `tasks.assign_store`; current active
members with both `tasks.submit` and `tasks.complete_shared` can contribute and
submit. Shared rewards go only to the submitter.
Store-wide role exclusions are evaluated against the current store role, including
after a role change, for task visibility, evidence, completion, management, and
approval. Excluded individual assignments do not count as outstanding in the
management display. Recurring creation uses the same assignment and reward permissions;
generation rechecks the creator's current permissions and assignment scope. Editing,
pausing, resuming, or ending a schedule requires `tasks.edit` and management scope over
its original assignment. Reopening a missed occurrence requires
`tasks.override_deadline` and management scope.
Review requires `tasks.verify` in the submitter's active reporting chain, or
`tasks.verify_all` for the store, and a higher rank; self-approval is never allowed.
Management actions require their specific permission and assignment scope. Task
details and evidence are filtered server-side independently of role preview.
The management progress display counts only assignments visible to the current user.

## Permission catalog

The following assignments are the database snapshot inspected during implementation, not a seed. They may change when an administrator edits a global role; the database is the source of truth. Update this document and the typed registry when permission definitions or rules change.

| Key | Purpose | Scope / special requirements | Assigned roles at inspection |
| --- | --- | --- | --- |
| achievements.award | Manually grant achievements | Selected authorized store. | General Manager |
| achievements.create | Create achievement definitions | Selected authorized store. | General Manager |
| achievements.deactivate | Disable future achievement unlocks | Selected authorized store. | General Manager |
| achievements.edit | Modify achievement definitions | Selected authorized store. | General Manager |
| achievements.revoke | Correct incorrectly granted achievements | Selected authorized store. | General Manager |
| achievements.view | View available and unlocked achievements | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| announcements.create | Publish announcements | Selected authorized store. | Assistant Manager, General Manager |
| announcements.manage | Edit and manage announcements | Selected authorized store. | General Manager |
| announcements.view_acknowledgments | Track announcement acknowledgment progress | Selected authorized store. | Assistant Manager, General Manager |
| audit.view | View authorized management activity history | Selected authorized store. | General Manager |
| certifications.award | Certify employees in skills and stations | Selected authorized store. | Assistant Manager, General Manager |
| certifications.manage | Create and modify certification definitions | Selected authorized store. | General Manager |
| certifications.revoke | Revoke employee certifications | Selected authorized store. | General Manager |
| certifications.view | View accessible employee certifications | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| communication.create_channel | Create communication channels | Selected authorized store. | General Manager |
| communication.manage_channel | Configure channels and memberships | Selected authorized store. | General Manager |
| communication.moderate | Moderate messages in authorized channels | Selected authorized store. | General Manager |
| communication.send | Send messages in accessible channels | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| communication.view | View accessible communication channels | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| competitions.finalize | Finalize results and grant rewards | Selected authorized store. | General Manager |
| competitions.manage | Create and modify competitions | Selected authorized store. | General Manager |
| competitions.view | View active competitions and leaderboards | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| development.coach | Record employee coaching and feedback | Selected authorized store. | Assistant Manager, General Manager |
| development.manage | Create and assign development plans | Selected authorized store. | Assistant Manager, General Manager |
| development.view | View authorized employee development plans | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| employees.assign_leader | Change employee reporting relationships | Selected store; management scope and cycle prevention apply. | General Manager |
| employees.assign_role | Change employee roles | Selected store; requires management scope, lower ranks and no privilege escalation. | General Manager |
| employees.change_username | Change employee login usernames | Selected store; management actions additionally require reporting scope or employees.manage_all. | General Manager |
| employees.create | Create employee accounts | Selected store; management actions additionally require reporting scope or employees.manage_all. | General Manager |
| employees.deactivate | Disable employee accounts or memberships | Selected store; management actions additionally require reporting scope or employees.manage_all. | General Manager |
| employees.edit | Modify employee information | Selected store; management actions additionally require reporting scope or employees.manage_all. | General Manager |
| employees.manage_all | Extend granted employee management permissions to all eligible employees within an authorized store | Selected store; extends management scope only, not action permissions. | General Manager |
| employees.reactivate | Restore employee access | Selected store; management actions additionally require reporting scope or employees.manage_all. | General Manager |
| employees.reset_pin | Reset employee login PINs | Selected store; management actions additionally require reporting scope or employees.manage_all. | General Manager |
| employees.view | View employee directory | Selected store; basic directory only. | Assistant Manager, General Manager, Team Lead, Team Member |
| employees.view_all | View employee management records outside the reporting hierarchy within an authorized store | Selected store; extends employee management-record visibility. | General Manager |
| employees.view_private | View restricted employee information | Selected store; management actions additionally require reporting scope or employees.manage_all. | General Manager |
| goals.manage | Create and assign goals | Selected authorized store. | General Manager |
| goals.view | View accessible individual and team goals | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| incidents.create | Submit incident reports | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| incidents.edit | Modify incident information | Selected authorized store. | Assistant Manager, General Manager |
| incidents.investigate | Record incident findings and involved employees | Selected authorized store. | Assistant Manager, General Manager |
| incidents.resolve | Close incident investigations | Selected authorized store. | General Manager |
| incidents.view | View authorized incident records | Selected authorized store. | Assistant Manager, General Manager |
| incidents.view_sensitive | Access restricted incident information | Selected authorized store. | General Manager |
| inspections.manage | Create and configure inspection templates | Selected authorized store. | General Manager |
| inspections.perform | Complete store inspections | Selected authorized store. | Assistant Manager, General Manager, Team Lead |
| inspections.verify | Review completed store inspections | Selected authorized store. | Assistant Manager, General Manager |
| inspections.view | View inspection records | Selected authorized store. | Assistant Manager, General Manager, Team Lead |
| maintenance.manage | Assign and update maintenance tickets | Selected authorized store. | Assistant Manager, General Manager |
| maintenance.report | Submit equipment or facility issues | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| maintenance.resolve | Mark maintenance issues as resolved | Selected authorized store. | Assistant Manager, General Manager |
| maintenance.view | View reported maintenance issues | Selected authorized store. | Assistant Manager, General Manager, Team Lead |
| metrics.manage | Enter and modify store performance metrics | Selected authorized store. | General Manager |
| points.adjust | Correct employee point balances | Selected authorized store. | General Manager |
| points.award_applause | Manually award monthly reward points | Selected authorized store. | Assistant Manager, General Manager |
| points.award_credits | Manually award permanent credits | Selected authorized store. | General Manager |
| points.manage_periods | Manage monthly reward periods | Selected authorized store. | General Manager |
| points.view_history | View employee currency transactions | Selected authorized store. | General Manager |
| recognition.give | Recognize fellow employees | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| recognition.view | View employee recognition activity | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| reports.export | Export authorized report data | Selected authorized store. | General Manager |
| reports.view | View authorized store reports | Selected authorized store. | Assistant Manager, General Manager |
| reports.view_all_stores | Compare reports across authorized stores | Reporting across stores the user is authorized to access; no implicit store membership. | None |
| resources.manage | Upload and modify store resources | Selected authorized store. | General Manager |
| resources.view | Access store reference materials | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| rewards.fulfill | Confirm delivery of real-world rewards | Selected authorized store. | General Manager |
| rewards.manage | Create and modify available rewards | Selected authorized store. | General Manager |
| rewards.redeem | Redeem available employee rewards | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| roles.create | Create custom roles | Global role catalog; changes require an authorized global administrator and delegation checks. | None |
| roles.delete | Remove unused roles | Global role catalog; changes require an authorized global administrator and delegation checks. | None |
| roles.edit | Modify existing roles | Global role catalog; changes require an authorized global administrator and delegation checks. | None |
| roles.manage_permissions | Configure permissions granted to roles | Global role catalog; changes require an authorized global administrator and delegation checks. | None |
| roles.view | View available roles | Global role catalog; changes require an authorized global administrator and delegation checks. | General Manager |
| shifts.assign_manager | Designate the manager responsible for a shift | Selected authorized store. | Assistant Manager, General Manager |
| shifts.check_in | Start a personal shift | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| shifts.check_out | End a personal shift | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| shifts.confirm_corrections | Approve requested shift corrections | Selected authorized store. | Assistant Manager, General Manager |
| shifts.manage | Create and modify employee shift records | Selected authorized store. | Assistant Manager, General Manager, Team Lead |
| shifts.view_current | View employees currently working | Selected authorized store. | Assistant Manager, General Manager, Team Lead |
| shifts.view_history | View historical employee shifts | Selected authorized store. | Assistant Manager, General Manager, Team Lead |
| shifts.view_own | View personal shift history | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| stores.create | Create additional stores | Selected authorized store. | None |
| stores.edit | Modify store information | Selected authorized store. | General Manager |
| stores.manage_memberships | Assign employees to stores | Selected authorized store. | None |
| stores.settings | Modify store configuration | Selected authorized store. | General Manager |
| stores.view | View store information | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| tasks.assign | Assign tasks to employees or teams | Selected authorized store. | Assistant Manager, General Manager, Team Lead |
| tasks.assign_store | Create assignments for the entire store | Selected authorized store. | General Manager |
| tasks.cancel | Cancel active task assignments | Selected authorized store. | General Manager |
| tasks.complete_shared | Complete shared team or store tasks | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| tasks.create | Create reusable task definitions | Selected authorized store. | Assistant Manager, General Manager |
| tasks.deactivate | Deactivate reusable task definitions | Selected authorized store. | General Manager |
| tasks.edit | Modify task definitions | Selected authorized store. | General Manager |
| tasks.exempt | Exempt employees from task requirements | Selected authorized store. | General Manager |
| tasks.manage_cleaning_pool | Configure randomized cleaning tasks | Selected authorized store. | General Manager |
| tasks.manage_daily | Configure recurring daily operations | Selected authorized store. | General Manager |
| tasks.manage_lists | Create and modify reusable task lists | Selected authorized store. | General Manager |
| tasks.manage_schedules | Configure automatic task generation | Selected authorized store. | General Manager |
| tasks.manage_training | Legacy training permission retained for compatibility | Copied to `training.manage` by the training migration. | General Manager |
| tasks.override_deadline | Modify existing assignment deadlines | Selected authorized store. | General Manager |
| tasks.reassign | Change existing task assignments | Selected authorized store. | Assistant Manager, General Manager |
| tasks.submit | Submit task completion and evidence | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| tasks.verify | Approve or reject task submissions | Selected store; authorized reporting scope. | Assistant Manager, General Manager, Team Lead |
| tasks.verify_all | Verify tasks outside direct reporting hierarchy | Selected store; eligible tasks outside reporting scope. | General Manager |
| tasks.view | View accessible task assignments | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| tasks.view_all | View all tasks within the store | Selected authorized store. | Assistant Manager, General Manager |
| tasks.view_subordinates | View tasks assigned to subordinates | Selected authorized store. | Assistant Manager, General Manager, Team Lead |
| teams.assign_leader | Change designated team leaders | Selected authorized store. | Assistant Manager, General Manager |
| teams.create | Create new teams | Selected authorized store. | Assistant Manager, General Manager |
| teams.deactivate | Deactivate existing teams | Selected authorized store. | General Manager |
| teams.edit | Modify team information | Selected authorized store. | Assistant Manager, General Manager |
| teams.manage_members | Add and remove team members | Selected authorized store. | Assistant Manager, General Manager |
| teams.view | View teams and members | Selected authorized store. | Assistant Manager, General Manager, Team Lead, Team Member |
| training.manage | Create and manage training rollouts | Selected store, reporting scope, and rank. | Copied from existing `tasks.manage_training` grants |
