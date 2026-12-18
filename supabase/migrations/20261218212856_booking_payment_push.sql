begin;

-- Payment events share the existing delivery queue and activation controls.
-- Unlike confirmations, each increase in a booking's paid balance is an event.
alter table public.booking_confirmation_events
 alter column origin_id drop not null,
 add column payment_key text,
 drop constraint booking_confirmation_events_event_type_check,
 drop constraint booking_confirmation_events_source_check;
alter table public.booking_confirmation_events
 add constraint booking_confirmation_events_event_type_check
  check(event_type in ('booking_confirmed','booking_payment_received')),
 add constraint booking_confirmation_events_source_check
  check(source in ('customer','manual','system')),
 add constraint booking_payment_event_identity_check
  check(event_type<>'booking_payment_received' or (booking_id is not null and payment_key is not null));
drop index public.booking_confirmation_event_booking_key;
create unique index booking_confirmation_event_booking_key
 on public.booking_confirmation_events(business_id,booking_id,event_type)
 where booking_id is not null and event_type='booking_confirmed';
create unique index booking_payment_event_key
 on public.booking_confirmation_events(business_id,booking_id,payment_key)
 where event_type='booking_payment_received';

create function public.record_booking_payment_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare prior bigint:=0; collected bigint; active boolean; business_name text; stamp timestamptz:=clock_timestamp();
begin
 if tg_op='UPDATE' then prior:=coalesce(old.amount_paid_cents,0); end if;
 collected:=coalesce(new.amount_paid_cents,0);
 if collected<=prior then return new; end if;
 select enabled and activated_at<=stamp into active from booking_notification_control where singleton;
 select name into business_name from businesses where id=new.business_id;
 insert into booking_confirmation_events
  (business_id,origin_id,event_type,booking_id,source,confirmed_at,snapshot,state,payment_key)
 values(new.business_id,null,'booking_payment_received',new.id,'system',stamp,
  jsonb_build_object('notificationType','booking_payment_received','businessName',business_name,
   'bookingReference',new.booking_number,'amountCents',collected-prior,'currency','USD'),
  case when coalesce(active,false) then 'pending' else 'suppressed' end,collected::text)
 on conflict do nothing;
 return new;
end;$$;
revoke all on function public.record_booking_payment_push() from public,anon,authenticated;
create trigger record_booking_payment_push after insert or update of amount_paid_cents on public.bookings
 for each row execute function public.record_booking_payment_push();

notify pgrst,'reload schema';
commit;
