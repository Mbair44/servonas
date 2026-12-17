-- P0 lifecycle: restrict internal reconciliation entry points and extend
-- existing workspace financial permissions for job card collection.
begin;

-- The rental event trigger calls the parent reconciler as its owner.
-- Direct client calls are unnecessary. Preserve the trigger and readiness guard.
revoke all on function public.reconcile_rental_parent_after_operation_v1(uuid)
  from public, anon, authenticated;
grant execute on function public.reconcile_rental_parent_after_operation_v1(uuid) to service_role;

-- Only server code with verified provider evidence may reconcile online payments.
revoke all on function public.reconcile_invoice_online_payment(uuid,uuid,text,text,text,text,text,text,text,timestamptz)
  from public, anon, authenticated;
grant execute on function public.reconcile_invoice_online_payment(uuid,uuid,text,text,text,text,text,text,text,timestamptz)
  to service_role;

commit;
