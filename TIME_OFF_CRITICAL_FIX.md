# 🔴 Critical Bug Fix - Type Mismatch in Validation RPC

## Issue Found
When testing the validation RPC, we discovered a PostgreSQL type error:
```
operator does not exist: boolean <> integer
```

## Root Cause
In `supabase/migrations/20261210210000_cp_time_off_operations.sql`, the validation function had:

**WRONG:**
```plpgsql
declare
  user_active boolean;  -- ❌ Declared as boolean
begin
  ...
  select u.status into user_active  -- ❌ Storing integer into boolean
  from public.cp_user u
  where u.id = p_user_id;
  
  if user_active <> 1 then  -- ❌ Comparing boolean <> integer (FAILS)
```

## Fix Applied
Changed the variable type from `boolean` to `integer`:

**CORRECT:**
```plpgsql
declare
  user_status integer;  -- ✅ Declared as integer
begin
  ...
  select u.status into user_status  -- ✅ Storing integer into integer
  from public.cp_user u
  where u.id = p_user_id;
  
  if user_status <> 1 then  -- ✅ Comparing integer <> integer (WORKS)
```

## Files Changed
- `supabase/migrations/20261210210000_cp_time_off_operations.sql`
  - Line 68: Changed variable declaration from `user_active boolean` to `user_status integer`
  - Line 72: Updated SELECT to store into `user_status`
  - Line 85: Updated comparison to use `user_status`

- `src/app/(app)/time-off/actions.ts`
  - Removed unused debug function that was causing build error

## Status After Fix
✅ Build: Passing  
✅ TypeScript: Passing  
✅ Lint: Passing  

## Next Steps
You **MUST re-apply migration 2** with the fixed SQL:

```bash
# In Supabase SQL Editor:
# 1. Delete the old functions:
DROP FUNCTION IF EXISTS cp_time_off_validate_request_checked(...) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_create_checked(...) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_approve_checked(...) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_deny_checked(...) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_cancel_checked(...) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_cancellation_request_create_checked(...) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_cancellation_approve_checked(...) CASCADE;

# 2. Copy and paste the entire corrected migration 2 file
# 3. Run it
```

**Or use Supabase CLI to reset migrations:**
```bash
supabase db reset  # This will re-run all migrations
```

## Testing After Fix
Once you re-apply the migration, test again:
1. Create a time off request
2. Check browser console for `[TIME-OFF]` logs
3. The validation should now work without the type error

