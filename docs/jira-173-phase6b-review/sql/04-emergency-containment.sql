-- Separately approved emergency containment after the security migration.
-- Retains restrictive policies and all message/receipt data.
begin;
do $$begin
 if to_regprocedure('public.can_access_customer_messaging(uuid)') is null
 or (select count(*) from pg_policies where
  (schemaname='public' and tablename='customer_messages' and policyname='customer messaging role guard') or
  (schemaname='public' and tablename='customer_message_attachments' and policyname='customer attachment role guard') or
  (schemaname='storage' and tablename='objects' and policyname in
   ('customer media role guard','customer media anonymous guard','customer media insert guard','customer media update guard','customer media delete guard'))
 )<>7 then raise exception 'Containment requires the reviewed restrictive policies'; end if;
end$$;
revoke all on public.customer_messages,public.customer_message_attachments from anon,authenticated;
grant select on public.customer_messages,public.customer_message_attachments to authenticated;
revoke execute on function public.mobile_list_customer_conversations(uuid,timestamptz,uuid,integer) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
