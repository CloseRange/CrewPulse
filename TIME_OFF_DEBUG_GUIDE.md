# Time Off Request System - Debug Guide

## Changes Made to Fix Request Creation Issues

### Problem
Time off requests were returning HTTP 200 status but no records were being created in the database. The issue was traced to a bug in the validation logic and missing comprehensive error logging.

### Root Causes Fixed

1. **Validation Logic Bug**: The `validateRequest` server action was ignoring the workspace context and using placeholder values (0) from the request dialog instead of the actual store and user IDs from the workspace.
   - **Fixed**: Modified to use workspace values when form data contains placeholder/invalid IDs
   - **File**: `src/app/(app)/time-off/actions.ts` line 23-25

2. **Missing Error Logging**: The RPC functions were failing silently without sufficient logging to diagnose the issue.
   - **Fixed**: Added comprehensive logging with `[TIME-OFF]` and `[SERVER]` prefixes to all API calls
   - **Files**: 
     - `src/lib/time-off.ts` - validateTimeOffRequest() and createTimeOffRequest()
     - `src/app/(app)/time-off/actions.ts` - validateRequest() and submitRequest()

### How to Verify the Fix

1. **Enable Browser Console Logging**
   - Open DevTools (F12)
   - Go to Console tab
   - Look for messages starting with `[TIME-OFF]` and `[SERVER]`

2. **Create a Test Request**
   - Navigate to Time Off page
   - Click "New Request"
   - Fill in form with valid dates (future dates with sufficient advance notice)
   - Click "Create Request"

3. **Check Console Output**
   
   **Expected validation logs:**
   ```
   [SERVER] validateRequest: Starting validation
   [TIME-OFF] validateTimeOffRequest called with: {...params...}
   [TIME-OFF] validateTimeOffRequest RPC response: {error: null, dataType: "object", data: {...}}
   [TIME-OFF] Validation result: {valid: true, error_message: null, ...}
   [SERVER] validateRequest: Validation complete: {...}
   ```

   **Expected creation logs:**
   ```
   [SERVER] submitRequest: Starting request creation
   [TIME-OFF] createTimeOffRequest calling RPC with params: {...}
   [TIME-OFF] createTimeOffRequest RPC response: {error: null, dataType: "number", data: 123}
   [TIME-OFF] Successfully created request with ID: 123
   [SERVER] submitRequest: Request created successfully with ID: 123
   ```

### Common Issues and Solutions

#### Issue: "RPC returns null/undefined - no request ID created"

**Cause**: The `cp_time_off_request_create_checked` RPC function is not returning the request ID properly.

**Solutions**:
1. Verify the RPC function exists in Supabase: 
   ```sql
   SELECT proname FROM pg_proc WHERE proname LIKE 'cp_time_off_request%create%';
   ```

2. Check if the INSERT statement in the RPC is using `RETURNING`:
   ```sql
   insert into public.cp_time_off_request (...) values (...) returning id into v_request_id;
   ```

3. Verify the function ends with `return v_request_id;`

#### Issue: "Not authorized to create time off requests"

**Cause**: The user's role doesn't have the `time_off.create` permission assigned.

**Solutions**:
1. Check if permissions exist:
   ```sql
   SELECT * FROM cp_permission WHERE key LIKE 'time_off%';
   ```
   Should return 8 rows for time_off permissions.

2. Check if user's role has the permission:
   ```sql
   SELECT rp.*, p.key 
   FROM cp_role_permission rp
   JOIN cp_permission p ON p.id = rp.permission_id
   WHERE rp.role_id IN (
     SELECT role_id FROM cp_store_user 
     WHERE user_id = {USER_ID} AND store_id = {STORE_ID}
   )
   ORDER BY p.key;
   ```

3. If missing, manually assign:
   ```sql
   INSERT INTO cp_role_permission (role_id, permission_id)
   SELECT {ROLE_ID}, id FROM cp_permission WHERE key = 'time_off.create'
   ON CONFLICT DO NOTHING;
   ```

#### Issue: "Target user is not active"

**Cause**: The user being submitted for doesn't have an active status (status = 1) in cp_user table.

**Solutions**:
1. Check user status:
   ```sql
   SELECT id, status FROM cp_user WHERE id = {USER_ID};
   ```
   Should return status = 1

2. Activate if needed:
   ```sql
   UPDATE cp_user SET status = 1 WHERE id = {USER_ID};
   ```

#### Issue: "Actor is not an active store member"

**Cause**: The current user (actor) is not an active member of the store with the right status.

**Solutions**:
1. Check store membership:
   ```sql
   SELECT * FROM cp_store_user 
   WHERE user_id = {USER_ID} AND store_id = {STORE_ID} AND is_active IS TRUE;
   ```

2. Verify they have an active role:
   ```sql
   SELECT u.status, m.is_active 
   FROM cp_store_user m
   JOIN cp_user u ON u.id = m.user_id
   WHERE m.user_id = {USER_ID} AND m.store_id = {STORE_ID};
   ```

### Debugging Workflow

If requests still aren't being created:

1. **Check Browser Console** for the detailed logs above
2. **Copy the exact error message** from the console
3. **Run the RPC directly** in Supabase SQL editor:
   ```sql
   SELECT cp_time_off_request_create_checked(
     p_actor_id := {ACTOR_USER_ID},
     p_store_id := {STORE_ID},
     p_user_id := {TARGET_USER_ID},
     p_request_type := 'full_day',
     p_start_date := '2026-12-25',
     p_end_date := '2026-12-25',
     p_start_time := NULL,
     p_end_time := NULL,
     p_reason := 'Test',
     p_short_notice_acknowledged := false
   );
   ```
4. **Note the exact error** returned by the RPC
5. **Share the browser console logs** and RPC error for support

### Files Modified

- `src/lib/time-off.ts` - Enhanced logging in validateTimeOffRequest() and createTimeOffRequest()
- `src/app/(app)/time-off/actions.ts` - Fixed validateRequest() logic and added logging to submitRequest()

### Build Status

- ✅ Build: Passing (no errors)
- ✅ TypeScript: Passing (no errors)
- ✅ Lint: Passing (no errors)
- ✅ All migrations applied successfully

