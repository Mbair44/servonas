\set ON_ERROR_STOP on
-- A dual assignment grants each operation explicitly.
insert into rental_operation_assignments values(test_id('b'),test_id('p2'),test_id('t-delivery'),true);
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('delivery')::text,false);
select assert_true(is_active_assigned_rental_operation(test_id('b'),test_id('d2')) and
 is_active_assigned_rental_operation(test_id('b'),test_id('p2')),'dual assignment');
select assert_true(not is_active_assigned_rental_operation(test_id('other'),test_id('p2')),'tenant denial');
reset role;
delete from rental_operation_assignments where operation_id=test_id('p2') and technician_id=test_id('t-delivery');
update rental_operations set status='in_progress' where id in(test_id('p4'),test_id('p5'),test_id('d5'));
insert into business_job_workflow_settings values(test_id('b'),true,array['technician']);
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('delivery')::text,false);
select expect_denied($q$select transition_assigned_rental_operation_v1(test_id('p5'),'completed',test_id('bad-pickup'))$q$);
select assert_true(transition_assigned_rental_operation_v1(test_id('d5'),'completed',test_id('delivery-complete'))->>'status'='completed','independent delivery');
select set_config('request.jwt.claim.sub',test_id('pickup')::text,false);
select expect_denied($q$select transition_assigned_rental_operation_v1(test_id('d1'),'completed',test_id('bad-delivery'))$q$);
reset role;
-- The canonical guard requires physical return even before checking the checklist.
do $$begin
 begin
  update rental_operations set status='completed' where id=test_id('p5');
  raise exception 'Expected physical return guard';
 exception when check_violation then null; end;
end$$;
insert into rental_manifest_progress values(test_id('b4'),test_id('j4'),'pickup','inventory:'||test_id('item')::text,2,2);
set role authenticated;
do $$begin
 begin
  perform transition_assigned_rental_operation_v1(test_id('p1'),'completed',test_id('bad-step'));
  raise exception 'Expected sequencing guard';
 exception when check_violation then null; end;
end$$;
reset role;
