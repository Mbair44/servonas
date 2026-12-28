begin;
alter table public.business_notification_preferences add column if not exists failed_payment_push_enabled boolean not null default true;
create or replace function public.payment_failure_delivery_context(p_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d payment_failure_deliveries; i payment_failure_incidents; b bookings; device mobile_device_registrations; ev automatic_payment_failure_evidence; business businesses;
begin
 if not exists(select 1 from payment_failure_notification_control where activated_at is not null and activated_at<=now()) then return null; end if;
 select * into d from payment_failure_deliveries where id=p_id and status='submitting';
 if not found then return null; end if;
 select * into i from payment_failure_incidents where id=d.incident_id and business_id=d.business_id;
 select * into b from bookings where id=i.booking_id and business_id=i.business_id and job_id=i.job_id;
 select * into business from businesses where id=i.business_id and not is_deleted;
 select * into ev from automatic_payment_failure_evidence where business_id=i.business_id and attempt_id=i.attempt_id;
 if b.id is null or business.id is null or i.resolved_at is not null or coalesce(b.balance_due_cents,0)<=0 or ev.attempt_id is null then return null; end if;
 if d.channel='push' then
  if exists(select 1 from public.business_notification_preferences p where p.business_id=d.business_id and p.failed_payment_push_enabled=false) then return null; end if;
  if not public.payment_failure_recipient(d.business_id,d.recipient_id) then return null; end if;
  select * into device from mobile_device_registrations where business_id=d.business_id
   and user_id=d.recipient_id and installation_id=d.installation_id and is_active
   and not exists(select 1 from mobile_device_registrations newer where newer.business_id=d.business_id
    and newer.installation_id=d.installation_id and newer.is_active
    and (newer.updated_at,newer.id)>(mobile_device_registrations.updated_at,mobile_device_registrations.id))
  order by updated_at desc,id desc limit 1;
  if device.id is null then return null; end if;
 end if;
 return jsonb_build_object('businessId',i.business_id,'bookingId',b.id,'jobId',i.job_id,
  'bookingNumber',b.booking_number,'jobNumber',(select job_number from jobs where business_id=i.business_id and id=i.job_id),'customerId',b.customer_id,'customerFirstName',(select first_name from customers where business_id=b.business_id and id=b.customer_id),'balanceCents',b.balance_due_cents,
  'businessName',business.name,'declineCode',ev.decline_code,'errorCode',ev.error_code,
  'token',device.expo_push_token,'privacy',coalesce((select privacy_mode from booking_notification_settings
   where business_id=d.business_id and user_id=d.recipient_id),false));
end;$$;
notify pgrst,'reload schema';
commit;
