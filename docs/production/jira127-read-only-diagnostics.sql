-- Jira #127 production diagnostics. READ ONLY: do not run mutation RPCs.
-- Matthew should substitute the production business_id if the job number is not unique.

with target_jobs as (
  select id,business_id,job_number,assigned_technician_id,status,total_amount,payment_status
  from public.jobs
  where job_number in (146,150) and not is_deleted
)
select * from target_jobs order by job_number;

select j.job_number,j.id as job_id,j.business_id,j.assigned_technician_id,
       a.technician_id,a.assignment_role,a.is_active as assignment_active,
       t.employee_id,t.member_user_id,t.is_active as technician_active,
       t.is_technician,t.can_be_assigned_jobs,t.can_collect_cash_check,
       e.auth_user_id,e.preferred_name,e.is_active as employee_active
from public.jobs j
left join public.job_assignments a on a.business_id=j.business_id and a.job_id=j.id
left join public.technician_profiles t on t.business_id=a.business_id and t.id=a.technician_id
left join public.employees e on e.business_id=t.business_id and e.id=t.employee_id
where j.job_number in (146,150) and not j.is_deleted
order by j.job_number,a.assignment_role;

select j.job_number,b.id as booking_id,b.status,b.total_cents,b.deposit_cents,
       b.amount_paid_cents,b.balance_due_cents,b.refunded_cents,
       i.id as invoice_id,i.status as invoice_status,i.grand_total_cents,
       i.amount_paid_cents as invoice_amount_paid_cents,i.balance_due_cents as invoice_balance_due_cents,
       i.allow_partial_payments,i.minimum_partial_payment_cents
from public.jobs j
left join public.bookings b on b.business_id=j.business_id and b.job_id=j.id
left join public.invoices i on i.business_id=j.business_id and i.job_id=j.id and not i.is_deleted
where j.job_number in (146,150) and not j.is_deleted
order by j.job_number,i.created_at desc;

select j.job_number,p.id,p.invoice_id,p.booking_id,p.amount_cents,p.refunded_amount_cents,
       p.status,p.provider,p.payment_method_type,p.idempotency_key,p.recorded_by,p.created_at
from public.jobs j
join public.payments p on p.business_id=j.business_id and (p.job_id=j.id or p.booking_id in (select id from public.bookings where job_id=j.id))
where j.job_number in (146,150)
order by j.job_number,p.created_at;

select j.job_number,
       public.can_collect_assigned_job_payment(j.business_id,j.id) as can_collect_assigned_job_payment,
       public.technician_operational_payment_summary_v2(j.id) as operational_summary_v2,
       public.technician_collection_summary(j.id) as legacy_summary
from public.jobs j
where j.job_number in (146,150) and not j.is_deleted;

select routine_schema,routine_name,routine_type,data_type
from information_schema.routines
where routine_schema='public'
  and routine_name in ('technician_operational_payment_summary_v2','technician_collection_summary','technician_record_job_payment','set_employee_collection_permission','financial_dashboard_summary');

select routine_schema,routine_name,grantee,privilege_type
from information_schema.routine_privileges
where routine_schema='public'
  and routine_name in ('technician_operational_payment_summary_v2','technician_collection_summary','technician_record_job_payment','set_employee_collection_permission','financial_dashboard_summary')
order by routine_name,grantee;

select schemaname,tablename,policyname,roles,cmd,qual,with_check
from pg_policies
where schemaname='public'
  and tablename in ('invoices','invoice_line_items','payments','price_book_items','business_billing_settings','business_payment_accounts','estimates')
order by tablename,policyname;

select id,business_id,actor_user_id,action,entity_type,entity_id,summary,created_at
from public.business_activity
where action in ('employee_collection_permission_granted','employee_collection_permission_revoked')
order by created_at desc
limit 100;
