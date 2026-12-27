import {loadAmendmentReview} from "@/lib/bookingManage/amendmentReview";
import {createHash,randomUUID} from "node:crypto";
import {createMobileAuthorizationContext,requireMobileWorkspace,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {mobileSuccess,handleMobileApiError} from "@/lib/mobileApiResponse";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {packageAmendmentEnabled} from "@/lib/bookingManage/packageAmendmentGate";
import {loadRemovalContext,previewStandaloneRemoval} from "@/lib/bookingManage/packageRemovalPreview";
import {previewPreservedPackageAmendment} from "@/lib/bookingManage/packageAmendmentPreview";
import {canonicalJson} from "@/lib/financial/amendmentQuote";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha=(value:string)=>createHash("sha256").update(value).digest("hex");
type Params={params:Promise<{businessId:string;bookingId:string}>};

async function authorize(request:Request,params:Params["params"]){
 const {businessId,bookingId}=await params,context=await createMobileAuthorizationContext(request);
 const workspace=requireMobileWorkspace(context,businessId);
 if(!uuid.test(businessId)||!uuid.test(bookingId)||!["owner","admin"].includes(workspace.membershipRole)||
   process.env.JIRA136_NATIVE_EDITOR_ENABLED!=="true"||!packageAmendmentEnabled(businessId,"commit"))
  throw new MobileApiError("FORBIDDEN","Amendment editor unavailable.",403);
 const db=getSupabaseAdmin();
 if(!db)throw new MobileApiError("SERVICE_UNAVAILABLE","Amendment service unavailable.",503);
 return {db,businessId,bookingId,actor:context.user.id};
}
export async function GET(request:Request,{params}:Params){
 const requestId=newMobileRequestId();
 try{
  const {db,businessId,bookingId}=await authorize(request,params);
  const {booking,items}=await loadRemovalContext(db,businessId,bookingId);
  const {data:catalog,error}=await db.from("inventory_items").select("id,name,daily_price_cents,allow_quantity")
   .eq("business_id",businessId).eq("active",true).order("name").limit(1000);
  if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Catalog unavailable.",503);
  const reviewReasons=await loadAmendmentReview(db,businessId,bookingId,booking.job_id);
  return mobileSuccess({reviewReasons,bookingId:booking.id,items:items.map(x=>({id:x.id,inventoryItemId:x.inventory_item_id,
   name:x.item_name_snapshot??"Rental item",quantity:x.quantity})),catalog},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
export async function POST(request:Request,{params}:Params){
 const requestId=newMobileRequestId();
 try{
  const {db,businessId,bookingId,actor}=await authorize(request,params),body=await request.json().catch(()=>null);
  if(body?.action==="commit"){
   if(!uuid.test(body.amendmentId??"")||!uuid.test(body.revisionId??""))
    throw new MobileApiError("VALIDATION_FAILED","Invalid amendment.",400);
   const {data:revision,error:revisionError}=await db.from("booking_amendment_revisions")
    .select("amendment_id").eq("business_id",businessId).eq("booking_id",bookingId).eq("id",body.revisionId).maybeSingle();
   if(revisionError||revision?.amendment_id!==body.amendmentId)throw new MobileApiError("CONFLICT","Amendment changed.",409);
   const {data:amendment}=await db.from("booking_amendments").select("proposal_payload")
    .eq("business_id",businessId).eq("booking_id",bookingId).eq("id",body.amendmentId).maybeSingle();
   const kind=amendment?.proposal_payload?.kind==="preserved_package_add"?"add":
    amendment?.proposal_payload?.kind==="preserved_package_remove"?"remove":null;
   if(!kind)throw new MobileApiError("CONFLICT","Unsupported amendment.",409);
   const {data,error}=await db.rpc("commit_jira136_with_confirmation",{p_business:businessId,p_booking:bookingId,
    p_amendment:body.amendmentId,p_revision:body.revisionId,p_actor:actor,p_notify:body.notifyCustomer===true,p_kind:kind});
   if(error)throw new MobileApiError("CONFLICT","Refresh the amendment before retrying.",409);
   return mobileSuccess(data,requestId);
  }
  if(body?.action==="accept"){
   if(!uuid.test(body.revisionId??"")||!/^[a-f0-9]{64}$/.test(body.displayedSummaryHash??"")||
     body.customerAcceptanceRecorded!==true||typeof body.reason!=="string"||!body.reason.trim()||body.reason.length>1000)
    throw new MobileApiError("VALIDATION_FAILED","Record customer acceptance first.",400);
   const {data:r,error}=await db.from("booking_amendment_revisions").select("id,amendment_id,booking_id,proposal_fingerprint,normalized_proposal,acceptance_expires_at,preview_expires_at,status")
    .eq("business_id",businessId).eq("booking_id",bookingId).eq("id",body.revisionId).maybeSingle();
   if(error||!r||r.status!=="awaiting_acceptance"||r.preview_expires_at<=new Date().toISOString()||
      r.normalized_proposal?.displayedSummaryHash!==body.displayedSummaryHash)
    throw new MobileApiError("CONFLICT","The displayed amendment changed.",409);
   const {data:b}=await db.from("bookings").select("customer_id").eq("business_id",businessId).eq("id",bookingId).maybeSingle();
   if(!b?.customer_id)throw new MobileApiError("CONFLICT","Customer unavailable.",409);
   const {error:insertError}=await db.from("booking_amendment_acceptances").insert({id:randomUUID(),business_id:businessId,
    amendment_id:r.amendment_id,revision_id:r.id,booking_id:bookingId,actor_user_id:actor,customer_id:b.customer_id,
    acceptance_method:"staff_recorded",acceptance_reason:body.reason.trim(),method_details:{channel:"mobile",customerAcceptanceRecorded:true},
    agreement_fingerprint:sha(r.proposal_fingerprint+":"+body.displayedSummaryHash),
    displayed_summary_hash:body.displayedSummaryHash,expires_at:r.preview_expires_at});
   if(insertError&&insertError.code!=="23505")throw new MobileApiError("CONFLICT","Acceptance could not be recorded.",409);
   return mobileSuccess({accepted:true},requestId);
  }
  if(!["preview","propose"].includes(body?.action)||!Array.isArray(body.removals)||body.removals.length>50||(!body.removals.length&&!body.additions?.length)||
   body.removals.some((x:any)=>!uuid.test(x?.bookingItemId??"")||!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>10000)||
   (body.additions!==undefined&&(!Array.isArray(body.additions)||body.additions.length>50||
    body.additions.some((x:any)=>!uuid.test(x?.inventoryItemId??"")||!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>10000)))||
   !Number.isSafeInteger(body.discountBasisPoints??0)||(body.discountBasisPoints??0)<0||(body.discountBasisPoints??0)>10000||
   ((body.discountBasisPoints??0)>0&&body.discountAuthorized!==true)||
   typeof body.reason!=="string"||!body.reason.trim()||body.reason.length>1000)
   throw new MobileApiError("VALIDATION_FAILED","Invalid amendment request.",400);
  if(!body.removals.length){
   const quote=await previewPreservedPackageAmendment(db,{businessId,bookingId,additions:body.additions,
    authorizedDiscountBasisPoints:body.discountBasisPoints??0,authorizationReference:body.reason.trim()});
   const summary={bookingId:quote.bookingId,baseRevision:quote.baseRevision,original:quote.original,plan:quote.plan,
    revised:quote.revised,inventoryDemand:quote.inventoryDemand,priceEvidence:quote.priceEvidence,taxEvidence:quote.taxEvidence,
    discountBasisPoints:body.discountBasisPoints??0,authorizationReason:body.reason.trim()};
   const displayedSummaryHash=sha(canonicalJson(summary));
   if(body.action==="preview")return mobileSuccess({summary,displayedSummaryHash},requestId);
   if(body.displayedSummaryHash!==displayedSummaryHash||!/^[A-Za-z0-9:_-]{8,160}$/.test(body.idempotencyKey??""))
    throw new MobileApiError("CONFLICT","Refresh the preview.",409);
   const {data,error}=await db.rpc("create_preserved_package_amendment_proposal",{p_business:businessId,p_booking:bookingId,
    p_actor:actor,p_key:body.idempotencyKey,p_base:quote.baseRevision,p_quote:{...quote,displayedSummaryHash,
     discountBasisPoints:body.discountBasisPoints??0,authorizationReason:body.reason.trim()},p_fingerprint:displayedSummaryHash});
   if(error||!data?.length)throw new MobileApiError("CONFLICT","Proposal could not be saved.",409);
   return mobileSuccess({amendmentId:data[0].amendment_id,revisionId:data[0].revision_id,displayedSummaryHash},requestId);
  }
  const quote=await previewStandaloneRemoval(db,{businessId,bookingId,removals:body.removals,
   additions:body.additions,discountBasisPoints:body.discountBasisPoints??0,authorizationReason:body.reason.trim()});
  const summary={bookingId:quote.bookingId,baseRevision:quote.baseRevision,original:quote.original,plan:quote.plan,
   revised:quote.revised,authorizationReason:quote.authorizationReason,addition:quote.addition?{plan:quote.addition.plan,
    priceEvidence:quote.addition.priceEvidence,taxEvidence:quote.addition.taxEvidence,
    inventoryDemand:quote.addition.inventoryDemand,additionalTaxCents:quote.addition.revised.additionalTaxCents}:null,
   discountBasisPoints:body.discountBasisPoints??0};
  const displayedSummaryHash=sha(canonicalJson(summary));
  if(body.action==="preview")return mobileSuccess({summary,displayedSummaryHash},requestId);
  if(body.displayedSummaryHash!==displayedSummaryHash||!/^[A-Za-z0-9:_-]{8,160}$/.test(body.idempotencyKey??""))
   throw new MobileApiError("CONFLICT","Refresh the preview.",409);
  const expired=await db.rpc("expire_jira136_removal_proposals",{p_business:businessId,p_booking:bookingId});
  if(expired.error)throw new MobileApiError("CONFLICT","Expired proposals could not be checked.",409);
  const {data,error}=await db.rpc("create_preserved_package_removal_proposal",{p_business:businessId,p_booking:bookingId,
   p_actor:actor,p_key:body.idempotencyKey,p_base:quote.baseRevision,p_quote:{...quote,displayedSummaryHash,
    discountBasisPoints:body.discountBasisPoints??0},p_fingerprint:displayedSummaryHash});
  if(error||!data?.length)throw new MobileApiError("CONFLICT","Proposal could not be saved.",409);
  return mobileSuccess({amendmentId:data[0].amendment_id,revisionId:data[0].revision_id,displayedSummaryHash},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
