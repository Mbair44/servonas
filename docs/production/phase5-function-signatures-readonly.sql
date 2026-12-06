select jsonb_agg(jsonb_build_object('name',p.proname,'args',pg_get_function_identity_arguments(p.oid),'returns',pg_get_function_result(p.oid),'security_definer',p.prosecdef,'config',p.proconfig) order by p.proname,pg_get_function_identity_arguments(p.oid)) as functions
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('save_rental_setup_service_settings','mutate_rental_package_lifecycle','accept_mixed_checkout_quote','register_mobile_device');
