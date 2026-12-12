-- Jira #126 executable PostgreSQL gate. Run only against the disposable CI DB
-- after the complete migration chain has been applied.
\set ON_ERROR_STOP on
begin;
\ir jira126_postgres_fixture.sql

do $$
declare
  v_constraint text;
begin
  select pg_get_constraintdef(oid) into v_constraint
  from pg_constraint
  where conrelid='public.job_timeline_events'::regclass
    and conname='job_timeline_events_event_type_check';
  if v_constraint is null
     or v_constraint not like '%job_created%'
     or v_constraint not like '%rental_operation_status%'
     or v_constraint not like '%rental_operation_assignment%' then
    raise exception 'Jira #126 timeline event constraint is incomplete';
  end if;
end $$;

do $$
declare
  v_business uuid := '12600000-0000-0000-0000-000000000001';
  v_booking uuid := '12600000-0000-0000-0000-000000000071';
  v_job uuid := '12600000-0000-0000-0000-000000000051';
  v_user uuid := '12600000-0000-0000-0000-000000000011';
  v_tech uuid := '12600000-0000-0000-0000-000000000031';
  v_other_user uuid := '12600000-0000-0000-0000-000000000013';
  v_delivery uuid; v_pickup uuid; v_request uuid := gen_random_uuid();
  v_result jsonb; v_count integer; v_status text;
begin
  select id into v_delivery from public.rental_operations
  where business_id=v_business and booking_id=v_booking and operation_type='delivery';
  select id into v_pickup from public.rental_operations
  where business_id=v_business and booking_id=v_booking and operation_type='pickup';
  if v_delivery is null or v_pickup is null then raise exception 'Deterministic rental operation fixtures are missing'; end if;

  perform set_config('request.jwt.claim.sub',v_user::text,true);
  select public.set_rental_operation_assignment_v1(v_delivery,v_tech,'primary',v_request) into v_result;
  if coalesce((v_result->>'replayed')::boolean,true) then raise exception 'Initial assignment unexpectedly replayed'; end if;
  select public.set_rental_operation_assignment_v1(v_delivery,v_tech,'primary',v_request) into v_result;
  if (v_result->>'replayed')::boolean is distinct from true then raise exception 'Assignment idempotency failed'; end if;
  select public.set_rental_operation_schedule_v1(v_delivery,now(),now()+interval '1 hour',gen_random_uuid()) into v_result;
  select public.sync_rental_parent_assignment_v1(v_job,v_tech,gen_random_uuid()) into v_result;
  select count(*) into v_count from public.rental_operation_assignments where operation_id=v_pickup and is_active and assignment_source='inherited';
  if v_count <> 1 then raise exception 'Parent assignment inheritance failed'; end if;
  select public.sync_rental_parent_assignment_v1(v_job,null,gen_random_uuid()) into v_result;
  if exists(select 1 from public.rental_operation_assignments where operation_id=v_pickup and is_active and assignment_source='inherited') then
    raise exception 'Inherited operation assignment removal failed';
  end if;

  -- An explicit operation override survives a later parent assignment change.
  select public.set_rental_operation_assignment_v1(v_pickup,v_tech,'primary',gen_random_uuid()) into v_result;
  select public.sync_rental_parent_assignment_v1(v_job,null,gen_random_uuid()) into v_result;
  if not exists(select 1 from public.rental_operation_assignments where operation_id=v_pickup and is_active and assignment_source='explicit') then
    raise exception 'Explicit operation override was not preserved';
  end if;

  perform set_config('request.jwt.claim.sub',(select tp.member_user_id::text from public.technician_profiles tp where tp.id=v_tech),true);
  select public.transition_assigned_rental_operation_v1(v_delivery,'dispatched',gen_random_uuid()) into v_result;
  select public.transition_assigned_rental_operation_v1(v_delivery,'en_route',gen_random_uuid()) into v_result;
  select public.transition_assigned_rental_operation_v1(v_delivery,'arrived',gen_random_uuid()) into v_result;
  select public.transition_assigned_rental_operation_v1(v_delivery,'in_progress',gen_random_uuid()) into v_result;
  select public.transition_assigned_rental_operation_v1(v_delivery,'completed',gen_random_uuid()) into v_result;
  if not exists(select 1 from public.rental_operation_events where operation_id=v_delivery and to_status='completed' and actor_employee_id is not null) then
    raise exception 'Delivery activity attribution failed';
  end if;
  if not exists(select 1 from public.job_timeline_events where job_id=v_job and event_type='rental_operation_status' and actor_employee_id is not null) then
    raise exception 'Delivery Activity projection failed';
  end if;

  -- Complete the independent pickup lifecycle through the production RPC.
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  select public.set_rental_operation_assignment_v1(v_pickup,v_tech,'primary',gen_random_uuid()) into v_result;
  select public.set_rental_operation_schedule_v1(v_pickup,now(),now()+interval '2 hours',gen_random_uuid()) into v_result;
  perform set_config('request.jwt.claim.sub',(select tp.member_user_id::text from public.technician_profiles tp where tp.id=v_tech),true);
  for v_status in select unnest(array['dispatched','en_route','arrived','in_progress','completed']::text[]) loop
    select public.transition_assigned_rental_operation_v1(v_pickup,v_status,gen_random_uuid()) into v_result;
  end loop;
  if not exists(select 1 from public.rental_operation_events where operation_id=v_pickup and to_status='completed') then raise exception 'Pickup lifecycle did not complete'; end if;

  -- The production completion guard rejects incomplete and excessive checklist observations.
  if exists(select 1 from public.booking_inventory_reservations where booking_id=v_booking)
     and public.rental_job_completion_ready(v_job) then raise exception 'Incomplete pickup was incorrectly ready'; end if;
  begin
    insert into public.rental_manifest_progress(business_id,job_id,booking_id,equipment_key,equipment_quantity,phase,quantity,updated_by)
    values(v_business,v_job,v_booking,'jira126-overflow',2,'pickup',3,v_user);
    raise exception 'Excessive pickup quantity was accepted';
  exception when check_violation then null;
  end;

  -- Completing every returned unit permits the parent reconciliation RPC to
  -- complete both authoritative records and release inventory availability.
  insert into public.rental_manifest_progress(business_id,job_id,booking_id,equipment_key,equipment_quantity,phase,quantity,updated_by)
  select v_business,v_job,v_booking,coalesce(resource_name_snapshot,resource_inventory_item_id::text),sum(quantity)::bigint,'pickup',sum(quantity)::bigint,v_user
  from public.booking_inventory_reservations
  where booking_id=v_booking
  group by coalesce(resource_name_snapshot,resource_inventory_item_id::text)
  on conflict (business_id,job_id,booking_id,phase,equipment_key) do update
    set equipment_quantity=excluded.equipment_quantity,quantity=excluded.quantity,updated_by=excluded.updated_by,updated_at=now();
  select public.reconcile_rental_parent_after_operation_v1(v_pickup) into v_result;
  if (v_result->>'reconciled')::boolean is distinct from true then raise exception 'Parent reconciliation did not complete'; end if;
  if not exists(select 1 from public.jobs where id=v_job and status='completed') then raise exception 'Parent job was not completed'; end if;
  if not exists(select 1 from public.bookings where id=v_booking and status='completed') then raise exception 'Parent booking was not completed'; end if;
  if exists(
    select 1 from public.booking_inventory_reservations r join public.bookings b on b.id=r.booking_id
    where r.booking_id=v_booking and b.status in ('pending_payment','paid','confirmed')
  ) then raise exception 'Completed booking still consumes inventory availability'; end if;

  -- Tenant isolation is enforced by the operation's tenant-scoped assignment check.
  perform set_config('request.jwt.claim.sub',v_other_user::text,true);
  begin
    perform public.set_rental_operation_assignment_v1(v_pickup,v_tech,'primary',gen_random_uuid());
    raise exception 'Cross-tenant operation assignment was accepted';
  exception when insufficient_privilege then null;
    when others then raise;
  end;

  -- The unsupported event type must remain rejected by the production check.
  begin
    insert into public.job_timeline_events(business_id,job_id,event_type,summary)
    values(v_business,v_job,'unsupported_jira126_event','must fail');
    raise exception 'Unsupported timeline event type was accepted';
  exception when check_violation then null;
    when others then raise;
  end;
end $$;

rollback;
select 'PASS: Jira #126 PostgreSQL behavioral, attribution, idempotency, and constraint checks' as result;
