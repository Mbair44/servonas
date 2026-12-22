-- Read-only. Run against the approved production project before any change.
select version,name from supabase_migrations.schema_migrations
 where name ~* '(sms_persistence|assignment_request_guard|customer_messaging_access_control)'
 or version in ('20261221220504','20261221235746','20261221235928','20261222004042')
 order by version;
select x as relation,to_regclass(x) is not null as present from unnest(array[
 'public.mobile_assignment_requests','public.tenant_sms_send_receipts',
 'public.customer_message_send_requests','public.customer_message_attachments',
 'public.customer_contact_channels','public.business_twilio_accounts']) x;
select x as signature,to_regprocedure(x) is not null as present from unnest(array[
 'public.set_mobile_technician_assignment_v1(uuid,uuid,text,uuid,uuid,uuid)',
 'public.mobile_list_customer_conversations(uuid,timestamptz,uuid,integer)',
 'public.has_business_role(uuid,text[])','public.can_access_customer_messaging(uuid)',
 'public.persist_tenant_sms_history(uuid,text,uuid,text,text,text,text,timestamptz,uuid[])']) x;
select count(*) as duplicate_account_pairs from (
 select business_id,twilio_subaccount_sid from public.business_twilio_accounts
 group by 1,2 having count(*)>1
) d;
select table_name,column_name from information_schema.columns where table_schema='public'
 and table_name='customer_message_attachments'
 and column_name in ('uploaded_by_user_id','outbound_request_id','storage_path','processing_status');
