import {smartUpsellRevisionPriceSupported} from "./smartUpsellRevisionEligibility";
import {smartUpsellQuoteFingerprint} from "./smartUpsellQuoteFingerprint";
import {hashSmartUpsellToken,smartUpsellTokenIsUsable} from "../smartUpsells";
import {listSmartUpsellAlternatives} from "../smartUpsellAlternatives";
import {previewPreservedPackageAmendment} from "./packageAmendmentPreview";
import {stripeClient} from "../stripeConnect";
import {persistPaymentAllocation,associatePaymentAllocationCheckout} from "../pricing/persistPaymentAllocation";
import {combinedEligibleAllocation} from "../pricing/paymentAllocation";
import {preparePlatformFee} from "../pricing/platformFeeEngine";
import {sendSmartUpsellBusinessNotification} from "../communications/smartUpsellEmailService";
import {smartUpsellRevisionCheckoutEnabled} from "./smartUpsellRevisionPolicy";

export async function prepareRevisionSmartUpsellCheckout(db:any,input:{token:string;origin:string;inventoryItemId?:string|null;quoteFingerprint?:string|null}) {
 if(!smartUpsellRevisionCheckoutEnabled())throw Error("Online checkout is unavailable for this offer.");
 const {data:initial,error}=await db.from("smart_upsell_offers").select("*").eq("token_hash",hashSmartUpsellToken(input.token)).maybeSingle();
 if(error||!initial||!smartUpsellTokenIsUsable(initial)||!["pending","sent","viewed","checkout_pending"].includes(initial.status))
  throw Error("This offer is no longer available.");
 // Restricted sandbox offers require a separately verified test-account contract.
 if(initial.offer_metadata?.restricted_test===true)throw Error("Restricted test offers require review.");
 const {data:settings,error:settingsError}=await db.from("business_smart_upsell_settings").select("enabled").eq("business_id",initial.business_id).maybeSingle();
 if(settingsError||settings?.enabled!==true)throw Error("Online checkout is unavailable for this offer.");
 const storedFingerprint=smartUpsellQuoteFingerprint({inventoryItemId:initial.inventory_item_id,
  originalPriceCents:Number(initial.original_price_cents),discountCents:Number(initial.discount_cents),
  discountedPriceCents:Number(initial.discounted_price_cents),additionalDeliveryFeeCents:Number(initial.additional_delivery_fee_cents),
  taxCents:Number(initial.tax_cents),depositCents:Number(initial.deposit_cents),
  remainingBalanceIncrementCents:Number(initial.remaining_balance_increment_cents)});
 if(!input.inventoryItemId||!input.quoteFingerprint)throw Error("Please refresh and review the offer.");
 let offer=initial;
 const {data:existing,error:existingError}=await db.from("booking_amendments").select("id,status,stripe_checkout_session_id,expires_at,required_payment_cents")
  .eq("business_id",offer.business_id).eq("booking_id",offer.booking_id).eq("idempotency_key",`smart-revision:${offer.id}`).maybeSingle();
 if(existingError)throw Error("The offer could not be checked.");
 if(existing){
  if(input.inventoryItemId!==offer.inventory_item_id||input.quoteFingerprint!==storedFingerprint)
   throw Error("The offer selection changed. Please refresh it.");
  if(existing.status==="applied")return {checkoutUrl:null,applied:true};
  if(!["pending_payment","payment_processing"].includes(existing.status)||new Date(existing.expires_at)<=new Date())
   throw Error("This offer requires financial review.");
  if(input.inventoryItemId&&input.inventoryItemId!==offer.inventory_item_id)throw Error("A different selection is already in progress.");
  if(existing.stripe_checkout_session_id){
   const {data:account}=await db.from("business_payment_accounts").select("provider_account_id").eq("business_id",offer.business_id).eq("provider","stripe").maybeSingle();
   if(!account?.provider_account_id)throw Error("Payment account unavailable.");
   const session=await stripeClient().checkout.sessions.retrieve(existing.stripe_checkout_session_id,{}, {stripeAccount:account.provider_account_id});
   if(session.status!=="open"||!session.url)throw Error("Checkout requires review.");
   return {checkoutUrl:session.url,applied:false};
  }
 }
 if(!existing&&input.inventoryItemId&&input.inventoryItemId!==offer.inventory_item_id){
  const featured=offer.offer_metadata?.featured_inventory_item_id??offer.inventory_item_id;
  const alternative=(await listSmartUpsellAlternatives(db,{businessId:offer.business_id,bookingId:offer.booking_id,
   featuredInventoryItemId:featured,rentalStartsAt:offer.rental_starts_at,rentalEndsAt:offer.rental_ends_at}))
   .find(x=>x.inventoryItemId===input.inventoryItemId);
  if(!alternative)throw Error("This rental is no longer available.");
  const p=alternative.price;
  if(!smartUpsellRevisionPriceSupported({additionalDeliveryFeeCents:p.additionalDeliveryFeeCents,taxCents:p.taxCents,taxSnapshot:p.taxSnapshot}))
   throw Error("This offer requires the business to review its pricing.");
  if(input.quoteFingerprint!==smartUpsellQuoteFingerprint({inventoryItemId:alternative.inventoryItemId,...p}))
   throw Error("The offer pricing changed. Please refresh it.");
  const {data:updated,error:selectionError}=await db.from("smart_upsell_offers").update({
   inventory_item_id:alternative.inventoryItemId,original_price_cents:alternative.originalPriceCents,
   discount_cents:p.discountCents,discounted_price_cents:p.discountedPriceCents,
   additional_delivery_fee_cents:p.additionalDeliveryFeeCents,tax_cents:p.taxCents,deposit_cents:p.depositCents,
   remaining_balance_increment_cents:p.remainingBalanceIncrementCents,pricing_snapshot:p.pricingSnapshot,tax_snapshot:p.taxSnapshot,
   offer_metadata:{...(offer.offer_metadata??{}),featured_inventory_item_id:featured,selected_inventory_item_id:alternative.inventoryItemId,selection_type:"alternative"}
  }).eq("id",offer.id).eq("business_id",offer.business_id).in("status",["pending","sent","viewed"]).select("*").maybeSingle();
  if(selectionError||!updated)throw Error("The offer selection changed.");
  offer=updated;
 }else if(!existing&&input.quoteFingerprint!==storedFingerprint){
  throw Error("The offer pricing changed. Please refresh it.");
 }
 if(!smartUpsellRevisionPriceSupported({additionalDeliveryFeeCents:Number(offer.additional_delivery_fee_cents),
   taxCents:Number(offer.tax_cents),taxSnapshot:offer.tax_snapshot}))
  throw Error("This offer requires the business to review its pricing.");
 const {data:account,error:accountError}=await db.from("business_payment_accounts").select("provider_account_id,charges_enabled")
  .eq("business_id",offer.business_id).eq("provider","stripe").maybeSingle();
 if(accountError||(!account?.charges_enabled&&Number(offer.deposit_cents)>0))throw Error("Online payment is unavailable.");
 let staged=existing?{amendmentId:existing.id,amountCents:existing.required_payment_cents}:null;
 if(!staged){
  const expires=new Date(Math.min(new Date(offer.expires_at).getTime(),Date.now()+45*60_000));
  if(Number(offer.deposit_cents)>0&&expires.getTime()-Date.now()<31*60_000)throw Error("This offer is too close to expiry for checkout.");
  const quote=await previewPreservedPackageAmendment(db,{businessId:offer.business_id,bookingId:offer.booking_id,
   additions:[{inventoryItemId:offer.inventory_item_id,quantity:1}],authorizedDiscountBasisPoints:0,
   authorizationReference:"Customer Smart Upsell offer",smartOffer:{inventoryItemId:offer.inventory_item_id,
    originalPriceCents:Number(offer.original_price_cents),unitPriceCents:Number(offer.discounted_price_cents)}});
  const {data,error:stageError}=await db.rpc("stage_smart_upsell_revision",{p_offer:offer.id,p_token_hash:hashSmartUpsellToken(input.token),
   p_base:quote.baseRevision,p_quote:quote,p_expires:expires.toISOString()});
  if(stageError||!data)throw Error("The offer changed. Please refresh it.");
  staged=data;
 }
 if(!staged)throw Error("Checkout could not be prepared.");
 if(Number(staged.amountCents)===0){
  const {data:finalized,error:commitError}=await db.rpc("finalize_smart_upsell_revision",{p_business:offer.business_id,
   p_amendment:staged.amendmentId,p_evidence:{amountCents:0}});
  if(commitError)throw Error("The offer requires review.");
  const notification=finalized?.idempotent?{ok:true}:await sendSmartUpsellBusinessNotification({businessId:offer.business_id,bookingId:offer.booking_id,
   offerId:offer.id,amendmentId:staged.amendmentId,amountPaidCents:0});
  if(!notification.ok)console.error("Smart Upsell business email requires review",{businessId:offer.business_id,bookingId:offer.booking_id});
  return {checkoutUrl:null,applied:true};
 }
 if(!account?.provider_account_id)throw Error("Payment account unavailable.");
 const amount=Number(staged.amountCents),stripe=stripeClient();
 const {data:hold}=await db.from("booking_amendments").select("expires_at").eq("id",staged.amendmentId).eq("business_id",offer.business_id).single();
 if(!hold)throw Error("Checkout hold unavailable.");
 const allocation=await persistPaymentAllocation(db,{businessId:offer.business_id,paymentKey:`booking-amendment:${staged.amendmentId}`,
  sourceReference:`amendment:${staged.amendmentId}`,allocation:combinedEligibleAllocation("smart_upsell",amount,"USD")});
 const fee=await preparePlatformFee(db,{businessId:offer.business_id,idempotencyKey:`booking-amendment:${staged.amendmentId}`,
  allocation:{eligibleAmountCents:amount,excludedAmountCents:0,reason:"allocation_v1"},expiresAt:hold.expires_at});
 const session=await stripe.checkout.sessions.create({mode:"payment",line_items:[{quantity:1,price_data:{currency:"usd",
  unit_amount:amount,product_data:{name:"Smart Upsell deposit"}}}],success_url:`${input.origin}/offer/${encodeURIComponent(input.token)}/checkout?result=processing`,
  cancel_url:`${input.origin}/offer/${encodeURIComponent(input.token)}/checkout?result=cancelled`,expires_at:Math.floor(new Date(hold.expires_at).getTime()/1000),
  metadata:{payment_kind:"smart_upsell_revision",business_id:offer.business_id,booking_id:offer.booking_id,
   amendment_id:staged.amendmentId,offer_id:offer.id,...(fee.reservationId?{servonas_fee_reservation_id:fee.reservationId}:{})},
  payment_intent_data:fee.applicationFeeCents?{application_fee_amount:fee.applicationFeeCents,
   metadata:{servonas_fee_reservation_id:fee.reservationId!}}:undefined
 },{stripeAccount:account.provider_account_id,idempotencyKey:`smart-revision:${staged.amendmentId}`});
 await associatePaymentAllocationCheckout(db,{allocationId:allocation?.id??null,businessId:offer.business_id,checkoutSessionId:session.id});
 const {error:saveError}=await db.from("booking_amendments").update({stripe_checkout_session_id:session.id})
  .eq("business_id",offer.business_id).eq("id",staged.amendmentId).is("stripe_checkout_session_id",null);
 if(saveError||!session.url)throw Error("Checkout requires review.");
 return {checkoutUrl:session.url,applied:false};
}
