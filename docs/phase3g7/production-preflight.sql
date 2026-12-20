-- Read only. Run with a read-only production connection after confirming project identity.
begin read only;
select n, to_regclass('public.'||n) is not null as present
from unnest(array[
 'businesses','business_members','business_entitlements','business_pricing_profiles',
 'manual_booking_usage_ledger','business_platform_subscriptions','servonas_subscription_plan_prices',
 'business_payment_accounts','secure_foundation_rollout_control','website_visual_sites',
 'website_visual_drafts','website_visual_revisions','website_visual_rollout',
 'minimal_registration_control','minimal_registration_drafts','personalized_workspace_setup',
 'business_defaults_review','stripe_connect_reservations','subscription_checkout_attempts',
 'onboarding_reminder_preferences','onboarding_reminder_deliveries'
]) n order by n;
select version,name from supabase_migrations.schema_migrations
where name in ('website_builder_foundation','website_visual_editor','website_visual_publishing',
 'website_visual_public_renderer','configurable_job_workflow')
 or name like 'phase3g_%' order by version;
select to_regprocedure('public.provision_customer_onboarding(text,text,text)') is not null as provisioner,
 to_regprocedure('public.pricing_billing_cycle_bounds(timestamp with time zone,timestamp with time zone)') is not null as cycle_bounds,
 to_regprocedure('public.claim_manual_booking_allowance(uuid,text,uuid)') is not null as allowance;
select enabled as website_database_gate from public.website_visual_rollout where singleton=true;
select paused as onboarding_paused from public.secure_foundation_rollout_control where id=true;
select count(*) as published_legacy_sites from public.business_website_settings where status='published';
rollback;
