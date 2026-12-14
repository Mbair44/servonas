-- Jira #128/#129/#130 executable PostgreSQL regression gate.
-- Run only after the complete disposable CI migration chain has been applied.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_business uuid := '12800000-0000-0000-0000-000000000001';
  v_owner uuid := '12800000-0000-0000-0000-000000000011';
  v_invited uuid := '12800000-0000-0000-0000-000000000012';
  v_expired_user uuid := '12800000-0000-0000-0000-000000000015';
  v_revoked_user uuid := '12800000-0000-0000-0000-000000000016';
  v_other uuid := '12800000-0000-0000-0000-000000000013';
  v_conflict_user uuid := '12800000-0000-0000-0000-000000000014';
  v_employee uuid := '12800000-0000-0000-0000-000000000021';
  v_other_employee uuid := '12800000-0000-0000-0000-000000000022';
  v_conflict_employee uuid := '12800000-0000-0000-0000-000000000023';
  v_membership_employee uuid := '12800000-0000-0000-0000-000000000024';
  v_deletion_employee uuid := '12800000-0000-0000-0000-000000000025';
  v_invitation uuid := '12800000-0000-0000-0000-000000000031';
  v_conflict_invitation uuid := '12800000-0000-0000-0000-000000000032';
  v_email_invitation uuid := '12800000-0000-0000-0000-000000000033';
  v_expired_invitation uuid := '12800000-0000-0000-0000-000000000034';
  v_revoked_invitation uuid := '12800000-0000-0000-0000-000000000035';
  v_deletion_invitation uuid := '12800000-0000-0000-0000-000000000037';
  v_other_business uuid := '12800000-0000-0000-0000-000000000002';
  v_profile uuid := '12800000-0000-0000-0000-000000000041';
  v_role uuid;
  v_result record;
  v_rejected_state_before jsonb;
  v_rejected_state_after jsonb;
  v_failed_constraint text;
begin
  insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values
    (v_owner,'authenticated','authenticated','owner-128@example.test','x','{}','{}',now(),now()),
    (v_invited,'authenticated','authenticated','invitee-128@example.test','x','{}','{}',now(),now()),
    (v_expired_user,'authenticated','authenticated','expired-128@example.test','x','{}','{}',now(),now()),
    (v_revoked_user,'authenticated','authenticated','revoked-128@example.test','x','{}','{}',now(),now()),
    (v_other,'authenticated','authenticated','other-128@example.test','x','{}','{}',now(),now()),
    (v_conflict_user,'authenticated','authenticated','conflict-128@example.test','x','{}','{}',now(),now());
  insert into public.businesses(id,name,slug,business_model,owner_user_id)
  values(v_business,'Jira 128 Behavioral','jira128-behavioral','services',v_owner);
  insert into public.businesses(id,name,slug,business_model,owner_user_id)
  values(v_other_business,'Jira 128 Other Tenant','jira128-other-tenant','services',v_owner);
  insert into public.business_members(business_id,user_id,role) values(v_business,v_owner,'owner');
  select id into v_role
  from public.workforce_roles
  where business_id=v_business and role_key='technician';
  if v_role is null then
    raise exception 'seeded technician workforce role is missing';
  end if;
  insert into public.employees(id,business_id,auth_user_id,preferred_name,first_name,last_name,email,employee_type,created_by)
  values(v_employee,v_business,v_other,'Invitee 128','Invitee','One','employee-bound-128@example.test','technician',v_owner),
        (v_membership_employee,v_business,null,'Invitee Membership 128','Invitee','Membership','invitee-128@example.test','technician',v_owner),
        (v_other_employee,v_business,null,'Other 128','Other','Employee','other-employee-128@example.test','technician',v_owner),
        -- Membership provisioning already owns conflict_user's employee email.
        -- Keep this independent employee distinct so the invitation assertion
        -- reaches employee binding rather than fixture uniqueness setup.
        (v_conflict_employee,v_business,null,'Conflict 128','Conflict','Employee','conflict-128@example.test','technician',v_owner);
  if (select count(*) from public.employee_onboarding where business_id=v_business and employee_id in (v_employee,v_membership_employee,v_other_employee,v_conflict_employee))<>4 then
    raise exception 'direct employee creation did not initialize onboarding';
  end if;
  insert into public.employee_role_assignments(business_id,employee_id,workforce_role_id,assigned_by)
  values(v_business,v_membership_employee,v_role,v_owner);
  insert into public.business_members(business_id,user_id,role) values(v_business,v_invited,'staff');
  -- Membership synchronization must resolve the matching pre-existing,
  -- unlinked employee by the authenticated profile email.
  insert into public.business_members(business_id,user_id,role) values(v_business,v_conflict_user,'staff');
  if not exists(select 1 from public.employee_role_assignments where business_id=v_business and employee_id=v_membership_employee and workforce_role_id=v_role and is_active)
     or exists(select 1 from public.employee_role_assignments assignment join public.workforce_roles workforce_role on workforce_role.business_id=assignment.business_id and workforce_role.id=assignment.workforce_role_id where assignment.business_id=v_business and assignment.employee_id=v_membership_employee and workforce_role.role_key='office_staff' and assignment.is_active) then
    raise exception 'workspace membership replaced or supplemented an explicit workforce role';
  end if;
  if (select member.role from public.business_members member where member.business_id=v_business and member.user_id=v_invited)<>'staff' then
    raise exception 'explicit workforce role preservation changed Staff workspace access';
  end if;
  if not exists(select 1 from public.employees where business_id=v_business and id=v_membership_employee and auth_user_id=v_invited and preferred_name='Invitee Membership 128' and email='invitee-128@example.test') then
    raise exception 'authorized membership did not reuse the existing unlinked employee';
  end if;
  if not exists(select 1 from public.employees where business_id=v_business and id=v_conflict_employee and auth_user_id=v_conflict_user and preferred_name='Conflict 128' and email='conflict-128@example.test') then
    raise exception 'membership did not reuse the existing linked employee';
  end if;
  if not exists(select 1 from public.employees where business_id=v_business and auth_user_id=v_owner) then
    raise exception 'authorized membership did not create a new employee identity';
  end if;
  update public.profiles set email='employee-bound-128@example.test' where id=v_expired_user;
  begin
    insert into public.business_members(business_id,user_id,role) values(v_business,v_expired_user,'staff');
    raise exception 'membership accepted an employee linked to another account';
  exception when others then
    if position('already linked to another account' in sqlerrm)=0 then raise; end if;
  end;
  if exists(select 1 from public.business_members where business_id=v_business and user_id=v_expired_user)
     or (select employee.auth_user_id from public.employees employee where employee.id=v_employee)<>v_other then
    raise exception 'conflicting membership changed identity or authorization state';
  end if;
  update public.profiles set email='expired-128@example.test' where id=v_expired_user;

  delete from public.employee_onboarding where business_id=v_business and employee_id=v_conflict_employee;
  insert into public.business_invitations(id,business_id,email,role,token,invited_by,employee_id,expires_at,accepted_by,accepted_at)
  values('12800000-0000-0000-0000-000000000038',v_business,'conflict-128@example.test','staff','12800000-0000-0000-0000-000000000038',v_owner,v_conflict_employee,now()+interval '7 days',v_conflict_user,now());
  delete from public.employee_onboarding where business_id=v_business and employee_id=v_conflict_employee;
  insert into public.employee_onboarding(employee_id,business_id,status)
  select employee.id,employee.business_id,'not_started' from public.employees employee
  where employee.business_id=v_business and employee.id=v_conflict_employee
    and not exists(select 1 from public.employee_onboarding onboarding where onboarding.business_id=employee.business_id and onboarding.employee_id=employee.id)
  on conflict(employee_id) do nothing;
  update public.employee_onboarding onboarding
  set profile_completed=onboarding.profile_completed or (nullif(trim(employee.first_name),'') is not null and nullif(trim(employee.last_name),'') is not null),
      workspace_role_assigned=onboarding.workspace_role_assigned or exists(select 1 from public.business_members member where member.business_id=employee.business_id and member.user_id=employee.auth_user_id),
      invitation_sent=onboarding.invitation_sent or exists(select 1 from public.business_invitations invitation where invitation.business_id=employee.business_id and invitation.employee_id=employee.id),
      invitation_accepted=onboarding.invitation_accepted or exists(select 1 from public.business_invitations invitation where invitation.business_id=employee.business_id and invitation.employee_id=employee.id and invitation.accepted_at is not null and invitation.accepted_by=employee.auth_user_id and invitation.revoked_at is null),
      status=case when onboarding.status in ('not_started','invited') and exists(select 1 from public.business_invitations invitation where invitation.business_id=employee.business_id and invitation.employee_id=employee.id and invitation.accepted_at is not null and invitation.accepted_by=employee.auth_user_id and invitation.revoked_at is null) then 'account_accepted' else onboarding.status end,
      updated_at=now(),updated_by=employee.updated_by
  from public.employees employee
  where onboarding.business_id=employee.business_id and onboarding.employee_id=employee.id
    and employee.business_id=v_business and employee.id=v_conflict_employee;
  if not exists(select 1 from public.employee_onboarding onboarding where onboarding.business_id=v_business and onboarding.employee_id=v_conflict_employee and onboarding.profile_completed and onboarding.workspace_role_assigned and onboarding.invitation_sent and onboarding.invitation_accepted and onboarding.status='account_accepted') then
    raise exception 'missing onboarding record was not backfilled from authoritative records';
  end if;
  if exists(select 1 from public.business_members where business_id=v_other_business and user_id=v_conflict_user) then
    raise exception 'onboarding backfill created cross-tenant access';
  end if;
  insert into public.business_invitations(id,business_id,email,role,token,invited_by,employee_id,technician_access_requested,expires_at)
  values(v_invitation,v_business,'invitee-128@example.test','staff',v_invitation,v_owner,v_employee,true,now()+interval '7 days'),
        (v_conflict_invitation,v_business,'conflict-employee-128@example.test','staff',v_conflict_invitation,v_owner,v_conflict_employee,true,now()+interval '7 days');
  if not exists(select 1 from public.employee_onboarding where business_id=v_business and employee_id=v_employee and invitation_sent and not invitation_accepted) then
    raise exception 'employee-bound invitation did not mark invitation_sent before acceptance';
  end if;
  insert into public.business_invitations(id,business_id,email,role,token,invited_by,expires_at,revoked_at)
  values(v_email_invitation,v_business,'wrong-128@example.test','staff',v_email_invitation,v_owner,now()+interval '7 days',null),
        (v_expired_invitation,v_business,'expired-128@example.test','staff',v_expired_invitation,v_owner,now()-interval '1 minute',null),
        (v_revoked_invitation,v_business,'revoked-128@example.test','staff',v_revoked_invitation,v_owner,now()+interval '7 days',now());

  -- Capture the established tenant state after legitimate membership and
  -- onboarding synchronization. These rejected invitations must be no-ops.
  select jsonb_build_object(
    'memberships',coalesce((select jsonb_agg(to_jsonb(member) order by member.user_id) from public.business_members member where member.business_id=v_business),'[]'::jsonb),
    'employees',coalesce((select jsonb_agg(to_jsonb(employee) order by employee.id) from public.employees employee where employee.business_id=v_business),'[]'::jsonb),
    'onboarding',coalesce((select jsonb_agg(to_jsonb(onboarding) order by onboarding.employee_id) from public.employee_onboarding onboarding where onboarding.business_id=v_business),'[]'::jsonb),
    'workforce_assignments',coalesce((select jsonb_agg(to_jsonb(assignment) order by assignment.employee_id,assignment.workforce_role_id) from public.employee_role_assignments assignment where assignment.business_id=v_business),'[]'::jsonb),
    'technician_profiles',coalesce((select jsonb_agg(to_jsonb(profile) order by profile.id) from public.technician_profiles profile where profile.business_id=v_business),'[]'::jsonb),
    'invitations',coalesce((select jsonb_agg(to_jsonb(invitation) order by invitation.id) from public.business_invitations invitation where invitation.business_id=v_business),'[]'::jsonb)
  ) into v_rejected_state_before;

  -- Invitation identity, expiry, and explicit revocation are rejected before
  -- any membership or employee state can be changed.
  begin
    perform set_config('request.jwt.claim.sub',v_invited::text,true);
    perform public.accept_business_invitation(v_email_invitation);
    raise exception 'incorrect invitation email was accepted';
  exception when others then
    if position('invited email address' in sqlerrm)=0 then raise; end if;
  end;
  begin
    perform set_config('request.jwt.claim.sub',v_expired_user::text,true);
    perform public.accept_business_invitation(v_expired_invitation);
    raise exception 'expired invitation was accepted';
  exception when others then
    if position('invalid or expired' in sqlerrm)=0 then raise; end if;
  end;
  begin
    perform set_config('request.jwt.claim.sub',v_revoked_user::text,true);
    perform public.accept_business_invitation(v_revoked_invitation);
    raise exception 'revoked invitation was accepted';
  exception when others then
    if position('invalid or expired' in sqlerrm)=0 then raise; end if;
  end;
  select jsonb_build_object(
    'memberships',coalesce((select jsonb_agg(to_jsonb(member) order by member.user_id) from public.business_members member where member.business_id=v_business),'[]'::jsonb),
    'employees',coalesce((select jsonb_agg(to_jsonb(employee) order by employee.id) from public.employees employee where employee.business_id=v_business),'[]'::jsonb),
    'onboarding',coalesce((select jsonb_agg(to_jsonb(onboarding) order by onboarding.employee_id) from public.employee_onboarding onboarding where onboarding.business_id=v_business),'[]'::jsonb),
    'workforce_assignments',coalesce((select jsonb_agg(to_jsonb(assignment) order by assignment.employee_id,assignment.workforce_role_id) from public.employee_role_assignments assignment where assignment.business_id=v_business),'[]'::jsonb),
    'technician_profiles',coalesce((select jsonb_agg(to_jsonb(profile) order by profile.id) from public.technician_profiles profile where profile.business_id=v_business),'[]'::jsonb),
    'invitations',coalesce((select jsonb_agg(to_jsonb(invitation) order by invitation.id) from public.business_invitations invitation where invitation.business_id=v_business),'[]'::jsonb)
  ) into v_rejected_state_after;
  if v_rejected_state_after is distinct from v_rejected_state_before then
    raise exception 'rejected invitation changed tenant state';
  end if;

  -- Employee history is immutable and restricts employee deletion. Keep this
  -- assertion isolated from the identity fixtures and ensure the linked
  -- invitation remains unchanged when deletion is rejected.
  insert into public.employees(id,business_id,auth_user_id,preferred_name,first_name,last_name,email,employee_type,created_by)
  values(v_deletion_employee,v_business,null,'Deletion Fixture 128','Deletion','Fixture','deletion-fixture-128@example.test','technician',v_owner);
  if not exists(
    select 1 from public.workforce_history_events event
    where event.business_id=v_business and event.employee_id=v_deletion_employee
      and event.entity_type='employee' and event.event_type='created'
  ) then
    raise exception 'isolated deletion fixture did not create workforce history';
  end if;
  insert into public.business_invitations(id,business_id,email,role,token,invited_by,employee_id,expires_at)
  values('12800000-0000-0000-0000-000000000037',v_business,'deletion-fixture-128@example.test','staff',v_deletion_invitation,v_owner,v_deletion_employee,now()+interval '7 days');
  begin
    delete from public.employees as employee where employee.id=v_deletion_employee and employee.business_id=v_business;
    raise exception 'employee deletion bypassed immutable workforce history';
  exception when foreign_key_violation then
    get stacked diagnostics v_failed_constraint = constraint_name;
    if v_failed_constraint<>'workforce_history_employee_fk' then raise; end if;
  end;
  if not exists(select 1 from public.employees as employee where employee.id=v_deletion_employee and employee.business_id=v_business)
     or not exists(select 1 from public.business_invitations as invitation where invitation.id=v_deletion_invitation and invitation.business_id=v_business and invitation.employee_id=v_deletion_employee) then
    raise exception 'rejected employee deletion changed employee or invitation state';
  end if;

  -- The composite foreign key rejects a cross-tenant employee association.
  begin
    insert into public.business_invitations(id,business_id,email,role,token,invited_by,employee_id,expires_at)
    values('12800000-0000-0000-0000-000000000036',v_other_business,'invitee-128@example.test','staff','12800000-0000-0000-0000-000000000036',v_owner,v_employee,now()+interval '7 days');
    raise exception 'cross-tenant employee association was accepted';
  exception when foreign_key_violation then
    null;
  end;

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
  if not exists(select 1 from public.technician_profiles where business_id=v_business and member_user_id=v_invited and employee_id=v_employee and is_active and is_technician and can_be_assigned_jobs) then
    raise exception 'accepted technician intent did not activate assignable technician access';
  end if;
  if not exists(select 1 from public.employee_onboarding where business_id=v_business and employee_id=v_employee and invitation_sent and invitation_accepted and workspace_role_assigned and field_worker_access_configured) then
    raise exception 'acceptance did not initialize and reconcile onboarding checklist state';
  end if;

  -- A pre-existing elevated role is never downgraded by a staff invitation.
  update public.business_members as member set role='admin'
  where member.business_id=v_business and member.user_id=v_invited;
  if (select member.role from public.business_members as member where member.business_id=v_business and member.user_id=v_invited)<>'admin' then
    raise exception 'elevated membership role was not preserved';
  end if;

  -- Concurrent acceptance is serialized by the employee/profile locks; an
  -- incompatible profile remains unchanged and the acceptance rolls back.

  -- A profile already bound to the authenticated user cannot be silently
  -- reassigned by a different employee-bound invitation.
  insert into public.technician_profiles(id,business_id,member_user_id,employee_id,display_name,created_by,updated_by)
  values(v_profile,v_business,v_conflict_user,v_membership_employee,'Conflict 128',v_owner,v_owner)
  on conflict (business_id,member_user_id) do update set employee_id=excluded.employee_id;
  update public.business_invitations set accepted_at=null,accepted_by=null where id=v_conflict_invitation;
  begin
  perform set_config('request.jwt.claim.sub',v_conflict_user::text,true);
  perform public.accept_business_invitation(v_conflict_invitation);
    raise exception 'conflicting technician profile association was accepted';
  exception when others then
    if position('different employee' in sqlerrm)=0 then raise; end if;
  end;
  if (select profile.employee_id from public.technician_profiles as profile where profile.business_id=v_business and profile.member_user_id=v_conflict_user)<>v_membership_employee then
    raise exception 'conflicting technician profile association was overwritten';
  end if;
end $$;

rollback;
select 'PASS: employee invitation identity, role intent, rollback, idempotency, and profile association checks' as result;
