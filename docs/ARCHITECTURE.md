# CrewPulse Architecture

## Goals and boundaries

CrewPulse is a multi-tenant workforce management application. An organization owns stores; people hold organization and/or store memberships; reporting lines and teams are modeled independently. The initial implementation is deliberately modular and does not include a task engine, chat, achievements, or points ledger.

## Runtime shape

- **Web:** Next.js App Router, React, TypeScript, Tailwind CSS 4.
- **Authentication and data:** Supabase Auth and PostgreSQL accessed with the anon key and the signed-in user's session.
- **Server data access:** `src/lib/supabase/server.ts` creates a cookie-aware Supabase client. `src/lib/supabase/admin.ts` is `server-only` and is limited to invitation email delivery.
- **Validation:** Zod schemas in `src/lib/validation.ts` validate server-action input before any mutation.
- **UI:** Route groups separate authenticated pages from public authentication routes. Reusable components live in `src/components/`; theme values are semantic CSS custom properties.
- **Database changes:** Ordered SQL migrations and pgTAP tests live under `supabase/`.

## Request and authorization flow

1. The authenticated route-group layout verifies the session using `auth.getUser()`. It loads available store choices and permission keys from security-definer RPCs.
2. The sidebar filters navigation from those permission keys. The selected store is carried in the URL and matched against stores returned for the signed-in user.
3. Server pages query data through the session-bound client. PostgreSQL RLS is the final enforcement layer; changing a URL, form field, or hidden navigation item does not grant access.
4. Server actions re-check the user, validate untrusted form data, and call restricted RPCs. Team creation, organization bootstrap, invitation creation, and acceptance execute as database transactions.
5. Role assignment during invitations uses database role-grant rules; a user cannot assign a role to themselves, change memberships directly, or grant a role outside the grantor's delegation.

## Tenant and hierarchy model

`organizations` own `stores`; organization memberships and store memberships are separate. A person can join multiple stores and have different store roles. Store membership contains the optional direct supervisor reference; a trigger prevents cycles, and a recursive policy helper grants managers visibility into direct and indirect reports. Teams use their own membership relation and do not imply reporting authority.

Role definitions, permission definitions, permission assignments, and delegable-role mappings are stored as data. The seeded roles are starting templates, not application authorization branches. Organization administrators and store managers receive their authority through role-to-permission data and database functions.

## Future module boundaries

Training owns separate definitions, rollouts, assignments, and audit events. Its two-party confirmation and reporting cascade do not use task assignments. The legacy task category identifier for training remains reserved for compatibility, but is not offered for ordinary task creation. Other future modules should own their domain services while sharing identity, store scope, and authorization. Point balances should be derived from an immutable ledger; event consumers and achievement rules remain future work.

## Operational and security risks

- **Service-role key:** bypasses RLS. Keep it server-only, use only for Auth invitation email, and rotate it if exposed.
- **Email redirects:** configure exact production site and callback URLs in Supabase; do not use untrusted request hosts.
- **Tenant isolation:** retain RLS on every tenant table; new tables need explicit policies and pgTAP cross-tenant tests.
- **Authorization drift:** update role/permission seeds, grant matrices, navigation mapping, and tests together.
- **Invitation lifecycle:** Auth email delivery follows the database invitation transaction. A mail-provider failure is reported; the unused database invitation expires after seven days.
- **Data retention:** memberships, task history, and audit records should be deactivated or retained rather than physically removed.
- **Timezone correctness:** store event timestamps in UTC and use each store's IANA time zone plus business-day boundary for future schedules.
- **File uploads:** no employee attachment bucket is provisioned yet. Future evidence and profile media must use private buckets with scoped Storage policies.
