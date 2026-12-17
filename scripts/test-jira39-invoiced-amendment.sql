-- Run only after the exact Jira #39 bundle in a disposable Supabase database.
\set ON_ERROR_STOP on
set request.jwt.claim.role='service_role';
set request.jwt.claim.sub='39000000-0000-4000-8000-000000000099';
set role service_role;
do $test$
declare b public.bookings; proposal record; result jsonb; first_invoice uuid:='39000000-0000-4000-8000-000000000070';
 fixture_job uuid:='39000000-0000-4000-8000-000000000071';
 old_financial jsonb; new_financial jsonb; new_tax jsonb; proposed_setup jsonb; original_setup jsonb;
begin
 select * into b from public.bookings where business_id='39a00000-0000-4000-8000-000000000001'
  and assisted_request_key='39000000-0000-4000-8000-000000000021' for update;
 if not found or b.status<>'pending_payment' or b.total_cents<>1500 or coalesce(b.amount_paid_cents,0)<>0
  then raise exception 'Disposable unpaid direct fixture is unavailable'; end if;
 insert into public.jobs(id,business_id,customer_id,title,status)
 values(fixture_job,b.business_id,b.customer_id,'Disposable invoiced rental','pending');
 update public.bookings set job_id=fixture_job where id=b.id and business_id=b.business_id;
 select * into b from public.bookings where id=b.id and business_id=b.business_id;
 insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,
  subtotal_cents,discount_total_cents,tax_total_cents,fee_total_cents,grand_total_cents,amount_paid_cents,balance_due_cents)
 values(first_invoice,b.business_id,'JIRA39-CI-INVOICE-1',b.customer_id,b.job_id,'draft','Disposable rental invoice','USD',1500,0,0,0,1500,0,1500);
 insert into public.invoice_line_items(business_id,invoice_id,name_snapshot,quantity,unit_type_snapshot,
  unit_price_cents,line_subtotal_cents,line_discount_cents,tax_amount_cents,line_total_cents,tax_provider_metadata)
 values(b.business_id,first_invoice,'Accepted table rental',1,'rental',1500,1500,0,0,1500,'{}');
 old_financial:=jsonb_build_object('subtotal_cents',1500,'discount_cents',0,'tax_cents',0,
  'total_cents',1500,'amount_paid_cents',0,'balance_due_cents',1500,'setup_principal_cents',0,'minimum_adjustment_cents',0);
 new_financial:=jsonb_build_object('subtotal_cents',3000,'discount_cents',0,'tax_cents',0,
  'total_cents',3000,'balance_due_cents',3000,'setup_principal_cents',300,'minimum_adjustment_cents',1200,
  'additional_amount_due_cents',1500,'collected_overpayment_cents',0,'refund_cents',0);
 original_setup:='{"selected":false,"feeCents":0}'::jsonb;
 proposed_setup:='{"version":2,"serviceId":"rental_setup_service","offered":true,"eligible":true,"selected":true,"feeCents":1500,"minimumChargeAdjustmentCents":1200,"selectedProducts":[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":1,"unitRateCents":300}]}'::jsonb;
 new_tax:=jsonb_build_object('version',2,'settings',jsonb_build_object('taxEnabled',false,'displayMode','exclusive','calculationMethod','manual','manualTaxRateBasisPoints',0),
  'customerExempt',false,'lines',jsonb_build_array(
   jsonb_build_object('id','39e00000-0000-4000-8000-000000000001','amountCents',1500,'discountCents',0,'taxCents',0,'taxableBasisCents',0),
   jsonb_build_object('id','rental_setup_service:product:39e00000-0000-4000-8000-000000000001','amountCents',300,'discountCents',0,'taxCents',0,'taxableBasisCents',0,'taxable',false),
   jsonb_build_object('id','rental_setup_service:minimum','amountCents',1200,'discountCents',0,'taxCents',0,'taxableBasisCents',0,'taxable',false)),
  'setupService',proposed_setup||jsonb_build_object('invoiceLineAllocations',jsonb_build_array(
   jsonb_build_object('productId','39e00000-0000-4000-8000-000000000001','quantity',1,'unitRateCents',300,'grossCents',300,'discountCents',0,'netCents',300,'taxCents',0),
   jsonb_build_object('productId','','quantity',1,'unitRateCents',1200,'grossCents',1200,'discountCents',0,'netCents',1200,'taxCents',0))));
 select * into proposal from public.create_ticket39_setup_amendment_proposal(b.business_id,b.id,
  '39000000-0000-4000-8000-000000000099','ticket39-ci-invoiced-0001',b.updated_at::text,
  jsonb_build_object('kind','setup_change','selectedSetupProductIds',jsonb_build_array('39e00000-0000-4000-8000-000000000001')),
  original_setup,proposed_setup,old_financial,new_financial,new_tax,repeat('7',64));
 perform public.record_booking_amendment_acceptance_evidence(b.business_id,proposal.amendment_id,proposal.revision_id,
  'staff_recorded',null,jsonb_build_object('totalCents',3000,'setupFeeCents',1500),null,
  'Disposable CI customer acceptance','{"channel":"ci"}'::jsonb);
 begin
  update public.bookings set stripe_checkout_session_id='cs_jira39_disposable_pending_payment'
   where business_id=b.business_id and id=b.id;
  perform public.commit_ticket39_unpaid_setup_amendment(b.business_id,proposal.amendment_id,proposal.revision_id,b.id);
  raise exception 'Pending checkout bypassed the unpaid amendment guard';
 exception when sqlstate '55000' then null; end;
 if exists(select 1 from public.booking_amendment_financial_adjustments where revision_id=proposal.revision_id)
  then raise exception 'Rejected pending checkout changed amendment evidence'; end if;
 result:=public.commit_ticket39_unpaid_setup_amendment(b.business_id,proposal.amendment_id,proposal.revision_id,b.id);
 if result->>'committed'<>'true' or not exists(select 1 from public.invoices i where i.id=first_invoice
  and i.subtotal_cents=3000 and i.discount_total_cents=0 and i.tax_total_cents=0
  and i.grand_total_cents=3000 and i.balance_due_cents=3000)
  or (select count(*) from public.invoice_line_items where invoice_id=first_invoice)<>3
  or not exists(select 1 from public.booking_amendment_financial_adjustments a where a.revision_id=proposal.revision_id and a.invoice_id=first_invoice)
  then raise exception 'Atomic invoiced setup amendment did not reconcile'; end if;
 result:=public.commit_ticket39_unpaid_setup_amendment(b.business_id,proposal.amendment_id,proposal.revision_id,b.id);
 if result->>'idempotent'<>'true' or (select count(*) from public.invoice_line_items where invoice_id=first_invoice)<>3
  or (select count(*) from public.invoice_events where invoice_id=first_invoice and metadata->>'source'='ticket39_setup_amendment')<>1
  then raise exception 'Duplicate invoiced setup commit changed financial evidence'; end if;
end $test$;
reset role;
