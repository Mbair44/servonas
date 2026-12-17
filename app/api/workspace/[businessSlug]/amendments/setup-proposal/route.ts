import {createHash} from "node:crypto";
import {NextResponse} from "next/server";
import {canManageBusiness} from "@/lib/access";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {previewBookingItemAmendment} from "@/lib/bookingManage/amendmentPreview";
import {readAcceptedRentalSetup} from "@/lib/rentalSetupService";
import {setupAmendmentCommitEnabled} from "@/lib/bookingManage/setupAmendmentExecutionGates";
import {setupProposalFingerprint} from "@/lib/bookingManage/setupProposalFingerprint";
import {canonicalJson} from "@/lib/financial/amendmentQuote";

const hash=(value:unknown)=>createHash("sha256").update(canonicalJson(value)).digest("hex");
export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,{business,role,user}=await requireWorkspace(businessSlug);
 if(!canManageBusiness(role)||!['owner','admin'].includes(role))return NextResponse.json({error:"Only owners and administrators can prepare setup amendments."},{status:403});
 const db=getSupabaseAdmin(),body=await request.json().catch(()=>null);
 if(!db||typeof body?.bookingId!=="string"||!Array.isArray(body?.setupProductIds)||body.setupProductIds.some((id:unknown)=>typeof id!=="string"))return NextResponse.json({error:"A booking and setup selection are required."},{status:400});
 try{
  const preview=await previewBookingItemAmendment(db,{businessId:business.id,bookingId:body.bookingId,items:[],setupProductIds:body.setupProductIds,actor:{userId:user.id,role:role as "owner"|"admin"},complimentaryReason:typeof body.complimentaryReason==="string"?body.complimentaryReason:undefined});
  if(!preview.setupAmendment)throw new Error("Setup amendments are unavailable for this booking.");
  if(!preview.setupAmendment.acceptanceRequired)throw new Error("The selected setup already matches this booking.");
  const summary={bookingId:body.bookingId,oldTotals:preview.oldTotals,newTotals:preview.newTotals,amountPaidCents:Number(preview.booking.amount_paid_cents??0),requiredPaymentCents:preview.requiredPaymentCents,remainingBalanceCents:preview.remainingBalanceCents,eligibleRefundCents:preview.eligibleRefundCents,setup:{originalFeeCents:preview.setupAmendment.original.feeCents,proposedFeeCents:preview.setupAmendment.proposed.feeCents,rawSubtotalCents:preview.setupAmendment.proposed.rawServiceSubtotalCents,minimumChargeAdjustmentCents:preview.setupAmendment.proposed.minimumChargeAdjustmentCents,feeDifferenceCents:preview.setupAmendment.feeDifferenceCents,selectedProducts:[...preview.setupAmendment.proposed.selectedProducts].sort((a:any,b:any)=>String(a.inventoryItemId).localeCompare(String(b.inventoryItemId)))},taxDeltaCents:preview.pricingSnapshot.taxDeltaCents};
  const originalSetup=readAcceptedRentalSetup(preview.booking.tax_snapshot),proposedSetup=preview.proposedSetupSnapshot??{version:2,serviceId:"rental_setup_service",selected:false,feeCents:0,selectedProducts:[]};
  const originalFinancial={subtotal_cents:Number(preview.booking.subtotal_cents??0),discount_cents:Number(preview.booking.discount_cents??0),delivery_fee_cents:Number(preview.booking.delivery_fee_cents??0),tax_cents:Number(preview.booking.tax_cents??0),total_cents:Number(preview.booking.total_cents??0),amount_paid_cents:Number(preview.booking.amount_paid_cents??0),balance_due_cents:Number(preview.booking.balance_due_cents??0),refunded_cents:Number(preview.booking.refunded_cents??0),tax_snapshot:preview.booking.tax_snapshot,setup_principal_cents:Number(originalSetup?.feeCents??0),minimum_adjustment_cents:preview.setupAmendment.original.minimumChargeAdjustmentCents};
  const proposedFinancial={subtotal_cents:preview.newTotals.subtotal_cents,discount_cents:preview.newTotals.discount_cents,discount_snapshot:preview.pricingSnapshot.discount_snapshot,delivery_fee_cents:Number(preview.booking.delivery_fee_cents??0),tax_cents:preview.newTotals.tax_cents,total_cents:preview.newTotals.total_cents,balance_due_cents:preview.newTotals.balance_due_cents,setup_principal_adjustment_cents:preview.setupAmendment.rawDifferenceCents,setup_principal_cents:preview.setupAmendment.rawDifferenceCents,minimum_adjustment_cents:preview.setupAmendment.minimumAdjustmentDifferenceCents,additional_amount_due_cents:Math.max(0,preview.newTotals.balance_due_cents-preview.oldTotals.balance_due_cents),collected_overpayment_cents:preview.eligibleRefundCents,refund_cents:preview.eligibleRefundCents};
  const financialFingerprint=setupProposalFingerprint({businessId:business.id,bookingId:body.bookingId,base:preview.booking.updated_at,proposedSetup,originalFinancial,proposedFinancial,proposedTaxSnapshot:preview.proposedTaxSnapshot??preview.booking.tax_snapshot});
  const idempotencyKey=typeof body.idempotencyKey==="string"&&/^[A-Za-z0-9:_-]{8,160}$/.test(body.idempotencyKey)?body.idempotencyKey:`setup:${financialFingerprint}`;
  const summaryHash=hash(summary);
  if(body.action==="preview")return NextResponse.json({summary,displayedSummaryHash:summaryHash,previewFingerprint:financialFingerprint,acceptanceRequired:true,proposalSaved:false,commitEnabled:false,refundEnabled:false,collectionInitialized:false});
  if(body.action!=="save"||body.previewFingerprint!==financialFingerprint)return NextResponse.json({error:"The booking or setup quote changed. Refresh the preview before saving."},{status:409});
  const normalized={kind:"setup_change",selectedSetupProductIds:[...body.setupProductIds].sort(),financialFingerprint,displayedSummaryHash:summaryHash};
  const {data,error}=await db.rpc("create_ticket39_setup_amendment_proposal",{p_business_id:business.id,p_booking_id:body.bookingId,p_actor:user.id,p_idempotency_key:idempotencyKey,p_base_booking_revision:String(preview.booking.updated_at),p_normalized_proposal:normalized,p_original_setup:{snapshot:originalSetup??{},feeCents:Number(originalSetup?.feeCents??0)},p_proposed_setup:proposedSetup,p_original_financial:originalFinancial,p_proposed_financial:proposedFinancial,p_tax_snapshot:preview.proposedTaxSnapshot??preview.booking.tax_snapshot??{},p_financial_fingerprint:financialFingerprint});
  if(error||!data?.length)throw new Error(error?.message??"Setup proposal could not be saved.");
  return NextResponse.json({amendmentId:data[0].amendment_id,revisionId:data[0].revision_id,summary,displayedSummaryHash:summaryHash,previewFingerprint:financialFingerprint,proposalSaved:true,acceptanceRequired:true,commitEnabled:setupAmendmentCommitEnabled(Number(preview.booking.amount_paid_cents??0)),refundEnabled:false,collectionInitialized:false});
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Setup preview unavailable."},{status:409});}
}
