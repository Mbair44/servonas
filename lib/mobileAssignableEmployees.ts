import type { SupabaseClient } from "@supabase/supabase-js";

const one = <T,>(value: T | T[] | null | undefined) => Array.isArray(value) ? value[0] ?? null : value ?? null;

/** Matches the web job-assignment technician eligibility filters without scheduling any work. */
export async function loadMobileAssignableEmployees(db: SupabaseClient, businessId: string) {
  const [technicians, assignments] = await Promise.all([
    db.from("technician_profiles")
      .select("id,employee_id,employees!technician_profiles_employee_tenant_fk(preferred_name,profile_photo_url,is_active,employment_status,termination_date)")
      .eq("business_id", businessId).eq("is_active", true).eq("is_technician", true).eq("can_be_assigned_jobs", true)
      .eq("employees.is_active", true).eq("employees.employment_status", "active").is("employees.termination_date", null)
      .order("id"),
    db.from("employee_role_assignments")
      .select("employee_id,workforce_roles!employee_roles_role_tenant_fk(name)")
      .eq("business_id", businessId).eq("is_active", true),
  ]);
  if (technicians.error || assignments.error) throw new Error("Assignable employees are temporarily unavailable.");

  const rolesByEmployeeId = new Map<string, string[]>();
  for (const assignment of assignments.data ?? []) {
    const role = one((assignment as { workforce_roles?: { name?: string } | { name?: string }[] | null }).workforce_roles);
    if (!assignment.employee_id || !role?.name) continue;
    rolesByEmployeeId.set(assignment.employee_id, [...(rolesByEmployeeId.get(assignment.employee_id) ?? []), role.name]);
  }
  return (technicians.data ?? []).flatMap((technician) => {
    const employee = one((technician as { employees?: { preferred_name?: string; profile_photo_url?: string | null } | { preferred_name?: string; profile_photo_url?: string | null }[] | null }).employees);
    if (!technician.employee_id || !employee?.preferred_name) return [];
    return [{ id: technician.id, employeeId: technician.employee_id, displayName: employee.preferred_name, roles: rolesByEmployeeId.get(technician.employee_id) ?? [], profileImageUrl: employee.profile_photo_url ?? null }];
  });
}
