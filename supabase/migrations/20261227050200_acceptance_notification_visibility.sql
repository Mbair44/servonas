-- Financial notifications contain business financial information even when
-- displayed in a general action center. Restrict direct Data API reads too.
create policy acceptance_financial_notification_visibility
 on public.business_notifications as restrictive for select to authenticated
 using (
  (category <> 'payments' and type not in (
   'booking_payment_authorized','booking_payment_received','booking_authorization_outstanding',
   'payment_failed','payment_failure','tax_alert','tax_due'
  )) or public.can_manage_ordinary_financials(business_id)
 );
