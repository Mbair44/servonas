-- Run after the financial behavior fixture, in a disposable database only.
alter table bookings add column rental_starts_at timestamptz;
update payments set currency='USD';
update bookings set rental_starts_at=now()+interval '2 days';
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select test_assert((proposed_mobile_upcoming_booking_value('10000000-0000-4000-8000-000000000001')->>'valueCents')::bigint=17000,'current amended booking values, no invoices or canceled jobs');
select test_denied($q$select proposed_mobile_upcoming_booking_value('10000000-0000-4000-8000-000000000002')$q$);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
select test_denied($q$select proposed_mobile_upcoming_booking_value('10000000-0000-4000-8000-000000000001')$q$);
reset role;
