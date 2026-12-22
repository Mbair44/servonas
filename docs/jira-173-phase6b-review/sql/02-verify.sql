-- Read-only structural verification after separately approved migration.
select schemaname,tablename,policyname,permissive,cmd,qual,with_check from pg_policies
 where policyname in ('customer messaging role guard','customer attachment role guard','customer media role guard','customer media anonymous guard','customer media insert guard','customer media update guard','customer media delete guard',
 'members read customer messages','members read customer message attachments','members read customer message media')
 order by schemaname,tablename,policyname;
select p.oid::regprocedure as signature,p.prosecdef,p.proacl from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('can_access_customer_messaging','mobile_list_customer_conversations','mobile_search_customer_conversations','mobile_customer_unread_count','mobile_customer_message_groups','mobile_customer_conversation_messages');
select id,public from storage.buckets where id='customer-message-media';
-- Separately run the isolated role/tenant, revoked membership, direct API and storage tests.
-- Never use production customer data or send messages as a verification shortcut.

select r.role_name,t.table_name,
 has_table_privilege(r.role_name,'public.'||t.table_name,'INSERT') as can_insert,
 has_table_privilege(r.role_name,'public.'||t.table_name,'UPDATE') as can_update,
 has_table_privilege(r.role_name,'public.'||t.table_name,'DELETE') as can_delete
 from (values ('anon'),('authenticated')) r(role_name)
 cross join (values ('customer_messages'),('customer_message_attachments'),('customer_message_send_requests')) t(table_name);
