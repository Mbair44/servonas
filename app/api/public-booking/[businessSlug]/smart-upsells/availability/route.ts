import {NextResponse} from "next/server";
import {loadPublicBookingSettings} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {mixedPackageCheckoutEnabled} from "@/lib/mixedCheckoutGate";
import {loadPublicRentalPackages} from "@/lib/publicRentalPackages";
import {parseRentalSelections,mixedCartEquipment,type RentalSelection} from "@/lib/mixedRentalCart";
import {packagePreviewSchedule} from "@/lib/packageAvailability";
import {previewMobileRentalAvailability} from "@/lib/mobileRentalPreview";
export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,settings=await loadPublicBookingSettings(businessSlug),db=getSupabaseAdmin();
 if(!settings||!db||!mixedPackageCheckoutEnabled(settings.business_id))return NextResponse.json({available:[]},{headers:{"Cache-Control":"no-store"}});
 try{const body=await request.json() as {selections?:unknown;candidateIds?:unknown;start?:string;end?:string};const selections=parseRentalSelections(body.selections);const ids=Array.isArray(body.candidateIds)?body.candidateIds.filter((id):id is string=>typeof id==="string"):[];if(!ids.length)return NextResponse.json({available:[]});const candidates=await loadPublicRentalPackages(db,settings.business_id,ids);const byId=new Map(candidates.map(pkg=>[pkg.card.id,pkg]));if(typeof body.start!=="string"||typeof body.end!=="string")return NextResponse.json({available:[]});const schedule=packagePreviewSchedule(body.start,body.end);const available:string[]=[];for(const id of ids){const pkg=byId.get(id);if(!pkg)continue;const next=[...selections,{kind:"package",id,quantity:1} as RentalSelection];const equipment=mixedCartEquipment(next,new Map([...byId].map(([key,value])=>[key,value.items])));const result=await previewMobileRentalAvailability(db,settings.business_id,{items:equipment,schedule},true);if(!result.conflicts.length&&result.packageResources?.length)available.push(id);}return NextResponse.json({available},{headers:{"Cache-Control":"no-store"}});}catch{return NextResponse.json({available:[],unverified:true},{headers:{"Cache-Control":"no-store"}});}
}
