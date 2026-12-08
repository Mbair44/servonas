begin;

alter table public.mixed_checkout_payment_state
  add column if not exists checkout_attempt_id uuid;

create unique index if not exists mixed_checkout_payment_state_attempt_id
  on public.mixed_checkout_payment_state(business_id,checkout_attempt_id)
  where checkout_attempt_id is not null;

commit;
