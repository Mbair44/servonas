-- Synthetic, read-only acceptance assertions for a local/staging PostgreSQL
-- clone. Never run against production without Matthew's authorization.
-- The caller must provide synthetic IDs in the psql variables below.
\set ON_ERROR_STOP on
begin;
select public.rental_job_completion_ready(:'job_id'::uuid) as initial_completion_ready;
select public.rental_job_completion_ready(:'job_id'::uuid) is false as parent_blocked_until_operations_and_pickup_checklist;
select count(*)=count(distinct source_key) as activity_source_keys_are_unique
from public.job_timeline_events where job_id=:'job_id'::uuid and event_type='rental_operation_status';
select count(*)=count(distinct request_id) as operation_requests_are_idempotent
from public.rental_operation_events where booking_id=:'booking_id'::uuid and request_id is not null;
rollback;
