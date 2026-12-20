\set ON_ERROR_STOP on
insert into auth.users(id,deleted_at,banned_until) values
 ('00000000-0000-4000-8000-000000000001',null,null),
 ('00000000-0000-4000-8000-000000000002',null,null),
 ('00000000-0000-4000-8000-000000000003',null,null),
 ('00000000-0000-4000-8000-000000000004',null,null),
 ('00000000-0000-4000-8000-000000000005',now(),null),
 ('00000000-0000-4000-8000-000000000006',null,now()+interval '1 day'),
 ('00000000-0000-4000-8000-000000000007',null,null);
insert into businesses(id,owner_user_id,is_deleted) values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',false),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002',false),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001',true);
insert into business_members values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','manager'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','staff'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005','admin'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000006','admin'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000007','admin');
insert into employees values ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000007',false);
create function public.test_assert(ok boolean,message text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Assertion failed: %',message; end if; end; $$;
create function public.test_denied(statement text,expected text) returns void language plpgsql as $$
begin
 begin execute statement; exception when others then
  if sqlstate=expected then return; end if;
  raise exception 'Unexpected SQLSTATE % for %',sqlstate,statement;
 end;
 raise exception 'Unexpected success: %',statement;
end; $$;
set role anon;
select test_denied($q$select get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')$q$,'42501');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','',false);
select test_denied($q$select get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')$q$,'42501');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select test_assert((get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')->>'revision') is null,'default revision');
select test_denied($q$select * from mobile_dashboard_preferences$q$,'42501');
select test_denied($q$insert into mobile_dashboard_preferences(user_id,business_id,layout) values(auth.uid(),'10000000-0000-4000-8000-000000000001','[]')$q$,'42501');
select test_denied($q$update mobile_dashboard_preferences set revision=99$q$,'42501');
select test_denied($q$delete from mobile_dashboard_preferences$q$,'42501');
select test_denied($q$select get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000002')$q$,'42501');
select test_denied($q$select get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000003')$q$,'42501');
select test_assert(save_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001','[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"workforce","visible":false},{"id":"financial","visible":false}]',null)->>'revision'='1','first insert');
select test_assert(save_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001','[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"workforce","visible":false},{"id":"financial","visible":false}]',null)->>'status'='conflict','duplicate insert');
select test_assert(save_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001','[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"workforce","visible":false},{"id":"financial","visible":false}]',1)->>'revision'='2','update increments revision');
select test_assert(save_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001','[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"workforce","visible":false},{"id":"financial","visible":false}]',1)->>'status'='conflict','stale revision');
select test_denied($q$select save_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001','{}',1)$q$,'22023');
select test_denied($q$select save_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001','[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"workforce","visible":false},{"id":"forged","visible":false}]',1)$q$,'22023');
select test_denied($q$select save_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001','[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"workforce","visible":false},{"id":"workforce","visible":false}]',1)$q$,'22023');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select test_assert(jsonb_array_length(get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')->'layout')=4,'manager has no financial widget');
select test_assert((get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')->>'revision') is null,'cross-user isolation');
select test_denied($q$select save_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001','[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"financial","visible":true}]',null)$q$,'22023');
select test_assert(save_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001','[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"workforce","visible":false}]',null)->>'revision'='1','manager valid');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
select test_denied($q$select get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')$q$,'42501');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
select test_denied($q$select get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')$q$,'42501');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select test_denied($q$select get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')$q$,'42501');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000006',false);
select test_denied($q$select get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')$q$,'42501');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000007',false);
select test_denied($q$select get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')$q$,'42501');
reset role;
delete from business_members where user_id='00000000-0000-4000-8000-000000000003';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select test_denied($q$select get_mobile_dashboard_preferences('10000000-0000-4000-8000-000000000001')$q$,'42501');
reset role;
