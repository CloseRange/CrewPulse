# CrewPulse

CrewPulse is a responsive workforce management foundation. Users sign in with a username and PIN from Supabase's `cp_user` table. Active store memberships and role permissions control employee and team management and workspace access. Task execution, approvals, chat, achievements, and points workflows are not implemented yet.

## Requirements

- Node.js 20.9 or later
- npm 10 or later
- Docker Desktop for local Supabase development and database tests

## Local setup

1. Install dependencies:

   ```powershell
   npm ci
   ```

2. Copy `.env.example` to `.env.local` and set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a long random `SESSION_SECRET`. The service-role key is server-only and must never use a `NEXT_PUBLIC_` prefix.

3. Ensure the Supabase project's existing `cp_` schema contains user accounts, teams, role ranks, and permission assignments. Apply the `cp_authorization`, `cp_employee_management`, `cp_employee_role_assignment`, `cp_employee_role_rpc`, `cp_team_management`, `cp_team_icons`, `cp_team_reactivation`, and `cp_training` migrations in timestamp order to that database, and provision a global administrator as described in [docs/DATABASE.md](./docs/DATABASE.md). Authorized managers can manage employee accounts, teams, and training.

4. Start Next.js:

   ```powershell
   npm run dev
   ```

5. Sign in using a username and PIN from `cp_user`.

## Development commands

```powershell
npm run dev
npm run lint
npm run typecheck
npm run build
npm run test:permissions
npm run test:db
```

In `npm run dev`, signed-in users can open `/debug/permissions` from Settings to inspect their actual permissions, refresh the catalog, and preview role-based navigation and client-side permission guards. Preview is in-memory and resets on a full reload; it never changes server-side authorization, server-rendered content, or action permissions. The debugger and preview are unavailable in production. Use isolated development data.

`npm run test:permissions` includes isolated PostgreSQL authorization tests. `npm run test:db` runs the legacy pgTAP tests against a local Supabase stack; the current `cp_` migration also requires the existing `cp_` schema to be present locally. Generate updated client types after changing migrations:

```powershell
npx supabase gen types typescript --local > src/lib/database.types.ts
```

## Security essentials

- Login checks plaintext PINs on the server with the service-role key and creates a signed, eight-hour session cookie. This is a temporary preview, not production-ready authentication.
- Store access and permissions are reloaded on the server. Global permission edits require the server-only migration and an authorized global administrator. See [docs/PERMISSIONS.md](./docs/PERMISSIONS.md) before adding protected features.
- Never expose or commit `SUPABASE_SERVICE_ROLE_KEY` or `SESSION_SECRET`.

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md), [docs/DATABASE.md](./docs/DATABASE.md), [docs/DESIGN_SYSTEM.md](./docs/DESIGN_SYSTEM.md), [docs/FEATURES.md](./docs/FEATURES.md), [docs/IMPLEMENTATION_PLAN.md](./docs/IMPLEMENTATION_PLAN.md), and [docs/ROADMAP.md](./docs/ROADMAP.md) for the project source of truth.
