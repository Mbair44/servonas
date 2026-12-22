set role authenticated;
select set_config('request.jwt.claim.sub',test_id('manager')::text,false);
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'delivery',test_id('t1'),null,test_id('d1'))->>'changed'='true','delivery assigned');
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'delivery',test_id('t1'),null,test_id('d1'))->>'replayed'='true','lost response replay');
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'pickup',test_id('t2'),null,test_id('p1'))->>'changed'='true','independent pickup');
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'pickup',test_id('t1'),null,test_id('p-stale'));
  raise exception 'Expected stale conflict';
 exception when serialization_failure then null; end;
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'delivery',test_id('t2'),null,test_id('d1'));
  raise exception 'Expected request reuse denial';
 exception when unique_violation then null; end;
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'delivery',test_id('t3'),test_id('t1'),test_id('inactive'));
  raise exception 'Expected ineligible denial';
 exception when insufficient_privilege then null; end;
 begin
  perform set_mobile_technician_assignment_v1(test_id('other'),test_id('j'),'delivery',test_id('t1'),null,test_id('cross'));
  raise exception 'Expected tenant denial';
 exception when insufficient_privilege then null; end;
end$$;
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'delivery',test_id('t2'),test_id('t1'),test_id('d2'))->>'changed'='true','reassign delivery');
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'delivery',null,test_id('t2'),test_id('d3'))->>'changed'='true','unassign delivery');
-- Recovery after the second operation of a two-operation request failed.
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'delivery',test_id('t1'),null,test_id('both-d'))->>'changed'='true','first operation committed');
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'pickup',test_id('t1'),null,test_id('both-p'));
  raise exception 'Expected second operation conflict';
 exception when serialization_failure then null; end;
end$$;
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'pickup',test_id('t1'),test_id('t2'),test_id('both-p-retry'))->>'changed'='true','retry remaining operation');
select set_config('request.jwt.claim.sub',test_id('staff')::text,false);
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'job',test_id('t1'),null,test_id('staff-denied'));
  raise exception 'Expected staff denial';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
select assert_true((select count(*)=2 from rental_operation_assignments where is_active and technician_id=test_id('t1')),'both independently assigned');
select assert_true((select not schedule_confirmed and starts_at='2026-12-23 15:00Z'::timestamptz and ends_at='2026-12-23 16:00Z'::timestamptz from rental_operations where id=test_id('p')),'suggested schedule unchanged');
select assert_true((select balance=10559 and quantity=4 from payment_inventory_snapshot where id=test_id('snapshot')),'payment and inventory unchanged');
