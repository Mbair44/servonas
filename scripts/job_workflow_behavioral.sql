\set ON_ERROR_STOP on
begin;
insert into businesses(id) values(md5('tenant')::uuid),(md5('other')::uuid);
insert into business_members values
 (md5('tenant')::uuid,md5('admin')::uuid,'admin'),
 (md5('tenant')::uuid,md5('tech')::uuid,'staff'),
 (md5('other')::uuid,md5('other-admin')::uuid,'admin');
insert into employees values(md5('employee')::uuid,md5('tenant')::uuid,md5('tech')::uuid,true),
 (md5('office-employee')::uuid,md5('tenant')::uuid,md5('admin')::uuid,true);
insert into technician_profiles(id,business_id,employee_id,member_user_id,is_active,is_technician,can_be_assigned_jobs)
 values(md5('profile')::uuid,md5('tenant')::uuid,md5('employee')::uuid,md5('tech')::uuid,true,true,true);
insert into jobs(id,business_id,status) values
 (md5('job1')::uuid,md5('tenant')::uuid,'dispatched'),
 (md5('job2')::uuid,md5('tenant')::uuid,'dispatched'),
 (md5('job3')::uuid,md5('tenant')::uuid,'dispatched'),
 (md5('rental')::uuid,md5('tenant')::uuid,'dispatched');
insert into assignments values
 (md5('tenant')::uuid,md5('job2')::uuid,md5('tech')::uuid),
 (md5('tenant')::uuid,md5('job3')::uuid,md5('tech')::uuid),
 (md5('tenant')::uuid,md5('rental')::uuid,md5('tech')::uuid);
insert into bookings(id,business_id,job_id,status) values
 (md5('booking')::uuid,md5('tenant')::uuid,md5('rental')::uuid,'confirmed');
insert into inventory_items values(md5('item')::uuid,md5('tenant')::uuid,'Chair',100,true);
insert into booking_inventory_reservations values(md5('reservation')::uuid,md5('tenant')::uuid,md5('booking')::uuid,
 md5('item')::uuid,'Chair',2,now()+interval '1 day',now()+interval '2 days');
insert into rental_operations(id,business_id,booking_id,job_id,operation_type,status,schedule_confirmed) values
 (md5('delivery')::uuid,md5('tenant')::uuid,md5('booking')::uuid,md5('rental')::uuid,'delivery','scheduled',true),
 (md5('pickup')::uuid,md5('tenant')::uuid,md5('booking')::uuid,md5('rental')::uuid,'pickup','scheduled',true);
set local role authenticated;
select set_config('request.jwt.claim.sub',md5('admin')::uuid::text,true);
update jobs set status='completed',work_completed_at=now() where id=md5('job1')::uuid;
select set_config('request.jwt.claim.sub',md5('tech')::uuid::text,true);
select public.transition_assigned_job_status_v2(md5('job2')::uuid,'completed',md5('request1')::uuid);
select set_config('request.jwt.claim.sub',md5('admin')::uuid::text,true);
insert into business_job_workflow_settings values(md5('tenant')::uuid,true,array['technician'],now());
select set_config('request.jwt.claim.sub',md5('tech')::uuid::text,true);
do $$begin
 if not public.job_workflow_enforced(md5('tenant')::uuid) then raise exception 'Technician policy missing'; end if;
 begin
  perform public.transition_assigned_job_status_v2(md5('job3')::uuid,'completed',md5('request2')::uuid);
  raise exception 'RPC bypass';
 exception when check_violation then null; end;
 begin
  update jobs set status='completed' where id=md5('job3')::uuid;
  raise exception 'Direct update bypass';
 exception when check_violation then null; end;
 begin
  perform public.transition_assigned_rental_operation_v1(md5('delivery')::uuid,'completed',md5('op-request')::uuid);
  raise exception 'Rental operation bypass';
 exception when check_violation then null; end;
 begin
  update business_job_workflow_settings set enforce_operational_workflow=false where business_id=md5('tenant')::uuid;
  if found then raise exception 'Staff changed policy'; end if;
 exception when insufficient_privilege then null; end;
end$$;
select public.transition_assigned_job_status_v2(md5('job3')::uuid,'en_route',md5('step1')::uuid);
do $$begin
 begin
  update jobs set status='arrived' where id=md5('job3')::uuid;
  raise exception 'Missing arrival timestamp accepted';
 exception when check_violation then null; end;
end$$;
select public.transition_assigned_job_status_v2(md5('job3')::uuid,'arrived',md5('step2')::uuid);
select public.transition_assigned_job_status_v2(md5('job3')::uuid,'in_progress',md5('step3')::uuid);
select public.transition_assigned_job_status_v2(md5('job3')::uuid,'completed',md5('step4')::uuid);
select set_config('request.jwt.claim.sub',md5('admin')::uuid::text,true);
do $$begin
 if public.job_workflow_enforced(md5('tenant')::uuid) then raise exception 'Admin should be excluded'; end if;
 begin
  update jobs set status='completed' where id=md5('rental')::uuid;
  raise exception 'Custody bypass';
 exception when check_violation then null; end;
end$$;
select public.record_rental_return(md5('tenant')::uuid,md5('rental')::uuid,md5('exception')::uuid,
 public.rental_return_context(md5('tenant')::uuid,md5('rental')::uuid)->>'fingerprint','exception',
 jsonb_build_array(jsonb_build_object('key','inventory:'||md5('item')::uuid::text,'returned',1,'damaged',1,'missing',0)));
do $$begin
 begin
  perform public.record_rental_return(md5('tenant')::uuid,md5('rental')::uuid,md5('unsafe')::uuid,
   public.rental_return_context(md5('tenant')::uuid,md5('rental')::uuid)->>'fingerprint','returned');
  raise exception 'Unresolved damage bypass';
 exception when insufficient_privilege then null; end;
end$$;
select public.record_rental_return(md5('tenant')::uuid,md5('rental')::uuid,md5('return')::uuid,
 public.rental_return_context(md5('tenant')::uuid,md5('rental')::uuid)->>'fingerprint','returned',null,'Office verified replacement');
update jobs set status='completed',work_completed_at=now() where id=md5('rental')::uuid;
select set_config('request.jwt.claim.sub',md5('other-admin')::uuid::text,true);
do $$begin
 if public.job_workflow_enforced(md5('other')::uuid) then raise exception 'Tenant setting leaked'; end if;
 begin
  update jobs set status='canceled' where id=md5('job3')::uuid;
  raise exception 'Tenant access bypass';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
do $$begin
 if exists(select 1 from jobs where id=md5('job2')::uuid and (actual_arrival_at is not null or work_started_at is not null))
 then raise exception 'Skipped timestamps fabricated'; end if;
end$$;
rollback;
select 'Configurable workflow policy and custody checks passed' as result;
