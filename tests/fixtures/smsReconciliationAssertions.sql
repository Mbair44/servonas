insert into businesses values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into customers values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001');
insert into customer_message_attachments values
 ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',null,gen_random_uuid(),1,'outbound','uploaded',now()),
 ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001',null,gen_random_uuid(),1,'outbound','uploaded',now());
-- Reproduce the original bulk link failure before applying the new function.
insert into customer_messages(business_id,provider,provider_message_id,direction,status)
 values ('00000000-0000-0000-0000-000000000001','twilio','MM00000000000000000000000000000001','outbound','accepted');
do $$
begin
 begin
  update customer_message_attachments set message_id=(select id from customer_messages)
   where business_id='00000000-0000-0000-0000-000000000001';
  raise exception 'expected duplicate attachment ordinal failure';
 exception when unique_violation then null;
 end;
end $$;
delete from customer_messages;
select persist_tenant_sms_history('00000000-0000-0000-0000-000000000001','SM00000000000000000000000000000001',
 '00000000-0000-0000-0000-000000000003','+16025550123','hello','delivered','manual_reply',now(),
 array['00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000005']::uuid[]);
-- Repeat with an older status to simulate the send response arriving after a webhook.
select persist_tenant_sms_history('00000000-0000-0000-0000-000000000001','SM00000000000000000000000000000001',
 '00000000-0000-0000-0000-000000000003','+16025550123','hello','accepted','manual_reply',now(),
 array['00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000005']::uuid[]);
do $$
begin
 if (select count(*) from customer_messages)<>1 then raise exception 'duplicate history'; end if;
 if (select status from customer_messages)<>'delivered' then raise exception 'status downgraded'; end if;
 if (select array_agg(ordinal order by ordinal) from customer_message_attachments)<>array[0,1]::smallint[] then raise exception 'invalid attachment ordering'; end if;
 begin
  perform persist_tenant_sms_history('00000000-0000-0000-0000-000000000002','SM00000000000000000000000000000001',
   null,'+16025550123','hello','sent','manual_reply',now(),'{}');
  raise exception 'cross tenant SID accepted';
 exception when others then
  if sqlerrm<>'message tenant mismatch' then raise; end if;
 end;
 begin
  perform persist_tenant_sms_history('00000000-0000-0000-0000-000000000002','SM00000000000000000000000000000002',
   null,'+16025550123','hello','sent','manual_reply',now(),array['00000000-0000-0000-0000-000000000004']::uuid[]);
  raise exception 'cross tenant attachment accepted';
 exception when others then
  if sqlerrm<>'attachment tenant or message mismatch' then raise; end if;
 end;
 if (select count(*) from customer_messages)<>1 then raise exception 'partial history committed'; end if;
end $$;
-- The ledger reservation and provider SID each have a single owner.
insert into business_twilio_accounts values
 ('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','AC00000000000000000000000000000001');
insert into tenant_sms_send_receipts(business_id,account_sid,source_type,source_id,payload_hash,recipient,body,message_sid)
 values ('00000000-0000-0000-0000-000000000001','AC00000000000000000000000000000001','manual_reply','request','hash','+16025550123','hello','SM00000000000000000000000000000001');
do $$
begin
 begin
  insert into tenant_sms_send_receipts(business_id,account_sid,source_type,source_id,payload_hash,recipient,body)
   values ('00000000-0000-0000-0000-000000000001','AC00000000000000000000000000000001','manual_reply','request','hash','+16025550123','hello');
  raise exception 'duplicate request accepted';
 exception when unique_violation then null;
 end;
 begin
  insert into tenant_sms_send_receipts(business_id,account_sid,source_type,source_id,payload_hash,recipient,body,message_sid)
   values ('00000000-0000-0000-0000-000000000001','AC00000000000000000000000000000001','manual_reply','other','hash','+16025550123','hello','SM00000000000000000000000000000001');
  raise exception 'duplicate SID accepted';
 exception when unique_violation then null;
 end;
 begin
  insert into tenant_sms_send_receipts(business_id,account_sid,source_type,source_id,payload_hash,recipient,body)
   values ('00000000-0000-0000-0000-000000000002','AC00000000000000000000000000000001','manual_reply','other','hash','+16025550123','hello');
  raise exception 'cross tenant account accepted';
 exception when foreign_key_violation then null;
 end;
end $$;
