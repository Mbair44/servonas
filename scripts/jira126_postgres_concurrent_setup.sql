begin;
\ir jira126_postgres_fixture.sql
select set_config('request.jwt.claim.sub','12600000-0000-0000-0000-000000000011',true);
select public.set_job_primary_technician('12600000-0000-0000-0000-000000000051','12600000-0000-0000-0000-000000000031');
commit;
