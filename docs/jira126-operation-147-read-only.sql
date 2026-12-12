-- Read-only evidence for job #147. Compare starts_at in the workspace timezone
-- with the date selected in Field App at the time of the acceptance test.
begin transaction read only;
select j.id as job_id,j.job_number,j.status as parent_status,
       o.id as operation_id,o.operation_type,o.status as operation_status,o.starts_at,
       a.id as assignment_id,a.technician_id,a.assignment_role,a.assignment_source,
       a.is_active,a.assigned_at,a.removed_at,t.member_user_id
from public.jobs j
left join public.rental_operations o on o.business_id=j.business_id and o.job_id=j.id
left join public.rental_operation_assignments a on a.business_id=o.business_id and a.operation_id=o.id
left join public.technician_profiles t on t.business_id=a.business_id and t.id=a.technician_id
where j.job_number=147
order by j.id,o.operation_type,a.assigned_at;

select e.id as event_id,e.operation_id,e.from_status,e.to_status,e.occurred_at,
       t.id as timeline_id,t.source_key,t.summary
from public.rental_operation_events e
join public.rental_operations o on o.id=e.operation_id
join public.jobs j on j.id=o.job_id and j.business_id=o.business_id
left join public.job_timeline_events t on t.business_id=j.business_id and t.job_id=j.id
  and t.source_key='rental_operation_event:'||e.id::text
where j.job_number=147
order by e.occurred_at,e.id;

select a.id as event_id,a.operation_id,a.action,a.assignment_role,a.assignment_source,
       a.occurred_at,t.id as timeline_id,t.source_key,t.summary
from public.rental_operation_assignment_events a
join public.rental_operations o on o.id=a.operation_id
join public.jobs j on j.id=o.job_id and j.business_id=o.business_id
left join public.job_timeline_events t on t.business_id=j.business_id and t.job_id=j.id
  and t.source_key='rental_operation_assignment_event:'||a.id::text
where j.job_number=147
order by a.occurred_at,a.id;
rollback;
