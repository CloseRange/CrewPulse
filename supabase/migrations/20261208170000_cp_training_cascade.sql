-- Independent of Training Groups: deploy after cp_training.
create function public.cp_training_cascade_plan(p_actor bigint, p_store bigint, p_exclusions bigint[])
returns table(user_id bigint, leader_id bigint, depth integer, name text, role_name text, excluded boolean, conflict text)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare actor_rank integer; manage_all boolean;
begin
  actor_rank := public.cp_training_actor(p_actor, p_store, true);
  if p_exclusions is null or array_position(p_exclusions, null) is not null or
    (select count(distinct value) from unnest(p_exclusions) value) <> cardinality(p_exclusions)
  then raise exception 'Choose valid distinct exclusions'; end if;
  select exists (
    select 1 from public.cp_store_user m join public.cp_role_permission rp on rp.role_id=m.role_id
    join public.cp_permission p on p.id=rp.permission_id
    where m.store_id=p_store and m.user_id=p_actor and p.key='employees.manage_all'
  ) into manage_all;
  if exists (
    with recursive tree(uid,path,active) as (
      select m.user_id,array[p_actor,m.user_id],(m.is_active is true and coalesce(u.status=1,false)) from public.cp_store_user m
      join public.cp_user u on u.id=m.user_id
      where m.store_id=p_store and m.leader_id=p_actor
      union all
      select m.user_id,tree.path||m.user_id,(m.is_active is true and coalesce(u.status=1,false)) from tree
      join public.cp_store_user m on m.store_id=p_store and m.leader_id=tree.uid
      join public.cp_user u on u.id=m.user_id
      where not m.user_id=any(tree.path)
    ) select 1 from unnest(p_exclusions) e where not exists(select 1 from tree where uid=e and active)
  ) then raise exception 'Exclusions must be active employees in your reporting scope'; end if;
  return query
    with recursive tree(uid,parent,lvl,path,valid_rank,active,chain_active) as (
      select m.user_id,m.leader_id,1,array[p_actor,m.user_id],coalesce(r.rank < actor_rank,false),
        (m.is_active is true and coalesce(u.status=1,false)),(m.is_active is true and coalesce(u.status=1,false))
      from public.cp_store_user m join public.cp_user u on u.id=m.user_id
      left join public.cp_role r on r.id=m.role_id
      where m.store_id=p_store and m.leader_id=p_actor
      union all
      select m.user_id,m.leader_id,tree.lvl+1,tree.path||m.user_id,
        tree.valid_rank and coalesce(r.rank < pr.rank,false),(m.is_active is true and coalesce(u.status=1,false)),
        tree.chain_active and (m.is_active is true and coalesce(u.status=1,false))
      from tree join public.cp_store_user m on m.store_id=p_store and m.leader_id=tree.uid
      join public.cp_user u on u.id=m.user_id
      left join public.cp_role r on r.id=m.role_id
      join public.cp_store_user pm on pm.store_id=p_store and pm.user_id=tree.uid
      left join public.cp_role pr on pr.id=pm.role_id
      where not m.user_id=any(tree.path)
    )
    select tree.uid,tree.parent,tree.lvl,trim(concat_ws(' ',u.first_name,u.last_name)),
      coalesce(r.name,'No role'),tree.uid=any(p_exclusions),
      case when tree.uid=any(p_exclusions) then null
        when not tree.chain_active then 'Inactive reporting chain'
        when not tree.valid_rank then 'Invalid reporting rank'
        when tree.path[1:array_length(tree.path,1)-1] && p_exclusions then 'Excluded supervisor'
        else null end
    from tree join public.cp_user u on u.id=tree.uid
    join public.cp_store_user m on m.store_id=p_store and m.user_id=tree.uid
    left join public.cp_role r on r.id=m.role_id where tree.active
    union all
    select m.user_id,m.leader_id,0,trim(concat_ws(' ',u.first_name,u.last_name)),
      coalesce(r.name,'No role'),false,'Missing reporting relationship'::text
    from public.cp_store_user m join public.cp_user u on u.id=m.user_id
    join public.cp_role r on r.id=m.role_id
    where manage_all and m.store_id=p_store and m.user_id<>p_actor
      and m.is_active is true and u.status=1 and r.rank<actor_rank
      and not exists(select 1 from tree where tree.uid=m.user_id)
      and (m.leader_id is null or not exists(select 1 from public.cp_store_user leader
        join public.cp_user leader_user on leader_user.id=leader.user_id
        where leader.store_id=p_store and leader.user_id=m.leader_id and leader.is_active is true and leader_user.status=1))
    order by 3,1;
end;
$$;

create function public.cp_training_cascade_launch_checked(
  p_actor bigint, p_store bigint, p_training bigint, p_days integer, p_exclusions bigint[], p_preview bigint[]
) returns bigint language plpgsql security definer set search_path = pg_catalog, public as $$
declare rollout bigint; root bigint; parent bigint; item record; actual bigint[]; checked_at timestamptz := clock_timestamp();
begin
  lock table public.cp_user, public.cp_store_user, public.cp_role, public.cp_permission,
    public.cp_role_permission, public.cp_training, public.cp_training_rollout,
    public.cp_training_assignment, public.cp_training_event in share row exclusive mode;
  perform public.cp_training_actor(p_actor,p_store,true);
  if p_days is null or p_days not between 1 and 365 or not exists
    (select 1 from public.cp_training where id=p_training and store_id=p_store)
  then raise exception 'Choose valid training and deadline'; end if;
  select coalesce(array_agg(pair.value order by plan.user_id,pair.position),'{}'::bigint[]) into actual
  from public.cp_training_cascade_plan(p_actor,p_store,p_exclusions) plan
  cross join lateral (values (0,plan.user_id),(1,coalesce(plan.leader_id,0)),
    (2,case when plan.excluded then 1::bigint else 0::bigint end),
    (3,case when plan.conflict is null then 0::bigint else 1::bigint end)) pair(position,value);
  if actual is distinct from p_preview then raise exception 'Reporting relationships changed; preview the rollout again'; end if;
  if exists (select 1 from public.cp_training_cascade_plan(p_actor,p_store,p_exclusions) where conflict is not null)
  then raise exception 'Resolve reporting path conflicts before launch'; end if;
  if not exists (select 1 from public.cp_training_cascade_plan(p_actor,p_store,p_exclusions) where not excluded)
  then raise exception 'Include at least one eligible employee'; end if;
  insert into public.cp_training_rollout(store_id,training_id,initiated_by,deadline_days)
    values(p_store,p_training,p_actor,p_days) returning id into rollout;
  insert into public.cp_training_assignment(store_id,rollout_id,user_id,trainer_id,status,unlocked_at,deadline_at)
    values(p_store,rollout,p_actor,p_actor,'available',checked_at,checked_at+make_interval(days=>p_days)) returning id into root;
  insert into public.cp_training_event(assignment_id,actor_id,operation) values(root,p_actor,'launched');
  for item in select * from public.cp_training_cascade_plan(p_actor,p_store,p_exclusions) where not excluded order by depth,user_id loop
    select id into parent from public.cp_training_assignment where rollout_id=rollout and user_id=item.leader_id;
    if parent is null then raise exception 'The reporting path is incomplete'; end if;
    insert into public.cp_training_assignment(store_id,rollout_id,user_id,trainer_id,parent_assignment_id,status)
      values(p_store,rollout,item.user_id,item.leader_id,parent,'locked');
  end loop;
  return rollout;
end;
$$;

revoke all on function public.cp_training_cascade_plan(bigint,bigint,bigint[]),
  public.cp_training_cascade_launch_checked(bigint,bigint,bigint,integer,bigint[],bigint[])
  from public, anon, authenticated;
grant execute on function public.cp_training_cascade_plan(bigint,bigint,bigint[]),
  public.cp_training_cascade_launch_checked(bigint,bigint,bigint,integer,bigint[],bigint[]) to service_role;
