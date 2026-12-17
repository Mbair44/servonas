select jira171_assert_true((select count(*)=2 and count(distinct installation_id)=2 from booking_push_deliveries where event_id in (select id from booking_confirmation_events where booking_id=test171_id(60))),'expanded installations are distinct');
select jira171_assert_true((select count(*)=2 and count(distinct worker)=2 from jira171_claim_audit),'concurrent claims are distinct');
update booking_push_deliveries set lease_expires_at=now()-interval '1 second'
 where id in (select delivery_id from jira171_claim_audit);
create temporary table recovered as select * from claim_booking_push(25,'recovery-worker',false);
select jira171_assert_true((select count(*)=2 from recovered),'expired processing leases recovered');
select begin_booking_push(id,'recovery-worker',test171_id(70)) from recovered;
update booking_push_deliveries set lease_expires_at=now()-interval '1 second' where id in (select id from recovered);
select jira171_assert_true((select count(*)=0 from claim_booking_push(25,'late-worker',false)),'expired submissions not resubmitted');
select jira171_assert_true((select count(*)=2 from booking_push_deliveries where id in (select id from recovered) and status='uncertain'),'interrupted submissions quarantined');
