-- Staff-only hold changes retain the customer's existing bearer tokens.
create function public.extend_assisted_booking_hold(p_business uuid,p_job uuid,p_actor uuid,p_deadline timestamptz)
returns boolean language plpgsql security invoker set search_path=public as $$
declare b public.bookings;
begin
 perform public.lock_booking_financial_operations(p_business,(select id from public.bookings where business_id=p_business and job_id=p_job));
 select * into b from public.bookings where business_id=p_business and job_id=p_job for update;
 if not found or b.status not in ('pending_payment','expired') or coalesce(b.amount_paid_cents,0)<>0
  or coalesce(b.deposit_cents,0)<=0 or b.payment_reconciliation_status is distinct from 'clear'
  then raise exception 'This booking requires payment review before extending the hold.'; end if;
 if p_deadline is null or p_deadline<=now() or b.rental_ends_at is null or p_deadline>b.rental_ends_at
  then raise exception 'Choose a future expiry within the rental period.'; end if;
 if b.status='pending_payment' and not b.payment_request_never_expires
  and b.payment_request_expires_at is not null and p_deadline<b.payment_request_expires_at
  then raise exception 'The new expiry cannot shorten the existing hold.'; end if;
 if exists(select 1 from public.payments where business_id=p_business and (booking_id=b.id or job_id=p_job)
   and status in ('pending','processing','requires_action','succeeded','partially_refunded','refunded'))
  or exists(select 1 from public.completed_job_payment_operations where business_id=p_business and job_id=p_job
   and status in ('quarantined','ready','provider_pending','processing','requires_action'))
  then raise exception 'A payment is in progress or requires review.'; end if;
 if not exists(select 1 from public.booking_manage_tokens where business_id=p_business and booking_id=b.id and revoked_at is null)
  then raise exception 'No existing manage booking link is available.'; end if;
 if b.status='expired' then perform public.revive_expired_assisted_booking(p_business,p_job,p_actor); end if;
 update public.bookings set payment_request_expires_at=p_deadline,payment_request_never_expires=false where id=b.id and business_id=p_business;
 update public.booking_manage_tokens set expires_at=p_deadline where booking_id=b.id and business_id=p_business
  and revoked_at is null and expires_at is not null;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,new_values)
 values(b.id,p_business,'staff','payment_request_hold_extended',jsonb_build_object('actor_user_id',p_actor,'expires_at',p_deadline));
 return true;
end $$;
revoke all on function public.extend_assisted_booking_hold(uuid,uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.extend_assisted_booking_hold(uuid,uuid,uuid,timestamptz) to service_role;
notify pgrst,'reload schema';
