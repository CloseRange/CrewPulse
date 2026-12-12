# Time Off Request System - Migration Guide

## Overview

The Time Off Request system requires 4 database migrations to be applied in order. This guide explains what each migration does and the correct execution order.

## Migration Order

**IMPORTANT**: Apply migrations in this exact order:

1. `20261210200000_cp_time_off_requests.sql` - Core schema
2. `20261210210000_cp_time_off_operations.sql` - RPC functions
3. `20261210220000_cp_time_off_seed_defaults.sql` - Role permissions
4. `20261210230000_cp_time_off_policy_defaults.sql` - Policy defaults and triggers

## Migration Details

### 1. `20261210200000_cp_time_off_requests.sql` (Core Schema)
**Lines**: 191  
**What it does**:
- Creates 5 tables:
  - `cp_time_off_policy` - Store-level policies (advance notice, short notice handling, etc.)
  - `cp_time_off_request` - Employee requests
  - `cp_time_off_request_policy_snapshot` - Policy state at time of request
  - `cp_time_off_request_review` - Manager approvals/denials
  - `cp_time_off_cancellation_request` - Cancellation requests
- Creates 8 permissions in `cp_permission`:
  - `time_off.create` - Create new requests
  - `time_off.view_own` - View own requests
  - `time_off.cancel_own` - Cancel own requests
  - `time_off.view_subordinate` - View team members' requests
  - `time_off.view_store` - View all store requests
  - `time_off.review` - Approve/deny requests
  - `time_off.override_policy` - Override policies
  - `time_off.manage_policy` - Edit policy settings
- Creates helper function:
  - `cp_copy_store_id_from_request()` - Trigger to auto-populate store_id
- Creates triggers to auto-populate store_id on related table inserts
- Creates helper function:
  - `cp_time_off_advance_notice_days()` - Calculate business days of notice

**Expected result**: 5 tables, 8 permissions, helper functions created

**Verify**:
```sql
SELECT COUNT(*) FROM information_schema.tables 
WHERE table_name LIKE 'cp_time_off%';  -- Should return 5

SELECT COUNT(*) FROM cp_permission 
WHERE key LIKE 'time_off%';  -- Should return 8
```

---

### 2. `20261210210000_cp_time_off_operations.sql` (RPC Functions)
**Lines**: 367  
**What it does**:
- Creates 7 RPC functions:
  1. `cp_time_off_validate_request_checked()` - Validate request against policy
  2. `cp_time_off_request_create_checked()` - Create request with snapshot
  3. `cp_time_off_request_approve_checked()` - Manager approval
  4. `cp_time_off_request_deny_checked()` - Manager denial
  5. `cp_time_off_request_cancel_checked()` - Cancel own request
  6. `cp_time_off_cancellation_request_create_checked()` - Request cancellation
  7. `cp_time_off_cancellation_approve_checked()` - Approve cancellation

- All functions:
  - Use `security definer` for elevated permissions
  - Check permissions before executing
  - Lock tables to prevent race conditions
  - Return specific error messages on failure

**Expected result**: 7 functions created, all callable from app

**Verify**:
```sql
SELECT COUNT(*) FROM pg_proc 
WHERE proname LIKE 'cp_time_off%'  -- Should return 7
AND proname LIKE '%checked%';

-- Call one to verify it works
SELECT cp_time_off_advance_notice_days(1, now()::date, now()::date + 7);
```

---

### 3. `20261210220000_cp_time_off_seed_defaults.sql` (Role Permissions)
**Lines**: 75  
**What it does**:
- Assigns permissions to roles based on role hierarchy:
  - **Team Members** (rank >= 20):
    - `time_off.create`, `time_off.view_own`, `time_off.cancel_own`
  - **Team Leads** (rank 30-49):
    - Above + `time_off.view_subordinate`
  - **Assistant Managers** (rank 30-49):
    - Above + `time_off.view_store`
  - **General Managers** (rank 50-99):
    - Above + `time_off.review`, `time_off.manage_policy`
  - **Global Admins** (rank >= 100):
    - All permissions including `time_off.override_policy`

- Uses role name patterns as fallback if rank not set
- Uses `on conflict do nothing` to prevent duplicates

**Expected result**: Permissions assigned based on roles in your system

**Verify**:
```sql
-- Count role-permission assignments for time_off
SELECT rp.role_id, r.name, COUNT(*) as permission_count
FROM cp_role_permission rp
JOIN cp_role r ON r.id = rp.role_id
JOIN cp_permission p ON p.id = rp.permission_id
WHERE p.key LIKE 'time_off%'
GROUP BY rp.role_id, r.name
ORDER BY r.name;
```

---

### 4. `20261210230000_cp_time_off_policy_defaults.sql` (Policies & Triggers)
**Lines**: 61  
**What it does**:
- Creates trigger function: `cp_create_time_off_policy_for_store()`
  - Automatically creates default policy when new store is added
  - Prevents validation errors when users access new stores
  
- Creates trigger on `cp_store` table
  - Fires after INSERT
  - Calls function to create policy with defaults:
    - `minimum_advance_notice_days`: 14
    - `short_notice_policy`: 'warn'
    - `reason_required`: false
    - `allow_pending_cancellation`: true
    - `max_simultaneous_approved_absences`: null

- Creates default policies for existing stores
  - Backfill any stores that don't have policies yet
  - Prevents "Store time off policy not configured" errors

**Expected result**: All existing and future stores have default policies

**Verify**:
```sql
-- Count stores with policies
SELECT COUNT(*) as total_stores,
       COUNT(CASE WHEN p.id IS NOT NULL THEN 1 END) as stores_with_policy
FROM cp_store s
LEFT JOIN cp_time_off_policy p ON p.store_id = s.id;
-- Should show all stores have policies

-- Check trigger exists
SELECT * FROM pg_trigger 
WHERE tgname LIKE 'cp_create_time_off_policy%';
```

---

## Application in Production

### Step 1: Backup Database
```bash
# If using Supabase, create a backup before applying migrations
supabase db push --dry-run
```

### Step 2: Apply Migrations
Apply migrations in order using your preferred method:

**Option A: Supabase CLI**
```bash
cd supabase
supabase db push  # Applies all pending migrations in order
```

**Option B: SQL Editor (manual)**
```bash
# 1. Open Supabase SQL Editor
# 2. For each migration in order:
#    - Open the migration file
#    - Copy all SQL
#    - Paste into SQL Editor
#    - Click "Run"
```

**Option C: psql (direct database)**
```bash
psql -h your-host -U your-user -d your-db < supabase/migrations/20261210200000_cp_time_off_requests.sql
psql -h your-host -U your-user -d your-db < supabase/migrations/20261210210000_cp_time_off_operations.sql
psql -h your-host -U your-user -d your-db < supabase/migrations/20261210220000_cp_time_off_seed_defaults.sql
psql -h your-host -U your-user -d your-db < supabase/migrations/20261210230000_cp_time_off_policy_defaults.sql
```

### Step 3: Verify Installation
Run all verification queries from above to confirm:
- ✅ 5 tables created
- ✅ 8 permissions exist
- ✅ 7 RPC functions exist
- ✅ Roles have permissions assigned
- ✅ All stores have policies

### Step 4: Deploy Application Code
After migrations are verified:
```bash
npm run build      # Build frontend
npm run typecheck  # Verify types
npm run lint       # Check linting
# Then deploy to production
```

## Troubleshooting

### "relation does not exist"
**Cause**: Previous migration failed or wasn't applied
**Solution**: Check which migrations are listed in `supabase/migrations` and apply any missing ones in order

### "null value in column violates not-null constraint"
**Cause**: Permission or policy seed data is missing required fields
**Solution**: 
1. Check which migration is failing
2. Review the INSERT statement
3. Ensure all required columns have values

### "permission denied for schema public"
**Cause**: User running migrations doesn't have sufficient permissions
**Solution**: Use Supabase dashboard or database admin account to apply migrations

### "Store time off policy not configured" error when users try to request time off
**Cause**: Migration 4 wasn't applied, or stores were created after migration 1 but before migration 4
**Solution**: Apply migration 4 (`20261210230000_cp_time_off_policy_defaults.sql`)

## Rollback Instructions

If you need to rollback migrations, run in reverse order:

```sql
-- Rollback 4
DROP TRIGGER IF EXISTS cp_create_time_off_policy_on_store_insert ON cp_store;
DROP FUNCTION IF EXISTS cp_create_time_off_policy_for_store();

-- Rollback 3
-- (Removes role-permission assignments - no specific cleanup needed)

-- Rollback 2
DROP FUNCTION IF EXISTS cp_time_off_cancellation_approve_checked();
DROP FUNCTION IF EXISTS cp_time_off_cancellation_request_create_checked();
DROP FUNCTION IF EXISTS cp_time_off_request_cancel_checked();
DROP FUNCTION IF EXISTS cp_time_off_request_deny_checked();
DROP FUNCTION IF EXISTS cp_time_off_request_approve_checked();
DROP FUNCTION IF EXISTS cp_time_off_request_create_checked();
DROP FUNCTION IF EXISTS cp_time_off_validate_request_checked();
DROP FUNCTION IF EXISTS cp_time_off_advance_notice_days();

-- Rollback 1
DROP TRIGGER IF EXISTS cp_time_off_cancellation_request_set_store_id ON cp_time_off_cancellation_request;
DROP TRIGGER IF EXISTS cp_time_off_request_review_set_store_id ON cp_time_off_request_review;
DROP TRIGGER IF EXISTS cp_time_off_request_policy_snapshot_set_store_id ON cp_time_off_request_policy_snapshot;
DROP FUNCTION IF EXISTS cp_copy_store_id_from_request();
DROP TABLE IF EXISTS cp_time_off_cancellation_request;
DROP TABLE IF EXISTS cp_time_off_request_review;
DROP TABLE IF EXISTS cp_time_off_request_policy_snapshot;
DROP TABLE IF EXISTS cp_time_off_request;
DROP TABLE IF EXISTS cp_time_off_policy;
DELETE FROM cp_permission WHERE key LIKE 'time_off%';
```

**WARNING**: Rollback will delete all time off data. Only do this if you need to completely remove the feature.

