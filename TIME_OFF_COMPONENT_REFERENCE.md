# Time Off Request System - Component Reference

## Component Architecture

```
Time Off System
├── time-off-tabs.tsx (Main container)
│   ├── MyRequestsTab (Employee view)
│   │   ├── RequestDialog
│   │   ├── RequestDetailModal
│   │   └── Action callbacks
│   ├── CalendarTab (Team overview)
│   │   ├── Calendar grid
│   │   └── RequestDetailModal
│   ├── ManagementTab (Manager review)
│   │   ├── Requests list
│   │   ├── ApprovalModal
│   │   ├── DenialModal
│   │   └── RequestDetailModal
│   └── SettingsTab (Policy management)
│       └── Policy form
```

## Component Details

### 1. MyRequestsTab
**Location:** `src/app/(app)/time-off/components/my-requests-tab.tsx`
**Props:**
```typescript
interface MyRequestsTabProps {
  workspace: WorkspaceContext;
  requests: TimeOffRequest[];
  policy: TimeOffPolicy | null;
}
```
**Key Features:**
- Displays personal time off requests
- Create new request
- Cancel pending requests
- Request cancellation for approved requests
- Request detail viewing

### 2. ManagementTab
**Location:** `src/app/(app)/time-off/components/management-tab.tsx`
**Props:**
```typescript
interface ManagementTabProps {
  workspace: WorkspaceContext;
  storeUsers: Array<{ id: number; first_name: string; last_name: string }>;
}
```
**Key Features:**
- Pending requests list
- Search by employee name
- Filter by status
- Approve with optional notes
- Deny with required reason
- Request detail viewing

### 3. CalendarTab
**Location:** `src/app/(app)/time-off/components/calendar-tab.tsx`
**Props:**
```typescript
interface CalendarTabProps {
  workspace: WorkspaceContext;
  storeUsers: Array<{ id: number; first_name: string; last_name: string }>;
}
```
**Key Features:**
- Month-based calendar view
- Approved time off visualization
- Color-coded by employee
- Request details on click
- Month navigation

### 4. SettingsTab
**Location:** `src/app/(app)/time-off/components/settings-tab.tsx`
**Props:**
```typescript
interface SettingsTabProps {
  workspace: WorkspaceContext;
  policy: TimeOffPolicy | null;
}
```
**Configurable Options:**
- Minimum advance notice days
- Short notice policy
- Reason requirement
- Pending cancellation allowance
- Max simultaneous absences

### 5. ApprovalModal
**Location:** `src/app/(app)/time-off/components/approval-modal.tsx`
**Props:**
```typescript
interface ApprovalModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  request: TimeOffRequest | null;
  notes: string;
  onNotesChange: (notes: string) => void;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  isLoading: boolean;
}
```

### 6. DenialModal
**Location:** `src/app/(app)/time-off/components/denial-modal.tsx`
**Props:**
```typescript
interface DenialModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  request: TimeOffRequest | null;
  reason: string;
  onReasonChange: (reason: string) => void;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  isLoading: boolean;
}
```

### 7. RequestDialog
**Location:** `src/app/(app)/time-off/components/request-dialog.tsx`
**Props:**
```typescript
interface RequestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  policy: TimeOffPolicy | null;
  onSubmit: (data: RequestData) => Promise<void>;
  isSubmitting: boolean;
  existingRequests: TimeOffRequest[];
}
```

### 8. RequestDetailModal
**Location:** `src/app/(app)/time-off/components/request-detail-modal.tsx`
**Props:**
```typescript
interface RequestDetailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  request: TimeOffRequest;
  workspace: WorkspaceContext;
  onCancelRequest: (requestId: number) => Promise<void>;
  onRequestCancellation: (requestId: number, reason?: string) => Promise<void>;
  isCancelling: boolean;
}
```

## Server Actions

**Location:** `src/app/(app)/time-off/actions.ts`

### Available Actions:
1. `validateRequest(formData)` - Validate request before submission
2. `submitRequest(formData)` - Create time off request
3. `approveRequest(requestId, notes?)` - Approve request
4. `denyRequest(requestId, reason)` - Deny request
5. `cancelRequest(requestId)` - Cancel pending request
6. `requestCancellation(requestId, reason?)` - Request cancellation of approved request
7. `approveCancellation(cancellationId, notes?)` - Approve cancellation request
8. `fetchPendingRequests(storeId)` - Get pending requests for review
9. `fetchStoreRequests(storeId, options)` - Get all store requests
10. `fetchPolicySnapshot(requestId)` - Get policy snapshot for request
11. `updatePolicy(storeId, updates)` - Update store time off policy

## Data Types

### TimeOffRequest
```typescript
type TimeOffRequest = {
  id: number;
  store_id: number;
  user_id: number;
  request_type: "full_day" | "multi_day" | "partial_day";
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  start_time: string | null; // HH:MM
  end_time: string | null; // HH:MM
  reason: string | null;
  status: "pending" | "approved" | "denied" | "cancelled";
  submitted_at: string;
  created_at: string;
};
```

### TimeOffPolicy
```typescript
type TimeOffPolicy = {
  id: number;
  store_id: number;
  minimum_advance_notice_days: number;
  short_notice_policy: "allow" | "warn" | "block";
  reason_required: boolean;
  allow_pending_cancellation: boolean;
  max_simultaneous_approved_absences: number | null;
  created_at: string;
  updated_at: string;
};
```

## Styling Classes Used

- `.bg-card` - Card background
- `.text-card-foreground` - Card text
- `.bg-muted` - Muted backgrounds
- `.text-muted-foreground` - Muted text
- `.border` - Default border
- `.border-input` - Input border
- `.rounded-lg` - Large border radius
- `.px-` / `.py-` - Padding utilities
- `.hover:bg-muted` - Hover states
- `.transition-colors` - Smooth transitions
- `.text-primary` / `.bg-primary` - Primary colors
- `.text-green-600` / `.bg-green-600` - Success states
- `.text-red-600` / `.bg-red-600` - Danger states

## Utility Functions

**Location:** `src/lib/date-utils.ts`

- `formatDate(dateString)` - Format YYYY-MM-DD to readable string
- `formatDateRange(start, end)` - Format date range
- `formatTime(timeString)` - Format HH:MM to readable time
- `formatTimeRange(start, end)` - Format time range
- `todayString()` - Get today as YYYY-MM-DD
- `addDays(dateString, days)` - Add days to date
- `daysBetween(start, end)` - Calculate days between dates
- `parseDate(dateString)` - Parse ISO date string
- `isPast(dateString)` - Check if date is past
- `isToday(dateString)` - Check if date is today
- `isFuture(dateString)` - Check if date is future

## Permission Requirements

- `time_off.view_own` - View own requests
- `time_off.create` - Create new requests
- `time_off.review` - Review and approve/deny
- `time_off.manage_policy` - Edit policy settings
- `time_off.view_store` - View store calendar
- `time_off.cancel_own` - Cancel own requests

## Mobile Responsiveness

- Calendar: Responsive grid adapts to screen size
- Buttons: Touch-friendly sizes (minimum 44px)
- Modals: Full width on mobile with padding
- Text: Hidden labels with responsive display toggles
- Inputs: Full width on mobile, 2-column on desktop

## Error Handling

Each component includes:
- Try-catch blocks for async operations
- Error state management
- User-friendly error messages
- Loading states during operations
- Validation feedback
- Automatic error clearing

## Performance Optimizations

- Use of `useCallback` for event handlers
- Memoization of computed values
- Lazy loading of modals
- Efficient filtering and sorting
- Proper cleanup in useEffect hooks
- Debounced search operations

## Accessibility Features

- Semantic HTML structure
- ARIA labels for icon buttons
- Proper form labels
- Keyboard navigation support
- Color contrast compliance
- Focus states visible
