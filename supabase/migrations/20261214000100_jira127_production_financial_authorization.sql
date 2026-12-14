begin;

-- Correct the authorization predicate in the already-deployed financial
-- function contracts without replaying or editing their historical migration.
-- The function definitions are read from the live schema so their return
-- contracts and query logic remain unchanged.
do $$
declare
  signature text;
  expected text[] := array['public.financial_dashboard_summary(uuid,date)','public.financial_collected_payment_details(uuid)','public.financial_collected_payments(uuid)','public.sales_performance_summary(uuid,date,date)','public.sales_performance_details(uuid,date,date)'];
  function_oid oid;
  definition text;
  corrected text;
begin
  foreach signature in array expected loop
    function_oid:=to_regprocedure(signature);
    if function_oid is null then raise exception 'Jira #127 expected financial function signature is missing: %',signature; end if;
    definition:=pg_get_functiondef(function_oid);
    corrected:=replace(definition, 'array[''owner'',''admin'',''manager'']', 'array[''owner'',''admin'']');
    corrected:=replace(corrected, 'array[''owner'', ''admin'', ''manager'']', 'array[''owner'', ''admin'']');
    if corrected=definition then
      raise exception 'Jira #127 authorization predicate not found in expected function %', signature;
    end if;
    execute corrected;
  end loop;
end $$;

create or replace function public.technician_operational_payment_summary_for_operation_v1(p_operation_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o record; i record; b record; state text; reason text; can_collect boolean:=false;
begin
 select ro.job_id,ro.business_id into o from public.rental_operations ro join public.jobs j on j.id=ro.job_id and j.business_id=ro.business_id and not j.is_deleted where ro.id=p_operation_id;
 if not found or auth.uid() is null or not exists (select 1 from public.rental_operation_assignments ra join public.technician_profiles tp on tp.id=ra.technician_id and tp.business_id=o.business_id join public.employees e on e.id=tp.employee_id and e.business_id=tp.business_id and e.is_active join public.business_members bm on bm.business_id=o.business_id and bm.user_id=tp.member_user_id where ra.operation_id=p_operation_id and ra.business_id=o.business_id and ra.is_active and tp.is_active and tp.is_technician and tp.can_be_assigned_jobs and tp.member_user_id=auth.uid()) then
   return jsonb_build_object('version',2,'payment_state','financial_state_unavailable','collection_authorized',false,'permitted_methods','[]'::jsonb,'authorized_amount_cents',null,'partial_payments_allowed',false,'minimum_partial_payment_cents',null,'reason','access_denied');
 end if;
 select * into b from public.bookings where business_id=o.business_id and job_id=o.job_id order by created_at desc limit 1;
 select * into i from public.invoices where business_id=o.business_id and job_id=o.job_id and not is_deleted order by created_at desc limit 1;
 can_collect:=public.can_collect_assigned_job_payment(o.business_id,o.job_id);
 if i.id is not null then
   if b.id is not null and i.balance_due_cents=0 and b.balance_due_cents>0 then state:='financial_state_unavailable'; reason:='booking_invoice_balance_conflict';
   elsif i.status in ('void','refunded','draft') then state:='office_attention_required'; reason:='invoice_not_collectible';
   elsif i.balance_due_cents=0 then state:='fully_paid'; else state:='outstanding_balance'; end if;
 elsif b.id is not null and coalesce(b.balance_due_cents,0)=0 and coalesce(b.total_cents,0)=0 then state:='no_payment_required';
 elsif b.id is not null then state:='office_attention_required'; reason:='booking_without_invoice';
 else state:='financial_state_unavailable'; reason:='invoice_and_booking_missing'; end if;
 return jsonb_build_object('version',2,'payment_state',coalesce(state,'financial_state_unavailable'),'collection_authorized',coalesce(can_collect,false) and state not in ('financial_state_unavailable','office_attention_required') and i.id is not null and i.balance_due_cents>0,'permitted_methods',case when can_collect then jsonb_build_array('cash','check') else '[]'::jsonb end,'authorized_amount_cents',case when can_collect and i.id is not null and i.balance_due_cents>0 then i.balance_due_cents else null end,'partial_payments_allowed',case when i.id is not null then coalesce(i.allow_partial_payments,false) else false end,'minimum_partial_payment_cents',case when i.id is not null then i.minimum_partial_payment_cents else null end,'reason',reason);
end;$$;
revoke all on function public.technician_operational_payment_summary_for_operation_v1(uuid) from public,anon;
grant execute on function public.technician_operational_payment_summary_for_operation_v1(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
