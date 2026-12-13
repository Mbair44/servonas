begin transaction read only;
do $$ declare n int; begin
 select count(*) into n from information_schema.columns where table_schema='public' and table_name='inbound_message_push_outbox' and column_name in ('receipt_status','receipt_attempt_count','receipt_next_attempt_at','receipt_lease_owner','receipt_lease_expires_at','receipt_checked_at');
 if n <> 0 and n <> 6 then raise exception 'partial receipt schema detected'; end if;
end $$;
select jsonb_build_object('receipt_migration_present',exists(select 1 from information_schema.columns where table_schema='public' and table_name='inbound_message_push_outbox' and column_name='receipt_status'),'outbox_count',(select count(*) from public.inbound_message_push_outbox),'device_count',(select count(*) from public.mobile_device_registrations),'message_count',(select count(*) from public.customer_messages));
commit;
