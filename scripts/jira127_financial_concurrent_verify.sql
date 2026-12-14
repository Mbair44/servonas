\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','12700000-0000-0000-0000-000000000011',true);
do $$ declare v_invoice public.invoices%rowtype; begin
  select * into v_invoice from public.invoices where id='12700000-0000-0000-0000-000000000061';
  if not found or v_invoice.amount_paid_cents is distinct from 5000 or v_invoice.balance_due_cents is distinct from 5000 then
    raise exception 'concurrent collection did not reconcile invoice';
  end if;
  if (select count(*) from public.payments where invoice_id=v_invoice.id and idempotency_key='j127-concurrent-shared') is distinct from 1 then
    raise exception 'concurrent requests created duplicate payment rows';
  end if;
  if (select sum(amount_cents) from public.payments where invoice_id=v_invoice.id and status='succeeded') is distinct from 5000 then
    raise exception 'concurrent ledger does not reconcile';
  end if;
end $$;
commit;
