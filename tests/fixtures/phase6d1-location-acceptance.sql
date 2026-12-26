-- Disposable PostgreSQL only. Runs after the baseline timekeeping tests.
update public.business_timekeeping_settings set capture_punch_location=true
 where business_id='00000000-0000-0000-0000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$
<<phase>>
declare tenant uuid:='00000000-0000-0000-0000-000000000001';
 req uuid:='00000000-0000-0000-0000-000000000041';
 loc jsonb:=jsonb_build_object('latitude',33.45,'longitude',-112.07,'accuracy',12,'timestamp',now());
 shift_id uuid; other uuid:='00000000-0000-0000-0000-000000000002';
begin
 if not public.timekeeping_location_required(tenant) then raise exception 'Policy missing'; end if;
 begin
   perform public.timekeeping_clock_in(tenant,now(),req,'mobile');
   raise exception 'Legacy bypass accepted';
 exception when invalid_parameter_value then null; end;
 begin
   perform public.timekeeping_punch_with_location(tenant,now(),req,'in','mobile',loc||'{"latitude":91}');
   raise exception 'Invalid latitude accepted';
 exception when invalid_parameter_value then null; end;
 begin
   perform public.timekeeping_punch_with_location(tenant,now(),req,'in','mobile',loc||jsonb_build_object('timestamp',now()-interval '1 hour'));
   raise exception 'Stale location accepted';
 exception when invalid_parameter_value then null; end;
 shift_id:=public.timekeeping_punch_with_location(tenant,now(),req,'in','mobile',loc);
 if public.timekeeping_punch_with_location(tenant,now(),req,'in','mobile',null)<>shift_id then
   raise exception 'Retry was not idempotent'; end if;
 begin
   perform public.timekeeping_punch_with_location(tenant,now(),gen_random_uuid(),'in','mobile',loc);
   raise exception 'Duplicate shift accepted';
 exception when unique_violation then null; end;
 if public.timekeeping_punch_with_location(tenant,now()+interval '1 hour',gen_random_uuid(),'out','mobile',loc)<>shift_id then
   raise exception 'Clock-out mismatch'; end if;
 if (select count(*) from public.time_punch_events e where e.shift_id=phase.shift_id and e.location->>'latitude'='33.45')<>2 then
   raise exception 'Location not persisted'; end if;
 begin
   perform public.timekeeping_punch_with_location(other,now(),gen_random_uuid(),'out','mobile',loc);
   raise exception 'Cross tenant punch accepted';
 exception when insufficient_privilege then null; end;
 begin
   perform public.timekeeping_clock_in_internal(tenant,now(),gen_random_uuid(),'mobile');
   raise exception 'Internal function exposed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
