import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {validateEmployeeProfile} from "../lib/workforce.ts";

const form=readFileSync("components/EmployeeForm.tsx","utf8");
const console=readFileSync("components/EmployeeManagementConsole.tsx","utf8");
const invitation=readFileSync("app/app/[businessSlug]/team/actions.ts","utf8");
const workforce=readFileSync("app/app/[businessSlug]/team/workforceActions.ts","utf8");
const migration=readFileSync("supabase/migrations/20261211160000_sync_employee_onboarding_acceptance_state.sql","utf8");
const appliedMigration=readFileSync("supabase/migrations/20261211013000_employee_invitation_identity_and_technician_intent.sql","utf8");
const initializationMigration=readFileSync("supabase/migrations/20261211180000_employee_onboarding_initialization_and_backfill.sql","utf8");

test("employee profile requires first and last names server-side",()=>{
 assert.equal(validateEmployeeProfile({preferredName:"Taylor",firstName:"",lastName:"Rivera",email:null,profilePhotoUrl:null,hireDate:null,terminationDate:null,isActive:true}),"First name is required.");
 assert.equal(validateEmployeeProfile({preferredName:"Taylor",firstName:"Taylor",lastName:"",email:null,profilePhotoUrl:null,hireDate:null,terminationDate:null,isActive:true}),"Last name is required.");
 assert.equal(validateEmployeeProfile({preferredName:"",firstName:"",lastName:"Rivera",email:null,profilePhotoUrl:null,hireDate:null,terminationDate:null,isActive:true}),"First name is required.");
});

test("employee forms expose accessible required identity and invitation fields",()=>{
 assert.match(form,/name="firstName"[^>]*aria-required="true"/);
 assert.match(form,/name="lastName"[^>]*aria-required="true"/);
 assert.match(console,/required[^>]*name="firstName"/);
 assert.match(console,/required[^>]*name="lastName"/);
 assert.match(console,/name="email"[^>]*required/);
});

test("invitation server path requires a complete tenant employee and preserves technician intent",()=>{
 assert.match(invitation,/first_name,last_name,email/);
 assert.match(invitation,/employee_id: employee\.id/);
 assert.match(invitation,/technician_access_requested: technicianAccess/);
 assert.match(invitation,/first name, last name, and matching email/);
});

test("employee forms use pending-safe submit controls",()=>{
 assert.match(console,/useFormStatus/);
 assert.match(console,/disabled=\{pending\}/);
 assert.match(console,/Saving…/);
});

test("quick-add exposes structured action-state handling for validation and persistence failures",()=>{
 assert.match(workforce,/export async function createEmployeeAction/);
 assert.match(workforce,/An email address is required when inviting/);
 assert.match(workforce,/Employee was saved, but workforce roles could not be saved/);
 assert.match(workforce,/Employee added without login access/);
});

test("collection permission remains a separate form action",()=>{
 assert.match(form,/button formAction=\{collectionAction\}/);
 assert.match(form,/name="collectionPermission"/);
});

test("invitation acceptance rejects account and technician association conflicts",()=>{
 assert.match(migration,/already linked to another account/);
 assert.match(migration,/Technician access is linked to a different employee/);
 assert.match(migration,/employee already has technician access for another account/);
  assert.match(migration,/Technician access is not enabled for this employee role/);
 assert.match(migration,/is distinct from v_email/);
});

test("invitation acceptance preserves authorization, idempotency, and tenant-safe deletion",()=>{
  assert.match(migration,/inv\.expires_at>now\(\)/);
 assert.match(migration,/for update/);
 assert.match(migration,/when member\.role='owner' then 'owner'/);
 assert.match(appliedMigration,/foreign key \(business_id, employee_id\)/);
 assert.match(appliedMigration,/on delete set null \(employee_id\)/);
  assert.match(migration,/accepted_at is not null/);
  assert.match(migration,/accepted_by is distinct from v_user/);
 assert.match(migration,/on conflict on constraint technician_profiles_business_member_unique/);
 assert.match(migration,/profile\.employee_id is null or profile\.employee_id=excluded\.employee_id/);
 assert.match(migration,/select \* into v_profile from public\.technician_profiles p/);
 assert.match(migration,/revoke all on function public\.accept_business_invitation\(uuid\) from public,anon/);
});

test("database behavioral harness covers rollback, idempotency, and tenant-safe technician intent",()=>{
 const behavioral=readFileSync("scripts/employee_onboarding_identity_behavioral.sql","utf8");
 assert.match(behavioral,/already linked to another account/);
 assert.match(behavioral,/accepted_at is not null/);
 assert.match(behavioral,/on conflict/);
 assert.match(behavioral,/employee_type='technician'/);
 assert.match(behavioral,/rollback/);
});

test("acceptance synchronizes workspace checklist state without changing selected workforce roles",()=>{
 const migration=readFileSync("supabase/migrations/20261211160000_sync_employee_onboarding_acceptance_state.sql","utf8");
 assert.match(migration,/workspace_role_assigned=true/);
 assert.match(migration,/invitation_accepted=true/);
 assert.doesNotMatch(migration,/insert into public\.employee_role_assignments|update public\.employee_role_assignments/);
});

test("checklist reconciliation changes only accepted employee-bound checklist facts",()=>{
 const migration=readFileSync("supabase/migrations/20261211160000_sync_employee_onboarding_acceptance_state.sql","utf8");
 const reconciliation=migration.split("create or replace function",1)[0];
 assert.match(reconciliation,/invitation\.accepted_at is not null/);
 assert.match(reconciliation,/invitation\.accepted_by=employee\.auth_user_id/);
 assert.match(reconciliation,/invitation\.revoked_at is null/);
 assert.match(reconciliation,/join public\.business_members member/);
 assert.doesNotMatch(reconciliation,/insert into public\.business_members/);
 assert.doesNotMatch(reconciliation,/employee_role_assignments/);
});

test("employee onboarding is initialized for direct creation and backfilled idempotently",()=>{
 const onboardingPart=initializationMigration.split("-- Preserve explicitly selected workforce roles",1)[0];
 assert.match(onboardingPart,/create trigger employees_initialize_onboarding/);
 assert.match(onboardingPart,/on conflict\(employee_id\) do nothing/);
 assert.match(onboardingPart,/where not exists \(\s*select 1 from public\.employee_onboarding/);
 assert.match(onboardingPart,/invitation\.accepted_by=employee\.auth_user_id/);
 assert.doesNotMatch(onboardingPart,/insert into public\.business_members/);
 assert.doesNotMatch(onboardingPart,/insert into public\.employee_role_assignments/);
});

test("workspace membership does not add Office Staff over explicit workforce roles",()=>{
 assert.match(initializationMigration,/v_has_explicit_workforce_role/);
 assert.match(initializationMigration,/workforce_role\.role_key not in \('owner','manager','office_staff'\)/);
 assert.match(initializationMigration,/if not coalesce\(v_has_explicit_workforce_role,false\) then/);
 assert.doesNotMatch(initializationMigration,/delete from public\.employee_role_assignments/);
});

test("workspace membership reconciles existing tenant employees without identity collisions",()=>{
 assert.match(initializationMigration,/lower\(email\)=v_email/);
 assert.match(initializationMigration,/auth_user_id=coalesce\(auth_user_id,new\.user_id\)/);
 assert.match(initializationMigration,/Employee email is already linked to another account/);
 assert.match(initializationMigration,/returning id into v_employee_id/);
 assert.doesNotMatch(initializationMigration,/returning id,auth_user_id into v_employee_id/);
 assert.match(initializationMigration,/if v_employee_id is null then\s+insert into public\.employees/s);
 assert.match(initializationMigration,/on conflict\(business_id,auth_user_id\) where auth_user_id is not null\s+do update set updated_at=now\(\)/s);
 assert.match(initializationMigration,/v_has_explicit_workforce_role/);
});

test("technician intent is presented separately from pending workspace role",()=>{
 const team=readFileSync("app/app/[businessSlug]/team/page.tsx","utf8");
 const console=readFileSync("components/EmployeeManagementConsole.tsx","utf8");
 const detail=readFileSync("app/app/[businessSlug]/team/[employeeId]/page.tsx","utf8");
 assert.match(team,/technician_access_requested/);
 assert.match(console,/technician capability requested/);
 assert.match(detail,/workspace-access invitation/);
 assert.match(detail,/technician capability requested after acceptance/);
});

test("quick creation validates technician configuration before inserting the employee",()=>{
 const validation=workforce.indexOf('if(technicianAccess){',workforce.indexOf('export async function createEmployeeAction'));
 const insertion=workforce.indexOf('.from("employees").insert(',validation);
 assert.ok(validation>0&&insertion>validation);
 assert.match(workforce.slice(validation,insertion),/Select the Technician workforce role before requesting technician access/);
 assert.match(workforce.slice(validation,insertion),/payload.employee_type="technician"/);
});

test("existing employee invitations show separate technician intent and preserve resend intent",()=>{
 const detail=readFileSync("app/app/[businessSlug]/team/[employeeId]/page.tsx","utf8");
 assert.match(detail,/name="employeeId" value=\{employeeId\}/);
 assert.match(detail,/name="technicianAccess"/);
 assert.match(console,/Request technician capability after acceptance/);
 const resend=invitation.slice(invitation.indexOf('export async function resendInvitation'));
 assert.doesNotMatch(resend,/technician_access_requested:\s*false/);
});

test("onboarding invitation fact is synchronized without granting access",()=>{
 const sync=readFileSync("supabase/migrations/20261214180000_employee_invitation_onboarding_sent.sql","utf8");
 assert.match(sync,/after insert or update of employee_id,accepted_at/);
 assert.match(sync,/invitation_sent=true/);
 assert.doesNotMatch(sync,/insert into public\.business_members|insert into public\.technician_profiles/);
});

test("invitation callback resumes a signed-in user without a new auth session",()=>{
 const callback=readFileSync("app/auth/invite-callback/page.tsx","utf8");
 assert.match(callback,/if \(!accessToken && !refreshToken && !code\)/);
 assert.match(callback,/supabase\.auth\.getUser\(\)/);
 assert.match(callback,/window\.location\.replace\(next\)/);
 assert.match(callback,/login\?next=/);
});

test("Team loads workforce assignments separately and prioritizes active membership",()=>{
 const team=readFileSync("app/app/[businessSlug]/team/page.tsx","utf8");
 assert.match(team,/from\("employee_role_assignments"\)/);
 assert.doesNotMatch(team,/employee_role_assignments!employee_roles_employee_tenant_fk/);
 assert.match(team,/membership\?"active":invitation\?"invited"/);
});

test("employee form preserves submitted values and exposes actionable errors",()=>{
 assert.match(form,/useEffect\(\(\)=>\{if\(!state\.values/);
 assert.match(form,/noValidate/);
 assert.match(form,/aria-invalid=\{Boolean\(state\.fieldErrors\?\.firstName&&!editedFields\.firstName\)\}/);
 assert.match(console,/currentCreateState\.fieldErrors\?\.email/);
 assert.match(console,/noValidate/);
});
