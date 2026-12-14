-- Record invitation creation as an onboarding fact. This does not grant access.
create or replace function public.mark_employee_onboarding_invitation_sent()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.employee_id is not null then
    insert into public.employee_onboarding(
      employee_id,business_id,status,invitation_sent
    ) values (
      new.employee_id,new.business_id,
      case when new.accepted_at is not null then 'account_accepted' else 'invited' end,
      true
    )
    on conflict(employee_id) do update
      set invitation_sent=true,updated_at=now(),
          status=case
            when public.employee_onboarding.status='not_started'
              then excluded.status
            when public.employee_onboarding.status='invited'
              and new.accepted_at is not null then 'account_accepted'
            else public.employee_onboarding.status
          end;
  end if;
  return new;
end $$;

drop trigger if exists business_invitations_mark_onboarding_sent on public.business_invitations;
create trigger business_invitations_mark_onboarding_sent
after insert or update of employee_id,accepted_at on public.business_invitations
for each row execute function public.mark_employee_onboarding_invitation_sent();

-- Repair only the proven missing fact for existing employee-bound invitations.
-- Completed milestones and all authorization records are left untouched.
update public.employee_onboarding o
set invitation_sent=true,updated_at=now()
where not o.invitation_sent
  and exists (
    select 1 from public.business_invitations i
    where i.business_id=o.business_id and i.employee_id=o.employee_id
  );

revoke all on function public.mark_employee_onboarding_invitation_sent() from public,anon;
