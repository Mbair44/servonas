\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','12700000-0000-0000-0000-000000000014',true);
set local lock_timeout='5s';
set local statement_timeout='15s';
do $$ declare p uuid; begin
  perform pg_sleep(1);
  p:=public.technician_record_job_payment('12700000-0000-0000-0000-000000000061',5000,'check',now(),'concurrent','j127-concurrent-shared');
  if p is null then raise exception 'concurrent request returned no payment id'; end if;
end $$;
commit;
