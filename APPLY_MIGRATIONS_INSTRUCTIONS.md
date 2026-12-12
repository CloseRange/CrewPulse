# How to Apply Time Off Migrations

## Quick Start

The fix is simple: **Re-apply migration 2** which now has the correct type declaration.

## Option 1: Automatic Reset (Recommended)

**This will delete all test data but ensures clean migrations:**

```bash
cd path/to/CrewPulse
supabase db reset
```

This runs all migrations in order and sets up everything correctly.

---

## Option 2: Manual Migration in SQL Editor

**Use this if you want to keep other test data:**

### Step 1: Drop Old Functions
Go to Supabase Dashboard → SQL Editor and run:

```sql
-- Drop all old time-off functions in reverse dependency order
DROP FUNCTION IF EXISTS cp_time_off_cancellation_approve_checked(bigint, bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_cancellation_request_create_checked(bigint, bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_cancel_checked(bigint, bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_deny_checked(bigint, bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_approve_checked(bigint, bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_create_checked(bigint, bigint, bigint, text, date, date, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_validate_request_checked(bigint, bigint, bigint, text, date, date) CASCADE;

-- Confirm they're gone
SELECT routine_name FROM information_schema.routines 
WHERE routine_name LIKE 'cp_time_off%';
-- Should return NO ROWS
```

### Step 2: Paste Fixed Migration 2

Open file: `supabase/migrations/20261210210000_cp_time_off_operations.sql`

**Copy the ENTIRE contents** and paste into SQL Editor, then run.

### Step 3: Verify Functions Created

```sql
-- Should show all 7 functions
SELECT routine_name FROM information_schema.routines 
WHERE routine_name LIKE 'cp_time_off%'
ORDER BY routine_name;
```

You should see:
- cp_time_off_cancellation_approve_checked
- cp_time_off_cancellation_request_create_checked
- cp_time_off_request_approve_checked
- cp_time_off_request_cancel_checked
- cp_time_off_request_create_checked
- cp_time_off_request_deny_checked
- cp_time_off_validate_request_checked

### Step 4: Test the Validation Function

```sql
-- Test that the type error is GONE
SELECT cp_time_off_validate_request_checked(
  1,              -- store_id
  5,              -- actor_id
  5,              -- user_id
  'full_day',     -- request_type
  '2026-12-31'::date,  -- start_date
  '2026-12-31'::date   -- end_date
);

-- You should see output like:
-- (false, "Store time off policy not configured") 
-- OR
-- (true, "Request is valid")
-- NOT a type error!
```

---

## Option 3: CLI Push (If using Supabase CLI)

```bash
cd path/to/CrewPulse

# Push all migrations that haven't been pushed yet
supabase migration up

# Or push specific migration
supabase migration up --version 20261210210000
```

---

## Verification After Migration

After applying migration 2, verify everything works:

### 1. Check Functions Exist
```sql
SELECT COUNT(*) as function_count
FROM information_schema.routines 
WHERE routine_name LIKE 'cp_time_off%'
  AND routine_schema = 'public';

-- Should return: 7
```

### 2. Test Validation (No Type Error)
```sql
-- This should NOT return a type error anymore
SELECT * FROM cp_time_off_validate_request_checked(
  1, 5, 5, 'full_day', '2026-12-31'::date, '2026-12-31'::date
);

-- Should return something like:
-- valid | message
-- ------|--------
-- f    | "Store time off policy not configured"
-- OR
-- t    | "Request is valid"
```

### 3. Check Tables Exist
```sql
SELECT table_name FROM information_schema.tables 
WHERE table_name LIKE 'cp_time_off%'
  AND table_schema = 'public'
ORDER BY table_name;

-- Should return 5 tables:
-- cp_time_off_cancellation_request
-- cp_time_off_policy
-- cp_time_off_policy_snapshot
-- cp_time_off_request
-- cp_time_off_request_review
```

### 4. Check Default Policies Were Created
```sql
SELECT store_id, advance_notice_days, allow_policy, warn_policy, block_policy
FROM public.cp_time_off_policy
ORDER BY store_id;

-- Should show policies for each store
```

---

## Troubleshooting

### "Function still exists after DROP"
This can happen if the function is in use. Try:

```sql
DROP FUNCTION cp_time_off_validate_request_checked(bigint, bigint, bigint, text, date, date) CASCADE;
```

The `CASCADE` keyword drops dependent objects.

### "Still getting type error after re-applying"
Make sure you:
1. Copied the ENTIRE file (all 400+ lines)
2. Ran the DROP commands first
3. Pasted into a NEW SQL query (don't edit mid-file)
4. Clicked RUN/Execute (not Ctrl+Enter which may only run part of it)

### "Functions exist but validation still fails"
Check that:
1. All 4 migration files were applied (1, 2, 3, 4)
2. User has `time_off.create` permission
3. User is active in `cp_user` table (status = 1)
4. Store has a policy in `cp_time_off_policy` table

```sql
-- Check user is active
SELECT id, name, status FROM public.cp_user WHERE id = 5;
-- status should be 1

-- Check user has permission
SELECT p.name FROM public.cp_permission p
JOIN public.cp_role_permission rp ON rp.permission_id = p.id
JOIN public.cp_role r ON r.id = rp.role_id
JOIN public.cp_store_user su ON su.role_id = r.id
WHERE p.name = 'time_off.create'
  AND su.user_id = 5
  AND su.store_id = 1;

-- Check store has policy
SELECT * FROM public.cp_time_off_policy WHERE store_id = 1;
-- Should return at least one row
```

---

## What Changed

**Migration 2 Fix:**
```
OLD: declare user_active boolean;
NEW: declare user_status integer;

Reason: cp_user.status is an integer column (1=active, 0=inactive)
        PostgreSQL doesn't allow boolean <> integer comparison
```

---

## Next Steps After Migration

1. ✅ Apply migration 2 (this file)
2. ✅ Run `npm run build`
3. ✅ Run `npm run typecheck`
4. ✅ Run `npm run lint`
5. ✅ Test: Create a time off request
6. ✅ Test: Approve/deny requests
7. ✅ Deploy to production

---

## Support

If migrations fail:

1. Check Supabase logs: Dashboard → Database → Logs
2. Look for specific error message
3. Try `supabase db reset` to start fresh
4. If that fails, check that:
   - You have database admin access
   - Supabase project is healthy (not in read-only mode)
   - Your connection is stable

