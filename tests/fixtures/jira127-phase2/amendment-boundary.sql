\set ON_ERROR_STOP on
begin;
select set_config('test.role','service_role',true);
insert into public.businesses values ('00000000-0000-0000-0000-000000000001',false);
insert into public.business_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner');
insert into public.bookings(id,business_id,total_cents,balance_due_cents,final_payment_authorized_at,final_payment_authorization_version)
 values ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001',1000,1000,now(),'jira136_reauth_v1');
select set_config('test.role','authenticated',true);
select set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
set local role authenticated;
do $$ begin
 begin
  perform public.reschedule_booking_balance_charge('00000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000031',now()+interval '1 day');
  raise exception 'Revision-bound consent was rescheduled';
 exception when object_not_in_prerequisite_state then null; end;
 begin
  update public.bookings set final_payment_authorized_at=null
   where id='00000000-0000-0000-0000-000000000031';
  raise exception 'Direct consent change allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('test.role','service_role',true);
update public.bookings set final_payment_authorization_version='checkout_v1'
 where id='00000000-0000-0000-0000-000000000031';
select set_config('test.role','authenticated',true);
set local role authenticated;
select public.reschedule_booking_balance_charge('00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000031',now()+interval '1 day');
reset role;
do $$ begin
 if (select balance_charge_scheduled_for from public.bookings limit 1) is null then
  raise exception 'Authorized legacy schedule was not updated';
 end if;
end $$;
rollback;
