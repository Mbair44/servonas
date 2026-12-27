\set ON_ERROR_STOP on
-- Synthetic-only scope comparison; all changes are rolled back.
begin;
set local search_path=public,extensions;
set local request.jwt.claim.role='service_role';
create function pg_temp.scope_id(text) returns uuid language sql immutable as
 $$select md5('jira127-full-collection:'||$1)::uuid$$;
create function pg_temp.scope_today() returns date language sql stable as $$
 select (now() at time zone coalesce(timezone,'UTC'))::date
 from businesses where id=pg_temp.scope_id('business')
$$;
-- Use the business date, including when UTC is already the next day.
-- The seeded booking has a partially paid issued invoice.
do $$ declare s jsonb; f jsonb; begin
 s:=sales_performance_summary(pg_temp.scope_id('business'),pg_temp.scope_today(),pg_temp.scope_today());
 f:=financial_dashboard_summary(pg_temp.scope_id('business'),pg_temp.scope_today());
 if (s->>'outstandingCents')::bigint<>4691 or (f->>'outstanding_invoice_cents')::bigint<>4691
 then raise exception 'Issued invoice scope mismatch: %, %',s,f; end if;
end $$;
update invoices set status='void' where business_id=pg_temp.scope_id('business') and job_id=pg_temp.scope_id('job');
do $$ declare s jsonb; f jsonb; begin
 s:=sales_performance_summary(pg_temp.scope_id('business'),pg_temp.scope_today(),pg_temp.scope_today());
 f:=financial_dashboard_summary(pg_temp.scope_id('business'),pg_temp.scope_today());
 if (s->>'outstandingCents')::bigint<>4691 or (f->>'outstanding_invoice_cents')::bigint<>0
 then raise exception 'Unbilled booking scope mismatch: %, %',s,f; end if;
end $$;
rollback;
