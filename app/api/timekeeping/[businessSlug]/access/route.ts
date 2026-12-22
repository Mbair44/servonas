import {NextResponse} from "next/server";
import {requireWorkspace} from "@/lib/workspace";
import {getCapabilityAccess} from "@/lib/entitlements/service";
import {canManageBusiness} from "@/lib/access";
export async function GET(_request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 try{
  const {businessSlug}=await params,{supabase,business,user,role}=await requireWorkspace(businessSlug);
  const capability=await getCapabilityAccess(supabase,business.id,"timekeeping");
  const [{data:employee},{data:settings},{data:period}]=await Promise.all([
   supabase.from("employees").select("id").eq("business_id",business.id).eq("auth_user_id",user.id).eq("is_active",true).maybeSingle(),
   supabase.from("business_timekeeping_settings").select("enabled").eq("business_id",business.id).maybeSingle(),
   canManageBusiness(role)?supabase.from("pay_periods").select("id").eq("business_id",business.id).limit(1).maybeSingle():Promise.resolve({data:null}),
  ]);
  return NextResponse.json({allowed:capability.allowed&&Boolean(settings?.enabled&&(employee||canManageBusiness(role))),historyVisible:Boolean(period)},{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({allowed:false,historyVisible:false});}
}
