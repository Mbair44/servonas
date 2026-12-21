import {NextResponse} from "next/server";
import {requireWorkspace} from "@/lib/workspace";
import {getCapabilityAccess} from "@/lib/entitlements/service";

export async function GET(_request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,{supabase,business,isPlatformAdmin}=await requireWorkspace(businessSlug);
 const features=["timekeeping","marketing_integrations","advanced_marketing_analytics","ai_assistant"] as const;
 try{
  const entries=await Promise.all(features.map(async feature=>[feature,isPlatformAdmin|| (await getCapabilityAccess(supabase,business.id,feature)).allowed] as const));
  return NextResponse.json({access:Object.fromEntries(entries)},{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({access:{}},{status:503,headers:{"Cache-Control":"private, no-store"}});}
}
