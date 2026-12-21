-- Disposable fixture only. Match the owner-home aggregate predicates.
begin;
alter table jobs add column starts_at timestamptz, add column assigned_technician_id uuid,
 add column booking_source text;
insert into jobs(id,business_id,is_deleted,status,starts_at,booking_source)
select gen_random_uuid(),'10000000-0000-4000-8000-000000000002',false,'pending',
 date_trunc('day',now())+interval '1 hour','website' from generate_series(1,125);
select test_assert((select count(*) from jobs where business_id='10000000-0000-4000-8000-000000000002'
 and not is_deleted and starts_at>=date_trunc('day',now()) and starts_at<date_trunc('day',now())+interval '1 day'
 and status='pending' and booking_source='website')=125,'uncapped pending count');
select test_assert((select count(*) from jobs where business_id='10000000-0000-4000-8000-000000000002'
 and not is_deleted and starts_at>=date_trunc('day',now()) and starts_at<date_trunc('day',now())+interval '1 day')=125,
 'uncapped day count');
rollback;
