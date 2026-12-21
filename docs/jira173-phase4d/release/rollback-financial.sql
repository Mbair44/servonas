-- Emergency only, after separate approval and after reverting the new API/OTA.
-- Retain preferences and all existing reporting definitions and permissions.
begin;
drop function if exists public.mobile_dashboard_financials(uuid);
notify pgrst,'reload schema';
commit;
