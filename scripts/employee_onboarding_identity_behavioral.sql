-- Jira #128/#129/#130 executable PostgreSQL regression gate.
-- Run only after the complete disposable CI migration chain has been applied.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_business uuid := '12800000-0000-0000-0000-000000000001';
  v_owner uuid := '12800000-0000-0000-0000-000000000011';
  v_invited uuid := '12800000-0000-0000-0000-000000000012';
  v_other uuid := '12800000-0000-0000-0000-000000000013';
  v_conflict_user uuid := '12800000-0000-0000-0000-000000000014';
  v_employee uuid := '12800000-0000-0000-0000-000000000021';
  v_other_employee uuid := '12800000-0000-0000-0000-000000000022';
  v_conflict_employee uuid := '12800000-0000-0000-0000-000000000023';
  v_invitation uuid := '12800000-0000-0000-0000-000000000031';
  v_conflict_invitation uuid := '12800000-0000-0000-0000-000000000032';
  v_profile uuid := '12800000-0000-0000-0000-000000000041';
  v_result record;
begin
  insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values
    (v_owner,'authenticated','authenticated','owner-128@example.test','x','{}','{}',now(),now()),
    (v_invited,'authenticated','authenticated','invitee-128@example.test','x','{}','{}',now(),now()),
    (v_other,'authenticated','authenticated','other-128@example.test','x','{}','{}',now(),now()),
    (v_conflict_user,'authenticated','authenticated','conflict-128@example.test','x','{}','{}',now(),now());
  insert into public.businesses(id,name,slug,business_model,owner_user_id)
  values(v_business,'Jira 128 Behavioral','jira128-behavioral','services',v_owner);
  insert into public.business_members(business_id,user_id,role) values(v_business,v_owner,'owner');
  insert into public.employees(id,business_id,auth_user_id,preferred_name,first_name,last_name,email,employee_type,created_by)
  values(v_employee,v_business,v_other,'Invitee 128','Invitee','One','invitee-128@example.test','technician',v_owner),
        (v_other_employee,v_business,null,'Other 128','Other','Employee','other-employee-128@example.test','technician',v_owner),
        (v_conflict_employee,v_business,null,'Conflict 128','Conflict','Employee','conflict-128@example.test','technician',v_owner);
  insert into public.business_invitations(id,business_id,email,role,token,invited_by,employee_id,technician_access_requested,expires_at)
  values(v_invitation,v_business,'invitee-128@example.test','staff',v_invitation,v_owner,v_employee,true,now()+interval '7 days'),
        (v_conflict_invitation,v_business,'conflict-128@example.test','staff',v_conflict_invitation,v_owner,v_conflict_employee,true,now()+interval '7 days');

  -- A different auth identity cannot accept the employee-bound invitation, and
  -- the failed statement leaves membership and invitation state unchanged.
  perform set_config('request.jwt.claim.sub',v_invited::text,true);
  begin
    perform public.accept_business_invitation(v_invitation);
    raise exception 'linked employee conflict was accepted';
  exception when others then
    if position('already linked to another account' in sqlerrm)=0 then raise; end if;
  end;
  if exists(select 1 from public.business_members where business_id=v_business and user_id=v_invited)
     or exists(select 1 from public.business_invitations where id=v_invitation and accepted_at is not null) then
    raise exception 'identity conflict did not roll back';
  end if;

  -- Technician intent cannot elevate a non-technician employee configuration.
  update public.employees set auth_user_id=null,employee_type='dispatcher' where id=v_employee;
  begin
    perform public.accept_business_invitation(v_invitation);
    raise exception 'non-technician role received technician access';
  exception when others then
    if position('not enabled for this employee role' in sqlerrm)=0 then raise; end if;
  end;
  if exists(select 1 from public.business_members where business_id=v_business and user_id=v_invited)
     or exists(select 1 from public.technician_profiles where business_id=v_business and member_user_id=v_invited) then
    raise exception 'technician intent changed state after role rejection';
  end if;

  -- Correct technician intent is accepted once and is idempotent for the same
  -- authenticated identity on a repeated call.
  update public.employees set employee_type='technician' where id=v_employee;
  select * into v_result from public.accept_business_invitation(v_invitation);
  if v_result.business_id<>v_business then raise exception 'correct invitation did not accept'; end if;
  select * into v_result from public.accept_business_invitation(v_invitation);
  if v_result.business_id<>v_business then raise exception 'same-user invitation retry was not idempotent'; end if;
  if not exists(select 1 from public.technician_profiles where business_id=v_business and member_user_id=v_invited and employee_id=v_employee) then
    raise exception 'technician profile was not bound to the invited employee';
  end if;

  -- A profile already bound to the authenticated user cannot be silently
  -- reassigned by a different employee-bound invitation.
  insert into public.technician_profiles(id,business_id,member_user_id,employee_id,display_name,created_by,updated_by)
  values(v_profile,v_business,v_conflict_user,v_other_employee,'Conflict 128',v_owner,v_owner)
  on conflict (business_id,member_user_id) do update set employee_id=excluded.employee_id;
  update public.business_invitations set accepted_at=null,accepted_by=null where id=v_conflict_invitation;
  begin
  perform set_config('request.jwt.claim.sub',v_conflict_user::text,true);
  perform public.accept_business_invitation(v_conflict_invitation);
    raise exception 'conflicting technician profile association was accepted';
  exception when others then
    if position('different employee' in sqlerrm)=0 then raise; end if;
  end;
end $$;

rollback;
select 'PASS: employee invitation identity, role intent, rollback, idempotency, and profile association checks' as result;
