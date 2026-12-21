-- Fail closed if historical duplicate receipt keys require reconciliation.
create unique index job_communication_events_payment_receipt_dedupe
  on public.job_communication_events(job_id,channel,template_key,event_key)
  where template_key='payment_receipt' and event_key is not null;
