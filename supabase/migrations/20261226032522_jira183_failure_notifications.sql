begin;
-- No historical notifications. Activation is a separate release operation.
create table public.payment_failure_notification_control (
 singleton boolean primary key default true check(singleton),
 activated_at timestamptz
);
insert into public.payment_failure_notification_control(singleton) values(true);
create table public.payment_failure_incidents (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 attempt_id uuid not null, payment_id uuid not null, booking_id uuid not null, job_id uuid not null,
 verified_at timestamptz not null, occurred_at timestamptz, resolved_at timestamptz,
 unique(business_id,attempt_id), unique(business_id,id),
 foreign key(business_id,attempt_id) references public.payment_attempts(business_id,id),
 foreign key(business_id,payment_id) references public.payments(business_id,id)
);
create table public.payment_failure_deliveries (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null, incident_id uuid not null,
 channel text not null check(channel in ('push','sms')),
 recipient_id uuid, installation_id text,
 status text not null default 'pending' check(status in ('pending','submitting','accepted','suppressed','uncertain','rejected')),
 started_at timestamptz, finished_at timestamptz, outcome text, provider_reference text,
 foreign key(business_id,incident_id) references public.payment_failure_incidents(business_id,id),
 check((channel='sms' and recipient_id is null and installation_id is null) or
       (channel='push' and recipient_id is not null and installation_id is not null))
);
create unique index payment_failure_sms_once on public.payment_failure_deliveries(incident_id) where channel='sms';
create unique index payment_failure_push_once on public.payment_failure_deliveries(incident_id,installation_id) where channel='push';
create index payment_failure_pending on public.payment_failure_deliveries(status,id) where status='pending';
alter table public.payment_failure_notification_control enable row level security;
alter table public.payment_failure_incidents enable row level security;
alter table public.payment_failure_deliveries enable row level security;
revoke all on public.payment_failure_notification_control,public.payment_failure_incidents,public.payment_failure_deliveries from public,anon,authenticated;
grant select on public.payment_failure_notification_control,public.payment_failure_incidents,public.payment_failure_deliveries to service_role;

-- A financial recipient must be an active owner or administrator in this workspace.
create function public.payment_failure_recipient(p_business uuid,p_user uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(public.booking_notification_workspace_role(p_business,p_user) in ('owner','admin'),false)
$$;

create function public.record_payment_failure_incident()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare e automatic_payment_failure_evidence; incident uuid;
begin
 if new.reconciliation_evidence->>'classification' is distinct from 'decline'
  or new.reconciliation_evidence->>'source' is distinct from 'connected_account_retrieval'
  or new.reconciliation_evidence->>'provider_status' is distinct from 'canceled'
  or new.status not in ('failed','canceled') then return new; end if;
 select * into e from automatic_payment_failure_evidence
 where business_id=new.business_id and payment_id=new.payment_id and operation_id=new.id
 order by verified_at desc limit 1;
 if not found or e.booking_id is null or not exists(
  select 1 from bookings b where b.business_id=e.business_id and b.id=e.booking_id and b.job_id=e.job_id
 ) or (select count(*) from bookings b where b.business_id=e.business_id and b.job_id=e.job_id)<>1 then return new; end if;
 insert into payment_failure_incidents(business_id,attempt_id,payment_id,booking_id,job_id,verified_at,occurred_at,resolved_at)
 values(e.business_id,e.attempt_id,e.payment_id,e.booking_id,e.job_id,e.verified_at,e.occurred_at,
  case when exists(select 1 from bookings where business_id=e.business_id and id=e.booking_id and balance_due_cents<=0) then now() end)
 on conflict(business_id,attempt_id) do nothing returning id into incident;
 if incident is null then return new; end if;
 if exists(select 1 from payment_failure_incidents where id=incident and resolved_at is not null) then return new; end if;
 if not exists(select 1 from payment_failure_notification_control where activated_at is not null and activated_at<=e.verified_at) then return new; end if;
 insert into payment_failure_deliveries(business_id,incident_id,channel)
 values(e.business_id,incident,'sms');
 insert into payment_failure_deliveries(business_id,incident_id,channel,recipient_id,installation_id)
 select distinct on(d.installation_id) e.business_id,incident,'push',d.user_id,d.installation_id
 from mobile_device_registrations d where d.business_id=e.business_id and d.is_active
 and d.installation_id is not null and (d.expo_push_token like 'ExpoPushToken[%' or d.expo_push_token like 'ExponentPushToken[%')
 and not exists(select 1 from mobile_device_registrations newer where newer.business_id=d.business_id
  and newer.installation_id=d.installation_id and newer.is_active
  and (newer.updated_at,newer.id)>(d.updated_at,d.id))
 and public.payment_failure_recipient(e.business_id,d.user_id)
 order by d.installation_id,d.updated_at desc,d.id desc;
 return new;
end;$$;
create trigger record_payment_failure_incident after update of reconciliation_evidence on public.completed_job_payment_operations
 for each row execute function public.record_payment_failure_incident();

create function public.resolve_payment_failure_incidents()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if coalesce(new.balance_due_cents,0)<=0 and new.balance_due_cents is not null then
  update payment_failure_incidents set resolved_at=coalesce(resolved_at,now())
  where business_id=new.business_id and booking_id=new.id and resolved_at is null;
 end if;
 return new;
end;$$;
create trigger resolve_payment_failure_incidents after update of balance_due_cents on public.bookings
 for each row execute function public.resolve_payment_failure_incidents();

-- A started submission is never reclaimed for sending after an ambiguous outcome.
create function public.claim_payment_failure_deliveries(p_limit integer)
returns setof public.payment_failure_deliveries language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_limit not between 1 and 50 then raise exception 'Invalid limit'; end if;
 update payment_failure_deliveries set status='uncertain',outcome='submission_interrupted',finished_at=now()
 where status='submitting' and started_at<now()-interval '5 minutes';
 if not exists(select 1 from payment_failure_notification_control where activated_at is not null and activated_at<=now()) then return; end if;
 return query with picked as (
  select id from payment_failure_deliveries where status='pending'
  order by id limit p_limit for update skip locked
 ) update payment_failure_deliveries d set status='submitting',started_at=now()
 from picked where d.id=picked.id returning d.*;
end;$$;

create function public.payment_failure_delivery_context(p_id uuid)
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
create function public.finish_payment_failure_delivery(p_id uuid,p_status text,p_outcome text,p_reference text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_status not in ('accepted','suppressed','uncertain','rejected') then raise exception 'Invalid status'; end if;
 update payment_failure_deliveries set status=p_status,outcome=p_outcome,provider_reference=p_reference,finished_at=now()
 where id=p_id and status='submitting';
 return found;
end;$$;
create function public.payment_failure_summary(p_business uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 with active as (
  select distinct b.id,b.balance_due_cents from payment_failure_incidents i
  join bookings b on b.business_id=i.business_id and b.id=i.booking_id
  where i.business_id=p_business and i.resolved_at is null and b.balance_due_cents>0
 )
 select jsonb_build_object('bookings',count(*),'balanceCents',coalesce(sum(balance_due_cents),0)) from active
$$;
-- Native clients use their own authenticated session. The function checks
-- current workspace authority before reading any protected financial rows.
create function public.mobile_payment_failure_dashboard(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if auth.uid() is null or (public.booking_notification_workspace_role(p_business,auth.uid()) in ('owner','admin')) is not true then
  raise exception 'Financial access required' using errcode='42501';
 end if;
 with failures as (
  select i.booking_id,i.job_id,i.verified_at,coalesce(i.occurred_at,i.verified_at) as display_at,b.booking_number,b.balance_due_cents,e.decline_code,e.error_code
  from payment_failure_incidents i join bookings b on b.business_id=i.business_id and b.id=i.booking_id
  join automatic_payment_failure_evidence e on e.business_id=i.business_id and e.attempt_id=i.attempt_id
  where i.business_id=p_business and i.resolved_at is null and b.balance_due_cents>0
  order by i.verified_at desc limit 50
 ), pending as (
  select job_id,status from completed_job_payment_operations where business_id=p_business
   and status in ('quarantined','processing','requires_action') order by updated_at desc limit 50
 )
 select jsonb_build_object('summary',payment_failure_summary(p_business),
  'failures',coalesce((select jsonb_agg(jsonb_build_object('bookingId',booking_id,'jobId',job_id,
   'reference',booking_number::text,'balanceCents',balance_due_cents,'verifiedAt',display_at,
   'reason',case when decline_code='insufficient_funds' then 'Insufficient funds'
    when decline_code='expired_card' or error_code='expired_card' then 'Expired card'
    when error_code in ('payment_method_invalid','invalid_payment_method') then 'Invalid payment method'
    when decline_code ~ '^[a-z0-9_]{1,60}$' then initcap(replace(decline_code,'_',' '))
    else 'Payment declined' end) order by verified_at desc) from failures),'[]'::jsonb),
  'uncertain',coalesce((select jsonb_agg(jsonb_build_object('jobId',job_id,'status',status)) from pending),'[]'::jsonb))
 into result;
 return result;
end;$$;
revoke all on function public.mobile_payment_failure_dashboard(uuid) from public,anon;
grant execute on function public.mobile_payment_failure_dashboard(uuid) to authenticated;
revoke all on function public.payment_failure_summary(uuid) from public,anon,authenticated;
grant execute on function public.payment_failure_summary(uuid) to service_role;
revoke all on function public.payment_failure_recipient(uuid,uuid),public.record_payment_failure_incident(),
 public.resolve_payment_failure_incidents(),public.claim_payment_failure_deliveries(integer),
 public.payment_failure_delivery_context(uuid),public.finish_payment_failure_delivery(uuid,text,text,text)
 from public,anon,authenticated;
grant execute on function public.claim_payment_failure_deliveries(integer),public.payment_failure_delivery_context(uuid),
 public.finish_payment_failure_delivery(uuid,text,text,text) to service_role;
commit;
