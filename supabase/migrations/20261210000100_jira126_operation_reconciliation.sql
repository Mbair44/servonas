-- Jira #126 acceptance remediation. Additive only: no previously applied
-- migration is modified or rerun.
begin;

-- Rows created before assignment_source existed were initialized as explicit by
-- the column default. Reclassify only rows that exactly mirror the canonical
-- parent assignment; a different operation technician remains an override.
update public.rental_operation_assignments a
set assignment_source='inherited',
    inherited_from_job_assignment_id=ja.id
from public.rental_operations o
join public.jobs j on j.business_id=o.business_id and j.id=o.job_id
join public.job_assignments ja on ja.business_id=j.business_id and ja.job_id=j.id
where a.operation_id=o.id
  and a.business_id=o.business_id
  and a.is_active
  and a.assignment_source='explicit'
  and a.assignment_role='primary'
  and ja.is_active
  and ja.assignment_role='primary'
  and a.technician_id=ja.technician_id;

create or replace function public.rental_job_completion_ready(p_job_id uuid)
returns boolean language plpgsql stable security definer set search_path=public as $$
declare v_booking uuid; v_required boolean; v_ready boolean;
begin
 select b.id into v_booking from public.bookings b where b.business_id=(select business_id from public.jobs where id=p_job_id) and b.job_id=p_job_id limit 1;
 if v_booking is null then return true; end if;
 if not exists(select 1 from public.rental_operations where booking_id=v_booking and operation_type='delivery') then return true; end if;
 if exists(select 1 from public.rental_operations where booking_id=v_booking and status<>'completed' and status<>'canceled') then return false; end if;
 if exists(select 1 from public.rental_operations where booking_id=v_booking and status='canceled') then return false; end if;
 select exists(select 1 from public.booking_inventory_reservations where booking_id=v_booking) into v_required;
 if not v_required then return true; end if;
 select not exists(
   select 1
   from (
     select coalesce(resource_name_snapshot,resource_inventory_item_id::text) equipment_key,sum(quantity)::bigint equipment_quantity
     from public.booking_inventory_reservations where booking_id=v_booking group by 1
   ) required
   left join (
     select equipment_key,sum(quantity)::bigint quantity
     from public.rental_manifest_progress where booking_id=v_booking and job_id=p_job_id and phase='pickup' group by equipment_key
   ) observed using (equipment_key)
   where coalesce(observed.quantity,0)<required.equipment_quantity
 ) into v_ready;
 return coalesce(v_ready,false);
end $$;
revoke all on function public.rental_job_completion_ready(uuid) from public,anon,authenticated;
grant execute on function public.rental_job_completion_ready(uuid) to authenticated,service_role;

create or replace function public.guard_rental_job_completion()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.status='completed' and old.status is distinct from new.status and not public.rental_job_completion_ready(new.id) then
   raise exception 'Rental operations and pickup checklist must be complete before the parent job can be completed' using errcode='check_violation';
 end if;
 return new;
end $$;
drop trigger if exists guard_rental_job_completion on public.jobs;
create trigger guard_rental_job_completion before update of status on public.jobs
for each row execute function public.guard_rental_job_completion();
revoke all on function public.guard_rental_job_completion() from public,anon,authenticated;

create or replace function public.reconcile_rental_parent_after_operation_v1(p_operation_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_job uuid; v_booking uuid; v_ready boolean;
begin
 select job_id,booking_id into v_job,v_booking from public.rental_operations where id=p_operation_id for update;
 if v_job is null or not public.rental_job_completion_ready(v_job) then
   return jsonb_build_object('reconciled',false,'reason','operations_or_pickup_checklist_incomplete');
 end if;
 update public.jobs set status='completed',work_completed_at=coalesce(work_completed_at,now()),updated_at=now(),updated_by=auth.uid()
 where id=v_job and status<>'completed' and is_deleted=false;
 update public.bookings set status='completed' where id=v_booking and status in ('paid','confirmed');
 return jsonb_build_object('reconciled',true,'jobId',v_job,'bookingId',v_booking,'inventoryLifecycle','released_by_completed_booking');
end $$;
revoke all on function public.reconcile_rental_parent_after_operation_v1(uuid) from public,anon;
grant execute on function public.reconcile_rental_parent_after_operation_v1(uuid) to authenticated,service_role;

create or replace function public.log_rental_operation_activity()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.job_timeline_events(business_id,job_id,event_type,summary,actor_id,actor_employee_id,actor_name,source_key,metadata)
 select new.business_id,o.job_id,'rental_operation_status',
   initcap(new.operation_type)||' operation: '||coalesce(new.from_status,'created')||' → '||new.to_status,
   new.actor_id,new.actor_employee_id,new.actor_name,'rental_operation_event:'||new.id::text,
   jsonb_build_object('operation_id',new.operation_id,'operation_type',new.operation_type,'from_status',new.from_status,'to_status',new.to_status,'occurred_at',new.occurred_at)
 from public.rental_operations o where o.id=new.operation_id and o.job_id is not null
 on conflict (job_id,source_key) do nothing;
 if new.to_status='completed' then perform public.reconcile_rental_parent_after_operation_v1(new.operation_id); end if;
 return new;
end $$;
drop trigger if exists rental_operation_activity on public.rental_operation_events;
create trigger rental_operation_activity after insert on public.rental_operation_events
for each row execute function public.log_rental_operation_activity();
revoke all on function public.log_rental_operation_activity() from public,anon,authenticated;

commit;
