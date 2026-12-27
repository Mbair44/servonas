import {removalCommitFailure} from "@/lib/bookingManage/removalCommitFailure";
import {NextResponse} from "next/server";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {packageWebEditorEnabled} from "@/lib/bookingManage/packageAmendmentGate";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}) {
 const {businessSlug}=await params,{business,role,user}=await requireWorkspace(businessSlug);
 if(!["owner","admin"].includes(role)||!packageWebEditorEnabled(business.id))return NextResponse.json({error:"Forbidden.",outcome:"rejected"},{status:403});
 const db=getSupabaseAdmin(),body=await request.json().catch(()=>null);
 if(!db||[body?.bookingId,body?.amendmentId,body?.revisionId].some(x=>typeof x!=="string"||!uuid.test(x)))
  return NextResponse.json({error:"Invalid amendment.",outcome:"rejected"},{status:400});
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{
  const {data,error}=await db.rpc("commit_jira136_with_confirmation",{p_business:business.id,
   p_booking:body.bookingId,p_amendment:body.amendmentId,p_revision:body.revisionId,p_actor:user.id,p_notify:body.notifyCustomer===true,p_kind:"remove"}).abortSignal(controller.signal);
  if(error){const failure=removalCommitFailure(error);return NextResponse.json(failure.body,{status:failure.status});}
  return NextResponse.json(data);
 }catch{
  return NextResponse.json({error:"The save outcome is unknown. Verify the same amendment before making another change.",outcome:"unknown"},{status:504});
 }finally{clearTimeout(timer);}
}
