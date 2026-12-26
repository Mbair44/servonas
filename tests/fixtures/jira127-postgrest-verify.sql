-- Read-only verification after the synthetic HTTP collection scenario.
\set ON_ERROR_STOP on
\if :{?servonas_disposable}
\else
\quit 3
\endif
do $$ begin
 if inet_server_addr() is null or not (inet_server_addr() <<= inet '127.0.0.0/8' or inet_server_addr()=inet '::1') then
  raise exception 'Loopback PostgreSQL required';
 end if;
 if not exists(select 1 from payments where idempotency_key='http-synthetic-final'
  and business_id=md5('jira127-full-collection:business')::uuid
  and recorded_by=md5('jira127-full-collection:collector')::uuid
  and payment_method_type='check' and amount_cents=4691
  and received_at='2030-01-01T12:00:00Z'::timestamptz) then
  raise exception 'Collection attribution or timestamp mismatch';
 end if;
 if not exists(select 1 from bookings b join invoices i on i.business_id=b.business_id and i.job_id=b.job_id
  join jobs j on j.business_id=b.business_id and j.id=b.job_id
  where b.id=md5('jira127-full-collection:booking')::uuid and b.balance_due_cents=0
   and i.balance_due_cents=0 and i.status='paid' and j.payment_status='paid') then
  raise exception 'Final collection did not reconcile';
 end if;
 if exists(select 1 from employee_collection_write_context) then raise exception 'Collection context leaked'; end if;
end $$;
