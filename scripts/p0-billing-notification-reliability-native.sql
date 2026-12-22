\set ON_ERROR_STOP on
create schema p0_notice_test;
create table p0_notice_test.assertions(label text primary key);
create function p0_notice_test.ok(value boolean,label text) returns void language plpgsql as $$
begin
 if value is not true then raise exception 'Assertion failed: %',label; end if;
 insert into p0_notice_test.assertions values(label);
end $$;

insert into auth.users(id,email,email_confirmed_at) values
 ('a0000000-0000-4000-8000-000000000701','notice-owner@example.com',now());
insert into public.businesses(id,name,slug,owner_user_id) values
 ('a0000000-0000-4000-8000-000000000701','Notice fixture','notice-fixture','a0000000-0000-4000-8000-000000000701'),
 ('a0000000-0000-4000-8000-000000000702','Notice other','notice-other','a0000000-0000-4000-8000-000000000701');
insert into public.business_platform_subscriptions(business_id,status,stripe_subscription_id,trial_ends_at)
 values('a0000000-0000-4000-8000-000000000701','checkout_pending','sub_notice',now()+interval '6 days');
update public.business_platform_subscriptions set status='trialing' where stripe_subscription_id='sub_notice';
select public.p0_enqueue_billing_reminders();
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
select p0_notice_test.ok((select count(*)=1 from public.platform_billing_notifications where event_key='sub_notice:trial-start'),'trial started once');
select p0_notice_test.ok((select count(*)=1 from public.platform_billing_notifications where event_key like 'sub_notice:trial-%:7'),'trial reminder queued');
update public.business_platform_subscriptions set status='past_due' where stripe_subscription_id='sub_notice';
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
update public.business_platform_subscriptions set status='active' where stripe_subscription_id='sub_notice';
select count(*) from public.p0_claim_billing_notices(now()-interval '1 day',100);
select p0_notice_test.ok((select bool_and(status='canceled') from public.platform_billing_notifications where kind in ('trial_ending','payment_failed') and business_id='a0000000-0000-4000-8000-000000000701'),'recovered reminders canceled');

-- A projection failure cannot roll back the financial update.
create function p0_notice_test.fail_insert() returns trigger language plpgsql as $$begin raise exception 'injected'; end $$;
create trigger p0_notice_test_fail before insert on public.platform_billing_notifications
 for each row execute function p0_notice_test.fail_insert();
update public.business_platform_subscriptions set status='canceled' where stripe_subscription_id='sub_notice';
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
select p0_notice_test.ok((select status='canceled' from public.business_platform_subscriptions where stripe_subscription_id='sub_notice'),'financial state survives outbox failure');
select p0_notice_test.ok(exists(select 1 from public.platform_billing_notice_intents where event_key='sub_notice:ended' and projected_at is null),'intent retained on projection failure');
drop trigger p0_notice_test_fail on public.platform_billing_notifications;
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
select p0_notice_test.ok(exists(select 1 from public.platform_billing_notifications where event_key='sub_notice:ended'),'cancellation recovered');

-- Even failure of the intent store cannot abort the financial transaction.
create trigger p0_notice_test_fail before insert on public.platform_billing_notice_intents
 for each row execute function p0_notice_test.fail_insert();
insert into public.business_platform_subscriptions(business_id,status,stripe_subscription_id,trial_ends_at)
 values('a0000000-0000-4000-8000-000000000702','checkout_pending','sub_notice_recover',now()+interval '20 days');
update public.business_platform_subscriptions set status='trialing' where stripe_subscription_id='sub_notice_recover';
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select p0_notice_test.ok((select status='trialing' and billing_notice_events ? 'sub_notice_recover:trial-start'
 from public.business_platform_subscriptions where stripe_subscription_id='sub_notice_recover'),'financial state and transition survive intent failure');
drop trigger p0_notice_test_fail on public.platform_billing_notice_intents;
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
select p0_notice_test.ok(exists(select 1 from public.platform_billing_notifications where event_key='sub_notice_recover:trial-start'),'intent reconstructed from billing state');

-- All approved kinds survive idempotent projection.
do $$
declare k text;
begin
 foreach k in array array['trial_started','trial_ending','new_subscription','payment_succeeded','payment_failed',
 'payment_reminder','grace_ended','plan_changed','downgrade_scheduled','cancel_requested','subscription_ended','complimentary_ending'] loop
  perform public.p0_queue_billing_notice('a0000000-0000-4000-8000-000000000702','test-kind-'||k,k,'customer',now());
  perform public.p0_queue_billing_notice('a0000000-0000-4000-8000-000000000702','test-kind-'||k,k,'customer',now());
 end loop;
end $$;
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
select p0_notice_test.ok((select count(*)=12 from public.platform_billing_notifications where event_key like 'test-kind-%'),'12 kinds deduplicated');
select p0_notice_test.ok(not has_function_privilege('authenticated','public.p0_record_billing_delivery_event(text,text,text,timestamptz)','execute')
 and not has_table_privilege('authenticated','public.platform_billing_delivery_events','insert')
 and not has_table_privilege('anon','public.platform_billing_notice_intents','select'),'delivery and intent ACL');
select public.p0_record_billing_delivery_event('evt-delivered','email_notice','email.delivered',now());
select public.p0_record_billing_delivery_event('evt-delivered','email_notice','email.delivered',now());
select public.p0_record_billing_delivery_event('evt-sent','email_notice','email.sent',now()-interval '1 minute');
select p0_notice_test.ok((select count(*)=2 from public.platform_billing_delivery_events where message_id='email_notice'),'provider event deduplication');

-- Webhook can arrive before the worker persists the provider message ID.
select public.p0_queue_billing_notice('a0000000-0000-4000-8000-000000000702','test-delivery','payment_succeeded','customer',now());
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
update public.platform_billing_notifications set status='sending',claim_token='a0000000-0000-4000-8000-000000000799',claimed_at=now()
 where event_key='test-delivery';
select public.p0_complete_billing_notice((select id from public.platform_billing_notifications where event_key='test-delivery'),
 'a0000000-0000-4000-8000-000000000799','email_notice');
select p0_notice_test.ok((select status='sent' and provider_status='email.delivered' from public.platform_billing_notifications where event_key='test-delivery'),'early delivery event reconciled');
select public.p0_record_billing_delivery_event('evt-bounce','email_notice','email.bounced',now()+interval '1 minute');
select p0_notice_test.ok((select provider_status='email.bounced' from public.platform_billing_notifications where event_key='test-delivery'),'delivery outcome updated');
