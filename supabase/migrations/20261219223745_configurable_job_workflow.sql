-- Tenant policy. Missing rows have the same meaning as the OFF default.
begin;
create table public.business_job_workflow_settings (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 enforce_operational_workflow boolean not null default false,
 enforced_roles text[] not null default '{}',
 updated_at timestamptz not null default now(),
 check (enforced_roles <@ array['owner','admin','manager','staff','technician']::text[])
);
alter table public.business_job_workflow_settings enable row level security;
revoke all on public.business_job_workflow_settings from anon,authenticated;
grant select,insert,update on public.business_job_workflow_settings to authenticated;
grant all on public.business_job_workflow_settings to service_role;
create policy workflow_read on public.business_job_workflow_settings for select to authenticated
 using(public.is_business_member(business_id));
create policy workflow_manage on public.business_job_workflow_settings for all to authenticated
 using(public.has_business_role(business_id,array['owner','admin']))
 with check(public.has_business_role(business_id,array['owner','admin']));

-- Office membership takes precedence for people with both office and field access.
create function public.job_workflow_enforced(p_business uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select coalesce((
  select s.enforce_operational_workflow and (
    m.role=any(s.enforced_roles) or
    (m.role='staff' and 'technician'=any(s.enforced_roles) and exists(
      select 1 from public.technician_profiles t join public.employees e
       on e.id=t.employee_id and e.business_id=t.business_id
      where t.business_id=p_business and t.member_user_id=auth.uid()
       and t.is_active and t.is_technician and t.can_be_assigned_jobs and e.is_active))
  ) from public.business_job_workflow_settings s
  join public.business_members m on m.business_id=s.business_id and m.user_id=auth.uid()
  where s.business_id=p_business
 ),false);
$$;
revoke all on function public.job_workflow_enforced(uuid) from public,anon;
grant execute on function public.job_workflow_enforced(uuid) to authenticated,service_role;

-- Keep the original operational readiness function for enforced actors.
create or replace function public.guard_rental_job_completion()
returns trigger language plpgsql security definer set search_path=public as $$
declare b uuid;
begin
 if new.status is not distinct from old.status then return new; end if;
 if auth.uid() is not null then
  if not public.is_business_member(new.business_id) or not (
   public.has_business_role(new.business_id,array['owner','admin','manager'])
   or public.is_active_primary_job_technician(new.business_id,new.id)
  ) then raise exception 'Job access denied' using errcode='42501'; end if;
  if public.job_workflow_enforced(new.business_id)
   and new.status in ('en_route','arrived','in_progress','completed')
   and not (case old.status
    when 'dispatched' then new.status='en_route'
    when 'en_route' then new.status='arrived'
    when 'arrived' then new.status='in_progress'
    when 'in_progress' then new.status='completed'
    else false end)
   then raise exception 'Operational steps are required' using errcode='23514'; end if;
  if public.job_workflow_enforced(new.business_id) and (
    (new.status='arrived' and new.actual_arrival_at is null) or
    (new.status='in_progress' and (new.actual_arrival_at is null or new.work_started_at is null)) or
    (new.status='completed' and (new.actual_arrival_at is null or new.work_started_at is null))
  ) then raise exception 'Operational timestamps are required' using errcode='23514'; end if;
 end if;
 if new.status='completed' then
  if auth.uid() is not null and public.job_workflow_enforced(new.business_id)
   and not public.rental_job_completion_ready(new.id)
   then raise exception 'Rental operations and pickup checklist must be complete' using errcode='23514'; end if;
  select id into b from public.bookings where business_id=new.business_id and job_id=new.id;
  if b is not null and jsonb_array_length(public.rental_return_manifest(new.business_id,b))>0
    and not exists(select 1 from public.rental_return_receipts where business_id=new.business_id and booking_id=b and outcome='returned')
   then raise exception 'Physical equipment return must be confirmed' using errcode='23514'; end if;
  if new.recurring_service_series_id is not null
   and exists(select 1 from public.businesses where id=new.business_id and industry_profile='pool_service')
   and not exists(select 1 from public.pool_service_logs where business_id=new.business_id and job_id=new.id and status='completed')
   then raise exception 'Complete the pool service log first' using errcode='23514'; end if;
 end if;
 return new;
end $$;
revoke all on function public.guard_rental_job_completion() from public,anon,authenticated;
drop trigger if exists guard_rental_job_completion on public.jobs;
create trigger guard_rental_job_completion before update of status on public.jobs
 for each row execute function public.guard_rental_job_completion();

-- Direct writes to operation rows cannot skip enforced steps either.
create function public.guard_job_workflow_operation() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.status is not distinct from old.status then return new; end if;
 if auth.uid() is not null and public.job_workflow_enforced(new.business_id)
  and new.status in ('en_route','arrived','in_progress','completed')
  and not (case old.status
   when 'scheduled' then new.status in ('dispatched','en_route')
   when 'dispatched' then new.status='en_route'
   when 'en_route' then new.status='arrived'
   when 'arrived' then new.status='in_progress'
   when 'in_progress' then new.status='completed'
   else false end)
  then raise exception 'Operational steps are required' using errcode='23514'; end if;
 if new.operation_type='pickup' and new.status='completed'
  and jsonb_array_length(public.rental_return_manifest(new.business_id,new.booking_id))>0
  and not exists(select 1 from public.rental_return_receipts where business_id=new.business_id and booking_id=new.booking_id and outcome='returned')
  then raise exception 'Physical equipment return must be confirmed' using errcode='23514'; end if;
 if new.operation_type='pickup' and new.status='completed'
  and auth.uid() is not null and public.job_workflow_enforced(new.business_id)
  and not public.rental_pickup_checklist_ready(new.booking_id,new.job_id)
  then raise exception 'Complete the pickup checklist first' using errcode='23514'; end if;
 return new;
end $$;
create trigger guard_job_workflow_operation before update of status on public.rental_operations
 for each row execute function public.guard_job_workflow_operation();
revoke all on function public.guard_job_workflow_operation() from public,anon,authenticated;
-- RPC definitions below retain their assignment checks and idempotency handling.

create or replace function public.transition_assigned_job_status_v2(p_job_id uuid,p_status text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare v_job public.jobs%rowtype; v_fingerprint text; v_existing public.job_mutation_requests%rowtype; v_allowed boolean; v_outcome jsonb;
begin
 if auth.uid() is null or p_request_id is null then raise exception 'Authentication and request ID are required' using errcode='insufficient_privilege'; end if;
 select * into v_job from public.jobs where id=p_job_id and is_deleted=false for update;
 if v_job.id is null or not public.is_active_primary_job_technician(v_job.business_id,v_job.id) then raise exception 'Assigned primary job not found' using errcode='insufficient_privilege'; end if;
 v_fingerprint:=encode(digest(jsonb_build_object('status',p_status)::text,'sha256'),'hex');
 select * into v_existing from public.job_mutation_requests where actor_user_id=auth.uid() and business_id=v_job.business_id and job_id=v_job.id and operation='technician_status_transition' and request_id=p_request_id for update;
 if found then
   if v_existing.request_fingerprint<>v_fingerprint then raise exception 'Request ID was reused with different input' using errcode='unique_violation'; end if;
   return v_existing.outcome;
 end if;
 v_allowed:=case v_job.status when 'dispatched' then p_status='en_route' when 'en_route' then p_status='arrived' when 'arrived' then p_status='in_progress' when 'in_progress' then p_status='completed' else false end;
 if p_status='completed' and v_job.status in ('dispatched','en_route','arrived','in_progress') and not public.job_workflow_enforced(v_job.business_id) then v_allowed:=true; end if;
 if not v_allowed then raise exception 'Invalid job status transition: % to %',v_job.status,p_status using errcode='check_violation'; end if;
 perform set_config('servonas.assignment_sync','on',true);
 update public.jobs set status=p_status,actual_arrival_at=case when p_status='arrived' then now() else actual_arrival_at end,work_started_at=case when p_status='in_progress' then now() else work_started_at end,work_completed_at=case when p_status='completed' then now() else work_completed_at end,updated_by=auth.uid() where id=v_job.id and business_id=v_job.business_id;
 update public.technician_profiles set technician_status=case when p_status='en_route' then 'en_route' when p_status in ('arrived','in_progress') then 'on_site' when p_status='completed' then 'available' else technician_status end where id=v_job.assigned_technician_id and business_id=v_job.business_id and technician_status<>'off_duty';
 perform set_config('servonas.assignment_sync','off',true);
 v_outcome:=jsonb_build_object('status',p_status,'job_id',v_job.id,'replayed',false);
 insert into public.job_mutation_requests(business_id,job_id,actor_user_id,operation,request_id,request_fingerprint,outcome) values(v_job.business_id,v_job.id,auth.uid(),'technician_status_transition',p_request_id,v_fingerprint,v_outcome);
 return v_outcome;
end $$;
create or replace function public.transition_assigned_rental_operation_v1(p_operation_id uuid,p_status text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_operation public.rental_operations%rowtype; v_employee uuid; v_existing public.rental_operation_events%rowtype; v_allowed boolean; v_fingerprint text;
begin
 if auth.uid() is null or p_request_id is null then raise exception 'Authentication and request ID are required' using errcode='insufficient_privilege'; end if;
 select o.* into v_operation from public.rental_operations o where o.id=p_operation_id for update;
 if v_operation.id is null or not public.is_active_assigned_rental_operation(v_operation.business_id,v_operation.id) then raise exception 'Assigned rental operation not found' using errcode='insufficient_privilege'; end if;
 if not v_operation.schedule_confirmed and (p_status<>'completed' or public.job_workflow_enforced(v_operation.business_id)) then raise exception 'Operational schedule is required before starting this operation' using errcode='check_violation'; end if;
 v_fingerprint:=md5(jsonb_build_object('operationId',p_operation_id,'status',p_status)::text);
 select * into v_existing from public.rental_operation_events where operation_id=v_operation.id and actor_id=auth.uid() and request_id=p_request_id for update;
 if found then if v_existing.request_fingerprint is distinct from v_fingerprint then raise exception 'Request ID was already used for a different transition' using errcode='unique_violation'; end if; return jsonb_build_object('operationId',v_operation.id,'status',v_existing.to_status,'replayed',true); end if;
 v_allowed:=case v_operation.status when 'scheduled' then p_status in ('dispatched','en_route') when 'dispatched' then p_status='en_route' when 'en_route' then p_status='arrived' when 'arrived' then p_status='in_progress' when 'in_progress' then p_status='completed' else false end;
 if p_status='completed' and v_operation.status in ('scheduled','dispatched','en_route','arrived','in_progress') and not public.job_workflow_enforced(v_operation.business_id) then v_allowed:=true; end if;
 if not v_allowed then raise exception 'Invalid rental operation transition: % to %',v_operation.status,p_status using errcode='check_violation'; end if;
 if v_operation.operation_type='pickup' and p_status='completed' and public.job_workflow_enforced(v_operation.business_id) and not public.rental_pickup_checklist_ready(v_operation.booking_id,v_operation.job_id) then raise exception 'Complete the pickup checklist before completing this operation' using errcode='check_violation'; end if;
 select e.id into v_employee from public.employees e join public.technician_profiles t on t.business_id=e.business_id and t.employee_id=e.id where t.member_user_id=auth.uid() and e.business_id=v_operation.business_id and e.is_active limit 1;
 update public.rental_operations set status=p_status,completed_at=case when p_status='completed' then now() else completed_at end,updated_at=now(),updated_by=auth.uid() where id=v_operation.id and status=v_operation.status;
 if not found then raise exception 'Rental operation changed before update' using errcode='check_violation'; end if;
 insert into public.rental_operation_events(business_id,booking_id,operation_id,actor_id,actor_employee_id,actor_name,operation_type,from_status,to_status,request_id,request_fingerprint) values(v_operation.business_id,v_operation.booking_id,v_operation.id,auth.uid(),v_employee,public.timeline_actor_name(auth.uid()),v_operation.operation_type,v_operation.status,p_status,p_request_id,v_fingerprint);
 return jsonb_build_object('operationId',v_operation.id,'status',p_status,'replayed',false);
end $$;
-- A separately assigned operation must not complete a parent job on behalf
-- of an actor without job access or skip the parent's required progression.
create or replace function public.reconcile_rental_parent_after_operation_v1(p_operation_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare j public.jobs%rowtype; b uuid; op public.rental_operations%rowtype;
begin
 select * into op from public.rental_operations where id=p_operation_id for update;
 if not found then return jsonb_build_object('reconciled',false); end if;
 if auth.uid() is not null and not (
  public.has_business_role(op.business_id,array['owner','admin','manager'])
  or public.is_active_assigned_rental_operation(op.business_id,op.id)
 ) then raise exception 'Operation access denied' using errcode='42501'; end if;
 select * into j from public.jobs where id=op.job_id and business_id=op.business_id and not is_deleted for update;
 if not found or not public.rental_job_completion_ready(j.id) then return jsonb_build_object('reconciled',false); end if;
 if j.status<>'completed' and (
  (auth.uid() is not null and not (public.has_business_role(j.business_id,array['owner','admin','manager'])
    or public.is_active_primary_job_technician(j.business_id,j.id)))
  or (auth.uid() is not null and public.job_workflow_enforced(j.business_id) and j.status<>'in_progress')
  or j.status not in ('dispatched','en_route','arrived','in_progress')
 ) then return jsonb_build_object('reconciled',false); end if;
 select id into b from public.bookings where id=op.booking_id and business_id=op.business_id;
 if jsonb_array_length(public.rental_return_manifest(j.business_id,b))>0 and not exists(
  select 1 from public.rental_return_receipts where business_id=j.business_id and booking_id=b and outcome='returned'
 ) then return jsonb_build_object('reconciled',false); end if;
 update public.jobs set status='completed',work_completed_at=coalesce(work_completed_at,now()),updated_at=now(),updated_by=auth.uid()
 where id=j.id and business_id=j.business_id and status<>'completed';
 update public.bookings set status='completed' where id=b and business_id=j.business_id and status in ('paid','confirmed');
 return jsonb_build_object('reconciled',true,'jobId',j.id,'bookingId',b);
end $$;
revoke all on function public.reconcile_rental_parent_after_operation_v1(uuid) from public,anon;
grant execute on function public.reconcile_rental_parent_after_operation_v1(uuid) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
