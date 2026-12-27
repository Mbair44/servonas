begin;
-- Optional, revision-specific confirmation requests. No sender or schedule is activated.
create table public.booking_amendment_confirmation_outbox(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 booking_id uuid not null,
 revision_id uuid not null,
 requested_by uuid not null references auth.users(id),
 snapshot jsonb not null,
 state text not null default 'pending' check(state in ('pending','claimed','sent','suppressed','uncertain')),
 created_at timestamptz not null default now(),
 unique(business_id,revision_id),
 foreign key(business_id,revision_id) references public.booking_amendment_revisions(business_id,id),
 foreign key(business_id,booking_id) references public.bookings(business_id,id)
);
alter table public.booking_amendment_confirmation_outbox enable row level security;
revoke all on public.booking_amendment_confirmation_outbox from public,anon,authenticated;
grant select,insert,update on public.booking_amendment_confirmation_outbox to service_role;

-- The authenticated application verifies the owner/admin and supplies that actor.
-- Commit and optional enqueue share the same transaction, including retries.
create function public.commit_jira136_with_confirmation(
 p_business uuid,p_booking uuid,p_amendment uuid,p_revision uuid,p_actor uuid,p_notify boolean,p_kind text
) returns jsonb language plpgsql security definer set search_path=public,pg_catalog as $$
declare result jsonb; b public.bookings; items jsonb;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null or
  coalesce(public.booking_notification_workspace_role(p_business,p_actor),'') not in ('owner','admin') then raise exception 'Authorized workspace administrator required' using errcode='42501'; end if;
 if p_kind='add' then
  result:=public.commit_preserved_package_amendment(p_business,p_booking,p_amendment,p_revision);
 elsif p_kind='remove' then
  result:=public.commit_preserved_package_removal(p_business,p_booking,p_amendment,p_revision);
 else raise exception 'Unsupported amendment' using errcode='22023'; end if;
 if p_notify is true and result->>'committed'='true' and result->>'idempotent'='false' then
  select * into strict b from public.bookings where business_id=p_business and id=p_booking;
  if not exists(select 1 from public.booking_amendment_revisions where business_id=p_business
   and booking_id=p_booking and amendment_id=p_amendment and id=p_revision and status='committed')
   then raise exception 'Committed revision required'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',inventory_item_id,'name',item_name_snapshot,'quantity',quantity)
   order by item_name_snapshot,id),'[]'::jsonb) into items from public.booking_items where booking_id=p_booking;
  insert into public.booking_amendment_confirmation_outbox(business_id,booking_id,revision_id,requested_by,snapshot)
  values(p_business,p_booking,p_revision,p_actor,jsonb_build_object('bookingNumber',b.booking_number,'customerId',b.customer_id,
   'totalCents',b.total_cents,'taxCents',b.tax_cents,'discountCents',b.discount_cents,
   'paidCents',b.amount_paid_cents,'balanceCents',b.balance_due_cents,'subtotalCents',b.subtotal_cents,
   'deliveryCents',b.delivery_fee_cents,'pricingSnapshot',b.tax_snapshot,'items',items))
  on conflict(business_id,revision_id) do nothing;
 end if;
 return result;
end $$;
revoke all on function public.commit_jira136_with_confirmation(uuid,uuid,uuid,uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.commit_jira136_with_confirmation(uuid,uuid,uuid,uuid,uuid,boolean,text) to service_role;
commit;
