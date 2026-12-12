# Time Off Request System - Quick Start Guide

## What You Need to Do

1. **Apply the migrations** in this order:
   ```
   supabase/migrations/20261210200000_cp_time_off_simple.sql
   supabase/migrations/20261210240000_cp_time_off_permissions.sql
   ```

2. **Restart the dev server**
   ```bash
   npm run dev
   ```

3. **Navigate to** `/time-off` to see the new Time Off page

## What Users Can Do

### Create a Time Off Request
- Click "New Request" button
- Enter start and end dates
- Optionally add notes
- Click "Submit"
- Request is saved immediately

### View My Requests
- See list of all your time off requests
- Shows date range and notes
- Delete your own requests

### Manager Features
- View all store time off requests
- See employee names and submission dates
- (Future: Approve/deny functionality)

## Database Schema

Single table:
```
cp_time_off_request
├── id (primary key)
├── user_id (who requested)
├── store_id (which store)
├── start_date (when off starts)
├── end_date (when off ends)
├── notes (optional reason)
├── submitted_at (when created)
└── created_at (database timestamp)
```

## Permissions

- `time_off.create` - Create requests (all employees)
- `time_off.review` - View store requests (managers only)

Automatically enforced by RLS policies.

## Why This Design?

✅ Simple and reliable
✅ No complex RPC functions
✅ No PostgreSQL type errors
✅ Easy to extend later
✅ Uses CrewPulse patterns
✅ Respects existing permissions

---

**Note**: This is a simplified MVP. It tracks who, when, and why people are taking time off.
More complex features (approvals, overlapping checks, etc.) can be added later if needed.
