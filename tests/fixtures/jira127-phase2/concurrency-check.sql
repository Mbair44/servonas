\set ON_ERROR_STOP on
do $$ begin
 if (select count(*) from public.employee_financial_permission_audit)<>2
 or not exists(select 1 from public.employee_financial_permission_audit where previous_value and not new_value)
 or (select enabled from public.employee_financial_permissions) is distinct from false then
  raise exception 'Concurrent permission changes were not serialized';
 end if;
end $$;
