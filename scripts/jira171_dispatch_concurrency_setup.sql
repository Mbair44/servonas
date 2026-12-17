-- Disposable native PostgreSQL harness only.
update booking_push_deliveries set status='terminal',lease_owner=null,lease_expires_at=null;
update booking_confirmation_events set state='complete' where state='pending';
delete from mobile_device_registrations where id=test171_id(35);
update booking_notification_control set enabled=true,activated_at=clock_timestamp();
update mobile_device_registrations set user_id=test171_id(1) where id=test171_id(32);
update auth.users set banned_until=null where id=test171_id(9);
update businesses set owner_user_id=test171_id(1) where id='10000000-0000-0000-0000-000000000001';
insert into bookings(id,business_id,booking_number,status,total_cents)
 values(test171_id(60),'10000000-0000-0000-0000-000000000001',600,'pending_payment',100);
select register_booking_confirmation_origin('10000000-0000-0000-0000-000000000001',test171_id(60),'customer',null);
select * from confirm_legacy_rental_booking('10000000-0000-0000-0000-000000000001',test171_id(60),'{}');
create table jira171_expansion_audit(worker text primary key,expanded integer not null);
create table jira171_claim_audit(delivery_id uuid primary key,worker text not null);
