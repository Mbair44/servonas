import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {validateEmployeeProfile} from "../lib/workforce.ts";

const form=readFileSync("components/EmployeeForm.tsx","utf8");
const console=readFileSync("components/EmployeeManagementConsole.tsx","utf8");
const invitation=readFileSync("app/app/[businessSlug]/team/actions.ts","utf8");
const workforce=readFileSync("app/app/[businessSlug]/team/workforceActions.ts","utf8");

test("employee profile requires first and last names server-side",()=>{
 assert.equal(validateEmployeeProfile({preferredName:"Taylor",firstName:"",lastName:"Rivera",email:null,profilePhotoUrl:null,hireDate:null,terminationDate:null,isActive:true}),"First name is required.");
 assert.equal(validateEmployeeProfile({preferredName:"Taylor",firstName:"Taylor",lastName:"",email:null,profilePhotoUrl:null,hireDate:null,terminationDate:null,isActive:true}),"Last name is required.");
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
 assert.match(workforce,/Employee was created, but workforce roles could not be saved/);
 assert.match(workforce,/Employee profile saved successfully/);
});

test("collection permission remains a separate form action",()=>{
 assert.match(form,/button formAction=\{collectionAction\}/);
 assert.match(form,/name="collectionPermission"/);
});
