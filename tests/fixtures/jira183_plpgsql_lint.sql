-- Run inside the disposable Supabase database after the complete migration chain.
create extension if not exists plpgsql_check with schema extensions;
set search_path=public,extensions,pg_catalog;
do $$
declare target record; issue record; errors integer:=0;
begin
 for target in
  select p.oid::regprocedure as signature,
   case when p.proname='reconcile_booking_after_payment' then 'public.payments'::regclass
        when p.proname='sync_booking_job_payment_projection' then 'public.bookings'::regclass
        else 0::oid::regclass end as relation
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in (
   'record_automatic_decline_evidence','reconcile_retired_automatic_payment',
   'resolve_completed_job_payment_operation','claim_invoice_webhook_event',
   'reconcile_booking_after_payment','sync_booking_job_payment_projection','claim_jira183_booking_checkout')
 loop
  for issue in select * from plpgsql_check_function_tb(target.signature,target.relation)
  loop
   raise notice '%: % %',target.signature,issue.level,issue.message;
   if issue.level='error' then errors:=errors+1; end if;
  end loop;
 end loop;
 if errors>0 then raise exception 'Jira 183 PL/pgSQL lint errors: %',errors; end if;
end $$;
