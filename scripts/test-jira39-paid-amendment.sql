-- Exact-bundle PostgreSQL rehearsal. Runs only against the disposable CI stack.
\set ON_ERROR_STOP on
set request.jwt.claim.role='service_role';
set request.jwt.claim.sub='39000000-0000-4000-8000-000000000099';
set role service_role;
do $test$
declare b public.bookings; proposal record; result jsonb; old_tax jsonb; new_tax jsonb;
 old_financial jsonb; new_financial jsonb; fixture_invoice_id uuid:='39000000-0000-4000-8000-000000000070';
begin
 insert into public.business_members(business_id,user_id,role)
 values('39a00000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000099','owner')
 on conflict(business_id,user_id) do update set role='owner';
 select * into b from public.bookings where business_id='39a00000-0000-4000-8000-000000000001'
  and assisted_request_key='39000000-0000-4000-8000-000000000021' for update;
 if not found or b.total_cents<>3000 or b.amount_paid_cents<>0 then
  raise exception 'Paid amendment prerequisite from the invoiced rehearsal is missing'; end if;
 -- The earlier unpaid rehearsal added setup and reconciled this same invoice.
 old_tax:=b.tax_snapshot;
 if old_tax->'setupService' is null then raise exception 'Accepted setup evidence is missing'; end if;
 insert into public.payments(business_id,booking_id,job_id,provider,amount_cents,status,currency,paid_at,idempotency_key)
 values(b.business_id,b.id,b.job_id,'stripe',3000,'succeeded','USD',now(),'ticket39-paid-ci-0001');
 update public.bookings set amount_paid_cents=3000,balance_due_cents=0,status='paid' where id=b.id;
 update public.invoices set amount_paid_cents=3000,balance_due_cents=0,status='paid',paid_at=now() where id=fixture_invoice_id;
 select * into b from public.bookings where id=b.id;
 new_tax:=jsonb_build_object('version',2,'settings',jsonb_build_object('taxEnabled',false,'calculationMethod','manual','displayMode','exclusive'),
  'lines',jsonb_build_array(jsonb_build_object('id','39e00000-0000-4000-8000-000000000001',
   'amountCents',1500,'discountCents',0,'taxCents',0)));
 old_financial:=jsonb_build_object('subtotal_cents',3000,'discount_cents',0,'tax_cents',0,'total_cents',3000,
  'amount_paid_cents',3000,'refunded_cents',0,'balance_due_cents',0,'tax_snapshot',old_tax);
 new_financial:=jsonb_build_object('subtotal_cents',1500,'discount_cents',0,'tax_cents',0,'total_cents',1500,
  'balance_due_cents',0,'additional_amount_due_cents',0,'collected_overpayment_cents',1500,
  'setup_principal_adjustment_cents',-300,'minimum_adjustment_cents',-1200);
 select * into proposal from public.create_ticket39_setup_amendment_proposal(b.business_id,b.id,
  '39000000-0000-4000-8000-000000000099','ticket39-ci-paid-removal-0001',b.updated_at::text,
  '{"kind":"setup_change","selectedSetupProductIds":[]}'::jsonb,old_tax->'setupService',
  '{"version":2,"serviceId":"rental_setup_service","selected":false,"feeCents":0,"selectedProducts":[]}'::jsonb,
  old_financial,new_financial,new_tax,repeat('8',64));
 perform public.record_booking_amendment_acceptance_evidence(b.business_id,proposal.amendment_id,proposal.revision_id,
  'staff_recorded',null,jsonb_build_object('totalCents',1500,'setupFeeCents',0),null,
  'Disposable CI customer acceptance','{"channel":"ci"}'::jsonb);
 begin
  perform public.commit_ticket39_paid_setup_amendment('39a00000-0000-4000-8000-000000000002',proposal.amendment_id,proposal.revision_id,b.id);
  raise exception 'Cross-tenant commit unexpectedly succeeded';
 exception when foreign_key_violation then null; end;
 result:=public.commit_ticket39_paid_setup_amendment(b.business_id,proposal.amendment_id,proposal.revision_id,b.id);
 if result->>'committed'<>'true' or result->>'collected_overpayment_cents'<>'1500'
  or not exists(select 1 from public.bookings where id=b.id and total_cents=1500 and balance_due_cents=0 and amount_paid_cents=3000)
  or not exists(select 1 from public.invoices where id=fixture_invoice_id and grand_total_cents=3000 and amount_paid_cents=3000)
  or (select count(*) from public.payments where booking_id=b.id)<>1
  or (select count(*) from public.booking_amendment_invoice_adjustments x where x.revision_id=proposal.revision_id and x.invoice_id=fixture_invoice_id)<>1
  or exists(select 1 from public.booking_amendment_refund_intents where revision_id=proposal.revision_id)
  then raise exception 'Paid amendment did not preserve the invoice, payment, and manual overpayment'; end if;
 result:=public.commit_ticket39_paid_setup_amendment(b.business_id,proposal.amendment_id,proposal.revision_id,b.id);
 if result->>'idempotent'<>'true' or (select count(*) from public.booking_amendment_invoice_adjustments where revision_id=proposal.revision_id)<>1
  then raise exception 'Duplicate paid amendment changed evidence'; end if;
end $test$;
reset role;
