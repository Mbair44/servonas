import {legacyBookingAmendmentsAllowed,legacyAmendmentUnavailable} from "./legacyAmendmentPolicy";
import {addRentalItemsToBooking,type RentalItemAddition} from "@/lib/bookingManage/addRentalItems";
import {stripeClient} from "@/lib/stripeConnect";
import {persistPaymentAllocation,associatePaymentAllocationCheckout} from "@/lib/pricing/persistPaymentAllocation";
import {combinedEligibleAllocation} from "@/lib/pricing/paymentAllocation";
import {preparePlatformFee} from "@/lib/pricing/platformFeeEngine";

type AdminDb=any;

export function incrementalDepositCents(input:{newTotalCents:number;taxCents:number;amountPaidCents:number;depositPercent:number}){
 const required=Math.round(Math.max(0,input.newTotalCents-(input.depositPercent>=100?0:input.taxCents))*Math.min(100,Math.max(0,input.depositPercent))/100);
 return Math.max(0,required-Math.max(0,input.amountPaidCents));
}

/** Server-only staging entrypoint. `pricingSnapshot` and `newTotals` must be produced
 * by the authoritative booking pricing service, never from browser values. */
export async function stageBookingItemAmendment(db:AdminDb,input:{businessId:string;bookingId:string;items:RentalItemAddition[];pricingSnapshot:Record<string,unknown>;oldTotals:Record<string,unknown>;newTotals:Record<string,unknown>;depositPercent:number;amountPaidCents:number;idempotencyKey:string;expiresAt:Date;successUrl:string;cancelUrl:string;requiredPaymentCents?:number;stripeMetadata?:Record<string,string>;restrictedTestStripeAccountId?:string}){
 // New changes must be proposed and committed through #39/#136.
 if(!legacyBookingAmendmentsAllowed())legacyAmendmentUnavailable();
 const requiredPaymentCents=input.requiredPaymentCents??incrementalDepositCents({newTotalCents:Number(input.newTotals.total_cents??0),taxCents:Number(input.newTotals.tax_cents??0),amountPaidCents:input.amountPaidCents,depositPercent:input.depositPercent});
 if(!Number.isSafeInteger(requiredPaymentCents)||requiredPaymentCents<0)throw new Error("The required payment is invalid.");
 const {data:amendmentId,error:holdError}=await db.rpc("create_booking_item_amendment_hold",{p_business_id:input.businessId,p_booking_id:input.bookingId,p_requested_items:input.items,p_pricing_snapshot:input.pricingSnapshot,p_old_totals:input.oldTotals,p_new_totals:input.newTotals,p_required_payment_cents:requiredPaymentCents,p_idempotency_key:input.idempotencyKey,p_expires_at:input.expiresAt.toISOString()});
 if(holdError||!amendmentId)throw new Error(holdError?.message||"The requested rentals could not be held.");
 if(requiredPaymentCents===0){await applyPaidBookingItemAmendment(db,{amendmentId,paymentReference:null,checkoutSessionId:null,amountPaidCents:0});return {amendmentId,requiredPaymentCents,checkoutUrl:null};}
 const {data:account,error:accountError}=await db.from("business_payment_accounts").select("provider_account_id,charges_enabled").eq("business_id",input.businessId).eq("provider","stripe").maybeSingle();
 if(accountError||!account?.provider_account_id||!account.charges_enabled)throw new Error("Online payments are unavailable; the inventory hold will expire.");
 const stripe=stripeClient();
 if(input.restrictedTestStripeAccountId){
  if(!process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_")||account.provider_account_id!==input.restrictedTestStripeAccountId)throw new Error("Restricted test checkout requires the configured Stripe test account.");
  const connected=await stripe.accounts.retrieve(account.provider_account_id);
  if(("deleted" in connected&&connected.deleted)||Boolean((connected as {livemode?:boolean}).livemode))throw new Error("Restricted test checkout requires a Stripe test-mode connected account.");
 }
 const flow=input.stripeMetadata?.smart_upsell_offer_id?"smart_upsell":"booking_amendment" as const;
 const allocation=await persistPaymentAllocation(db,{businessId:input.businessId,paymentKey:`booking-amendment:${amendmentId}`,sourceReference:`amendment:${amendmentId}`,allocation:combinedEligibleAllocation(flow,requiredPaymentCents,"USD")});
 const fee=await preparePlatformFee(db,{businessId:input.businessId,idempotencyKey:`booking-amendment:${amendmentId}`,allocation:{eligibleAmountCents:requiredPaymentCents,excludedAmountCents:0,reason:"allocation_v1"},expiresAt:input.expiresAt.toISOString()});
 const session=await stripe.checkout.sessions.create({mode:"payment",line_items:[{quantity:1,price_data:{currency:"usd",unit_amount:requiredPaymentCents,product_data:{name:"Required deposit for booking update"}}}],success_url:input.successUrl,cancel_url:input.cancelUrl,expires_at:Math.floor(input.expiresAt.getTime()/1000),metadata:{booking_id:input.bookingId,business_id:input.businessId,amendment_id:String(amendmentId),payment_kind:"booking_item_amendment",...(fee.reservationId?{servonas_fee_reservation_id:fee.reservationId}:{}),...(input.stripeMetadata??{})},payment_intent_data:fee.applicationFeeCents?{application_fee_amount:fee.applicationFeeCents,metadata:{servonas_fee_reservation_id:fee.reservationId!}}:undefined},{stripeAccount:account.provider_account_id,idempotencyKey:`booking-amendment:${amendmentId}`});
 await associatePaymentAllocationCheckout(db,{allocationId:allocation?.id??null,businessId:input.businessId,checkoutSessionId:session.id});
 const {error:sessionError}=await db.from("booking_amendments").update({stripe_checkout_session_id:session.id}).eq("id",amendmentId).eq("business_id",input.businessId);
 if(sessionError||!session.url)throw new Error("Checkout could not be started; the inventory hold will expire.");
 return {amendmentId,requiredPaymentCents,checkoutUrl:session.url,checkoutSessionId:session.id};
}

/** Applies a paid staged amendment. Call only from the Stripe webhook/recovery worker. */
export async function applyPaidBookingItemAmendment(db:AdminDb,input:{amendmentId:string;paymentReference:string|null;checkoutSessionId:string|null;amountPaidCents:number}){
 const {data:amendment,error:amendmentError}=await db.from("booking_amendments")
  .select("id,business_id,booking_id,requested_items,idempotency_key,required_payment_cents,status,expires_at,paid_at,pricing_snapshot")
  .eq("id",input.amendmentId).maybeSingle();
 if(amendmentError||!amendment)throw new Error("Staged booking amendment was not found.");
 const smartOfferId=typeof amendment.pricing_snapshot?.smart_upsell_offer_id==="string"?amendment.pricing_snapshot.smart_upsell_offer_id:null;
 if(amendment.status==="applied")return {applied:false,duplicate:true};
 // Unapplied paid holds require reconciliation through the amendment review process.
 if(!legacyBookingAmendmentsAllowed())legacyAmendmentUnavailable();
 const now=new Date(),paidBeforeExpiry=Boolean(amendment.paid_at&&new Date(amendment.paid_at).getTime()<=new Date(amendment.expires_at).getTime()),expiredAtReconciliation=new Date(amendment.expires_at)<=now;
 if(amendment.status==="expired"||amendment.status==="cancelled"||(expiredAtReconciliation&&!paidBeforeExpiry))throw new Error("Staged booking amendment has expired.");
 if(!["pending_payment","payment_processing"].includes(amendment.status)&&!(amendment.status==="application_failed"&&paidBeforeExpiry))throw new Error("Staged booking amendment is not eligible for payment reconciliation.");
 if(Number(input.amountPaidCents)!==Number(amendment.required_payment_cents))throw new Error("Staged amendment payment amount did not match.");
 // Keep the amendment in pending_payment until the database amendment RPC takes
 // its own atomic `applying` claim. Some deployed versions of that RPC only
 // accept pending_payment; moving it to payment_processing first strands a
 // successful Stripe payment before its booking item can be added.
 // The database reservation RPC also verifies expires_at. If the payment was
 // received on time but a prior application failed, grant only that paid
 // amendment a brief internal reconciliation window; it cannot reopen Checkout.
 const reconciliationExpiresAt=expiredAtReconciliation?new Date(now.getTime()+15*60_000).toISOString():amendment.expires_at;
 let pricingSnapshot=amendment.pricing_snapshot??{};
 // Backfill the immutable line snapshot only for older Smart Upsells that have
 // already paid and are being reconciled. The offer is tenant- and
 // booking-scoped, so this cannot substitute a catalog item or price.
 if(smartOfferId&&!Array.isArray(pricingSnapshot.added)){
  const {data:offer,error:offerError}=await db.from("smart_upsell_offers").select("id,inventory_item_id,original_price_cents,discounted_price_cents").eq("id",smartOfferId).eq("business_id",amendment.business_id).eq("booking_id",amendment.booking_id).maybeSingle();
  if(offerError||!offer)throw new Error("Smart Upsell price snapshot is unavailable.");
  pricingSnapshot={...pricingSnapshot,added:[{id:offer.inventory_item_id,quantity:1,unitPriceCents:Number(offer.discounted_price_cents),baseUnitPriceCents:Number(offer.original_price_cents),additionalDayUnitPriceCents:Number(offer.original_price_cents),optionAdjustmentCents:0,optionSelections:[]}]};
 }
 const {data:claimed,error:claimError}=await db.from("booking_amendments").update({status:"pending_payment",paid_at:amendment.paid_at??now.toISOString(),expires_at:reconciliationExpiresAt,pricing_snapshot:pricingSnapshot,stripe_payment_intent_id:input.paymentReference,stripe_checkout_session_id:input.checkoutSessionId,failure_reason:null}).eq("id",amendment.id).in("status",["pending_payment","payment_processing","application_failed"]).select("id").maybeSingle();
 if(claimError||!claimed)throw new Error("Staged amendment could not be claimed.");
 try{
  const {data:before}=await db.from("bookings").select("balance_charge_scheduled_for").eq("id",amendment.booking_id).eq("business_id",amendment.business_id).maybeSingle();
  if(Number(input.amountPaidCents)>0){const {error}=await db.rpc("apply_customer_balance_payment",{p_business_id:amendment.business_id,p_booking_id:amendment.booking_id,p_payment_reference:input.paymentReference??input.checkoutSessionId,p_amount_cents:input.amountPaidCents,p_checkout_session_id:input.checkoutSessionId});if(error)throw error;}
  const result=await addRentalItemsToBooking(db,{businessId:amendment.business_id,bookingId:amendment.booking_id,items:amendment.requested_items as RentalItemAddition[],idempotencyKey:`amendment:${amendment.id}`,amendmentId:amendment.id});
  // This Smart Upsell-specific safeguard never changes ordinary amendment scheduling.
  if(smartOfferId&&before?.balance_charge_scheduled_for){await db.from("bookings").update({balance_charge_scheduled_for:before.balance_charge_scheduled_for}).eq("id",amendment.booking_id).eq("business_id",amendment.business_id).gt("balance_due_cents",0);}
  const {error:completeError}=await db.from("booking_amendments").update({status:"applied",applied_at:new Date().toISOString(),failure_reason:null}).eq("id",amendment.id);
  if(completeError)throw completeError;
  if(smartOfferId){
   const {error:offerError}=await db.rpc("transition_smart_upsell_offer",{p_offer_id:smartOfferId,p_business_id:amendment.business_id,p_next_status:"accepted",p_metadata:{amendment_id:amendment.id,checkout_session_id:input.checkoutSessionId,payment_reference:input.paymentReference}});
   if(offerError)throw new Error(offerError.message||"Smart Upsell reconciliation could not be finalized.");
   const {error:referenceError}=await db.from("smart_upsell_offers").update({stripe_checkout_session_id:input.checkoutSessionId,stripe_payment_intent_id:input.paymentReference}).eq("id",smartOfferId).eq("business_id",amendment.business_id);
   if(referenceError)throw new Error("Smart Upsell payment reference could not be recorded.");
  }
  return {applied:true,duplicate:false,result,smartUpsell:smartOfferId?{offerId:smartOfferId,businessId:amendment.business_id,bookingId:amendment.booking_id,amendmentId:amendment.id}:null};
 }catch(error){
  await db.from("booking_amendments").update({status:"application_failed",failure_reason:error instanceof Error?error.message.slice(0,500):"application failed"}).eq("id",amendment.id);
  throw error;
 }
}
