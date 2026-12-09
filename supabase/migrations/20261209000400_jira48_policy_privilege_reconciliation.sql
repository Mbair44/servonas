-- Jira #48: reconcile production policy/ACL drift with the intended
-- assignment-scoped workforce authorization model.

begin;

-- Remove both historical broad policy names and the replacement names so this
-- migration is safe to apply over either observed production state.
drop policy if exists "members can view jobs" on public.jobs;
drop policy if exists "office and assigned technicians view jobs" on public.jobs;
create policy "office and assigned technicians view jobs" on public.jobs
  for select to authenticated using (
    public.has_business_role(business_id,array['owner','admin','manager'])
    or public.is_assigned_technician(business_id,id)
  );

drop policy if exists "members can view customers" on public.customers;
drop policy if exists "Members can view customers" on public.customers;
drop policy if exists "office and assigned technicians view customers" on public.customers;
create policy "office and assigned technicians view customers" on public.customers
  for select to authenticated using (
    public.has_business_role(business_id,array['owner','admin','manager'])
    or public.technician_can_access_customer(business_id,id)
  );

drop policy if exists "members can view service locations" on public.service_locations;
drop policy if exists "office and assigned technicians view locations" on public.service_locations;
create policy "office and assigned technicians view locations" on public.service_locations
  for select to authenticated using (
    public.has_business_role(business_id,array['owner','admin','manager'])
    or public.technician_can_access_location(business_id,id)
  );

drop policy if exists "members can view job assignments" on public.job_assignments;
drop policy if exists "office and assigned technicians view assignments" on public.job_assignments;
create policy "office and assigned technicians view assignments" on public.job_assignments
  for select to authenticated using (
    public.has_business_role(business_id,array['owner','admin','manager'])
    or public.is_assigned_technician(business_id,job_id)
  );

drop policy if exists "members can view job history" on public.job_status_history;
drop policy if exists "office and assigned technicians view job history" on public.job_status_history;
create policy "office and assigned technicians view job history" on public.job_status_history
  for select to authenticated using (
    public.has_business_role(business_id,array['owner','admin','manager'])
    or public.is_assigned_technician(business_id,job_id)
  );

drop policy if exists "members can view job photos" on public.job_photos;
drop policy if exists "office and assigned technicians view job photos" on public.job_photos;
create policy "office and assigned technicians view job photos" on public.job_photos
  for select to authenticated using (
    public.has_business_role(business_id,array['owner','admin','manager'])
    or public.is_assigned_technician(business_id,job_id)
  );

drop policy if exists "members can view technician profiles" on public.technician_profiles;
drop policy if exists "office and technicians view technician profiles" on public.technician_profiles;
create policy "office and technicians view technician profiles" on public.technician_profiles
  for select to authenticated using (
    public.has_business_role(business_id,array['owner','admin','manager'])
    or (
      member_user_id=auth.uid()
      and is_active=true
      and exists (
        select 1
        from public.employees employee
        where employee.business_id=technician_profiles.business_id
          and employee.id=technician_profiles.employee_id
          and employee.is_active=true
      )
    )
  );

-- Client roles never need TRUNCATE on operational workforce data.
revoke truncate on public.employees,
  public.employee_compensation_rates,
  public.employee_onboarding,
  public.employee_role_assignments,
  public.recruiting_hires,
  public.business_invitations,
  public.business_members,
  public.job_applications,
  public.job_postings,
  public.technician_profiles,
  public.jobs,
  public.job_assignments,
  public.customers,
  public.service_locations,
  public.job_status_history,
  public.job_photos,
  public.bookings,
  public.rental_manifest_progress
from public,anon,authenticated;

-- No client role may execute these workforce authorization/mutation helpers
-- unless explicitly listed below.
revoke all on function public.hire_recruiting_applicant(uuid,uuid,text,text,date,text,integer,text,uuid,text) from public,anon;
grant execute on function public.hire_recruiting_applicant(uuid,uuid,text,text,date,text,integer,text,uuid,text) to authenticated;
revoke all on function public.set_employee_compensation(uuid,text,integer,text,date) from public,anon;
grant execute on function public.set_employee_compensation(uuid,text,integer,text,date) to authenticated;
revoke all on function public.accept_business_invitation(uuid) from public,anon;
grant execute on function public.accept_business_invitation(uuid) to authenticated;
revoke all on function public.is_assigned_technician(uuid,uuid) from public,anon;
grant execute on function public.is_assigned_technician(uuid,uuid) to authenticated,service_role;
revoke all on function public.technician_can_access_customer(uuid,uuid) from public,anon;
grant execute on function public.technician_can_access_customer(uuid,uuid) to authenticated,service_role;
revoke all on function public.technician_can_access_location(uuid,uuid) from public,anon;
grant execute on function public.technician_can_access_location(uuid,uuid) to authenticated,service_role;
revoke all on function public.transition_assigned_job_status(uuid,text) from public,anon;
grant execute on function public.transition_assigned_job_status(uuid,text) to authenticated;
revoke all on function public.transition_assigned_job_status_v2(uuid,text,uuid) from public,anon;
grant execute on function public.transition_assigned_job_status_v2(uuid,text,uuid) to authenticated;
revoke all on function public.append_assigned_job_note(uuid,text) from public,anon;
grant execute on function public.append_assigned_job_note(uuid,text) to authenticated;
revoke all on function public.append_assigned_job_note_v2(uuid,text,uuid) from public,anon;
grant execute on function public.append_assigned_job_note_v2(uuid,text,uuid) to authenticated;
revoke all on function public.is_active_assigned_job_technician(uuid,uuid) from public,anon;
grant execute on function public.is_active_assigned_job_technician(uuid,uuid) to authenticated,service_role;
revoke all on function public.is_active_primary_job_technician(uuid,uuid) from public,anon;
grant execute on function public.is_active_primary_job_technician(uuid,uuid) to authenticated,service_role;

commit;
