\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','12700000-0000-0000-0000-000000000014',true);
set local lock_timeout='5s';
set local statement_timeout='15s';
do $$ begin
  perform pg_sleep(1);
  perform public.technician_record_job_payment('12700000-0000-0000-0000-000000000031',5000,'check',now(),'concurrent','j127-concurrent-'||current_setting('application_name',true));
exception when check_violation or others then
  raise notice 'expected concurrent loser: %',sqlerrm;
end $$;
commit;
