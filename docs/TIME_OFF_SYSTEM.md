# Time Off Request System - Implementation Guide

This document describes the Time Off Request system for CrewPulse, a comprehensive solution for managing employee time off requests with advance notice policies, manager approvals, and integration with existing workflows.

## Database Schema

The Time Off system uses three primary tables:

### cp_time_off_policy
Stores store-specific time off policies:
- `minimum_advance_notice_days`: Number of days advance notice required (default: 14)
- `short_notice_policy`: Policy for requests that don't meet advance notice ('allow', 'warn', 'block')
- `reason_required`: Whether a reason must be provided
- `allow_pending_cancellation`: Whether employees can cancel pending requests
- `max_simultaneous_approved_absences`: Optional cap on simultaneous approved absences

**Defaults Applied:**
- All new stores automatically receive a default policy with 14 days advance notice and 'warn' policy

### cp_time_off_request
Employee time off requests with immutable audit trail:
- `request_type`: 'full_day', 'multi_day', or 'partial_day'
- `start_date`, `end_date`: Request dates in local store time
- `start_time`, `end_time`: Only populated for 'partial_day' requests
- `status`: 'pending', 'approved', 'denied', 'cancelled'
- `reason`: Optional text explaining the absence

**Constraints:**
- Prevents overlapping requests for the same user
- Prevents requests submitted after the requested start date
- Partial-day requests require valid time ranges

### cp_time_off_request_policy_snapshot
Immutable snapshot of policies at request submission time:
- Records advance notice provided vs. required
- Tracks whether the request was flagged as short-notice
- Captures short-notice acknowledgment status
- Records any override authorization

This ensures historical requests retain accurate policy information even if store settings change.

### cp_time_off_request_review
Manager approval/denial actions:
- `reviewed_by`: Manager who reviewed the request
- `review_action`: 'approved', 'denied', or 'revoked'
- `notes`: Optional approval notes or denial reason

### cp_time_off_cancellation_request
Requests to cancel already-approved time off:
- Provides a formal pathway for employees to request cancellation
- Managers can approve or deny cancellation requests
- Supports optional reason and review notes

## Permissions

Time Off permissions follow the naming convention `time_off.*`:

| Permission | Purpose |
|-----------|---------|
| `time_off.view_own` | View own time off requests |
| `time_off.create` | Create new time off requests |
| `time_off.cancel_own` | Cancel pending own requests |
| `time_off.view_subordinate` | View direct report time off |
| `time_off.view_store` | View all store time off |
| `time_off.review` | Approve/deny time off requests |
| `time_off.override_policy` | Bypass advance notice restrictions |
| `time_off.manage_policy` | Configure store policies |

**Default Role Assignments** (via seed migration):
- **Team Members**: create, view_own, cancel_own
- **Team Leads**: + view_subordinate
- **Assistant Managers**: + view_store
- **General Managers**: + review, manage_policy
- **Global Admins**: + override_policy

## Server Operations

All time off operations are implemented as checked RPC functions that run with `security definer` to enforce permissions server-side:

### cp_time_off_validate_request_checked()
Validates a request before creation without creating records:
- Verifies actor and user are active in the store
- Checks permissions
- Validates request type, dates, and time ranges
- Detects overlapping requests
- Calculates advance notice
- Checks reason requirement

Returns validation status and policy information.

### cp_time_off_request_create_checked()
Creates a new time off request with policy snapshot:
- Validates using cp_time_off_validate_request_checked()
- For 'warn' policy, requires short-notice acknowledgment
- For 'block' policy, checks override permission
- Creates both request and policy snapshot atomically

Returns the created request ID.

### cp_time_off_request_approve_checked()
Manager approves a pending request:
- Verifies reviewer has time_off.review permission
- Prevents managers from approving their own requests
- Updates status to 'approved'
- Records review entry

### cp_time_off_request_deny_checked()
Manager denies a pending request:
- Requires a denial reason
- Updates status to 'denied'
- Records review entry with reason

### cp_time_off_request_cancel_checked()
Employee cancels their own pending request:
- Checks store policy allows cancellation
- Updates status to 'cancelled'

### cp_time_off_cancellation_request_create_checked()
Employee requests cancellation of approved request:
- Only works for approved requests owned by the actor
- Creates a cancellation request record

### cp_time_off_cancellation_approve_checked()
Manager approves a cancellation request:
- Updates cancellation status to 'approved'
- Changes original request status to 'cancelled'

## Frontend Pages

### /time-off (Main page)

Tabs based on user permissions:

#### My Requests (time_off.view_own required)
- Summary cards: Pending count, Upcoming approved count
- Grouped sections: Pending, Approved, History
- Compact request cards with dates, status, and reason
- Detail dialog showing full information
- Request creation dialog

#### Calendar (time_off.review or time_off.view_store required)
- Monthly calendar view
- Color-coded request markers (pending vs. approved)
- Multi-day requests span across dates
- Mobile-friendly agenda view
- Filters by team, employee, status

#### Request Management (time_off.review required)
- Filtered list of pending requests
- Filters: Employee, Team, Date Range, Status, Short-Notice
- Request cards with:
  - Employee name and role
  - Requested dates/hours
  - Advance notice provided
  - Overlapping requests count
  - Approve/Deny actions
- Detail view for review without navigating away
- Bulk actions: Approve multiple, Flag for follow-up

#### Settings (time_off.manage_policy required)
- Store policy configuration form
- Fields:
  - Minimum advance notice days
  - Short-notice policy (allow/warn/block)
  - Reason required checkbox
  - Allow pending cancellation checkbox
  - Max simultaneous absences
- Change history and audit

## TypeScript Library (`src/lib/time-off.ts`)

Server-side functions matching RPC operations:

```typescript
// Fetch existing data
getTimeOffPolicy(storeId: number)
getUserTimeOffRequests(storeId, userId, status?)
getStoreTimeOffRequests(storeId, options?)
getTimeOffRequestPolicySnapshot(requestId: number)
getTimeOffRequestReviews(requestId: number)

// Validate and create
validateTimeOffRequest(...)
createTimeOffRequest(...)

// Manager operations
approveTimeOffRequest(actorId, requestId, notes?)
denyTimeOffRequest(actorId, requestId, reason)

// Employee operations
cancelTimeOffRequest(actorId, requestId)
requestTimeOffCancellation(actorId, requestId, reason?)
approveTimeOffCancellation(actorId, cancellationId, notes?)
```

## Advance Notice Policy Handling

### Allow Policy
- Requests submitted with less than required advance notice are **accepted**
- Advance notice provided is recorded in policy snapshot
- Request appears in normal workflow without warnings

### Warn Policy
- Requests with insufficient advance notice show a **warning dialog**
- Employee must acknowledge the warning before submitting
- Warning is recorded in policy snapshot for manager review
- Request is flagged for potential management follow-up

### Block Policy
- Requests with insufficient advance notice are **rejected**
- Displays earliest eligible request date
- Provides separate "Urgent Request" pathway:
  - Requires `time_off.override_policy` permission
  - Allows authorization with recorded override reason
  - Intended for unexpected absences, emergencies, protected leave

## Conflict Detection

When a manager reviews a pending request, the system displays:
- Number of other employees requesting the same dates
- Number of already-approved absences during those dates
- Relevant overlapping employee names and roles (where authorized)
- Warning if approving would exceed configured absence threshold
- Mobile-friendly summary of coverage impact

Coverage warnings are **informational only** - managers are never blocked from approving, as CrewPulse does not yet have a complete scheduling system.

## Notifications Integration

The Time Off system integrates with existing notification infrastructure:

- **Approvals Badge**: Includes actionable time off reviews (pending requests + open cancellation requests)
- **Status Updates**: Employees receive notifications when requests are approved, denied, or when cancellations are decided
- **Management Notifications**: Managers see badges for new pending requests requiring review
- **De-duplication**: The same request never appears twice in aggregate counts

## Migration Order

Apply migrations in this order:

1. `20261210200000_cp_time_off_requests.sql` - Main schema
2. `20261210210000_cp_time_off_operations.sql` - Checked RPC operations
3. `20261210220000_cp_time_off_seed_defaults.sql` - Default role permissions (optional, recommended)

## Testing Checklist

### Core Workflow
- [ ] Employee submits full-day request with valid advance notice
- [ ] Employee submits multi-day request spanning multiple dates
- [ ] Employee submits partial-day request with specific times
- [ ] System prevents invalid date ranges and time combinations
- [ ] System prevents overlapping requests

### Advance Notice Policies
- [ ] Allow policy: Request with insufficient notice accepted without warning
- [ ] Warn policy: Request shows warning, requires acknowledgment
- [ ] Block policy: Request rejected, shows earliest eligible date
- [ ] Override pathway accessible to authorized users
- [ ] Policy snapshots remain immutable when store settings change

### Approvals
- [ ] Manager can approve pending requests
- [ ] Manager can deny requests with required reason
- [ ] Manager receives notification of pending requests
- [ ] Manager cannot approve their own requests
- [ ] Approvals update user's request status

### Cancellations
- [ ] Employee can cancel pending requests (if policy allows)
- [ ] Employee can request cancellation of approved requests
- [ ] Manager can approve cancellation requests
- [ ] Cancelled requests no longer affect scheduling

### Overlapping Requests
- [ ] System detects overlapping pending/approved requests
- [ ] Manager view shows count of overlapping requests
- [ ] Overlapping employee names displayed (authorized users only)
- [ ] Coverage threshold warning appears when configured

### UI/UX
- [ ] My Requests tab shows pending, approved, and history
- [ ] Calendar displays multi-day requests across all applicable dates
- [ ] Request Management filters work (employee, date range, status)
- [ ] Settings form updates policy correctly
- [ ] Responsive design works on mobile
- [ ] All permission-based tabs only shown when authorized

### Security
- [ ] Unauthorized users cannot access time off pages
- [ ] Employees cannot see others' private request details
- [ ] Managers cannot approve requests outside their scope
- [ ] Override operations logged with reason
- [ ] Server-side permissions enforced (not just UI hiding)

## Utility Functions

The `src/lib/date-utils.ts` module provides formatting:

```typescript
formatDate(dateString)         // "Dec 15, 2026"
formatDateRange(start, end)    // "Dec 15 - 20, 2026"
formatTime(timeString)         // "2:30 PM"
formatTimeRange(start, end)    // "2:30 PM - 5:00 PM"
todayString()                  // "2026-12-15"
addDays(dateString, days)      // Date manipulation
daysBetween(start, end)        // Duration calculation
isPast/isToday/isFuture()      // Date comparison
```

## Known Limitations

This first phase implementation:
- Does not implement PTO balances or accrual
- Does not integrate with payroll systems
- Does not implement full shift-based scheduling
- Coverage warnings are advisory only (not enforcement)
- Does not support recurring/recurring time off
- Does not support partial-day requests that span multiple days

These features can be added in future phases without changing the core schema.
