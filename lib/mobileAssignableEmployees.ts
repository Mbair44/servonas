import type { SupabaseClient } from "@supabase/supabase-js";

const one = <T,>(value: T | T[] | null | undefined) => Array.isArray(value) ? value[0] ?? null : value ?? null;

/** Matches the web job-assignment technician eligibility filters without scheduling any work. */
export async function loadMobileAssignableEmployees(db: SupabaseClient, businessId: string) {
  const [technicians, assignments] = await Promise.all([
    db.from("assignable_technician_directory_v1")
      .select("id,employee_id,preferred_name,profile_photo_url")
      .eq("business_id", businessId)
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
    if (!technician.employee_id || !technician.preferred_name) return [];
    return [{ id: technician.id, employeeId: technician.employee_id, displayName: technician.preferred_name, roles: rolesByEmployeeId.get(technician.employee_id) ?? [], profileImageUrl: technician.profile_photo_url ?? null }];
  });
}
