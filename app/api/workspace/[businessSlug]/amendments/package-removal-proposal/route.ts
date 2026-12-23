import {createHash} from "node:crypto";
import {NextResponse} from "next/server";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {packageWebEditorEnabled} from "@/lib/bookingManage/packageAmendmentGate";
import {previewStandaloneRemoval} from "@/lib/bookingManage/packageRemovalPreview";
import {canonicalJson} from "@/lib/financial/amendmentQuote";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}) {
 const {businessSlug}=await params,{business,role,user}=await requireWorkspace(businessSlug);
 if(!["owner","admin"].includes(role)||!packageWebEditorEnabled(business.id))return NextResponse.json({error:"Forbidden."},{status:403});
 const db=getSupabaseAdmin(),body=await request.json().catch(()=>null);
 if(!db||!uuid.test(body?.bookingId??"")||!Array.isArray(body?.removals)||
  body.removals.some((x:any)=>!uuid.test(x?.bookingItemId??"")||!Number.isSafeInteger(x?.quantity)||x.quantity<1)||
  (body.additions!==undefined&&(!Array.isArray(body.additions)||body.additions.length>50||
    body.additions.some((x:any)=>!uuid.test(x?.inventoryItemId??"")||!Number.isSafeInteger(x?.quantity)||x.quantity<1||x.quantity>10000)||
    !Number.isSafeInteger(body.discountBasisPoints)||body.discountBasisPoints<0||body.discountBasisPoints>10000||
    (body.discountBasisPoints>0&&body.discountAuthorized!==true)))||
  typeof body.authorizationReason!=="string"||!body.authorizationReason.trim()||body.authorizationReason.length>1000)
  return NextResponse.json({error:"Invalid removal request."},{status:400});
 try{
  const quote=await previewStandaloneRemoval(db,{businessId:business.id,bookingId:body.bookingId,
   removals:body.removals,authorizationReason:body.authorizationReason,additions:body.additions,discountBasisPoints:body.discountBasisPoints});
  const summary={bookingId:quote.bookingId,baseRevision:quote.baseRevision,original:quote.original,
   plan:quote.plan,revised:quote.revised,authorizationReason:quote.authorizationReason,
   addition:quote.addition?{plan:quote.addition.plan,priceEvidence:quote.addition.priceEvidence,
    taxEvidence:quote.addition.taxEvidence,inventoryDemand:quote.addition.inventoryDemand,
    additionalTaxCents:quote.addition.revised.additionalTaxCents}:null,discountBasisPoints:body.discountBasisPoints??0};
  const displayedSummaryHash=createHash("sha256").update(canonicalJson(summary)).digest("hex");
  if(body.action==="preview")return NextResponse.json({summary,displayedSummaryHash});
  if(body.action!=="propose"||body.displayedSummaryHash!==displayedSummaryHash||
   typeof body.idempotencyKey!=="string"||!/^[A-Za-z0-9:_-]{8,160}$/.test(body.idempotencyKey))
   return NextResponse.json({error:"Refresh the preview before confirming."},{status:409});
  const expired=await db.rpc("expire_jira136_removal_proposals",{p_business:business.id,p_booking:body.bookingId});
  if(expired.error)throw new Error("Expired proposals could not be checked. Try again.");
  const {data,error}=await db.rpc("create_preserved_package_removal_proposal",{
   p_business:business.id,p_booking:body.bookingId,p_actor:user.id,p_key:body.idempotencyKey,
   p_base:quote.baseRevision,p_quote:{...quote,displayedSummaryHash,discountBasisPoints:body.discountBasisPoints??0},p_fingerprint:displayedSummaryHash});
  if(error||!data?.length)throw new Error("The proposal could not be saved.");
  return NextResponse.json({summary,displayedSummaryHash,amendmentId:data[0].amendment_id,revisionId:data[0].revision_id});
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Preview unavailable."},{status:409});}
}
