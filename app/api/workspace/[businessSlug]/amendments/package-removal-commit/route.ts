import {NextResponse} from "next/server";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {packageWebEditorEnabled} from "@/lib/bookingManage/packageAmendmentGate";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}) {
 const {businessSlug}=await params,{business,role}=await requireWorkspace(businessSlug);
 if(!["owner","admin"].includes(role)||!packageWebEditorEnabled(business.id))return NextResponse.json({error:"Forbidden."},{status:403});
 const db=getSupabaseAdmin(),body=await request.json().catch(()=>null);
 if(!db||[body?.bookingId,body?.amendmentId,body?.revisionId].some(x=>typeof x!=="string"||!uuid.test(x)))
  return NextResponse.json({error:"Invalid amendment."},{status:400});
 const {data,error}=await db.rpc("commit_preserved_package_removal",{p_business:business.id,
  p_booking:body.bookingId,p_amendment:body.amendmentId,p_revision:body.revisionId});
 if(error)return NextResponse.json({error:"Removal could not be committed. Refresh or request review.",code:error.code},{status:409});
 return NextResponse.json(data);
}
