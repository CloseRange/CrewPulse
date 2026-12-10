# Feature Status

## Available in this foundation

- Responsive public landing page and authenticated application shell.
- Existing-account username/PIN sign-in against `cp_user`.
- Store-scoped employee directory, hierarchy, profiles, and permission-checked employee management.
- Store team directory and profiles with permission-checked team and membership management.
- Independent cascading training rollouts with recipient confirmation and linked materials.
- My Learning groups assigned training snapshots into compact Outstanding, Upcoming,
  and Completed views; overdue training remains completable. My Crew separates
  trainer actions from employee confirmation.
- Database-driven permission navigation and store selection.
- Light, dark, and system theme modes.
- Server-side `cp_` authorization and transactionally checked role and employee changes.
- Assigned Tasks support employee and team assignments, evidence, approval, and
  completion rewards when the task migrations are installed. One-time tasks use
  the store's business date, hours, and time zone after the availability migration.
  The checklist migration adds required steps, per-step evidence, shared team progress,
  selective correction, and individual assignments to every active store employee.
  The inspection migration adds yes/no and written responses, conditional evidence,
  expected-answer issues and separate inspection scores in task details and approvals.
  Shared store tasks and current-role exclusions require their migrations.
  Recurring daily, weekly, monthly, and custom schedules require the recurrence
  migration and an active Supabase Cron job. Schedules can be edited, paused,
  resumed, and ended; missed occurrences can be reopened by authorized managers.
  Task navigation counts the signed-in employee's own actions; My Crew separately
  counts actionable individual assignments for active direct reports, excluding
  shared assignments. Expired and optional assignments are excluded from actionable
  personal counts. Optional cleaning appears as Bonus Opportunities, with team
  appearance, checklist progress and Applause Points or Crew Credits. The Cleaning
  Pool library shows availability and today's assigned team; its team-grouped
  assignments view supports historical business dates. Rewards are awarded to the
  successful submitter under the existing collective-task rules.
  The cleaning pool and missed-task management interfaces require
  the cleaning and expiration migrations and their Cron jobs; validate them in an
  isolated deployment before production use.

## Not implemented yet

- Editing recurring checklist definitions independently of existing occurrences.
- Automatic GM training qualification.
- Chat, announcements, general notifications, and report calculations.
- General Applause Points ledger, redemption, achievements, and competitions.
- Organization/store management and PWA/offline support.
- Password recovery and invitation acceptance for PIN accounts.
- General-purpose private photo/attachment Storage buckets and policies.

These pages remain clearly labeled placeholders until their backed workflows are delivered.
