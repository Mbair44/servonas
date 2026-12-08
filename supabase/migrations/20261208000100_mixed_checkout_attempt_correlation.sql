begin;

alter table public.mixed_checkout_payment_state
  add column if not exists checkout_attempt_id uuid,
  add column if not exists verified_checkout_session_id uuid,
  add column if not exists identity_token_hash text;

create unique index if not exists mixed_checkout_payment_state_attempt_id
  on public.mixed_checkout_payment_state(business_id,checkout_attempt_id)
  where checkout_attempt_id is not null;

create unique index if not exists mixed_checkout_payment_state_identity
  on public.mixed_checkout_payment_state(business_id,verified_checkout_session_id)
  where verified_checkout_session_id is not null;

commit;
