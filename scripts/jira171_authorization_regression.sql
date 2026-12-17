-- Disposable database only. Auth identities are supplied through the test JWT setting.
insert into businesses(id,name,timezone,owner_user_id,is_deleted) values
 (test171_id(100),'Authorization workspace','UTC',test171_id(101),false),
 (test171_id(120),'Ownerless workspace','UTC',null,false),
 (test171_id(130),'Other workspace','UTC',test171_id(131),false);
insert into auth.users(id) select test171_id(n) from generate_series(101,119) n;
insert into auth.users(id) values(test171_id(131));
insert into business_members values
 (test171_id(100),test171_id(102),'admin'),
 (test171_id(100),test171_id(103),'manager'),
 (test171_id(100),test171_id(104),'staff'),
 (test171_id(120),test171_id(105),'admin'),
 (test171_id(120),test171_id(106),'manager'),
 (test171_id(120),test171_id(107),'staff'),
 (test171_id(120),test171_id(108),'staff'),
 (test171_id(120),test171_id(109),'admin'),
 (test171_id(130),test171_id(110),'admin'),
 (test171_id(120),test171_id(111),'admin');
insert into employees values
 (test171_id(140),test171_id(120),test171_id(108),true),
 (test171_id(141),test171_id(120),test171_id(109),false);
update auth.users set banned_until=now()+interval '1 day' where id=test171_id(111);
-- Removed and pending users have no accepted business_members row. Platform
-- access alone is deliberately absent from tenant membership.
create function public.test171_settings_state() returns jsonb language sql as $$
 select jsonb_build_object(
  'settings',coalesce((select jsonb_agg(to_jsonb(s) order by business_id,user_id) from booking_notification_settings s),'[]'::jsonb),
  'employees',coalesce((select jsonb_agg(to_jsonb(p) order by business_id,employee_id) from employee_mobile_notification_preferences p),'[]'::jsonb))
$$;
create function public.test171_settings_attempt(p_actor integer,p_business integer,p_target integer,
 p_receive boolean,p_privacy boolean,p_manager boolean,p_allowed boolean)
returns void language plpgsql as $$
declare before_state jsonb; allowed boolean:=true;
begin
 perform set_config('request.jwt.claim.sub',case when p_actor is null then '' else test171_id(p_actor)::text end,false);
 before_state:=test171_settings_state();
 begin
  perform set_booking_notification_settings(test171_id(p_business),test171_id(p_target),p_receive,p_privacy,p_manager);
 exception when insufficient_privilege then allowed:=false;
 end;
 perform jira171_assert_true(allowed=p_allowed,format('authorization actor %s target %s business %s',p_actor,p_target,p_business));
 if not allowed then
  perform jira171_assert_true(before_state=test171_settings_state(),'denied operation leaves configuration unchanged');
 end if;
end;$$;
select test171_settings_attempt(101,100,103,null,null,true,true); -- owner without employee
select test171_settings_attempt(102,100,103,null,null,false,true); -- administrator
select test171_settings_attempt(105,120,106,null,null,true,true); -- admin, null owner
select test171_settings_attempt(103,100,103,null,null,true,false);
select test171_settings_attempt(106,120,106,null,null,true,false);
select test171_settings_attempt(107,120,107,null,null,true,false);
select test171_settings_attempt(108,120,108,null,null,true,false);
select test171_settings_attempt(112,120,106,null,null,true,false); -- platform only
select test171_settings_attempt(113,120,106,null,null,true,false); -- removed
select test171_settings_attempt(109,120,106,null,null,true,false); -- inactive
select test171_settings_attempt(114,120,106,null,null,true,false); -- pending
select test171_settings_attempt(115,120,106,null,null,true,false); -- missing
select test171_settings_attempt(111,120,106,null,null,true,false); -- banned
select test171_settings_attempt(null,120,106,null,null,true,false);
select test171_settings_attempt(110,120,106,null,null,true,false); -- other tenant admin
select test171_settings_attempt(106,120,106,false,true,null,true); -- personal preference
select test171_settings_attempt(106,120,106,true,false,true,false); -- combined escalation
select test171_settings_attempt(106,120,105,false,true,null,false); -- another user
select test171_settings_attempt(106,100,106,false,true,null,false); -- cross tenant personal
select test171_settings_attempt(105,120,106,false,true,null,true); -- admin manages preferences
select jira171_assert_true((select manager_enabled and privacy_mode and not receive_new_booking_notifications
 from booking_notification_settings where business_id=test171_id(120) and user_id=test171_id(106)),
 'authorized personal and administrative settings retained');
select jira171_assert_true(not has_function_privilege('anon','public.set_booking_notification_settings(uuid,uuid,boolean,boolean,boolean)','execute')
 and has_function_privilege('authenticated','public.set_booking_notification_settings(uuid,uuid,boolean,boolean,boolean)','execute'),
 'settings RPC ACL preserved');
select set_config('request.jwt.claim.sub','',false);

-- The mobile and web settings interfaces use this same authenticated read RPC.
select set_config('request.jwt.claim.sub',test171_id(105)::text,false);
select jira171_assert_true((select manager_enabled from get_booking_notification_settings(test171_id(120),test171_id(106))),
 'null-owner administrator reads manager eligibility');
select set_config('request.jwt.claim.sub',test171_id(106)::text,false);
select jira171_assert_true((select privacy_mode and not receive_new_booking_notifications
 from get_booking_notification_settings(test171_id(120),test171_id(106))), 'manager reads own saved preferences');
select set_config('request.jwt.claim.sub','',false);
