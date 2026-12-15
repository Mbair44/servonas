-- Read-only verification after Matthew executes combined.sql.
select
 to_regprocedure('public.create_assisted_unpaid_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb)') is not null as function_installed,
 has_function_privilege('service_role','public.create_assisted_unpaid_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb)','EXECUTE') as service_role_can_execute,
 not has_function_privilege('authenticated','public.create_assisted_unpaid_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb)','EXECUTE') as authenticated_cannot_execute,
 not has_function_privilege('anon','public.create_assisted_unpaid_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb)','EXECUTE') as anon_cannot_execute;
