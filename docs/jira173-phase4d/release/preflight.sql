-- READ ONLY. Run with a privileged read-only connection before approval.
begin read only;
select version(), current_user, current_database();
select version from supabase_migrations.schema_migrations order by version desc limit 20;
select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) arguments,
 pg_get_userbyid(p.proowner) owner,p.prosecdef,p.proconfig,
 md5(pg_get_functiondef(p.oid)) definition_md5,
 has_function_privilege('anon',p.oid,'execute') anon_execute,
 has_function_privilege('authenticated',p.oid,'execute') authenticated_execute,
 has_function_privilege('service_role',p.oid,'execute') service_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in (
 'booking_notification_workspace_role','financial_collected_payment_details',
 'financial_collected_payments','sales_performance_summary','sales_performance_details',
 'financial_dashboard_summary','sales_performance_booked_attribution',
 'jira173_dashboard_role','jira173_dashboard_layout_valid','jira173_dashboard_effective',
 'get_mobile_dashboard_preferences','save_mobile_dashboard_preferences',
 'jira173_can_read_financials','mobile_dashboard_financials')
order by p.proname,arguments;
select table_name,column_name,data_type,udt_name,is_nullable
from information_schema.columns where table_schema='public' and table_name in
 ('businesses','business_members','employees','bookings','jobs','invoices','payments',
 'booking_amendments','smart_upsell_offers','booking_items','inventory_items',
 'rental_inventory_categories','invoice_line_items','price_book_items','price_book_categories',
 'services','customers','revenue_events','revenue_event_attribution_issues','mobile_dashboard_preferences')
order by table_name,ordinal_position;
select schemaname,tablename,policyname,roles,cmd,qual,with_check from pg_policies
where schemaname='public' and tablename in
 ('revenue_events','revenue_event_attribution_issues','mobile_dashboard_preferences')
order by tablename,policyname;
commit;
