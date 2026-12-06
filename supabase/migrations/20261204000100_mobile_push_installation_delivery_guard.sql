-- Older app versions created active registrations without a stable installation
-- identity.  Those rows cannot be distinguished from obsolete tokens for the
-- same physical device, so selecting them alongside installation-aware rows
-- can fan a single message out to stale tokens.  Retain the records for audit
-- and upgrade recovery, but only deliver to registrations that have identified
-- their physical installation.
--
-- A current app re-registers its existing Expo token with installation_id, so
-- an upgrade restores that device without collapsing other phones or tablets.
-- Remove the obsolete two-argument overload.  Keeping it beside the optional
-- third argument makes an unqualified legacy call ambiguous in PostgreSQL.
drop function if exists public.register_mobile_device(uuid,text);

create or replace function public.enqueue_inbound_message_push_intents(p_business_id uuid,p_message_id uuid)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare v_count integer;
begin
 if not exists(select 1 from public.customer_messages m where m.business_id=p_business_id and m.id=p_message_id and m.direction='inbound') then
  raise exception 'Inbound message not found' using errcode='P0002';
 end if;
 insert into public.inbound_message_push_outbox(business_id,message_id,device_registration_id,trace_id)
 select p_business_id,p_message_id,d.id,md5(p_message_id::text)
 from public.mobile_device_registrations d
 join public.employees e on e.business_id=d.business_id and e.auth_user_id=d.user_id and e.is_active
 join public.employee_mobile_notification_preferences p on p.business_id=e.business_id and p.employee_id=e.id and p.receive_incoming_text_notifications
 join public.business_members bm on bm.business_id=d.business_id and bm.user_id=d.user_id and bm.role in ('owner','admin','manager')
 where d.business_id=p_business_id and d.is_active and d.installation_id is not null
 on conflict(business_id,message_id,device_registration_id) do nothing;
 get diagnostics v_count=row_count;
 return v_count;
end;$$;
revoke all on function public.enqueue_inbound_message_push_intents(uuid,uuid) from public;
grant execute on function public.enqueue_inbound_message_push_intents(uuid,uuid) to service_role;

create or replace function public.reconcile_recent_inbound_message_push_intents(p_limit integer)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare v_count integer;
begin
 if p_limit<1 or p_limit>100 then raise exception 'Invalid reconciliation limit' using errcode='22023'; end if;
 with recent as (select m.business_id,m.id from public.customer_messages m where m.direction='inbound' and m.provider='twilio' and m.created_at>=now()-interval '10 minutes' order by m.created_at limit p_limit)
 insert into public.inbound_message_push_outbox(business_id,message_id,device_registration_id,trace_id)
 select r.business_id,r.id,d.id,md5(r.id::text) from recent r
 join public.mobile_device_registrations d on d.business_id=r.business_id and d.is_active and d.installation_id is not null
 join public.employees e on e.business_id=d.business_id and e.auth_user_id=d.user_id and e.is_active
 join public.employee_mobile_notification_preferences p on p.business_id=e.business_id and p.employee_id=e.id and p.receive_incoming_text_notifications
 join public.business_members bm on bm.business_id=d.business_id and bm.user_id=d.user_id and bm.role in ('owner','admin','manager')
 on conflict(business_id,message_id,device_registration_id) do nothing;
 get diagnostics v_count=row_count;
 return v_count;
end;$$;
revoke all on function public.reconcile_recent_inbound_message_push_intents(integer) from public;
grant execute on function public.reconcile_recent_inbound_message_push_intents(integer) to service_role;
