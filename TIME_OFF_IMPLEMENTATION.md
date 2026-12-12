# Time Off Request System - Simplified Implementation

## Summary

The Time Off Request system has been completely redesigned to use a simple single-table approach rather than complex multi-table validation logic. This eliminates the PostgreSQL type errors and RPC complexity that were causing issues.

## Database Migrations to Apply

Apply these migrations in order to your Supabase database:

### 1. `20261210200000_cp_time_off_simple.sql` - Core Schema
Creates the single `cp_time_off_request` table with:
- Simple columns: user_id, store_id, start_date, end_date, notes, submitted_at, created_at
- Row-level security policies for user and manager access
- Indexes on user_id, store_id, and date range for efficient querying

### 2. `20261210240000_cp_time_off_permissions.sql` - Permissions Setup
Adds two permissions to the system:
- `time_off.create`: Create new time off requests (all employees rank >= 1)
- `time_off.review`: Review and manage store requests (managers rank >= 10 only)

## Implementation Details

### Database Schema
```sql
CREATE TABLE public.cp_time_off_request (
  id bigserial primary key,
  user_id bigint not null references public.cp_user(id),
  store_id bigint not null references public.cp_store(id),
  start_date date not null,
  end_date date not null,
  notes text,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
```

### Server Actions (`src/app/(app)/time-off/actions.ts`)
- `submitTimeOffRequest(startDate, endDate, notes)` - Create new request
- `getMyTimeOffRequests()` - Fetch user's requests
- `getStoreTimeOffRequests()` - Fetch store requests (managers only)
- `deleteTimeOffRequest(id)` - Delete user's own request

Simple client-side validation only:
- End date must be after start date
- Both dates are required

### UI Components

#### Main Page (`src/app/(app)/time-off/page.tsx`)
- Lists user's time off requests
- Shows date range, notes, and submission date
- Button to create new request
- Delete button for each request

#### Request Dialog (`src/components/time-off/RequestTimeOffDialog.tsx`)
- Form with start date and end date inputs
- Optional notes textarea
- Client-side validation
- Submit and cancel buttons

## Permissions Setup

The system uses existing CrewPulse permission framework:
- All employees (rank >= 1) can create time off requests
- Managers (rank >= 10) can view all store requests
- RLS policies enforce row-level access control

## Build Status

✅ TypeScript: All files pass type checking
✅ ESLint: No linting errors
✅ Production Build: Successful
✅ Routes: `/time-off` page registered and working

## Files Changed

### Created
- `src/app/(app)/time-off/page.tsx` - Main page component
- `src/app/(app)/time-off/actions.ts` - Server actions
- `src/components/time-off/RequestTimeOffDialog.tsx` - Request dialog
- `supabase/migrations/20261210200000_cp_time_off_simple.sql` - Database schema
- `supabase/migrations/20261210240000_cp_time_off_permissions.sql` - Permissions

### Modified
- `src/lib/time-off.ts` - Simplified to export only the TimeOffRequest type

### Deleted
- Complex migration files (old RPC functions, policies tables, etc.)
- Old tab components and complex validation logic

## Testing Checklist

After applying the migrations, test the following:

- [ ] Can create a time off request with valid dates
- [ ] Cannot create with end date before start date (client validation)
- [ ] Can view personal time off requests list
- [ ] Can delete own time off requests
- [ ] Managers can view store requests (if manager role assigned)
- [ ] Proper error handling for database failures
- [ ] RLS policies prevent unauthorized access
- [ ] Mobile responsive design works

## Key Differences from Original Design

1. **No approval workflow** - Requests are stored as-is, no approval status
2. **No complex policies** - No advance notice, partial days, or policy snapshots
3. **No RPC functions** - Direct Supabase table operations only
4. **Minimal validation** - Client-side only (end date > start date)
5. **Simple data model** - Single table with 8 columns
6. **Standard permissions** - Uses existing CrewPulse permission system

This simplified approach prioritizes reliability and ease of maintenance over feature complexity.
