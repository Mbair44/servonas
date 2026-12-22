-- Read-only. Compare results with the reviewed baseline before approval.
select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
 from pg_policies where (schemaname='public' and tablename in ('customer_messages','customer_message_attachments','customer_message_send_requests'))
 or (schemaname='storage' and tablename='objects') order by schemaname,tablename,policyname;
select id,public,file_size_limit,allowed_mime_types from storage.buckets where id='customer-message-media';
select p.oid::regprocedure as signature,p.prosecdef,p.proacl,pg_get_functiondef(p.oid)
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
 and p.proname in ('has_business_role','is_business_member','is_active_business_technician','mobile_list_customer_conversations','can_access_customer_messaging','mobile_search_customer_conversations','mobile_customer_unread_count');
select c.oid::regclass as relation,c.relrowsecurity,c.relforcerowsecurity from pg_class c
 where c.oid in ('public.customer_messages'::regclass,'public.customer_message_attachments'::regclass,'storage.objects'::regclass,'public.customer_message_send_requests'::regclass);
select version from supabase_migrations.schema_migrations where version='20261221235928';

-- Check current grants and all potentially privileged message access paths.
select table_schema,table_name,grantee,privilege_type from information_schema.role_table_grants
 where table_schema='public' and table_name in ('customer_messages','customer_message_attachments','customer_message_send_requests')
 and grantee in ('anon','authenticated','service_role') order by table_name,grantee,privilege_type;
select p.oid::regprocedure as signature,p.prosecdef,p.proacl
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prosecdef
 and pg_get_functiondef(p.oid) ~* '(customer_messages|customer_message_attachments|customer_message_send_requests|customer-message-media)'
 order by p.oid::regprocedure::text;
select count(*) as active_businesses_missing_owner_membership from public.businesses b
 where not b.is_deleted and not exists(select 1 from public.business_members m where m.business_id=b.id and m.user_id=b.owner_user_id and m.role='owner');
