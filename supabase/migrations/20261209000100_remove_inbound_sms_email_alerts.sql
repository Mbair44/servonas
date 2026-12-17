-- Inbound texts are delivered through the mobile push notification pipeline.
-- The legacy business-email alert setting is no longer used.
alter table if exists public.business_inbound_sms_settings
  drop column if exists email_alerts_enabled;
