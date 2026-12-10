-- Jira #126: explicit rental operation schedules and canonical assignment controls.
begin;

alter table public.rental_operations
  add column if not exists customer_event_starts_at timestamptz,
  add column if not exists customer_event_ends_at timestamptz,
  add column if not exists schedule_confirmed boolean not null default false,
  add column if not exists schedule_set_by uuid references auth.users(id) on delete set null,
  add column if not exists schedule_set_at timestamptz;
update public.rental_operations
set customer_event_starts_at=coalesce(customer_event_starts_at,starts_at),
    customer_event_ends_at=coalesce(customer_event_ends_at,ends_at)
where customer_event_starts_at is null or customer_event_ends_at is null;

alter table public.rental_operation_assignments
  add column if not exists assignment_source text not null default 'explicit',
  add column if not exists inherited_from_job_assignment_id uuid;
alter table public.rental_operation_assignments drop constraint if exists rental_operation_assignments_source_check;
alter table public.rental_operation_assignments add constraint rental_operation_assignments_source_check check (assignment_source in ('inherited','explicit'));

create table if not exists public.rental_operation_assignment_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  operation_id uuid not null references public.rental_operations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  technician_id uuid references public.technician_profiles(id) on delete set null,
  action text not null check (action in ('assigned','reassigned','removed','schedule_set')),
  assignment_role text check (assignment_role in ('primary','secondary')),
  assignment_source text check (assignment_source in ('inherited','explicit')),
  request_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);
create unique index if not exists rental_operation_assignment_events_request_unique on public.rental_operation_assignment_events(operation_id,actor_id,request_id) where request_id is not null;
create index if not exists rental_operation_assignment_events_operation_idx on public.rental_operation_assignment_events(business_id,operation_id,occurred_at desc);

alter table public.rental_operation_assignment_events enable row level security;
drop policy if exists "office reads rental operation assignment events" on public.rental_operation_assignment_events;
create policy "office reads rental operation assignment events" on public.rental_operation_assignment_events for select to authenticated using (public.has_business_role(business_id,array['owner','admin','manager']));

create or replace function public.set_rental_operation_assignment_v1(
  p_operation_id uuid, p_technician_id uuid, p_assignment_role text, p_request_id uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_operation public.rental_operations%rowtype; v_existing public.rental_operation_assignments%rowtype; v_old uuid;
begin
 if auth.uid() is null or p_request_id is null or p_assignment_role not in ('primary','secondary') then raise exception 'Invalid assignment request' using errcode='22023'; end if;
 select * into v_operation from public.rental_operations where id=p_operation_id for update;
 if not found or not public.has_business_role(v_operation.business_id,array['owner','admin','manager']) then raise exception 'Rental operation assignment denied' using errcode='42501'; end if;
 if exists(select 1 from public.rental_operation_assignment_events where operation_id=p_operation_id and actor_id=auth.uid() and request_id=p_request_id) then return jsonb_build_object('operationId',p_operation_id,'replayed',true); end if;
 if not exists(select 1 from public.technician_profiles where business_id=v_operation.business_id and id=p_technician_id and is_active and is_technician and can_be_assigned_jobs) then raise exception 'Technician cannot be assigned' using errcode='42501'; end if;
 if p_assignment_role='primary' then
   select id,technician_id into v_old,v_existing.technician_id from public.rental_operation_assignments where operation_id=p_operation_id and assignment_role='primary' and is_active for update;
   update public.rental_operation_assignments set is_active=false,removed_at=now(),removed_by=auth.uid() where operation_id=p_operation_id and assignment_role='primary' and is_active and technician_id<>p_technician_id;
 end if;
 select * into v_existing from public.rental_operation_assignments where operation_id=p_operation_id and technician_id=p_technician_id and assignment_role=p_assignment_role and is_active for update;
 if not found then
   insert into public.rental_operation_assignments(business_id,operation_id,technician_id,assignment_role,assigned_by,assignment_source) values(v_operation.business_id,p_operation_id,p_technician_id,p_assignment_role,auth.uid(),'explicit');
 end if;
 insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata) values(v_operation.business_id,p_operation_id,auth.uid(),p_technician_id,case when v_old is null then 'assigned' else 'reassigned' end,p_assignment_role,'explicit',p_request_id,jsonb_build_object('previousAssignmentId',v_old));
 return jsonb_build_object('operationId',p_operation_id,'replayed',false);
end $$;
revoke all on function public.set_rental_operation_assignment_v1(uuid,uuid,text,uuid) from public,anon;
grant execute on function public.set_rental_operation_assignment_v1(uuid,uuid,text,uuid) to authenticated;

create or replace function public.set_rental_operation_schedule_v1(p_operation_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v public.rental_operations%rowtype;
begin
 if auth.uid() is null or p_request_id is null or p_starts_at is null or p_ends_at is null or p_ends_at<=p_starts_at then raise exception 'A valid operational window is required' using errcode='22023'; end if;
 select * into v from public.rental_operations where id=p_operation_id for update;
 if not found or not public.has_business_role(v.business_id,array['owner','admin','manager']) then raise exception 'Rental operation schedule denied' using errcode='42501'; end if;
 if exists(select 1 from public.rental_operation_assignment_events where operation_id=p_operation_id and actor_id=auth.uid() and request_id=p_request_id) then return jsonb_build_object('operationId',p_operation_id,'replayed',true); end if;
 if v.status='completed' then raise exception 'Completed operation history is immutable' using errcode='55000'; end if;
 update public.rental_operations set starts_at=p_starts_at,ends_at=p_ends_at,schedule_confirmed=true,schedule_set_by=auth.uid(),schedule_set_at=now(),updated_at=now(),updated_by=auth.uid() where id=p_operation_id;
 insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,action,request_id,metadata) values(v.business_id,p_operation_id,auth.uid(),'schedule_set',p_request_id,jsonb_build_object('startsAt',p_starts_at,'endsAt',p_ends_at));
 return jsonb_build_object('operationId',p_operation_id,'replayed',false);
end $$;
revoke all on function public.set_rental_operation_schedule_v1(uuid,timestamptz,timestamptz,uuid) from public,anon;
grant execute on function public.set_rental_operation_schedule_v1(uuid,timestamptz,timestamptz,uuid) to authenticated;

create or replace function public.transition_assigned_rental_operation_v1(p_operation_id uuid,p_status text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_operation public.rental_operations%rowtype; v_employee uuid; v_existing public.rental_operation_events%rowtype; v_allowed boolean; v_fingerprint text;
begin
 if auth.uid() is null or p_request_id is null then raise exception 'Authentication and request ID are required' using errcode='insufficient_privilege'; end if;
 select o.* into v_operation from public.rental_operations o where o.id=p_operation_id for update;
 if v_operation.id is null or not public.is_active_assigned_rental_operation(v_operation.business_id,v_operation.id) then raise exception 'Assigned rental operation not found' using errcode='insufficient_privilege'; end if;
 if not v_operation.schedule_confirmed then raise exception 'Operational schedule is required before starting this operation' using errcode='check_violation'; end if;
 v_fingerprint:=md5(jsonb_build_object('operationId',p_operation_id,'status',p_status)::text);
 select * into v_existing from public.rental_operation_events where operation_id=v_operation.id and actor_id=auth.uid() and request_id=p_request_id for update;
 if found then if v_existing.request_fingerprint is distinct from v_fingerprint then raise exception 'Request ID was already used for a different transition' using errcode='unique_violation'; end if; return jsonb_build_object('operationId',v_operation.id,'status',v_existing.to_status,'replayed',true); end if;
 v_allowed:=case v_operation.status when 'scheduled' then p_status in ('dispatched','en_route') when 'dispatched' then p_status='en_route' when 'en_route' then p_status='arrived' when 'arrived' then p_status='in_progress' when 'in_progress' then p_status='completed' else false end;
 if not v_allowed then raise exception 'Invalid rental operation transition: % to %',v_operation.status,p_status using errcode='check_violation'; end if;
 select e.id into v_employee from public.employees e join public.technician_profiles t on t.business_id=e.business_id and t.employee_id=e.id where t.member_user_id=auth.uid() and e.business_id=v_operation.business_id and e.is_active limit 1;
 update public.rental_operations set status=p_status,completed_at=case when p_status='completed' then now() else completed_at end,updated_at=now(),updated_by=auth.uid() where id=v_operation.id and status=v_operation.status;
 if not found then raise exception 'Rental operation changed before update' using errcode='check_violation'; end if;
 insert into public.rental_operation_events(business_id,booking_id,operation_id,actor_id,actor_employee_id,actor_name,operation_type,from_status,to_status,request_id,request_fingerprint) values(v_operation.business_id,v_operation.booking_id,v_operation.id,auth.uid(),v_employee,public.timeline_actor_name(auth.uid()),v_operation.operation_type,v_operation.status,p_status,p_request_id,v_fingerprint);
 return jsonb_build_object('operationId',v_operation.id,'status',p_status,'replayed',false);
end $$;
revoke all on function public.transition_assigned_rental_operation_v1(uuid,text,uuid) from public,anon;
grant execute on function public.transition_assigned_rental_operation_v1(uuid,text,uuid) to authenticated;

create or replace function public.sync_rental_parent_assignment_v1(p_job_id uuid,p_technician_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_business_id uuid; v_operation record; v_existing public.rental_operation_assignments%rowtype;
begin
 select business_id into v_business_id from public.jobs where id=p_job_id and not is_deleted for update;
 if v_business_id is null or not public.has_business_role(v_business_id,array['owner','admin','manager']) then raise exception 'Parent rental assignment denied' using errcode='42501'; end if;
 if p_request_id is null then raise exception 'Request ID is required' using errcode='22023'; end if;
 for v_operation in select id from public.rental_operations where business_id=v_business_id and job_id=p_job_id for update loop
  if p_technician_id is null then
   with revoked as (
     update public.rental_operation_assignments
     set is_active=false,removed_at=now(),removed_by=auth.uid()
     where operation_id=v_operation.id and assignment_source='inherited' and is_active
     returning technician_id,assignment_role
   )
   insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata)
   select v_business_id,v_operation.id,auth.uid(),technician_id,'removed',assignment_role,'inherited',p_request_id,jsonb_build_object('reason','parent_assignment_removed')
   from revoked;
  elsif exists(select 1 from public.technician_profiles where business_id=v_business_id and id=p_technician_id and is_active and is_technician and can_be_assigned_jobs) then
   if exists(select 1 from public.rental_operation_assignments where operation_id=v_operation.id and assignment_source='explicit' and assignment_role='primary' and is_active) then
    with revoked as (
      update public.rental_operation_assignments
      set is_active=false,removed_at=now(),removed_by=auth.uid()
      where operation_id=v_operation.id and assignment_source='inherited' and assignment_role='primary' and is_active
      returning technician_id,assignment_role
    )
    insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata)
    select v_business_id,v_operation.id,auth.uid(),technician_id,'removed',assignment_role,'inherited',p_request_id,jsonb_build_object('reason','explicit_operation_override_preserved')
    from revoked;
   else
    select * into v_existing from public.rental_operation_assignments where operation_id=v_operation.id and assignment_source='inherited' and assignment_role='primary' and is_active for update;
    if found then update public.rental_operation_assignments set technician_id=p_technician_id,assigned_by=auth.uid(),assigned_at=now() where id=v_existing.id;
   elsif exists(select 1 from public.rental_operation_assignments where operation_id=v_operation.id and technician_id=p_technician_id and is_active) then null;
   else insert into public.rental_operation_assignments(business_id,operation_id,technician_id,assignment_role,assigned_by,assignment_source) values(v_business_id,v_operation.id,p_technician_id,'primary',auth.uid(),'inherited'); end if;
   end if;
  else raise exception 'Technician cannot be assigned' using errcode='42501'; end if;
 end loop;
 return jsonb_build_object('jobId',p_job_id,'replayed',false);
end $$;
revoke all on function public.sync_rental_parent_assignment_v1(uuid,uuid,uuid) from public,anon;
grant execute on function public.sync_rental_parent_assignment_v1(uuid,uuid,uuid) to authenticated;

-- The application must use this wrapper for parent assignment changes.  Both
-- canonical mutations run in the caller's single PostgreSQL transaction; a
-- synchronization error therefore rolls back the parent assignment as well.
create or replace function public.set_job_technicians_with_rental_sync_v1(
  p_job_id uuid,
  p_technician_ids uuid[],
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  v_business_id uuid;
  v_technician_id uuid;
begin
  if auth.uid() is null or p_request_id is null then
    raise exception 'Authentication and request ID are required' using errcode='insufficient_privilege';
  end if;

  select business_id into v_business_id
  from public.jobs
  where id=p_job_id and is_deleted=false
  for update;
  if v_business_id is null then
    raise exception 'Job not found' using errcode='no_data_found';
  end if;
  if not public.has_business_role(v_business_id,array['owner','admin','manager']) then
    raise exception 'Permission denied' using errcode='insufficient_privilege';
  end if;

  select id into v_technician_id
  from unnest(coalesce(p_technician_ids,array[]::uuid[])) as requested(id)
  where id is not null
  limit 1;

  -- Calling both existing canonical functions here is intentional: PL/pgSQL
  -- function calls participate in the same transaction as this RPC.
  perform public.set_job_technicians(p_job_id,p_technician_ids);
  perform public.sync_rental_parent_assignment_v1(p_job_id,v_technician_id,p_request_id);

  return jsonb_build_object('jobId',p_job_id,'replayed',false);
end;
$$;
revoke all on function public.set_job_technicians_with_rental_sync_v1(uuid,uuid[],uuid) from public,anon;
grant execute on function public.set_job_technicians_with_rental_sync_v1(uuid,uuid[],uuid) to authenticated,service_role;

commit;
