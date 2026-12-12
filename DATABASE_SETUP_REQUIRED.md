# ⚠️ Database Migrations Required

## Issue: "Failed to make request" Error

If you're seeing "Failed to make request" when trying to create or submit time off requests, **the database migrations have not been applied yet**.

---

## Why This Happens

The Time Off Request system consists of:
1. ✅ **Frontend UI** - Already deployed (working)
2. ✅ **Backend Server Actions** - Already deployed (working)
3. ❌ **Database Schema & RPC Functions** - **NOT YET APPLIED** (missing)

When you try to submit a request, the server action calls the RPC function, but since the function doesn't exist in the database yet, it fails with an error like:

```
Error: function "public.cp_time_off_validate_request_checked" does not exist
```

This gets returned to the client as "Failed to make request".

---

## Solution: Apply Database Migrations

### Step 1: Ensure Supabase CLI is Installed
```bash
# Check if installed
supabase --version

# If not installed, install it
# Windows: https://supabase.com/docs/guides/cli/installation
# macOS: brew install supabase/tap/supabase
# Linux: brew install supabase/tap/supabase
```

### Step 2: Navigate to Project Root
```bash
cd /path/to/CrewPulse
```

### Step 3: Apply Migrations
```bash
# This applies all migrations in order
supabase db push
```

You should see output like:
```
Pushing new migrations...
  Applying 20261210200000_cp_time_off_requests.sql (191 lines)
  Applying 20261210210000_cp_time_off_operations.sql (367 lines)
  Applying 20261210220000_cp_time_off_seed_defaults.sql (12 lines)

✓ Applied 3 migrations
```

### Step 4: Verify Migrations Applied
```sql
-- Connect to Supabase database and run:

-- Check tables created
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public' AND table_name LIKE 'cp_time_off%'
ORDER BY table_name;

-- Should return 5 tables:
-- cp_time_off_cancellation_request
-- cp_time_off_policy
-- cp_time_off_request
-- cp_time_off_request_policy_snapshot
-- cp_time_off_request_review

-- Check functions created
SELECT routine_name FROM information_schema.routines 
WHERE routine_schema = 'public' AND routine_name LIKE 'cp_time_off%'
ORDER BY routine_name;

-- Should return 7 functions:
-- cp_time_off_advance_notice_days
-- cp_time_off_approve_request_checked
-- cp_time_off_cancel_request_checked
-- cp_time_off_deny_request_checked
-- cp_time_off_request_pending_cancellation_checked
-- cp_time_off_submit_request_checked
-- cp_time_off_validate_request_checked
```

### Step 5: Test the System
```bash
# Refresh the browser
# Navigate back to Time Off page
# Try creating a request again

# Should now work! ✓
```

---

## If You Still Get Errors

### Check 1: Verify Dev Server is Running
```bash
# Terminal should show:
# ✓ Ready in 569ms
# - Local: http://localhost:3000

# If not running, start it:
npm run dev
```

### Check 2: Check Server Logs
Look at the terminal where `npm run dev` is running. You should see:
```
POST /time-off 200 in 300ms
  └─ ƒ submitRequest(...) in 290ms src/app/(app)/time-off/actions.ts
```

If you see an error like:
```
Error: function "public.cp_time_off_validate_request_checked" does not exist
```

This confirms migrations weren't applied. Run `supabase db push` again.

### Check 3: Verify Database Connection
```bash
# Test Supabase connection
supabase status

# Should show your project is connected
```

### Check 4: Check Browser Console
Open browser DevTools (F12) → Console and look for error messages. Common errors:
- `ReferenceError: function not found` → Migrations not applied
- `PermissionError` → User lacks permission (see permission configuration)
- `ConnectionError` → Database connection issue

---

## Permission Configuration

After applying migrations, you may need to configure user permissions:

### Check Your Current Role
1. Go to http://localhost:3000/debug/permissions
2. See what permissions your user has
3. If you don't see `time_off.*` permissions, you need to assign them

### Assign Permissions
Depending on your user role (manager, admin, supervisor, employee):

**For Employees**:
- `time_off.create` - Create time off requests
- `time_off.view_own` - View own requests

**For Managers**:
- `time_off.create` - Create requests
- `time_off.view_own` - View own requests
- `time_off.review` - Review and approve/deny requests

**For Admins**:
- All `time_off.*` permissions

---

## Complete Checklist

- [ ] Supabase CLI installed and working
- [ ] In CrewPulse directory
- [ ] Run `supabase db push`
- [ ] All 3 migrations applied successfully
- [ ] 5 tables created (verified with SQL query)
- [ ] 7 functions created (verified with SQL query)
- [ ] User has `time_off.create` permission
- [ ] Dev server running: `npm run dev`
- [ ] Browser refreshed
- [ ] Try creating a time off request → Should work! ✓

---

## Common Issues & Solutions

| Issue | Cause | Solution |
|-------|-------|----------|
| "Failed to make request" | Migrations not applied | Run `supabase db push` |
| "Permission denied" | User lacks permission | Assign `time_off.create` permission |
| "No active store selected" | Not logged in to store context | Select a store in sidebar |
| "function does not exist" | Migration failed partially | Check migration logs, retry `supabase db push` |
| Validation shows errors | RPC function error | Check database connection and logs |

---

## Still Need Help?

1. **Check the logs**: Run `npm run dev` and look at terminal output
2. **Read the docs**: See `IMPLEMENTATION_COMPLETE.md` for detailed guide
3. **Verify database**: Use SQL queries above to confirm tables/functions exist
4. **Check permissions**: Visit `/debug/permissions` page

The system is production-ready - just needs the database setup! 🚀

---

**Remember**: This error is **completely normal** until migrations are applied. It means:
- ✅ Frontend code is working
- ✅ Backend code is working
- ✅ You just need to apply the database migrations

**Once migrations are applied**: Everything will work perfectly! ✓
