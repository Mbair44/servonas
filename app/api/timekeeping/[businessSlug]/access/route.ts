import {NextResponse} from "next/server";
import {requireWorkspaceCapability} from "@/lib/workspace";
export async function GET(_request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 try{const {businessSlug}=await params,{supabase,business,user,role}=await requireWorkspaceCapability(businessSlug,"timekeeping");const {data:employee}=await supabase.from("employees").select("id").eq("business_id",business.id).eq("auth_user_id",user.id).eq("is_active",true).maybeSingle();const {data:settings}=await supabase.from("business_timekeeping_settings").select("enabled").eq("business_id",business.id).maybeSingle();return NextResponse.json({allowed:Boolean(settings?.enabled&&(employee||role==="owner"||role==="admin"))});}catch{return NextResponse.json({allowed:false});}
}
