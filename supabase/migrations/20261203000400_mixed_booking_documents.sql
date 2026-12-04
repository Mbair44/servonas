begin;

-- Booking financial/schedule fields stay immutable while the existing
-- amendment and cancellation workflows lack a mixed financial contract.
create function public.guard_mixed_booking_edits()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select 1 from public.mixed_checkout_payment_state s where s.booking_id=old.id
   and s.business_id=old.business_id) then
  if row(new.customer_id,new.event_start_time,new.event_end_time,new.rental_starts_at,new.rental_ends_at,
    new.delivery_address,new.delivery_city,new.delivery_state,new.delivery_zip,new.subtotal_cents,new.tax_cents,
    new.tax_snapshot,new.discount_cents,new.discount_snapshot,new.delivery_fee_cents,new.total_cents,new.deposit_cents)
   is distinct from row(old.customer_id,old.event_start_time,old.event_end_time,old.rental_starts_at,old.rental_ends_at,
    old.delivery_address,old.delivery_city,old.delivery_state,old.delivery_zip,old.subtotal_cents,old.tax_cents,
    old.tax_snapshot,old.discount_cents,old.discount_snapshot,old.delivery_fee_cents,old.total_cents,old.deposit_cents)
    or (new.status is distinct from old.status and new.status in ('canceled','cancelled','expired','refunded')) then
   raise exception 'Mixed rental booking changes require review by the rental business.' using errcode='55000';
  end if;
 end if;
 return new;
end;
$$;
revoke all on function public.guard_mixed_booking_edits() from public,anon,authenticated,service_role;

-- Compare only the columns owned by the unsupported amendment workflows.
-- Other operational metadata remains governed by existing permissions.
create trigger mixed_booking_amendment_guard before update of
 customer_id,event_start_time,event_end_time,rental_starts_at,rental_ends_at,
 delivery_address,delivery_city,delivery_state,delivery_zip,status,subtotal_cents,tax_cents,
 tax_snapshot,discount_cents,discount_snapshot,delivery_fee_cents,total_cents,deposit_cents
 on public.bookings for each row execute function public.guard_mixed_booking_edits();

create function public.guard_mixed_booking_items()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare target uuid:=case when tg_op='INSERT' then new.booking_id else old.booking_id end;
begin
 if exists(select 1 from public.booking_bundle_selections s where s.booking_id=target and s.bundle_snapshot->>'version'='2') then
  raise exception 'Mixed rental equipment changes require review by the rental business.' using errcode='55000';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;
revoke all on function public.guard_mixed_booking_items() from public,anon,authenticated,service_role;
create trigger mixed_booking_items_amendment_guard before insert or delete or update of
 booking_id,inventory_item_id,rental_date,quantity,unit_price_cents on public.booking_items
 for each row execute function public.guard_mixed_booking_items();

alter function public.create_completed_job_invoice(uuid) rename to create_completed_job_invoice_legacy;
revoke all on function public.create_completed_job_invoice_legacy(uuid) from public,anon,authenticated,service_role;
create function public.create_completed_job_invoice(p_job_id uuid)
returns table(invoice_id uuid,billing_method text,auto_send boolean)
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select 1 from public.bookings b join public.booking_bundle_selections s
   on s.business_id=b.business_id and s.booking_id=b.id
   where b.job_id=p_job_id and s.bundle_snapshot->>'version'='2') then
  raise exception 'Use the accepted rental booking snapshot to create this invoice.' using errcode='55000';
 end if;
 return query select * from public.create_completed_job_invoice_legacy(p_job_id);
end;
$$;
revoke all on function public.create_completed_job_invoice(uuid) from public,anon;
grant execute on function public.create_completed_job_invoice(uuid) to authenticated,service_role;

create function public.create_mixed_booking_invoice(p_business uuid,p_job uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 b public.bookings;
 s public.booking_bundle_selections;
 payment public.mixed_checkout_payment_state;
 invoice_id_value uuid;
 snapshot jsonb;
 display_mode text;
 received bigint;
 rental_tax bigint;
 delivery_tax bigint;
 rental_discount bigint;
 line_count int;
begin
 -- Same serialization key as the standard invoice constructor.
 perform pg_advisory_xact_lock(hashtextextended(p_job::text,0));
 select * into strict b from public.bookings where business_id=p_business and job_id=p_job for update;
 select * into strict s from public.booking_bundle_selections where business_id=p_business and booking_id=b.id;
 select * into strict payment from public.mixed_checkout_payment_state where business_id=p_business and booking_id=b.id for update;
 if s.bundle_snapshot->>'version' is distinct from '2' or b.status<>'confirmed'
    or payment.status in ('ready','submitted','session_attached','paid_review','terminal_review') then
  raise exception 'The mixed booking must be confirmed and its payment resolved before invoicing.' using errcode='55000';
 end if;
 snapshot:=payment.accepted_quote->'snapshot';
 display_mode:=snapshot#>>'{settings,displayMode}';
 received:=coalesce(b.amount_paid_cents,0)-coalesce(b.refunded_cents,0);
 if b.tax_snapshot is distinct from snapshot or b.subtotal_cents is distinct from s.rental_subtotal_cents
   or b.total_cents is distinct from (payment.accepted_quote->>'totalCents')::bigint
   or b.tax_cents is distinct from (payment.accepted_quote->>'taxCents')::bigint
   or b.tax_cents<0 or b.discount_cents is distinct from (payment.accepted_quote->>'discountCents')::bigint
   or b.delivery_fee_cents is distinct from (payment.accepted_quote->>'deliveryFeeCents')::bigint
   or display_mode is null or display_mode not in ('inclusive','exclusive')
   or not coalesce(received between 0 and b.total_cents and b.balance_due_cents=b.total_cents-received,false) then
  raise exception 'Mixed invoice amounts require reconciliation.' using errcode='22023';
 end if;
 select i.id into invoice_id_value from public.invoices i where i.business_id=p_business and i.job_id=p_job and not i.is_deleted;
 if found then
  if exists(select 1 from public.invoice_events e where e.business_id=p_business and e.invoice_id=invoice_id_value and e.metadata->>'source'='mixed_booking_snapshot') then
   return invoice_id_value;
  end if;
  raise exception 'A previous invoice requires review before using the mixed booking snapshot.' using errcode='55000';
 end if;
 select x.invoice_id into strict invoice_id_value from public.create_completed_job_invoice_legacy(p_job) x;
 delete from public.invoice_line_items where business_id=p_business and invoice_id=invoice_id_value;
 delete from public.invoice_fees where business_id=p_business and invoice_id=invoice_id_value;

 with source_lines as (
  select x as line,x->>'inventoryItemId' as tax_id,false as package
   from jsonb_array_elements(s.selection_snapshot->'direct') x
  union all
  select x,'package:'||(x->>'id'),true from jsonb_array_elements(s.bundle_snapshot->'packages') x
 ), amounts as (
  select line,package,tax_id,
   (line->>'quantity')::int quantity,(line->>'unitPriceCents')::bigint unit_price,
   (select sum((t->>'taxCents')::bigint) from jsonb_array_elements(snapshot->'lines') t
    where (not package and t->>'id'=tax_id) or (package and starts_with(t->>'id',tax_id||':'))) tax,
   (select sum((t->>'discountCents')::bigint) from jsonb_array_elements(snapshot->'lines') t
    where (not package and t->>'id'=tax_id) or (package and starts_with(t->>'id',tax_id||':'))) discount
  from source_lines
 )
 insert into public.invoice_line_items(business_id,invoice_id,name_snapshot,description_snapshot,
   quantity,unit_type_snapshot,unit_price_cents,discount_type,discount_value,line_discount_cents,
   is_taxable,tax_rate_basis_points,line_subtotal_cents,tax_amount_cents,line_total_cents)
 select p_business,invoice_id_value,line->>'name',
  case when package then 'Includes '||(
   select string_agg((c->>'quantity')||' × '||(c->>'name'),', ' order by ordinal)
    from jsonb_array_elements(line->'components') with ordinality as x(c,ordinal)
  )||' per package' end,
  quantity,'rental',unit_price,case when discount>0 then 'fixed' else 'none' end,discount,discount,
  tax>0,coalesce((snapshot#>>'{settings,manualTaxRateBasisPoints}')::int,0),
  quantity*unit_price,tax,quantity*unit_price-discount+case when display_mode='exclusive' then tax else 0 end
 from amounts where tax is not null and discount is not null;
 get diagnostics line_count=row_count;
 select sum(i.tax_amount_cents),sum(i.line_discount_cents) into rental_tax,rental_discount
 from public.invoice_line_items i where i.business_id=p_business and i.invoice_id=invoice_id_value;
 select sum((t->>'taxCents')::bigint) into delivery_tax
 from jsonb_array_elements(snapshot->'lines') t where t->>'id'='delivery';
 if line_count<>jsonb_array_length(s.selection_snapshot->'direct')+jsonb_array_length(s.bundle_snapshot->'packages')
   or rental_tax+coalesce(delivery_tax,0) is distinct from b.tax_cents or rental_discount is distinct from b.discount_cents
   or (select sum(i.line_subtotal_cents) from public.invoice_line_items i where i.invoice_id=invoice_id_value) is distinct from b.subtotal_cents
   or b.total_cents is distinct from (b.subtotal_cents+b.delivery_fee_cents-b.discount_cents+case when display_mode='exclusive' then b.tax_cents else 0 end) then
  raise exception 'Mixed invoice lines do not reconcile.' using errcode='22023';
 end if;
 insert into public.invoice_fees(business_id,invoice_id,name_snapshot,amount_cents,sort_order)
 select p_business,invoice_id_value,'Delivery',b.delivery_fee_cents,900 where b.delivery_fee_cents>0;
 update public.invoices set subtotal_cents=b.subtotal_cents,discount_total_cents=b.discount_cents,
  tax_total_cents=b.tax_cents,fee_total_cents=b.delivery_fee_cents,grand_total_cents=b.total_cents,
  taxable_subtotal_cents=(payment.accepted_quote->>'taxableSubtotalCents')::bigint,
  tax_display_mode=display_mode,tax_rate_basis_points=coalesce((snapshot#>>'{settings,manualTaxRateBasisPoints}')::int,0),
  amount_paid_cents=coalesce(b.amount_paid_cents,0),amount_refunded_cents=coalesce(b.refunded_cents,0),
  balance_due_cents=b.balance_due_cents,discount_snapshot=b.discount_snapshot,
  billing_method_snapshot='manual_billing'
 where id=invoice_id_value and business_id=p_business;
 insert into public.invoice_events(business_id,invoice_id,event_type,metadata)
 values(p_business,invoice_id_value,'updated',jsonb_build_object('source','mixed_booking_snapshot','booking_id',b.id));
 return invoice_id_value;
end;
$$;
revoke all on function public.create_mixed_booking_invoice(uuid,uuid) from public,anon,authenticated;
grant execute on function public.create_mixed_booking_invoice(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
