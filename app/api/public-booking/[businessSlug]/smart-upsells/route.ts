import {NextResponse} from "next/server";
import {loadPublicBookingSettings} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {mixedPackageCheckoutEnabled} from "@/lib/mixedCheckoutGate";
export async function GET(_request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,settings=await loadPublicBookingSettings(businessSlug),db=getSupabaseAdmin();
 if(!settings||!db||!mixedPackageCheckoutEnabled(settings.business_id))return NextResponse.json({enabled:false,categories:[]},{headers:{"Cache-Control":"no-store"}});
 const {data}=await db.from("smart_upsell_trigger_categories").select("category").eq("business_id",settings.business_id).eq("active",true);
 return NextResponse.json({enabled:true,categories:(data??[]).map(row=>String(row.category))},{headers:{"Cache-Control":"no-store"}});
}
