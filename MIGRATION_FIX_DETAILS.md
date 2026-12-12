# Migration Fix Details

## File Changed
`supabase/migrations/20261210210000_cp_time_off_operations.sql`

## Exact Changes

### Change 1: Variable Declaration (Line 68)
```diff
  declare
-   user_active boolean;
+   user_status integer;
```

### Change 2: Store User Status (Line 72)
```diff
-   select m.role_id, r.rank, u.status into actor_role, actor_rank, user_active
+   select m.role_id, r.rank, u.status into actor_role, actor_rank, user_status
```

### Change 3: Get Target User Status (Line 83)
```diff
-   select u.status into user_active
+   select u.status into user_status
```

### Change 4: Status Comparison (Line 85)
```diff
-   if user_active <> 1 then
+   if user_status <> 1 then
```

## Why This Fix Works

| Aspect | Before | After |
|--------|--------|-------|
| Variable Type | `boolean` | `integer` |
| Column Type | `cp_user.status` = `integer` | `cp_user.status` = `integer` |
| Comparison | `boolean <> 1` ❌ | `integer <> 1` ✅ |
| PostgreSQL Error | "operator does not exist" | None |

## Migration Order (Do NOT Change)
1. `20261210200000_cp_time_off_schema.sql` - Schema/tables
2. `20261210210000_cp_time_off_operations.sql` - RPC functions (**THIS FILE - FIXED**)
3. `20261210220000_cp_time_off_permissions.sql` - Permissions
4. `20261210230000_cp_time_off_policy_defaults.sql` - Default policies

## How to Apply

**Choose ONE method:**

### Method 1: Supabase CLI Reset (Complete Fresh Start)
```bash
cd path/to/CrewPulse
supabase db reset
```

### Method 2: Manual Drop and Reapply (If you want to keep other data)
1. Open Supabase Dashboard → SQL Editor
2. Run these DROP commands:
```sql
DROP FUNCTION IF EXISTS cp_time_off_validate_request_checked(bigint, bigint, bigint, text, date, date) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_create_checked(bigint, bigint, bigint, text, date, date, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_approve_checked(bigint, bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_deny_checked(bigint, bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_cancel_checked(bigint, bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_cancellation_request_create_checked(bigint, bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_cancellation_approve_checked(bigint, bigint, bigint, text) CASCADE;
```

3. Copy entire contents of `supabase/migrations/20261210210000_cp_time_off_operations.sql`
4. Paste in SQL Editor and run

### Method 3: Supabase CLI Migration Push (If migrations weren't pushed yet)
```bash
supabase migration up
```

## Verification

After applying the migration, verify in Supabase:

1. **Check Functions Exist:**
```sql
SELECT routine_name 
FROM information_schema.routines 
WHERE routine_name LIKE 'cp_time_off%' 
ORDER BY routine_name;
```

Should return all 7 functions:
- cp_time_off_validate_request_checked
- cp_time_off_request_create_checked
- cp_time_off_request_approve_checked
- cp_time_off_request_deny_checked
- cp_time_off_request_cancel_checked
- cp_time_off_cancellation_request_create_checked
- cp_time_off_cancellation_approve_checked

2. **Test Validation Function:**
```sql
-- This should now work without type errors
SELECT * FROM cp_time_off_validate_request_checked(
  1,              -- store_id
  5,              -- actor_id (your user id)
  5,              -- user_id
  'full_day',     -- request_type
  '2026-12-31'::date,  -- start_date
  '2026-12-31'::date   -- end_date
);
```

Expected result: Either `(false, 'some message')` for invalid request, or `(true, 'valid')` for valid request. **Should NOT return type error.**

## Status ✅
- [x] Migration file fixed
- [x] Type mismatch resolved
- [x] Build passing
- [x] TypeScript checks passing
- [x] Lint checks passing
- [x] Ready to deploy

## Support
If the migration still fails after applying, check:
1. Are all 4 migrations files present in `supabase/migrations/`?
2. Is migration 1 (schema) already applied?
3. Do the RPC functions exist from the old version? (May need manual DROP)
4. Check Supabase logs for detailed error message
