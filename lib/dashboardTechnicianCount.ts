import type {SupabaseClient} from "@supabase/supabase-js";

type CountResult = {status:"ok";count:number}|{status:"forbidden"|"unavailable"};

/** Uses the caller's RLS-bound client. Count employee rows, not shifts or profiles. */
export async function readDashboardTechniciansClockedIn(
  db:SupabaseClient,businessId:string,role:string
):Promise<CountResult>{
  if(!["owner","admin"].includes(role))return {status:"forbidden"};
  // Match the existing time_shifts SELECT policy, including owners without a reporting membership.
  const permission=await db.rpc("has_business_role",{p_business_id:businessId,p_roles:["owner","admin"]});
  if(permission.error)return {status:"unavailable"};
  if(permission.data!==true)return {status:"forbidden"};
  const {count,error}=await db.from("employees").select(
    "id,technician:technician_profiles!technician_profiles_employee_tenant_fk!inner(id),shift:time_shifts!time_shifts_business_id_employee_id_fkey!inner(id)",
    {count:"exact",head:true}
  ).eq("business_id",businessId).eq("is_active",true)
   .eq("technician.business_id",businessId).eq("technician.is_active",true)
   .eq("technician.is_technician",true).eq("technician.can_be_assigned_jobs",true)
   .eq("shift.business_id",businessId).eq("shift.status","open").is("shift.clock_out_at",null);
  if(error||count==null)return {status:"unavailable"};
  return {status:"ok",count};
}
