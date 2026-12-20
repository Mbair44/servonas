import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { canManageCustomers } from "../lib/access.ts";
import { loadMobileAssignableEmployees } from "../lib/mobileAssignableEmployees.ts";
import { MobileApiError, parseMobileBearerToken, requireMobileWorkspace } from "../lib/mobileApi.ts";
import { mobileAssignableEmployeesResponseSchema } from "../packages/shared/src/index.ts";

const businessId = "00000000-0000-4000-8000-000000000001";
const profileId = "00000000-0000-4000-8000-000000000002";
const employeeId = "00000000-0000-4000-8000-000000000003";
const requestId = "00000000-0000-4000-8000-000000000004";

type Result = { data: unknown; error: null };
class Query {
  private readonly result: Result;
  private readonly calls: string[];
  constructor(result: Result, calls: string[]) { this.result = result; this.calls = calls; }
  select(value: string) { this.calls.push(`select:${value}`); return this; }
  eq(column: string, value: unknown) { this.calls.push(`eq:${column}=${value}`); return this; }
  is(column: string, value: unknown) { this.calls.push(`is:${column}=${value}`); return this; }
  order(column: string) { this.calls.push(`order:${column}`); return this; }
  then<TResult1 = Result, TResult2 = never>(ok?: ((value: Result) => TResult1 | PromiseLike<TResult1>) | null, fail?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null) { return Promise.resolve(this.result).then(ok, fail); }
}

function mockDatabase() {
  const calls: string[] = [];
  const rows: Record<string, unknown> = {
    assignable_technician_directory_v1: [{ id: profileId, employee_id: employeeId, preferred_name: "Taylor Tech", profile_photo_url: null }],
    employee_role_assignments: [{ employee_id: employeeId, workforce_roles: { name: "Field technician" } }],
  };
  return { calls, from(table: string) { calls.push(`from:${table}`); return new Query({ data: rows[table], error: null }, calls); } };
}

test("assignable employees requires a bearer credential, office role, and current tenant workspace", async () => {
  assert.throws(() => parseMobileBearerToken(new Request("https://example.test")), (error: unknown) => error instanceof MobileApiError && error.code === "UNAUTHENTICATED");
  assert.equal(canManageCustomers("owner"), true);
  assert.equal(canManageCustomers("manager"), true);
  assert.equal(canManageCustomers("staff"), false);
  assert.throws(() => requireMobileWorkspace({ workspaces: [{ id: businessId, displayName: "Tenant A", membershipRole: "admin", technicianEligible: false, availableCapabilities: [] }] } as never, "00000000-0000-4000-8000-000000000099"), (error: unknown) => error instanceof MobileApiError && error.code === "FORBIDDEN");
  const route = await readFile(new URL("../app/api/v1/mobile/businesses/[businessId]/assignable-employees/route.ts", import.meta.url), "utf8");
  for (const marker of ["createMobileAuthorizationContext(request)", "requireMobileWorkspace(context, businessId)", "canManageCustomers(workspace.membershipRole)", "mobileAssignableEmployeesDataSchema.parse"]) assert.ok(route.includes(marker), marker);
});

test("assignable employee lookup is tenant-scoped, read-only, and returns only safe assignment fields", async () => {
  const db = mockDatabase();
  const employees = await loadMobileAssignableEmployees(db as never, businessId);
  assert.deepEqual(employees, [{ id: profileId, employeeId, displayName: "Taylor Tech", roles: ["Field technician"], profileImageUrl: null }]);
  assert.notEqual(employees[0].id, employees[0].employeeId, "assignment profile and employee IDs remain distinct");
  assert.equal(db.calls.filter(call => call === `eq:business_id=${businessId}`).length, 2);
  assert.ok(db.calls.every(call => !/^(insert|update|delete|upsert|rpc)/.test(call)), "no database mutation");
  assert.deepEqual(Object.keys(employees[0]).sort(), ["displayName", "employeeId", "id", "profileImageUrl", "roles"]);
});

test("employee eligibility matches technician assignment rules and excludes inactive or terminated records", async () => {
  const helper = await readFile(new URL("../lib/mobileAssignableEmployees.ts", import.meta.url), "utf8");
  assert.ok(helper.includes('from("assignable_technician_directory_v1")'));
  assert.ok(helper.includes('.eq("business_id", businessId)'));
  const eligibility = await readFile(new URL("../supabase/migrations/20261212191000_jira126_assignment_eligibility.sql", import.meta.url), "utf8");
  for (const predicate of [
    "t.business_id=p_business_id", "t.is_active", "t.is_technician", "t.can_be_assigned_jobs",
    "e.is_active", "e.employment_status='active'", "e.termination_date is null",
    "e.auth_user_id=t.member_user_id", "m.business_id=t.business_id",
  ]) assert.ok(eligibility.includes(predicate), predicate);
  assert.doesNotMatch(helper, /\b(?:email|phone|legal_name|compensation|salary|wage)\b/);
  assert.doesNotMatch(helper, /\.(?:insert|update|delete|upsert|rpc)\(/);
});

test("assignable employee contract and typed client preserve strict parsing and safe errors", async () => {
  const response = { requestId, data: { employees: [{ id: profileId, employeeId, displayName: "Taylor Tech", roles: ["Field technician"], profileImageUrl: null }] } };
  assert.equal(mobileAssignableEmployeesResponseSchema.safeParse(response).success, true);
  assert.equal(mobileAssignableEmployeesResponseSchema.safeParse({ ...response, data: { employees: [{ ...response.data.employees[0], employeeId: profileId, email: "private@example.test" }] } }).success, false);
  const api = await readFile(new URL("../apps/mobile/lib/api.ts", import.meta.url), "utf8");
  assert.match(api, /mobileAssignableEmployees\(businessId:string,signal\?:AbortSignal\):Promise<MobileAssignableEmployeesData>/);
  assert.match(api, /mobileApiPaths\.assignableEmployees\.replace\(":businessId",encodeURIComponent\(businessId\)\)/);
  assert.match(api, /mobileAssignableEmployeesResponseSchema,signal/);
  assert.match(api, /try\{return schema\.parse\(body\)\.data;\}catch\(error\)\{throw new MobileApiError\(0,invalidResponseMessage\(body,error,"mobile"\)\);\}/);
});
