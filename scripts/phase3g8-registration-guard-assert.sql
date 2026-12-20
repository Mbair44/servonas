create function pg_temp.assert_guard(payload jsonb,allowed boolean) returns void language plpgsql as $$
declare result jsonb;
begin
  result:=public.phase3g8_before_user_created(payload);
  if allowed and result<>'{}'::jsonb then raise exception 'Expected allowed, got %',result; end if;
  if not allowed and (result->'error'->>'http_code')::int is distinct from 403 then
    raise exception 'Expected 403, got %',result;
  end if;
end $$;
do $$
begin
  if has_function_privilege('anon','public.phase3g8_before_user_created(jsonb)','execute')
    or has_function_privilege('authenticated','public.phase3g8_before_user_created(jsonb)','execute')
    or has_function_privilege('service_role','public.phase3g8_before_user_created(jsonb)','execute')
    or not has_function_privilege('supabase_auth_admin','public.phase3g8_before_user_created(jsonb)','execute')
    or has_table_privilege('authenticated','public.auth_registration_permits','insert')
    or has_table_privilege('anon','public.auth_registration_permits','select')
    or has_table_privilege('service_role','public.auth_registration_permits','select')
    or not has_table_privilege('service_role','public.auth_registration_permits','insert') then
    raise exception 'Unexpected privileges';
  end if;
end $$;
-- Public email, first Google, forged metadata and known invited email all fail.
select pg_temp.assert_guard('{"user":{"email":"new@example.test","app_metadata":{"provider":"email"}}}',false);
select pg_temp.assert_guard('{"user":{"email":"new@example.test","app_metadata":{"provider":"google"}}}',false);
select pg_temp.assert_guard('{"user":{"email":"invite@example.test","user_metadata":{"phase3g8_invite_proof":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","owner_activation":true}}}',false);
set role service_role;
insert into public.auth_registration_permits values
  (encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex'),'invite@example.test',now()+interval '5 minutes'),
  (encode(sha256(convert_to(repeat('b',64),'UTF8')),'hex'),'admin@example.test',now()+interval '5 minutes'),
  (encode(sha256(convert_to(repeat('c',64),'UTF8')),'hex'),'expired@example.test',now()-interval '1 minute');
reset role;
-- A proof cannot authorize a different email, and can only be used once.
select pg_temp.assert_guard(jsonb_build_object('user',jsonb_build_object('email','other@example.test','user_metadata',jsonb_build_object('phase3g8_invite_proof',repeat('a',64)))),false);
select pg_temp.assert_guard(jsonb_build_object('user',jsonb_build_object('email','INVITE@example.test','user_metadata',jsonb_build_object('phase3g8_invite_proof',repeat('a',64)))),true);
select pg_temp.assert_guard(jsonb_build_object('user',jsonb_build_object('email','invite@example.test','user_metadata',jsonb_build_object('phase3g8_invite_proof',repeat('a',64)))),false);
select pg_temp.assert_guard(jsonb_build_object('user',jsonb_build_object('email','admin@example.test','user_metadata',jsonb_build_object('phase3g8_invite_proof',repeat('b',64)))),true);
select pg_temp.assert_guard(jsonb_build_object('user',jsonb_build_object('email','expired@example.test','user_metadata',jsonb_build_object('phase3g8_invite_proof',repeat('c',64)))),false);
update public.secure_foundation_rollout_control set paused=false;
select pg_temp.assert_guard('{"user":{"email":"new@example.test"}}',true);
delete from public.secure_foundation_rollout_control;
select pg_temp.assert_guard('{"user":{"email":"new@example.test"}}',false);
set role supabase_auth_admin;
select public.phase3g8_before_user_created('{"user":{"email":"new@example.test"}}')->'error'->>'http_code' as denied_http_code;
reset role;
