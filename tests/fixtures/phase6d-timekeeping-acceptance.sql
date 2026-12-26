insert into auth.users values ('00000000-0000-0000-0000-000000000011'),('00000000-0000-0000-0000-000000000012');
insert into public.businesses values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.employees(id,business_id,auth_user_id) values
 ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011'),
 ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012');
insert into public.business_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','staff'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012','staff');
insert into public.business_timekeeping_settings(business_id,enabled) values
 ('00000000-0000-0000-0000-000000000001',true),('00000000-0000-0000-0000-000000000002',true);
grant usage on schema public,auth to authenticated;
grant select on public.employees,public.time_shifts,public.time_breaks,public.time_punch_events to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000012',false);
select public.timekeeping_clock_in('00000000-0000-0000-0000-000000000002','2026-12-21 16:00:00Z','00000000-0000-0000-0000-000000000031','mobile');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$
declare
  tenant uuid:='00000000-0000-0000-0000-000000000001';
  other uuid:='00000000-0000-0000-0000-000000000002';
  request_id uuid:='00000000-0000-0000-0000-000000000032';
  shift_id uuid;
begin
  shift_id:=public.timekeeping_clock_in(tenant,'2026-12-21 16:00:00Z',request_id,'mobile');
  if public.timekeeping_clock_in(tenant,'2026-12-21 16:00:01Z',request_id,'mobile')<>shift_id then
    raise exception 'Clock-in retry returned a different shift';
  end if;
  begin
    perform public.timekeeping_clock_in(tenant,'2026-12-21 16:01:00Z','00000000-0000-0000-0000-000000000033','mobile');
    raise exception 'Duplicate clock-in accepted';
  exception when unique_violation then null; end;
  if (select count(*) from public.time_shifts where business_id=other)<>0 then
    raise exception 'Cross-tenant shift visible';
  end if;
  begin
    perform public.timekeeping_clock_out(other,'2026-12-21 17:00:00Z','00000000-0000-0000-0000-000000000034','mobile');
    raise exception 'Cross-tenant clock-out accepted';
  exception when insufficient_privilege then null; end;
  if public.timekeeping_clock_out(tenant,'2026-12-21 17:00:00Z','00000000-0000-0000-0000-000000000035','mobile')<>shift_id then
    raise exception 'Clock-out returned a different shift';
  end if;
  if public.timekeeping_clock_out(tenant,'2026-12-21 17:01:00Z','00000000-0000-0000-0000-000000000035','mobile')<>shift_id then
    raise exception 'Clock-out retry returned a different shift';
  end if;
  begin
    perform public.timekeeping_clock_out(tenant,'2026-12-21 17:02:00Z','00000000-0000-0000-0000-000000000036','mobile');
    raise exception 'Duplicate clock-out accepted';
  exception when no_data_found then null; end;
  if (select extract(epoch from clock_out_at-clock_in_at) from public.time_shifts where id=shift_id)<>3600 then
    raise exception 'Shift duration incorrect';
  end if;
end $$;
reset role;
