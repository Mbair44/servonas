-- Direct authenticated calls, without the mobile route's preflight.
-- Run after behavior.sql, in the disposable PostgreSQL cluster only.
insert into business_members values(test_id('b'),test_id('admin'),'admin'),
 (test_id('b'),test_id('revoked'),'manager');
delete from business_members where user_id=test_id('revoked');
insert into jobs(id,business_id,status,starts_at,ends_at,arrival_window_start,arrival_window_end)
 values(test_id('busy'),test_id('b'),'confirmed','2030-01-01 10:00Z','2030-01-01 11:00Z',null,'2030-01-01 12:00Z'),
 (test_id('candidate'),test_id('b'),'confirmed','2030-01-01 11:30Z','2030-01-01 12:30Z',null,null);
insert into job_assignments(business_id,job_id,technician_id,assignment_role)
 values(test_id('b'),test_id('busy'),test_id('t1'),'primary');
insert into rental_operations values(test_id('candidate-p'),test_id('b'),test_id('candidate'),'pickup','scheduled','2030-01-01 11:30Z','2030-01-01 12:30Z',true);
insert into rental_operations values(test_id('busy-op'),test_id('b'),test_id('busy'),'delivery','scheduled','2030-01-01 11:45Z','2030-01-01 12:15Z',true);
insert into rental_operation_assignments(business_id,operation_id,technician_id,assignment_role,assignment_source)
 values(test_id('b'),test_id('busy-op'),test_id('t2'),'primary','explicit');
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('manager')::text,false);
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'job',test_id('t1'),null,test_id('job-overlap'));
  raise exception 'Expected job overlap denial';
 exception when exclusion_violation then null; end;
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'pickup',test_id('t1'),null,test_id('op-overlap'));
  raise exception 'Expected operation overlap denial';
 exception when exclusion_violation then null; end;
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'pickup',test_id('t2'),null,test_id('op-only-overlap'));
  raise exception 'Expected operation-only overlap denial';
 exception when exclusion_violation then null; end;
end$$;
reset role;
update rental_operations set job_id=null where id=test_id('busy-op');
set role authenticated;
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'job',test_id('t2'),null,test_id('orphan-overlap'));
  raise exception 'Expected unlinked operation overlap denial';
 exception when exclusion_violation then null; end;
end$$;
select set_config('request.jwt.claim.sub',test_id('revoked')::text,false);
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'job',null,null,test_id('revoked'));
  raise exception 'Expected revoked membership denial';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
insert into employees values(test_id('manager-employee'),test_id('b'),test_id('manager'),false,'inactive',null);
set role authenticated;
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'job',null,null,test_id('inactive-manager'));
  raise exception 'Expected inactive employee denial';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
delete from employees where id=test_id('manager-employee');
update business_entitlements set status='suspended' where business_id=test_id('b');
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('manager')::text,false);
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'job',null,null,test_id('suspended'));
  raise exception 'Expected entitlement denial';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
update business_entitlements set status='active',starts_at=now()+interval '1 day' where business_id=test_id('b');
set role authenticated;
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'job',null,null,test_id('future-plan'));
  raise exception 'Expected future entitlement denial';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
update business_entitlements set starts_at=now()-interval '1 day',status='active',entitlement_key='enterprise' where business_id=test_id('b');
set role authenticated;
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'job',null,null,test_id('plan'));
  raise exception 'Expected unsupported plan denial';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
update business_entitlements set entitlement_key='pilot' where business_id=test_id('b');
update technician_profiles set technician_status='off_duty' where id=test_id('t2');
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('admin')::text,false);
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'pickup',test_id('t2'),null,test_id('off-duty'));
  raise exception 'Expected off-duty denial';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
insert into business_routing_policies values(test_id('b'),false);
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('manager')::text,false);
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('candidate'),'pickup',test_id('t1'),null,test_id('policy-disabled'))->>'changed'='true','routing policy disabled');
reset role;
update technician_profiles set technician_status='available' where id=test_id('t2');
delete from business_routing_policies where business_id=test_id('b');
