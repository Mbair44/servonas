-- #93 stores per-employee push choices. Only incoming customer messages are
-- currently dispatched; the other switches are reserved for #88 event work.
alter table public.employee_mobile_notification_preferences
  add column if not exists receive_new_booking_notifications boolean not null default true,
  add column if not exists receive_successful_payment_notifications boolean not null default true,
  add column if not exists receive_missed_call_notifications boolean not null default true,
  add column if not exists receive_job_assignment_notifications boolean not null default true,
  add column if not exists receive_booking_change_notifications boolean not null default true;

create or replace function public.set_employee_mobile_notification_preferences(
 p_business_id uuid,p_employee_id uuid,
 p_receive_incoming_text_notifications boolean,
 p_receive_new_booking_notifications boolean,
 p_receive_successful_payment_notifications boolean,
 p_receive_missed_call_notifications boolean,
 p_receive_job_assignment_notifications boolean,
 p_receive_booking_change_notifications boolean
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or not public.has_business_role(p_business_id,array['owner','admin']) then
  raise exception 'Permission denied' using errcode='42501';
 end if;
 if not exists(select 1 from public.employees e where e.business_id=p_business_id and e.id=p_employee_id and e.is_active) then
  raise exception 'Employee not found or inactive' using errcode='P0002';
 end if;
 if p_receive_incoming_text_notifications and not exists(select 1 from public.employees e where e.business_id=p_business_id and e.id=p_employee_id and e.auth_user_id is not null) then
  raise exception 'An authenticated employee account is required' using errcode='22023';
 end if;
 insert into public.employee_mobile_notification_preferences(
  business_id,employee_id,receive_incoming_text_notifications,receive_new_booking_notifications,
  receive_successful_payment_notifications,receive_missed_call_notifications,
  receive_job_assignment_notifications,receive_booking_change_notifications,updated_at,updated_by
 ) values(
  p_business_id,p_employee_id,p_receive_incoming_text_notifications,p_receive_new_booking_notifications,
  p_receive_successful_payment_notifications,p_receive_missed_call_notifications,
  p_receive_job_assignment_notifications,p_receive_booking_change_notifications,now(),auth.uid()
 ) on conflict(business_id,employee_id) do update set
  receive_incoming_text_notifications=excluded.receive_incoming_text_notifications,
  receive_new_booking_notifications=excluded.receive_new_booking_notifications,
  receive_successful_payment_notifications=excluded.receive_successful_payment_notifications,
  receive_missed_call_notifications=excluded.receive_missed_call_notifications,
  receive_job_assignment_notifications=excluded.receive_job_assignment_notifications,
  receive_booking_change_notifications=excluded.receive_booking_change_notifications,
  updated_at=excluded.updated_at,updated_by=excluded.updated_by;
end;$$;
revoke all on function public.set_employee_mobile_notification_preferences(uuid,uuid,boolean,boolean,boolean,boolean,boolean,boolean) from public;
grant execute on function public.set_employee_mobile_notification_preferences(uuid,uuid,boolean,boolean,boolean,boolean,boolean,boolean) to authenticated;

-- Both the immediate webhook enqueue and scheduled reconciliation use this
-- same preference gate. Delivery leases, dedupe keys, and shutdown controls
-- remain owned by the existing #7/#76 functions.
create or replace function public.mobile_push_preference_enabled(p_business_id uuid,p_user_id uuid,p_event text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select case when p_event='incoming_customer_message' then exists(
  select 1 from public.employees e
  join public.employee_mobile_notification_preferences p on p.business_id=e.business_id and p.employee_id=e.id
  join public.business_members bm on bm.business_id=e.business_id and bm.user_id=e.auth_user_id and bm.role in ('owner','admin','manager')
  where e.business_id=p_business_id and e.auth_user_id=p_user_id and e.is_active and p.receive_incoming_text_notifications
 ) else false end;
$$;
revoke all on function public.mobile_push_preference_enabled(uuid,uuid,text) from public;
grant execute on function public.mobile_push_preference_enabled(uuid,uuid,text) to service_role;
