-- Read-only. Compare legacy hashes, grants and policies to the preflight snapshot.
begin read only;
select version from supabase_migrations.schema_migrations
where version in ('20261220190000','20261220234024') order by version;
select p.proname,pg_get_function_identity_arguments(p.oid) arguments,
 pg_get_userbyid(p.proowner) owner,p.prosecdef,p.proconfig,md5(pg_get_functiondef(p.oid)) definition_md5,
 has_function_privilege('anon',p.oid,'execute') anon_execute,
 has_function_privilege('authenticated',p.oid,'execute') authenticated_execute,
 has_function_privilege('service_role',p.oid,'execute') service_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in
 ('booking_notification_workspace_role','financial_collected_payment_details','financial_collected_payments',
 'sales_performance_summary','sales_performance_details','financial_dashboard_summary','sales_performance_booked_attribution',
 'jira173_dashboard_role','jira173_dashboard_layout_valid','jira173_dashboard_effective',
 'get_mobile_dashboard_preferences','save_mobile_dashboard_preferences','mobile_dashboard_financials')
order by p.proname,arguments;
select c.relname,pg_get_userbyid(c.relowner) owner,c.relrowsecurity,
 has_table_privilege('anon',c.oid,'select,insert,update,delete') anon_any,
 has_table_privilege('authenticated',c.oid,'select,insert,update,delete') authenticated_any
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='mobile_dashboard_preferences';
select conname,convalidated,pg_get_constraintdef(oid) from pg_constraint
where conrelid=to_regclass('public.mobile_dashboard_preferences');
select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies
where schemaname='public' and tablename in
 ('revenue_events','revenue_event_attribution_issues','mobile_dashboard_preferences')
order by tablename,policyname;
commit;
