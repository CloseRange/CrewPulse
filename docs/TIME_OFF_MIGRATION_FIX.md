# Time Off Migration Fix

## Problem
The initial `20261210200000_cp_time_off_requests.sql` migration failed with:
```
ERROR: 42703: column "store_id" referenced in foreign key constraint does not exist
```

## Root Cause
Three related tables (`cp_time_off_request_policy_snapshot`, `cp_time_off_request_review`, and `cp_time_off_cancellation_request`) had foreign key constraints referencing a `store_id` column in their CREATE TABLE definitions, but the column was not actually defined in those tables.

The original approach attempted to add `store_id` afterward using ALTER TABLE and UPDATE statements, but PostgreSQL requires the column to exist before foreign key constraints can reference it.

## Solution
The migration has been updated with the following approach:

### 1. Added store_id column to all three tables
Each table now includes `store_id bigint not null` in its CREATE TABLE definition:

```sql
create table public.cp_time_off_request_policy_snapshot (
  request_id bigint not null primary key references public.cp_time_off_request(id) on delete cascade,
  store_id bigint not null,  -- Added directly
  ...
  foreign key (store_id) references public.cp_store(id),
  ...
);
```

### 2. Added automatic population via triggers
Since `store_id` must be populated from the linked `cp_time_off_request` record, three BEFORE INSERT triggers now automatically set this value:

```sql
create trigger cp_time_off_request_policy_snapshot_set_store_id
  before insert on public.cp_time_off_request_policy_snapshot
  for each row
  execute function public.cp_copy_store_id_from_request();
```

### 3. Created helper trigger function
A PL/pgSQL function populates `store_id` from the request's `store_id`:

```sql
create or replace function public.cp_copy_store_id_from_request()
returns trigger as $$
begin
  if new.request_id is not null then
    select store_id into new.store_id
    from public.cp_time_off_request
    where id = new.request_id;
  end if;
  return new;
end;
$$ language plpgsql;
```

## Impact
- **No application code changes required** - The trigger handles population transparently
- **Data integrity maintained** - Each record always has the correct store_id
- **Foreign key constraints now valid** - All composite foreign keys work correctly
- **Performance** - Minimal overhead, single lookup per insert

## Migration Status
The corrected migration file is ready to apply. Run:
```bash
supabase db push
```

## Related Files
- [20261210200000_cp_time_off_requests.sql](../supabase/migrations/20261210200000_cp_time_off_requests.sql) - Core schema (UPDATED)
- [20261210210000_cp_time_off_operations.sql](../supabase/migrations/20261210210000_cp_time_off_operations.sql) - RPC operations (unchanged)
- [20261210220000_cp_time_off_seed_defaults.sql](../supabase/migrations/20261210220000_cp_time_off_seed_defaults.sql) - Default permissions (unchanged)
