-- Emergency disable of the new RPC. Retain the request ledger for audit and replay investigation.
-- Roll back the dependent backend first. This does not reverse assignments or notifications.
begin;
revoke execute on function public.set_mobile_technician_assignment_v1(uuid,uuid,text,uuid,uuid,uuid) from authenticated;
drop function public.set_mobile_technician_assignment_v1(uuid,uuid,text,uuid,uuid,uuid);
commit;
