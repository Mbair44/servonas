begin;
set local lock_timeout='5s';
-- Extend the existing restrictive policy to legacy tax and checkout alerts.
-- Existing rows remain intact and become visible again immediately on a valid grant.
drop policy if exists acceptance_financial_notification_visibility on public.business_notifications;
create policy acceptance_financial_notification_visibility on public.business_notifications
 as restrictive for select to authenticated using (
  (category is distinct from 'payments' and type not in (
   'booking_payment_authorized','booking_payment_received','booking_authorization_outstanding',
   'payment_failed','payment_failure','paid_booking_job_creation_failed',
   'tax_alert','tax_due','checkout_tax_failure','checkout_tax_exemption_review'
  )) or public.can_manage_ordinary_financials(business_id)
 );
commit;
