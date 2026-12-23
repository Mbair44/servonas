-- Read-only deployment preflight.
select now() as observed_at,
  (select count(*) from supabase_migrations.schema_migrations where version='20261223160431') as migration_count,
  (select jsonb_agg(jsonb_build_object('name',p.proname,'arguments',pg_get_function_identity_arguments(p.oid),
     'securityDefiner',p.prosecdef,'serviceRoleExecute',has_function_privilege('service_role',p.oid,'EXECUTE'),
     'authenticatedExecute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
     'anonExecute',has_function_privilege('anon',p.oid,'EXECUTE')))
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname in
    ('create_preserved_package_amendment_proposal','commit_preserved_package_amendment',
     'enqueue_final_amendment_tax','lock_booking_financial_operations','claim_p0_booking_checkout')) as functions;
