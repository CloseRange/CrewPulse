# Initial Implementation Plan

## Phase A — Foundation

- [x] Initialize Next.js App Router, TypeScript, Tailwind, linting, and strict type checking.
- [x] Add Supabase SSR/browser-safe configuration, typed database models, Zod validation, and local environment template.
- [x] Add responsive shell, semantic design tokens, theme selection, and public authentication pages.
- [x] Document the architecture, schema, design system, feature boundaries, setup, and roadmap.

## Phase B — Tenant and access foundation

- [x] Add migrations for organizations, stores, profiles, roles, permissions, organization/store memberships, reporting lines, teams, invitations, and audit history.
- [x] Add RLS and controlled database functions for organization bootstrap, store invitation acceptance, and team creation.
- [x] Add role delegation data and reporting-cycle/team-leader constraints.
- [x] Add pgTAP coverage for tenant isolation, report visibility, role changes, and circular reporting.
- [x] Implement email/password sign-in, reset-password, and invitation link acceptance.

## Phase C — Initial workspace screens

- [x] Create responsive dashboard onboarding and store list.
- [x] Create store-scoped employee directory and invite workflow.
- [x] Create team creation and listing interfaces.
- [x] Create a task page with explicitly identified development data and disabled task actions.
- [x] Add labeled placeholders for unimplemented modules.

## Remaining production-readiness gates

- [ ] Run migrations and pgTAP against the supported local Supabase/Docker toolchain.
- [ ] Complete role-delegation UI for organization-specific role definitions and employee/profile editing.
- [ ] Perform hands-on desktop/tablet/mobile and accessibility verification.
- [ ] Configure production Supabase email provider, redirect allowlist, secrets, backups, observability, and deployment.
- [ ] Design and implement task domain, private evidence storage, idempotent rewards, and activity history in separate phases.

## Known risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Service-role key bypasses RLS | `server-only` module and private env variable; only Auth invitation delivery uses it. |
| New tenant tables may leak data without policies | Enable RLS by default and add explicit policies plus pgTAP cross-tenant checks per migration. |
| Role changes accidentally permit self-escalation | Membership writes are not granted to authenticated users; assignment uses explicit role delegation rules. |
| Reporting graph cycles or visibility errors | Transactional cycle check, recursive reporting visibility function, and database tests. |
| Email callbacks redirected to untrusted hosts | Use configured site URL and explicit Supabase redirect allowlist. |
| Business-day calculations fail around time zones | Retain IANA store time zone and local boundary; store actual events in UTC. |
