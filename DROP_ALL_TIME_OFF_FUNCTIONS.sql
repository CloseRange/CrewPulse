-- RUN THIS IN SUPABASE SQL EDITOR TO FIX EVERYTHING

-- Step 1: Drop ALL old time off functions completely
DROP FUNCTION IF EXISTS cp_time_off_validate_request_checked(bigint, bigint, bigint, text, date, date, time, time, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_create_checked(bigint, bigint, bigint, text, date, date, time, time, text, boolean) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_approve_checked(bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_deny_checked(bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_request_cancel_checked(bigint, bigint) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_cancellation_request_create_checked(bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_cancellation_approve_checked(bigint, bigint, text) CASCADE;
DROP FUNCTION IF EXISTS cp_time_off_advance_notice_days(bigint, date, date) CASCADE;

-- Step 2: Verify they're all gone
SELECT COUNT(*) as remaining_functions
FROM information_schema.routines 
WHERE routine_name LIKE 'cp_time_off%' AND routine_schema = 'public';
-- Should show 0
