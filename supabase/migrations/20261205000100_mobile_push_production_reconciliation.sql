-- Bug #7 targeted production reconciliation.
-- This migration is intentionally independent of the historical migration ledger.
-- It is additive, tenant-neutral, and safe for the currently deployed worker.
set lock_timeout='2s';
set statement_timeout='10s';

do $$
begin
 if to_regclass('public.mobile_device_registrations') is null
    or to_regclass('public.inbound_message_push_outbox') is null
    or to_regclass('public.customer_messages') is null then
  raise exception 'Bug #7 precondition failed: required push tables are missing' using errcode='42P01';
 end if;
 if not exists(select 1 from pg_extension where extname='pgcrypto') then
  raise exception 'Bug #7 precondition failed: pgcrypto is required for trace IDs' using errcode='55000';
 end if;
end $$;

alter table public.inbound_message_push_outbox
 add column if not exists trace_id text;

-- Bounded batches avoid holding a long table lock while retaining all history.
do $$
declare v_rows integer;
begin
 loop
  update public.inbound_message_push_outbox o
  set trace_id=substr(encode(digest('servonas-mobile-push:'||o.message_id::text,'sha256'),'hex'),1,24)
  where o.id in (
   select id from public.inbound_message_push_outbox
   where trace_id is null order by created_at,id limit 500
  );
  get diagnostics v_rows=row_count;
  exit when v_rows=0;
 end loop;
end $$;

create or replace function public.enqueue_inbound_message_push_intents(p_business_id uuid,p_message_id uuid)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare v_count integer;
begin
 if not exists(select 1 from public.customer_messages m where m.business_id=p_business_id and m.id=p_message_id and m.direction='inbound') then
  raise exception 'Inbound message not found' using errcode='P0002';
 end if;
 insert into public.inbound_message_push_outbox(business_id,message_id,device_registration_id,trace_id)
 select p_business_id,p_message_id,d.id,substr(encode(digest('servonas-mobile-push:'||p_message_id::text,'sha256'),'hex'),1,24)
 from public.mobile_device_registrations d
 join public.employees e on e.business_id=d.business_id and e.auth_user_id=d.user_id and e.is_active
 join public.employee_mobile_notification_preferences p on p.business_id=e.business_id and p.employee_id=e.id and p.receive_incoming_text_notifications
 join public.business_members bm on bm.business_id=d.business_id and bm.user_id=d.user_id and bm.role in ('owner','admin','manager')
 where d.business_id=p_business_id and d.is_active and d.installation_id is not null
 on conflict(business_id,message_id,device_registration_id) do nothing;
 get diagnostics v_count=row_count;
 return v_count;
end;$$;

create or replace function public.reconcile_recent_inbound_message_push_intents(p_limit integer)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare v_count integer;
begin
 if p_limit<1 or p_limit>100 then raise exception 'Invalid reconciliation limit' using errcode='22023'; end if;
 with recent as (select m.business_id,m.id from public.customer_messages m where m.direction='inbound' and m.provider='twilio' and m.created_at>=now()-interval '10 minutes' order by m.created_at limit p_limit)
 insert into public.inbound_message_push_outbox(business_id,message_id,device_registration_id,trace_id)
 select r.business_id,r.id,d.id,substr(encode(digest('servonas-mobile-push:'||r.id::text,'sha256'),'hex'),1,24)
 from recent r
 join public.mobile_device_registrations d on d.business_id=r.business_id and d.is_active and d.installation_id is not null
 join public.employees e on e.business_id=d.business_id and e.auth_user_id=d.user_id and e.is_active
 join public.employee_mobile_notification_preferences p on p.business_id=e.business_id and p.employee_id=e.id and p.receive_incoming_text_notifications
 join public.business_members bm on bm.business_id=d.business_id and bm.user_id=d.user_id and bm.role in ('owner','admin','manager')
 on conflict(business_id,message_id,device_registration_id) do nothing;
 get diagnostics v_count=row_count;
 return v_count;
end;$$;

-- Only the trusted server worker may enqueue, claim, reconcile, begin, complete,
-- or quarantine. Device registration remains authenticated-user callable.
revoke all on function public.enqueue_inbound_message_push_intents(uuid,uuid) from public,anon,authenticated;
revoke all on function public.claim_inbound_message_push_outbox(integer,text) from public,anon,authenticated;
revoke all on function public.begin_inbound_message_push_submission(uuid,text,uuid) from public,anon,authenticated;
revoke all on function public.complete_inbound_message_push_submission(uuid,text,uuid,text,jsonb) from public,anon,authenticated;
revoke all on function public.quarantine_expired_inbound_message_push_submissions() from public,anon,authenticated;
revoke all on function public.reconcile_recent_inbound_message_push_intents(integer) from public,anon,authenticated;
grant execute on function public.enqueue_inbound_message_push_intents(uuid,uuid) to service_role;
grant execute on function public.claim_inbound_message_push_outbox(integer,text) to service_role;
grant execute on function public.begin_inbound_message_push_submission(uuid,text,uuid) to service_role;
grant execute on function public.complete_inbound_message_push_submission(uuid,text,uuid,text,jsonb) to service_role;
grant execute on function public.quarantine_expired_inbound_message_push_submissions() to service_role;
grant execute on function public.reconcile_recent_inbound_message_push_intents(integer) to service_role;

do $$
begin
 if exists(select 1 from public.inbound_message_push_outbox where trace_id is null) then
  raise exception 'Bug #7 postcondition failed: trace IDs remain null';
 end if;
 if has_function_privilege('anon','public.claim_inbound_message_push_outbox(integer,text)','execute')
    or has_function_privilege('authenticated','public.claim_inbound_message_push_outbox(integer,text)','execute') then
  raise exception 'Bug #7 postcondition failed: untrusted claim privilege remains';
 end if;
 if not has_function_privilege('service_role','public.claim_inbound_message_push_outbox(integer,text)','execute') then
  raise exception 'Bug #7 postcondition failed: service worker lost claim privilege';
 end if;
end $$;
