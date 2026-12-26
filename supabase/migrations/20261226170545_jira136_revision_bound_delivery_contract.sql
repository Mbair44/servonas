-- Customer-confirmed delivery amendments. The backend supplies a freshly verified
-- address and delivery quote. All financial writes occur under the shared lock.
begin;
create or replace function public.commit_customer_delivery_amendment(
 p_business uuid,p_booking uuid,p_token_hash text,p_base timestamptz,p_quote jsonb,p_key text
) returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare
 b public.bookings; a public.booking_amendments; r public.booking_amendment_revisions;
 accepted public.booking_amendment_acceptances; token_id uuid; fp text; summary jsonb;
 fee bigint; delivery_tax bigint; old_delivery_tax bigint; new_tax bigint; new_total bigint; new_balance bigint;
 tax_lines jsonb; v_tax_snapshot jsonb; line jsonb; line_count integer:=0; rate bigint; taxable boolean; tax_sum bigint:=0;
 v_address jsonb; projection text; adj uuid; old_fee bigint; inv public.invoices; invoice_count integer; fee_row uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Trusted backend required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select id into token_id from public.booking_manage_tokens where business_id=p_business and booking_id=p_booking
  and token_hash=p_token_hash and revoked_at is null and (expires_at is null or expires_at>now()) for share;
 if not found then raise exception 'Customer link unavailable' using errcode='42501'; end if;
 select * into strict b from public.bookings where business_id=p_business and id=p_booking for update;
 if p_key is null or length(p_key) not between 8 and 160 or p_quote is null then
  raise exception 'Invalid quote' using errcode='22023'; end if;
 fp:=encode(digest(convert_to(p_quote::text,'utf8'),'sha256'),'hex');
 select * into a from public.booking_amendments where business_id=p_business and booking_id=p_booking and idempotency_key=p_key for update;
 if found then
  if a.proposal_fingerprint is distinct from fp or a.proposal_payload->>'kind' is distinct from 'customer_delivery' then
   raise exception 'Request key reused' using errcode='23505'; end if;
  select * into r from public.booking_amendment_revisions where business_id=p_business and amendment_id=a.id order by amendment_revision desc limit 1;
  if r.status='committed' then return jsonb_build_object('committed',true,'idempotent',true,'revisionId',r.id,'balanceDueCents',b.balance_due_cents); end if;
  raise exception 'Amendment requires review' using errcode='55000';
 end if;
 if b.updated_at is distinct from p_base or b.status not in ('confirmed','paid','pending_payment') then
  raise exception 'Booking changed; refresh preview' using errcode='40001'; end if;
 if b.payment_reconciliation_status='reconciliation_required'
  or exists(select 1 from public.mixed_checkout_payment_state where business_id=p_business and booking_id=p_booking)
  or exists(select 1 from public.p0_booking_checkout_claims where business_id=p_business and booking_id=p_booking and status='active')
  or exists(select 1 from public.rental_deposit_checkout_attempts where business_id=p_business and booking_id=p_booking and retired_at is null)
  or exists(select 1 from public.completed_job_payment_operations where business_id=p_business and job_id=b.job_id and status in ('ready','provider_pending','quarantined'))
  or exists(select 1 from public.payments where business_id=p_business and (booking_id=p_booking or (booking_id is null and job_id=b.job_id))
   and status in ('pending','processing','requires_action'))
  or exists(select 1 from public.payment_attempts t join public.payments p on p.id=t.payment_id and p.business_id=t.business_id
   where p.business_id=p_business and (p.booking_id=p_booking or p.job_id=b.job_id)
    and t.status not in ('succeeded','failed','canceled'))
  or (b.stripe_checkout_session_id is not null and not exists(select 1 from public.payments
   where business_id=p_business and (booking_id=p_booking or job_id=b.job_id) and status='succeeded'
    and provider_checkout_session_id=b.stripe_checkout_session_id))
  or exists(select 1 from public.payment_refunds f join public.payments p on p.id=f.payment_id and p.business_id=f.business_id
   where f.business_id=p_business and (p.booking_id=p_booking or p.job_id=b.job_id) and f.status='pending')
  or (b.job_id is not null and not exists(select 1 from public.jobs where business_id=p_business and id=b.job_id and status='scheduled' and not is_deleted))
  or exists(select 1 from public.rental_operations where business_id=p_business and booking_id=p_booking and status not in ('scheduled','pending'))
  or exists(select 1 from public.rental_return_holds where business_id=p_business and booking_id=p_booking)
  then raise exception 'Payment, invoice or custody review required' using errcode='55000'; end if;
 if b.job_id is not null then
  projection:=public.booking_job_payment_projection(p_business,p_booking);
  if projection is null or projection='refunded' then raise exception 'Ledger requires review' using errcode='55000'; end if;
 elsif coalesce(b.amount_paid_cents,0)<>0 or coalesce(b.refunded_cents,0)<>0 or b.balance_due_cents<>b.total_cents
  or exists(select 1 from public.payments where business_id=p_business and booking_id=p_booking and status in ('succeeded','partially_refunded','refunded'))
  then raise exception 'Ledger requires review' using errcode='55000'; end if;
 v_address:=p_quote->'address'; fee:=(p_quote->>'feeCents')::bigint; delivery_tax:=(p_quote->>'taxCents')::bigint;
 old_fee:=coalesce(b.delivery_fee_cents,0);
 if jsonb_typeof(v_address) is distinct from 'object' or nullif(trim(v_address->>'line1'),'') is null
  or nullif(trim(v_address->>'city'),'') is null or nullif(trim(v_address->>'state'),'') is null
  or nullif(trim(v_address->>'postalCode'),'') is null or fee is null or fee<0 or delivery_tax is null or delivery_tax<0 then
  raise exception 'Invalid delivery quote' using errcode='22023'; end if;
 -- Automatic tax and recognized tax require a provider-backed revision.
 if b.tax_snapshot is null or b.tax_snapshot ? 'taxLifecycle' and b.tax_snapshot->'taxLifecycle'<>'null'::jsonb
  or b.tax_snapshot#>>'{settings,displayMode}' is distinct from 'exclusive'
  or jsonb_typeof(b.tax_snapshot->'lines') is distinct from 'array' then
  raise exception 'Tax revision requires review' using errcode='55000'; end if;
 tax_lines:='[]'::jsonb;
 for line in select value from jsonb_array_elements(b.tax_snapshot->'lines') loop
  if (line->>'taxCents') is null or (line->>'taxCents')::bigint<0 then
   raise exception 'Tax lines require review' using errcode='55000'; end if;
  tax_sum:=tax_sum+(line->>'taxCents')::bigint;
  if line->>'id'='delivery' then
   line_count:=line_count+1;
   if coalesce((line->>'discountCents')::bigint,0)<>0 or (line->>'amountCents')::bigint is distinct from old_fee then
    raise exception 'Delivery discount requires review' using errcode='55000'; end if;
   old_delivery_tax:=(line->>'taxCents')::bigint;
   taxable:=coalesce((p_quote->>'taxable')::boolean,false) and coalesce((b.tax_snapshot#>>'{settings,taxEnabled}')::boolean,false)
    and not coalesce((b.tax_snapshot->>'customerExempt')::boolean,false);
   if taxable and fee>0 and b.tax_snapshot#>>'{settings,manualTaxRateBasisPoints}' is null then
    raise exception 'Tax rate evidence unavailable' using errcode='55000'; end if;
   rate:=coalesce((b.tax_snapshot#>>'{settings,manualTaxRateBasisPoints}')::bigint,0);
   if taxable and fee>0 and b.tax_snapshot#>>'{settings,calculationMethod}' is distinct from 'manual' then
    raise exception 'Provider tax revision required' using errcode='55000'; end if;
   if rate not between 0 and 10000 or delivery_tax is distinct from (case when taxable then round(fee*rate/10000.0)::bigint else 0 end) then
    raise exception 'Delivery tax changed; refresh preview' using errcode='40001'; end if;
   line:=line||jsonb_build_object('amountCents',fee,'taxCents',delivery_tax,'taxable',taxable,
    'taxableBasisCents',case when taxable then fee else 0 end);
  end if;
  tax_lines:=tax_lines||jsonb_build_array(line);
 end loop;
 if tax_sum is distinct from b.tax_cents::bigint or line_count<>1 or old_delivery_tax is null or old_delivery_tax<0 or old_delivery_tax>b.tax_cents then
  raise exception 'Delivery tax evidence unavailable' using errcode='55000'; end if;
 if b.customer_id is null or b.total_cents is null or b.subtotal_cents is null or b.discount_cents is null
  or b.tax_cents is null or b.balance_due_cents is null or b.amount_paid_cents is null
  or b.total_cents<>b.subtotal_cents-b.discount_cents+old_fee+b.tax_cents then
  raise exception 'Booking totals require review' using errcode='55000'; end if;
 new_tax:=b.tax_cents-old_delivery_tax+delivery_tax;
 new_total:=b.subtotal_cents-b.discount_cents+fee+new_tax;
 new_balance:=greatest(0,new_total-coalesce(b.amount_paid_cents,0)+coalesce(b.refunded_cents,0));
 if new_total<0 or new_total<coalesce(b.amount_paid_cents,0)-coalesce(b.refunded_cents,0) then
  raise exception 'Overpayment requires financial review' using errcode='55000'; end if;
 v_tax_snapshot:=jsonb_set(jsonb_set(b.tax_snapshot,'{lines}',tax_lines),'{version}','2'::jsonb);
 -- Only a reconciled unpaid draft with a uniquely identifiable delivery fee
 -- can be changed here. Issued invoices and taxable fee allocations require review.
 select count(*) into invoice_count from public.invoices where business_id=p_business and job_id=b.job_id
  and not is_deleted and status<>'void';
 if invoice_count>1 then raise exception 'Multiple invoices require review' using errcode='55000'; end if;
 if invoice_count=1 then
  select * into strict inv from public.invoices where business_id=p_business and job_id=b.job_id
   and not is_deleted and status<>'void' for update;
  if inv.status<>'draft' or inv.currency<>'USD' or inv.amount_paid_cents<>0 or inv.amount_refunded_cents<>0
   or b.amount_paid_cents<>0 or coalesce(inv.document_discount_type,'none')<>'none'
   or inv.grand_total_cents is distinct from b.total_cents::bigint
   or inv.balance_due_cents is distinct from b.balance_due_cents::bigint
   or inv.subtotal_cents is distinct from b.subtotal_cents::bigint
   or inv.discount_total_cents is distinct from b.discount_cents::bigint
   or inv.tax_total_cents is distinct from b.tax_cents::bigint
   or old_delivery_tax<>0 or delivery_tax<>0
   or coalesce((select sum(amount_cents) from public.invoice_fees where business_id=p_business and invoice_id=inv.id),0)<>old_fee
   or inv.fee_total_cents<>old_fee then
   raise exception 'Invoice requires financial review' using errcode='55000'; end if;
  if old_fee>0 then
   if (select count(*) from public.invoice_fees where business_id=p_business and invoice_id=inv.id)<>1 then
    raise exception 'Ambiguous delivery fee' using errcode='55000'; end if;
   select id into fee_row from public.invoice_fees where business_id=p_business and invoice_id=inv.id
    and lower(name_snapshot) in ('delivery','delivery fee') and amount_cents=old_fee for update;
   if fee_row is null then raise exception 'Delivery fee requires review' using errcode='55000'; end if;
  elsif exists(select 1 from public.invoice_fees where business_id=p_business and invoice_id=inv.id) then
   raise exception 'Invoice fee allocation requires review' using errcode='55000'; end if;
 end if;
 summary:=jsonb_build_object('kind','customer_delivery','address',v_address,'deliveryFeeCents',fee,'taxCents',new_tax,
  'totalCents',new_total,'balanceDueCents',new_balance,'baseRevision',p_base);
 insert into public.booking_amendments(business_id,booking_id,amendment_type,requested_items,pricing_snapshot,
  old_totals,new_totals,required_payment_cents,status,idempotency_key,expires_at,base_booking_revision,pricing_mode,
  proposal_payload,proposal_fingerprint,fingerprint_version,preview_expires_at,acceptance_expires_at)
 values(p_business,p_booking,'proposal',jsonb_build_array(jsonb_build_object('kind','delivery_address')),p_quote||jsonb_build_object('summary',summary),
  jsonb_build_object('totalCents',b.total_cents,'balanceDueCents',b.balance_due_cents),
  jsonb_build_object('totalCents',new_total,'balanceDueCents',new_balance),0,'proposal_only',p_key,now()+interval '15 minutes',
  p_base::text,'custom',jsonb_build_object('kind','customer_delivery'),fp,'proposal-v1',now()+interval '15 minutes',now()+interval '15 minutes')
 returning * into a;
 r:=public.create_booking_amendment_revision(p_business,a.id,p_booking,p_base::text,'custom',
  jsonb_build_object('kind','customer_delivery','summary',summary),p_key);
 r:=public.transition_booking_amendment_revision(p_business,r.id,'draft','previewed');
 r:=public.transition_booking_amendment_revision(p_business,r.id,'previewed','awaiting_acceptance');
 perform public.persist_booking_amendment_financial_snapshot(p_business,a.id,r.id,p_booking,'{}'::jsonb,summary,
  jsonb_build_object('total_cents',b.total_cents),summary,v_tax_snapshot,fp);
 accepted:=public.record_booking_amendment_acceptance_evidence(p_business,a.id,r.id,'customer',b.customer_id,summary,p_token_hash,null,
  jsonb_build_object('channel','manage_booking'));
 insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status)
 values(txid_current(),r.id,'awaiting_acceptance','ready_to_commit');
 update public.booking_amendment_revisions set status='ready_to_commit' where id=r.id;
 delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
 insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status)
 values(txid_current(),r.id,'ready_to_commit','committing');
 update public.booking_amendment_revisions set status='committing' where id=r.id;
 delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
 update public.booking_payment_authorizations set status='revoked' where business_id=p_business and booking_id=p_booking and status in ('requested','authorized');
 perform set_config('servonas.amendment_commit_derived','true',true);
 perform set_config('servonas.ticket39_revision_id',r.id::text,true);
 if inv.id is not null then
  if fee_row is not null then
   update public.invoice_fees set amount_cents=fee where business_id=p_business and id=fee_row;
  elsif fee>0 then
   insert into public.invoice_fees(business_id,invoice_id,name_snapshot,amount_cents,sort_order)
    values(p_business,inv.id,'Delivery fee',fee,0);
  end if;
  update public.invoices set fee_total_cents=fee,grand_total_cents=new_total,balance_due_cents=new_balance,updated_at=now()
   where business_id=p_business and id=inv.id and status='draft';
  if not found then raise exception 'Invoice changed' using errcode='40001'; end if;
  insert into public.invoice_events(business_id,invoice_id,event_type,metadata)
   values(p_business,inv.id,'updated',jsonb_build_object('source','customer_delivery','revisionId',r.id));
 end if;
 update public.bookings set delivery_address=v_address->>'line1'||case when nullif(v_address->>'line2','') is null then '' else ' '||(v_address->>'line2') end,
  delivery_city=v_address->>'city',delivery_state=v_address->>'state',delivery_zip=v_address->>'postalCode',
  delivery_fee_cents=fee,tax_cents=new_tax,total_cents=new_total,balance_due_cents=new_balance,tax_snapshot=v_tax_snapshot,
  delivery_rule_snapshot=coalesce(p_quote->'rule','{}'::jsonb)||jsonb_build_object('taxCents',delivery_tax),
  delivery_distance_miles=(p_quote->>'distanceMiles')::numeric,
  delivery_origin_snapshot=p_quote->'origin',delivery_destination_snapshot=p_quote->'destination',
  delivery_pricing_method=p_quote->>'pricingMethod',delivery_provider=p_quote->>'provider',
  delivery_provider_metadata=p_quote->'providerMetadata',delivery_inside_service_area=(p_quote->>'insideServiceArea')::boolean,delivery_calculated_at=now(),
  final_payment_authorized_at=null,final_payment_authorization_source=null,final_payment_authorization_version=null,
  balance_charge_scheduled_for=null,updated_at=now()
 where business_id=p_business and id=p_booking;
 if b.job_id is not null then
  update public.jobs set service_address=concat_ws(', ',v_address->>'line1',nullif(v_address->>'line2',''),v_address->>'city',v_address->>'state',v_address->>'postalCode'),
   subtotal=(b.subtotal_cents+fee)/100.0,tax_amount=new_tax/100.0,discount_amount=b.discount_cents/100.0,
   payment_status=case when new_balance=0 then 'paid' when coalesce(b.amount_paid_cents,0)>0 then 'partially_paid' else 'unpaid' end,
   updated_at=now() where business_id=p_business and id=b.job_id;
 end if;
 insert into public.booking_amendment_financial_adjustments(business_id,amendment_id,revision_id,booking_id,
  setup_principal_adjustment_cents,minimum_adjustment_cents,discount_adjustment_cents,tax_adjustment_cents,
  outstanding_adjustment_cents,additional_amount_due_cents,collected_overpayment_cents,tax_reconciliation_status,adjustment_snapshot)
 values(p_business,a.id,r.id,p_booking,0,0,0,new_tax-b.tax_cents,new_balance-b.balance_due_cents,
  greatest(0,new_balance-b.balance_due_cents),0,'verified',summary) returning id into adj;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,old_values,new_values,resulting_total_cents,resulting_balance_due_cents)
 values(p_booking,p_business,'customer','delivery_address_amended',jsonb_build_object('totalCents',b.total_cents,'deliveryFeeCents',old_fee),
  summary||jsonb_build_object('revisionId',r.id,'collectionAuthorizationCleared',true),new_total,new_balance);
 insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status)
 values(txid_current(),r.id,'committing','committed');
 update public.booking_amendment_revisions set status='committed' where id=r.id;
 delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
 insert into public.booking_amendment_revision_events(business_id,revision_id,amendment_id,booking_id,from_status,to_status)
 values(p_business,r.id,a.id,p_booking,'ready_to_commit','committed');
 return jsonb_build_object('committed',true,'revisionId',r.id,'adjustmentId',adj,'balanceDueCents',new_balance,'idempotent',false);
end $$;
revoke all on function public.commit_customer_delivery_amendment(uuid,uuid,text,timestamptz,jsonb,text) from public,anon,authenticated;
grant execute on function public.commit_customer_delivery_amendment(uuid,uuid,text,timestamptz,jsonb,text) to service_role;
commit;
