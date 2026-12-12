-- Time Off Request checked operations (service-role only).
-- FIXED VERSION: Corrected extract() syntax and type declarations

begin;

-- Calculate advance notice between submission date and first request date, in calendar days.
-- A request submitted on 2026-12-01 for 2026-12-15 provides 14 days of advance notice.
create or replace function public.cp_time_off_advance_notice_days(
  p_store_id bigint,
  p_submission_date date,
  p_request_start_date date
) returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  submission_local date;
  request_start_local date;
begin
  select (p_submission_date::date at time zone (s.timezone)::text)::date,
         (p_request_start_date::date at time zone (s.timezone)::text)::date
  into submission_local, request_start_local
  from public.cp_store s
  where s.id = p_store_id;

  if request_start_local < submission_local then
    raise exception 'Request start date cannot be before submission date';
  end if;

  return (request_start_local - submission_local)::integer;
end;
$$;

-- Validate time off request and return policy details.
-- Performs all validation: date ranges, overlaps, permissions, advance notice.
create or replace function public.cp_time_off_validate_request_checked(
  p_actor_id bigint,
  p_store_id bigint,
  p_user_id bigint,
  p_request_type text,
  p_start_date date,
  p_end_date date,
  p_start_time time,
  p_end_time time,
  p_reason text
) returns table(
  valid boolean,
  error_message text,
  advance_notice_provided integer,
  advance_notice_required integer,
  is_short_notice boolean,
  short_notice_policy text,
  reason_required boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_role bigint;
  actor_rank integer;
  submission_date date;
  advance_days integer;
  policy_record public.cp_time_off_policy;
  overlap_exists boolean;
  user_status integer;
begin
  lock table public.cp_store_user, public.cp_time_off_request, public.cp_time_off_policy in share row exclusive mode;

  -- Verify actor and user are active in the store
  select m.role_id, r.rank, u.status into actor_role, actor_rank, user_status
  from public.cp_store_user m
  left join public.cp_role r on r.id = m.role_id
  join public.cp_user u on u.id = m.user_id
  where m.store_id = p_store_id and m.user_id = p_actor_id and m.is_active is true and u.status = 1;
  if not found then
    return query select false, 'Actor is not an active store member'::text, 0, 0, false, null, false;
    return;
  end if;

  -- Verify target user is active
  select u.status into user_status
  from public.cp_user u
  where u.id = p_user_id;
  if user_status <> 1 then
    return query select false, 'Target user is not active'::text, 0, 0, false, null, false;
    return;
  end if;

  -- Check permissions
  if p_actor_id <> p_user_id and not exists (
    select 1 from public.cp_role_permission rp
    join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = actor_role and p.key = 'time_off.view_subordinate'
  ) then
    return query select false, 'Not authorized to submit requests for other users'::text, 0, 0, false, null, false;
    return;
  end if;

  if p_actor_id = p_user_id and not exists (
    select 1 from public.cp_role_permission rp
    join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = actor_role and p.key = 'time_off.create'
  ) then
    return query select false, 'Not authorized to create time off requests'::text, 0, 0, false, null, false;
    return;
  end if;

  -- Validate request type and dates
  if p_request_type not in ('full_day', 'multi_day', 'partial_day') then
    return query select false, 'Invalid request type'::text, 0, 0, false, null, false;
    return;
  end if;

  if p_end_date < p_start_date then
    return query select false, 'End date cannot be before start date'::text, 0, 0, false, null, false;
    return;
  end if;

  if p_request_type = 'full_day' and p_start_date <> p_end_date and
     (p_end_date - p_start_date) > 365 then
    return query select false, 'Multi-day requests cannot exceed 365 days'::text, 0, 0, false, null, false;
    return;
  end if;

  if p_request_type = 'partial_day' and (p_start_time is null or p_end_time is null or p_start_time >= p_end_time) then
    return query select false, 'Partial-day requests require valid start and end times'::text, 0, 0, false, null, false;
    return;
  end if;

  -- Validate reason if required
  select r.reason_required into policy_record from public.cp_time_off_policy r where r.store_id = p_store_id;
  if policy_record.reason_required and (p_reason is null or trim(p_reason) = '') then
    return query select false, 'A reason is required by store policy'::text, 0, 0, false, null, true;
    return;
  end if;

  -- Check for overlapping requests (same user, any status except denied/cancelled)
  if p_request_type = 'full_day' then
    select exists(
      select 1 from public.cp_time_off_request r
      where r.store_id = p_store_id and r.user_id = p_user_id
        and r.status not in ('denied', 'cancelled')
        and not (r.end_date < p_start_date or r.start_date > p_end_date)
    ) into overlap_exists;
  else -- partial_day
    select exists(
      select 1 from public.cp_time_off_request r
      where r.store_id = p_store_id and r.user_id = p_user_id
        and r.request_type = 'partial_day'
        and r.status not in ('denied', 'cancelled')
        and not (r.end_date < p_start_date or r.start_date > p_end_date)
        and not (r.end_time <= p_start_time or r.start_time >= p_end_time)
    ) into overlap_exists;
  end if;

  if overlap_exists then
    return query select false, 'An overlapping request already exists for this user'::text, 0, 0, false, null, false;
    return;
  end if;

  -- Calculate advance notice and check policy
  submission_date := now()::date;
  advance_days := public.cp_time_off_advance_notice_days(p_store_id, submission_date, p_start_date);

  select * into policy_record from public.cp_time_off_policy where store_id = p_store_id;
  if not found then
    return query select false, 'Store time off policy not configured'::text, 0, 0, false, null, false;
    return;
  end if;

  return query select
    true,
    null::text,
    advance_days,
    policy_record.minimum_advance_notice_days,
    advance_days < policy_record.minimum_advance_notice_days,
    policy_record.short_notice_policy,
    policy_record.reason_required;
end;
$$;

-- Create a time off request with policy snapshot.
-- Returns the request ID if successful.
create or replace function public.cp_time_off_request_create_checked(
  p_actor_id bigint,
  p_store_id bigint,
  p_user_id bigint,
  p_request_type text,
  p_start_date date,
  p_end_date date,
  p_start_time time,
  p_end_time time,
  p_reason text,
  p_short_notice_acknowledged boolean
) returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_validation record;
  v_request_id bigint;
  v_submission_date date;
  v_policy public.cp_time_off_policy;
  v_actor_role bigint;
  v_override_approved boolean;
begin
  lock table public.cp_store_user, public.cp_time_off_request, public.cp_time_off_policy,
    public.cp_time_off_request_policy_snapshot in share row exclusive mode;

  -- Validate the request
  select * into v_validation from public.cp_time_off_validate_request_checked(
    p_actor_id, p_store_id, p_user_id, p_request_type,
    p_start_date, p_end_date, p_start_time, p_end_time, p_reason
  );

  if not v_validation.valid then
    raise exception '%', v_validation.error_message;
  end if;

  -- Get store policy
  select * into v_policy from public.cp_time_off_policy where store_id = p_store_id;

  -- Check if request is short notice and requires acknowledgement
  if v_validation.is_short_notice and v_policy.short_notice_policy = 'warn' and not p_short_notice_acknowledged then
    raise exception 'Short-notice warning must be acknowledged';
  end if;

  -- Check if short notice is blocked (unless actor has override permission)
  if v_validation.is_short_notice and v_policy.short_notice_policy = 'block' then
    select m.role_id into v_actor_role
    from public.cp_store_user m
    where m.store_id = p_store_id and m.user_id = p_actor_id and m.is_active is true;

    if not exists (
      select 1 from public.cp_role_permission rp
      join public.cp_permission p on p.id = rp.permission_id
      where rp.role_id = v_actor_role and p.key = 'time_off.override_policy'
    ) then
      raise exception 'This request does not meet the minimum advance notice requirement. Use the urgent request pathway for exceptions.';
    end if;
  end if;

  -- Create the request
  v_submission_date := now()::date;
  insert into public.cp_time_off_request (
    store_id, user_id, request_type, start_date, end_date,
    start_time, end_time, reason, submitted_at
  ) values (
    p_store_id, p_user_id, p_request_type, p_start_date, p_end_date,
    p_start_time, p_end_time, p_reason, now()
  ) returning id into v_request_id;

  -- Create policy snapshot
  insert into public.cp_time_off_request_policy_snapshot (
    request_id, store_id,
    advance_notice_provided, advance_notice_required, was_short_notice,
    policy_applied, short_notice_acknowledgement_required, short_notice_acknowledged
  ) values (
    v_request_id, p_store_id,
    v_validation.advance_notice_provided, v_validation.advance_notice_required,
    v_validation.is_short_notice,
    v_policy.short_notice_policy,
    v_policy.short_notice_policy = 'warn', p_short_notice_acknowledged
  );

  if p_short_notice_acknowledged and v_policy.short_notice_policy = 'warn' then
    update public.cp_time_off_request_policy_snapshot
    set short_notice_acknowledged_at = now()
    where request_id = v_request_id;
  end if;

  return v_request_id;
end;
$$;

-- Approve a time off request (manager operation).
create or replace function public.cp_time_off_request_approve_checked(
  p_actor_id bigint,
  p_request_id bigint,
  p_notes text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_request public.cp_time_off_request;
  v_actor_role bigint;
  v_store_id bigint;
begin
  lock table public.cp_store_user, public.cp_time_off_request, public.cp_time_off_request_review in share row exclusive mode;

  -- Get the request
  select * into v_request from public.cp_time_off_request where id = p_request_id;
  if not found then
    raise exception 'Time off request not found';
  end if;

  v_store_id := v_request.store_id;

  -- Verify actor is an active store member with review permission
  select m.role_id into v_actor_role
  from public.cp_store_user m
  join public.cp_user u on u.id = m.user_id
  where m.store_id = v_store_id and m.user_id = p_actor_id and m.is_active is true and u.status = 1;
  if not found then
    raise exception 'Actor is not an active store member';
  end if;

  if not exists (
    select 1 from public.cp_role_permission rp
    join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = v_actor_role and p.key = 'time_off.review'
  ) then
    raise exception 'Time off review is not authorized';
  end if;

  -- Prevent manager from approving their own request
  if p_actor_id = v_request.user_id then
    raise exception 'A manager cannot approve their own time off request';
  end if;

  -- Can only approve pending requests
  if v_request.status <> 'pending' then
    raise exception 'Only pending requests can be approved';
  end if;

  -- Update request status
  update public.cp_time_off_request
  set status = 'approved'
  where id = p_request_id;

  -- Record the approval
  insert into public.cp_time_off_request_review (
    request_id, store_id, reviewed_by, review_action, notes
  ) values (
    p_request_id, v_store_id, p_actor_id, 'approved', p_notes
  );
end;
$$;

-- Deny a time off request (manager operation).
create or replace function public.cp_time_off_request_deny_checked(
  p_actor_id bigint,
  p_request_id bigint,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_request public.cp_time_off_request;
  v_actor_role bigint;
  v_store_id bigint;
begin
  lock table public.cp_store_user, public.cp_time_off_request, public.cp_time_off_request_review in share row exclusive mode;

  -- Get the request
  select * into v_request from public.cp_time_off_request where id = p_request_id;
  if not found then
    raise exception 'Time off request not found';
  end if;

  v_store_id := v_request.store_id;

  -- Verify actor is an active store member with review permission
  select m.role_id into v_actor_role
  from public.cp_store_user m
  join public.cp_user u on u.id = m.user_id
  where m.store_id = v_store_id and m.user_id = p_actor_id and m.is_active is true and u.status = 1;
  if not found then
    raise exception 'Actor is not an active store member';
  end if;

  if not exists (
    select 1 from public.cp_role_permission rp
    join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = v_actor_role and p.key = 'time_off.review'
  ) then
    raise exception 'Time off review is not authorized';
  end if;

  -- Can only deny pending requests
  if v_request.status <> 'pending' then
    raise exception 'Only pending requests can be denied';
  end if;

  if p_reason is null or trim(p_reason) = '' then
    raise exception 'A reason is required when denying a time off request';
  end if;

  -- Update request status
  update public.cp_time_off_request
  set status = 'denied'
  where id = p_request_id;

  -- Record the denial
  insert into public.cp_time_off_request_review (
    request_id, store_id, reviewed_by, review_action, notes
  ) values (
    p_request_id, v_store_id, p_actor_id, 'denied', p_reason
  );
end;
$$;

-- Cancel a pending time off request (employee operation).
create or replace function public.cp_time_off_request_cancel_checked(
  p_actor_id bigint,
  p_request_id bigint
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_request public.cp_time_off_request;
  v_actor_role bigint;
  v_store_id bigint;
  v_policy public.cp_time_off_policy;
begin
  lock table public.cp_store_user, public.cp_time_off_request, public.cp_time_off_policy in share row exclusive mode;

  -- Get the request
  select * into v_request from public.cp_time_off_request where id = p_request_id;
  if not found then
    raise exception 'Time off request not found';
  end if;

  v_store_id := v_request.store_id;

  -- Verify actor is an active store member
  if not exists (
    select 1 from public.cp_store_user m
    join public.cp_user u on u.id = m.user_id
    where m.store_id = v_store_id and m.user_id = p_actor_id and m.is_active is true and u.status = 1
  ) then
    raise exception 'Actor is not an active store member';
  end if;

  -- Can only cancel pending requests owned by the actor
  if v_request.status <> 'pending' then
    raise exception 'Only pending requests can be cancelled';
  end if;

  if v_request.user_id <> p_actor_id then
    raise exception 'An employee can only cancel their own requests';
  end if;

  -- Check store policy allows cancellation
  select * into v_policy from public.cp_time_off_policy where store_id = v_store_id;
  if not v_policy.allow_pending_cancellation then
    raise exception 'Store policy does not allow pending request cancellation';
  end if;

  -- Update request status
  update public.cp_time_off_request
  set status = 'cancelled'
  where id = p_request_id;
end;
$$;

-- Request cancellation of an approved time off request (employee operation).
create or replace function public.cp_time_off_cancellation_request_create_checked(
  p_actor_id bigint,
  p_request_id bigint,
  p_reason text
) returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_request public.cp_time_off_request;
  v_store_id bigint;
  v_cancellation_id bigint;
begin
  lock table public.cp_store_user, public.cp_time_off_request, public.cp_time_off_cancellation_request in share row exclusive mode;

  -- Get the request
  select * into v_request from public.cp_time_off_request where id = p_request_id;
  if not found then
    raise exception 'Time off request not found';
  end if;

  v_store_id := v_request.store_id;

  -- Verify actor is an active store member
  if not exists (
    select 1 from public.cp_store_user m
    join public.cp_user u on u.id = m.user_id
    where m.store_id = v_store_id and m.user_id = p_actor_id and m.is_active is true and u.status = 1
  ) then
    raise exception 'Actor is not an active store member';
  end if;

  -- Can only request cancellation of approved requests owned by the actor
  if v_request.status <> 'approved' then
    raise exception 'Only approved requests can have cancellation requested';
  end if;

  if v_request.user_id <> p_actor_id then
    raise exception 'An employee can only request cancellation of their own requests';
  end if;

  -- Create cancellation request
  insert into public.cp_time_off_cancellation_request (
    request_id, store_id, requested_by, reason, status
  ) values (
    p_request_id, v_store_id, p_actor_id, p_reason, 'pending'
  ) returning id into v_cancellation_id;

  return v_cancellation_id;
end;
$$;

-- Approve a cancellation request (manager operation).
create or replace function public.cp_time_off_cancellation_approve_checked(
  p_actor_id bigint,
  p_cancellation_id bigint,
  p_notes text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_cancellation public.cp_time_off_cancellation_request;
  v_request public.cp_time_off_request;
  v_actor_role bigint;
  v_store_id bigint;
begin
  lock table public.cp_store_user, public.cp_time_off_cancellation_request,
    public.cp_time_off_request, public.cp_time_off_request_review in share row exclusive mode;

  -- Get the cancellation request
  select * into v_cancellation from public.cp_time_off_cancellation_request where id = p_cancellation_id;
  if not found then
    raise exception 'Cancellation request not found';
  end if;

  v_store_id := v_cancellation.store_id;

  -- Get the original time off request
  select * into v_request from public.cp_time_off_request where id = v_cancellation.request_id;

  -- Verify actor is an active store member with review permission
  select m.role_id into v_actor_role
  from public.cp_store_user m
  join public.cp_user u on u.id = m.user_id
  where m.store_id = v_store_id and m.user_id = p_actor_id and m.is_active is true and u.status = 1;
  if not found then
    raise exception 'Actor is not an active store member';
  end if;

  if not exists (
    select 1 from public.cp_role_permission rp
    join public.cp_permission p on p.id = rp.permission_id
    where rp.role_id = v_actor_role and p.key = 'time_off.review'
  ) then
    raise exception 'Time off review is not authorized';
  end if;

  -- Can only approve pending cancellation requests
  if v_cancellation.status <> 'pending' then
    raise exception 'Only pending cancellation requests can be approved';
  end if;

  -- Update cancellation status
  update public.cp_time_off_cancellation_request
  set status = 'approved', reviewed_by = p_actor_id, review_notes = p_notes, reviewed_at = now()
  where id = p_cancellation_id;

  -- Update the original request to cancelled
  update public.cp_time_off_request
  set status = 'cancelled'
  where id = v_cancellation.request_id;
end;
$$;

commit;
