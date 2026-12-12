-- Jira #126: compare physical reservation identities with application checklist keys.
-- Historical name-based observations remain visible, but require a fresh canonical
-- pickup observation before completion. No existing booking or progress row changes.
begin;

create or replace function public.rental_pickup_checklist_ready(p_booking_id uuid,p_job_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select not exists (
    select 1 from (
      select 'inventory:' || r.resource_inventory_item_id::text as equipment_key,
             sum(r.quantity)::bigint as required_quantity
      from public.booking_inventory_reservations r
      where r.booking_id=p_booking_id
      group by r.resource_inventory_item_id
    ) required
    left join public.rental_manifest_progress progress
      on progress.booking_id=p_booking_id and progress.job_id=p_job_id
     and progress.phase='pickup' and progress.equipment_key=required.equipment_key
    where progress.quantity is distinct from required.required_quantity
       or progress.equipment_quantity is distinct from required.required_quantity
  );
$$;
revoke all on function public.rental_pickup_checklist_ready(uuid,uuid) from public,anon,authenticated;

create or replace function public.guard_completed_rental_manifest_phase_v1()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_status text;
begin
  select o.status into v_status from public.rental_operations o
  where o.business_id=new.business_id and o.booking_id=new.booking_id and o.job_id=new.job_id
    and o.operation_type=case when new.phase='loading' then 'delivery' else 'pickup' end
  for share;
  if v_status in ('completed','canceled') then
    raise exception 'Completed rental operation checklist is read-only' using errcode='check_violation';
  end if;
  return new;
end $$;
drop trigger if exists guard_completed_rental_manifest_phase_v1 on public.rental_manifest_progress;
create trigger guard_completed_rental_manifest_phase_v1
before insert or update on public.rental_manifest_progress
for each row execute function public.guard_completed_rental_manifest_phase_v1();
revoke all on function public.guard_completed_rental_manifest_phase_v1() from public,anon,authenticated;

create or replace function public.rental_job_completion_ready(p_job_id uuid)
returns boolean language plpgsql stable security definer set search_path=public as $$
declare v_booking uuid;
begin
  select b.id into v_booking from public.bookings b
  join public.jobs j on j.business_id=b.business_id and j.id=b.job_id
  where j.id=p_job_id limit 1;
  if v_booking is null then return true; end if;
  if not exists(select 1 from public.rental_operations where booking_id=v_booking and operation_type='delivery') then return true; end if;
  if exists(select 1 from public.rental_operations where booking_id=v_booking and status<>'completed') then return false; end if;
  return public.rental_pickup_checklist_ready(v_booking,p_job_id);
end $$;
revoke all on function public.rental_job_completion_ready(uuid) from public,anon,authenticated;
grant execute on function public.rental_job_completion_ready(uuid) to authenticated,service_role;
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
 if v_operation.operation_type='pickup' and p_status='completed' and not public.rental_pickup_checklist_ready(v_operation.booking_id,v_operation.job_id) then raise exception 'Complete the pickup checklist before completing this operation' using errcode='check_violation'; end if;
 select e.id into v_employee from public.employees e join public.technician_profiles t on t.business_id=e.business_id and t.employee_id=e.id where t.member_user_id=auth.uid() and e.business_id=v_operation.business_id and e.is_active limit 1;
 update public.rental_operations set status=p_status,completed_at=case when p_status='completed' then now() else completed_at end,updated_at=now(),updated_by=auth.uid() where id=v_operation.id and status=v_operation.status;
 if not found then raise exception 'Rental operation changed before update' using errcode='check_violation'; end if;
 insert into public.rental_operation_events(business_id,booking_id,operation_id,actor_id,actor_employee_id,actor_name,operation_type,from_status,to_status,request_id,request_fingerprint) values(v_operation.business_id,v_operation.booking_id,v_operation.id,auth.uid(),v_employee,public.timeline_actor_name(auth.uid()),v_operation.operation_type,v_operation.status,p_status,p_request_id,v_fingerprint);
 return jsonb_build_object('operationId',v_operation.id,'status',p_status,'replayed',false);
end $$;
revoke all on function public.transition_assigned_rental_operation_v1(uuid,text,uuid) from public,anon;
grant execute on function public.transition_assigned_rental_operation_v1(uuid,text,uuid) to authenticated;
commit;
