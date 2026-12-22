begin;

-- Financial transactions record lightweight intents. Delivery/outbox work is
-- projected independently by the scheduled worker.
create table public.platform_billing_notice_intents (
 event_key text primary key, business_id uuid not null references public.businesses(id) on delete restrict,
 kind text not null, audience text not null check(audience in ('customer','admin')),
 effective_at timestamptz, created_at timestamptz not null default now(), projected_at timestamptz
);
alter table public.platform_billing_notice_intents enable row level security;
revoke all on public.platform_billing_notice_intents from public,anon,authenticated,service_role;

create or replace function public.p0_queue_billing_notice(b uuid,k text,kind text,audience text,at_time timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
 insert into public.platform_billing_notice_intents(event_key,business_id,kind,audience,effective_at)
 values(k,b,$3,$4,at_time) on conflict(event_key) do nothing;
exception when others then
 -- Financial writes must never depend on notification infrastructure.
 -- The worker reconstructs eligible notices from authoritative billing state.
 raise warning 'Billing notice intent unavailable (SQLSTATE %)',sqlstate;
end $$;
revoke all on function public.p0_queue_billing_notice(uuid,text,text,text,timestamptz) from public,anon,authenticated,service_role;

-- Keep transition events on the authoritative subscription row until they
-- have been durably copied. No outbox insertion is performed by financial triggers.
alter table public.business_platform_subscriptions
 add column billing_notice_events jsonb not null default '{}'::jsonb;
create function public.p0_append_billing_notice(events jsonb,k text,kind text,audience text,at_time timestamptz)
returns jsonb language sql stable set search_path='' as $$
 select case when coalesce(events,'{}'::jsonb) ? k then events else
  jsonb_set(coalesce(events,'{}'::jsonb),array[k],jsonb_build_object('kind',kind,'audience',audience,'at',at_time),true) end;
$$;
revoke all on function public.p0_append_billing_notice(jsonb,text,text,text,timestamptz) from public,anon,authenticated,service_role;

create or replace function public.p0_subscription_notice_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
declare prefix text;
begin
 if tg_op='INSERT' then
  if new.status='past_due' then new.billing_failure_started_at:=now(); end if;
  return new;
 end if;
 if new.status='past_due' and old.status is distinct from 'past_due' then new.billing_failure_started_at:=now();
 elsif new.status in ('active','trialing','canceled') then new.billing_failure_started_at:=null; end if;
 prefix:=coalesce(new.stripe_subscription_id,'none');
 if new.stripe_subscription_id is null then return new; end if;
 if new.status='trialing' and old.status is distinct from 'trialing' then
  new.billing_notice_events:=public.p0_append_billing_notice(new.billing_notice_events,prefix||':trial-start','trial_started','customer',new.trial_ends_at);
 end if;
 if new.status='past_due' and old.status is distinct from 'past_due' then
  new.billing_notice_events:=public.p0_append_billing_notice(new.billing_notice_events,prefix||':failed:'||new.billing_failure_started_at::text,'payment_failed','customer',new.billing_failure_started_at);
  new.billing_notice_events:=public.p0_append_billing_notice(new.billing_notice_events,prefix||':admin-failed:'||new.billing_failure_started_at::text,'payment_failed','admin',new.billing_failure_started_at);
 end if;
 if new.cancel_at_period_end and not old.cancel_at_period_end then
  new.billing_notice_events:=public.p0_append_billing_notice(new.billing_notice_events,prefix||':cancel:'||coalesce(new.current_period_ends_at::text,new.reconciliation_version::text),'cancel_requested','customer',new.current_period_ends_at);
 end if;
 if new.status='canceled' and old.status is distinct from 'canceled' then
  new.billing_notice_events:=public.p0_append_billing_notice(new.billing_notice_events,prefix||':ended','subscription_ended','customer',now());
  new.billing_notice_events:=public.p0_append_billing_notice(new.billing_notice_events,prefix||':admin-ended','subscription_ended','admin',now());
 end if;
 if old.plan_key is not null and new.plan_key is distinct from old.plan_key and new.status in ('active','trialing') then
  new.billing_notice_events:=public.p0_append_billing_notice(new.billing_notice_events,prefix||':plan:'||new.reconciliation_version::text,'plan_changed','customer',new.current_period_ends_at);
 end if;
 return new;
end $$;
-- Other financial sources also retain their transitions on the subscription
-- until projection succeeds. Missing subscriptions can be reconstructed from
-- their durable invoice or scheduled-change records.
create function public.p0_record_subscription_notice(b uuid,k text,kind text,audience text,at_time timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
 update public.business_platform_subscriptions
 set billing_notice_events=public.p0_append_billing_notice(billing_notice_events,k,kind,audience,at_time)
 where business_id=b;
 if not found then perform public.p0_queue_billing_notice(b,k,kind,audience,at_time); end if;
end $$;
revoke all on function public.p0_record_subscription_notice(uuid,text,text,text,timestamptz) from public,anon,authenticated,service_role;
create or replace function public.p0_collection_notice_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform public.p0_record_subscription_notice(new.business_id,new.stripe_invoice_id||':paid','payment_succeeded','customer',new.paid_at);
 if not exists(select 1 from public.platform_subscription_collections where business_id=new.business_id and stripe_invoice_id<>new.stripe_invoice_id) then
  perform public.p0_record_subscription_notice(new.business_id,new.business_id::text||':first-paid','new_subscription','admin',new.paid_at);
 end if;
 return new;
end $$;
create or replace function public.p0_scheduled_change_notice() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform public.p0_record_subscription_notice(new.business_id,new.schedule_id||':scheduled','downgrade_scheduled','customer',new.effective_at);
 return new;
end $$;
alter table public.platform_billing_notifications
 drop constraint platform_billing_notifications_status_check,
 add constraint platform_billing_notifications_status_check check(status in ('pending','sending','sent','review','canceled')),
 add column provider_message_id text,
 add column first_send_started_at timestamptz,
 add column provider_status text,
 add column provider_status_at timestamptz;
create unique index platform_billing_message_id_unique on public.platform_billing_notifications(provider_message_id)
 where provider_message_id is not null;

create table public.platform_billing_delivery_events (
 provider_event_id text primary key, message_id text not null, event_type text not null,
 occurred_at timestamptz not null, received_at timestamptz not null default now()
);
create index platform_billing_delivery_message on public.platform_billing_delivery_events(message_id,occurred_at);
alter table public.platform_billing_delivery_events enable row level security;
revoke all on public.platform_billing_delivery_events from public,anon,authenticated,service_role;

-- Recover currently relevant state if intent insertion failed. Invoice records
-- are durable and retain payment history. Event keys match the original triggers.
create function public.p0_recover_billing_notice_intents(p_since timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare s record; x record; prefix text; item record;
begin
 -- Copy saved transitions before reconstructing any missing current-state notices.
 for s in select * from public.business_platform_subscriptions where billing_notice_events<>'{}'::jsonb
  for update skip locked loop
  for item in select key,value from jsonb_each(s.billing_notice_events) loop
   perform public.p0_queue_billing_notice(s.business_id,item.key,item.value->>'kind',
    item.value->>'audience',(item.value->>'at')::timestamptz);
   if exists(select 1 from public.platform_billing_notice_intents where event_key=item.key)
    or exists(select 1 from public.platform_billing_notifications where event_key=item.key) then
    update public.business_platform_subscriptions set billing_notice_events=billing_notice_events-item.key
     where business_id=s.business_id;
   end if;
  end loop;
 end loop;
 for s in select * from public.business_platform_subscriptions where stripe_subscription_id is not null and updated_at>=p_since loop
  prefix:=s.stripe_subscription_id;
  if s.status='trialing' then
   perform public.p0_queue_billing_notice(s.business_id,prefix||':trial-start','trial_started','customer',s.trial_ends_at);
  end if;
  if s.status='past_due' and s.billing_failure_started_at is not null then
   perform public.p0_queue_billing_notice(s.business_id,prefix||':failed:'||s.billing_failure_started_at::text,'payment_failed','customer',s.billing_failure_started_at);
   perform public.p0_queue_billing_notice(s.business_id,prefix||':admin-failed:'||s.billing_failure_started_at::text,'payment_failed','admin',s.billing_failure_started_at);
  end if;
  if s.cancel_at_period_end then
   perform public.p0_queue_billing_notice(s.business_id,prefix||':cancel:'||coalesce(s.current_period_ends_at::text,s.reconciliation_version::text),'cancel_requested','customer',s.current_period_ends_at);
  end if;
  if s.status='canceled' then
   perform public.p0_queue_billing_notice(s.business_id,prefix||':ended','subscription_ended','customer',coalesce(s.current_period_ends_at,now()));
   perform public.p0_queue_billing_notice(s.business_id,prefix||':admin-ended','subscription_ended','admin',coalesce(s.current_period_ends_at,now()));
  end if;
 end loop;
 for x in select * from public.platform_subscription_collections where observed_at>=p_since loop
  perform public.p0_queue_billing_notice(x.business_id,x.stripe_invoice_id||':paid','payment_succeeded','customer',x.paid_at);
  if not exists(select 1 from public.platform_subscription_collections y where y.business_id=x.business_id
   and (y.paid_at,y.stripe_invoice_id)<(x.paid_at,x.stripe_invoice_id)) then
   perform public.p0_queue_billing_notice(x.business_id,x.business_id::text||':first-paid','new_subscription','admin',x.paid_at);
  end if;
 end loop;
 for x in select * from public.platform_subscription_scheduled_changes where updated_at>=p_since loop
  perform public.p0_queue_billing_notice(x.business_id,x.schedule_id||':scheduled','downgrade_scheduled','customer',x.effective_at);
 end loop;
 perform public.p0_enqueue_billing_reminders();
end $$;
revoke all on function public.p0_recover_billing_notice_intents(timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.p0_recover_billing_notice_intents(timestamptz) to service_role;

create function public.p0_project_billing_notice_intents() returns integer
language plpgsql security definer set search_path='' as $$
declare n record; total integer:=0;
begin
 for n in select * from public.platform_billing_notice_intents where projected_at is null
  order by created_at for update skip locked limit 200 loop
  begin
   insert into public.platform_billing_notifications(business_id,event_key,kind,audience,effective_at,created_at)
   values(n.business_id,n.event_key,n.kind,n.audience,n.effective_at,n.created_at) on conflict(event_key) do nothing;
   update public.platform_billing_notice_intents set projected_at=now() where event_key=n.event_key;
   total:=total+1;
  exception when others then
   raise warning 'Billing notice projection unavailable (SQLSTATE %)',sqlstate;
  end;
 end loop;
 return total;
end $$;
revoke all on function public.p0_project_billing_notice_intents() from public,anon,authenticated,service_role;
grant execute on function public.p0_project_billing_notice_intents() to service_role;

-- Current-state checks apply to reminders, not immutable payment/cancellation
-- receipts. A later reminder supersedes earlier reminders in the same cycle.
create function public.p0_billing_notice_eligible(n public.platform_billing_notifications) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare s public.business_platform_subscriptions; c public.platform_access_controls;
begin
 select * into s from public.business_platform_subscriptions where business_id=n.business_id;
 if n.kind='trial_ending' then
  return coalesce(s.status='trialing' and s.trial_ends_at=n.effective_at and s.trial_ends_at>now()
   and (right(n.event_key,2)<>':7' or s.trial_ends_at>now()+interval '1 day'),false);
 elsif n.kind='payment_failed' then
  return coalesce(s.status='past_due' and s.billing_failure_started_at=n.effective_at,false);
 elsif n.kind='payment_reminder' then
  return coalesce(s.status='past_due' and s.billing_failure_started_at+interval '7 days'=n.effective_at
   and now()<n.effective_at and (right(n.event_key,2)<>':3' or now()<s.billing_failure_started_at+interval '6 days'),false);
 elsif n.kind='grace_ended' then
  return coalesce(s.status='past_due' and s.billing_failure_started_at+interval '7 days'=n.effective_at and now()>=n.effective_at,false);
 elsif n.kind='complimentary_ending' then
  select * into c from public.platform_access_controls where business_id=n.business_id;
  return coalesce(c.grant_plan is not null and c.grant_ends_at=n.effective_at and c.grant_ends_at>now()
   and (right(n.event_key,2)<>':7' or c.grant_ends_at>now()+interval '1 day'),false);
 elsif n.kind='downgrade_scheduled' then
  return exists(select 1 from public.platform_subscription_scheduled_changes x
   where x.business_id=n.business_id and x.schedule_id||':scheduled'=n.event_key);
 end if;
 return true;
end $$;
revoke all on function public.p0_billing_notice_eligible(public.platform_billing_notifications) from public,anon,authenticated,service_role;

create or replace function public.p0_claim_billing_notices(p_since timestamptz,p_limit integer default 25)
returns table(id uuid,token uuid,kind text,audience text,effective_at timestamptz,recipient text)
language plpgsql security definer set search_path='' as $$
begin
 if p_since is null then raise exception 'Notification start required'; end if;
 update public.platform_billing_notifications n set status='canceled',claim_token=null
 where n.created_at>=p_since and (n.status='pending' or (n.status='sending' and n.claimed_at<now()-interval '10 minutes'))
  and n.kind in ('trial_ending','payment_failed','payment_reminder','grace_ended','complimentary_ending','downgrade_scheduled')
  and not public.p0_billing_notice_eligible(n);
 return query with picked as (
  select n.id from public.platform_billing_notifications n where n.created_at>=p_since and n.next_attempt_at<=now()
   and (n.status='pending' or (n.status='sending' and n.claimed_at<now()-interval '10 minutes'))
   and n.attempts<8 order by n.created_at for update skip locked limit least(greatest(p_limit,1),100)
 ), claimed as (
  update public.platform_billing_notifications n set status='sending',claim_token=gen_random_uuid(),claimed_at=now(),attempts=n.attempts+1
   from picked where n.id=picked.id returning n.*
 ) select n.id,n.claim_token,n.kind,n.audience,n.effective_at,
  case when n.audience='customer' then u.email::text else null::text end
 from claimed n join public.businesses b on b.id=n.business_id
 left join auth.users u on u.id=b.owner_user_id and u.email_confirmed_at is not null;
end $$;

-- Called immediately before provider I/O. A stable provider idempotency key
-- protects retries; uncertain sends beyond the provider's 24-hour window
-- require review rather than risking a duplicate.
create function public.p0_prepare_billing_notice(p_id uuid,p_token uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare n public.platform_billing_notifications;
begin
 select * into n from public.platform_billing_notifications where id=p_id;
 if not found then return false; end if;
 -- Wait for concurrent billing/control changes before checking eligibility.
 perform 1 from public.business_platform_subscriptions where business_id=n.business_id for share;
 perform 1 from public.platform_access_controls where business_id=n.business_id for share;
 select * into n from public.platform_billing_notifications where id=p_id for update;
 if not found or n.status<>'sending' or n.claim_token is distinct from p_token then return false; end if;
 if not public.p0_billing_notice_eligible(n) then
  update public.platform_billing_notifications set status='canceled',claim_token=null where id=p_id; return false;
 end if;
 if n.first_send_started_at is not null and n.first_send_started_at<now()-interval '23 hours' then
  update public.platform_billing_notifications set status='review',claim_token=null where id=p_id; return false;
 end if;
 update public.platform_billing_notifications set first_send_started_at=coalesce(first_send_started_at,now()) where id=p_id;
 return true;
end $$;
revoke all on function public.p0_prepare_billing_notice(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.p0_prepare_billing_notice(uuid,uuid) to service_role;

create function public.p0_complete_billing_notice(p_id uuid,p_token uuid,p_message_id text) returns void
language plpgsql security definer set search_path='' as $$
declare n public.platform_billing_notifications; latest record;
begin
 if nullif(btrim(p_message_id),'') is not null then
  perform pg_advisory_xact_lock(hashtextextended(p_message_id,7102));
 end if;
 select * into n from public.platform_billing_notifications where id=p_id for update;
 if not found or n.status<>'sending' or n.claim_token is distinct from p_token then return; end if;
 if nullif(btrim(p_message_id),'') is null then
  update public.platform_billing_notifications set status=case when attempts>=8 then 'review' else 'pending' end,
   claim_token=null,next_attempt_at=now()+interval '15 minutes' where id=p_id; return;
 end if;
 select event_type,occurred_at into latest from public.platform_billing_delivery_events
  where message_id=p_message_id order by occurred_at desc,provider_event_id desc limit 1;
 update public.platform_billing_notifications set status='sent',sent_at=now(),claim_token=null,
  provider_message_id=p_message_id,provider_status=coalesce(latest.event_type,'email.sent'),
  provider_status_at=latest.occurred_at where id=p_id;
end $$;
revoke all on function public.p0_complete_billing_notice(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.p0_complete_billing_notice(uuid,uuid,text) to service_role;
-- Disable the old completion RPC so no caller can bypass delivery tracking.
revoke all on function public.p0_finish_billing_notice(uuid,uuid,boolean) from public,anon,authenticated,service_role;

create function public.p0_record_billing_delivery_event(p_event_id text,p_message_id text,p_type text,p_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_event_id is null or p_message_id is null or p_at is null or
  p_type not in ('email.sent','email.delivered','email.delivery_delayed','email.bounced','email.failed','email.complained','email.suppressed')
 then raise exception 'Invalid delivery event'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_message_id,7102));
 insert into public.platform_billing_delivery_events(provider_event_id,message_id,event_type,occurred_at)
 values(p_event_id,p_message_id,p_type,p_at) on conflict(provider_event_id) do nothing;
 if not found then return; end if;
 update public.platform_billing_notifications set provider_status=p_type,provider_status_at=p_at
 where provider_message_id=p_message_id and (provider_status_at is null or provider_status_at<p_at);
end $$;
revoke all on function public.p0_record_billing_delivery_event(text,text,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.p0_record_billing_delivery_event(text,text,text,timestamptz) to service_role;

create function public.platform_admin_billing_delivery_history(p_business uuid) returns setof jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if public.platform_admin_entitlement_verified() is not true then raise exception 'Platform administrator required' using errcode='42501'; end if;
 return query select jsonb_build_object('kind',kind,'status',status,'providerStatus',provider_status,
  'createdAt',created_at,'statusAt',provider_status_at)
 from public.platform_billing_notifications where business_id=p_business order by created_at desc limit 30;
end $$;
revoke all on function public.platform_admin_billing_delivery_history(uuid) from public,anon,authenticated,service_role;
grant execute on function public.platform_admin_billing_delivery_history(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
