-- Jira #126: read-only reconciliation dry run.
-- Run with a read-only role. This query makes no changes and must not be
-- replaced with an UPDATE in production without separate authorization.
with upcoming_rental_jobs as (
  select
    j.id as job_id,
    j.business_id,
    j.assigned_technician_id as parent_technician_id,
    b.id as booking_id,
    b.status as booking_status
  from public.jobs j
  join public.bookings b on b.business_id=j.business_id and b.job_id=j.id
  where j.is_deleted=false
    and j.assigned_technician_id is not null
    and coalesce(b.rental_ends_at,j.ends_at) >= now()
), operation_rows as (
  select
    r.job_id,
    op.id as operation_id,
    op.operation_type,
    op.status,
    op.completed_at,
    r.parent_technician_id,
    r.business_id,
    r.booking_id,
    r.booking_status,
    t.is_active as parent_technician_active,
    t.is_technician,
    t.can_be_assigned_jobs,
    exists (
      select 1 from public.rental_operation_assignments a
      where a.operation_id=op.id and a.is_active=true and a.assignment_source='inherited'
    ) as has_inherited_assignment,
    exists (
      select 1 from public.rental_operation_assignments a
      where a.operation_id=op.id and a.is_active=true and a.assignment_source='explicit'
    ) as has_explicit_override
  from upcoming_rental_jobs r
  join public.rental_operations op on op.business_id=r.business_id and op.job_id=r.job_id
  left join public.technician_profiles t on t.business_id=r.business_id and t.id=r.parent_technician_id
)
select
  job_id,
  booking_id,
  booking_status,
  operation_id,
  operation_type,
  status,
  case
    when status='completed' then 'excluded_completed'
    when has_explicit_override then 'preserve_explicit_override'
    when not parent_technician_active or not is_technician or not can_be_assigned_jobs then 'owner_review_revoked_or_ineligible_employee'
    when has_inherited_assignment then 'already_reconciled'
    else 'propose_inherited_primary_assignment'
  end as reconciliation_result,
  parent_technician_id as proposed_technician_id
from operation_rows
order by job_id, operation_type;

-- The authorized execution path is the canonical RPC, once a dry-run result
-- has been reviewed. Do not execute this example in production as part of the
-- report: it is provided only to document the required idempotent call shape.
-- select public.set_job_technicians_with_rental_sync_v1(
--   '<job-id>'::uuid,
--   array['<primary-technician-id>'::uuid],
--   gen_random_uuid()
-- );
