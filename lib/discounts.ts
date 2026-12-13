import {loadPromotionEligibility} from "./promotionEligibility.ts";
import {discountAmountForBase,selectDiscountTier,validateDiscountTiers,discountTierLabel,type DiscountTier} from "./discountTiers.ts";
export type DiscountRule={tiers?:DiscountTier[];id:string;business_id:string;name:string;code:string;discount_type:"percentage"|"fixed";discount_value:number;applies_to:"order"|"selected_items";minimum_subtotal_cents:number|null;starts_at:string|null;expires_at:string|null;usage_limit:number|null;per_customer_limit:number|null;first_time_customer_only:boolean;is_active:boolean};
export type PricedItem={id:string;quantity:number;unitPriceCents:number;rentalUnitPriceCents?:number};
export type DiscountSnapshot={promotionId?:string|null;discountId:string;name:string;code:string;tier:DiscountTier|null;tierLabel:string|null;discountType:"fixed"|"percentage";discountValue:number;appliesTo:"order"|"selected_items";qualifyingSubtotalCents:number;eligibleSubtotalCents:number;deliveryFeeCents:number;discountCents:number};
export type DiscountEvaluation={ok:true;snapshot:DiscountSnapshot;discountId:string;name:string;code:string;subtotalCents:number;deliveryFeeCents:number;qualifyingSubtotalCents:number;eligibleSubtotalCents:number;discountCents:number;totalCents:number}|{ok:false;error:string;reason?:"below_minimum"};
export const normalizePromoCode=(value:string)=>value.trim().toUpperCase();
export {promotionEligibleItemIds} from "./promotionEligibility.ts";
export function calculateDiscount(rule:DiscountRule,items:PricedItem[],eligibleIds:Set<string>,now=new Date(),eligibility:{totalUses?:number;customerUses?:number;hasPriorBooking?:boolean}={},deliveryFeeCents=0):DiscountEvaluation{
 const tierError=validateDiscountTiers(rule.tiers??[],rule.applies_to);if(tierError)return {ok:false,error:tierError};
 if(items.some(item=>!Number.isSafeInteger(item.quantity)||item.quantity<=0||!Number.isFinite(item.unitPriceCents)||item.unitPriceCents<0||(item.rentalUnitPriceCents!==undefined&&(!Number.isSafeInteger(item.rentalUnitPriceCents)||item.rentalUnitPriceCents<0))))return {ok:false,error:"Review the rental quantities and prices."};
 const subtotalCents=Math.round(items.reduce((sum,item)=>sum+item.quantity*item.unitPriceCents,0));
 if(!Number.isSafeInteger(subtotalCents)||subtotalCents>2147483647)return {ok:false,error:"The rental subtotal is too large."};
 if(!Number.isSafeInteger(deliveryFeeCents)||deliveryFeeCents<0)return {ok:false,error:"The delivery fee could not be verified."};
 if(!rule.is_active)return{ok:false,error:"This promo code is not active."};
 if(rule.starts_at&&new Date(rule.starts_at)>now)return{ok:false,error:"This promo code is not active yet."};
 if(rule.expires_at&&new Date(rule.expires_at)<=now)return{ok:false,error:"This promo code has expired."};
 if(rule.usage_limit!=null&&Number(eligibility.totalUses??0)>=rule.usage_limit)return{ok:false,error:"This promo code has reached its usage limit."};
 if(rule.per_customer_limit!=null&&Number(eligibility.customerUses??0)>=rule.per_customer_limit)return{ok:false,error:"This promo code has already been used the maximum number of times for this customer."};
 if(rule.first_time_customer_only&&eligibility.hasPriorBooking)return{ok:false,error:"This promo code is only available to first-time customers."};
 const tiered=Boolean(rule.tiers?.length),qualifyingSubtotalCents=tiered?items.reduce((sum,item)=>sum+item.quantity*(item.rentalUnitPriceCents??item.unitPriceCents),0):subtotalCents;
 const tier=tiered?selectDiscountTier(rule.tiers!,qualifyingSubtotalCents):null;
 if(tiered&&!tier)return {ok:false,reason:"below_minimum",error:"The minimum rental subtotal for this promotion has not been met."};
 if(!tiered&&rule.minimum_subtotal_cents!=null&&subtotalCents<rule.minimum_subtotal_cents)return{ok:false,error:"The minimum order amount for this promo code has not been met."};
 const eligibleRentalSubtotalCents=(rule.applies_to==="order"?items:items.filter(item=>eligibleIds.has(item.id))).reduce((sum,item)=>sum+item.quantity*(tiered?(item.rentalUnitPriceCents??item.unitPriceCents):item.unitPriceCents),0);
 // Qualification remains rental-only. An order-wide promotion then applies to
 // the whole order, including its delivery charge; selected-item promotions do not.
 const eligibleSubtotalCents=eligibleRentalSubtotalCents+(rule.applies_to==="order"?deliveryFeeCents:0);
 if(eligibleSubtotalCents<=0)return{ok:false,error:"This promo code does not apply to the selected items."};
 const selectedRule=tier??rule;
 const discountCents=Math.max(0,Math.min(subtotalCents+(rule.applies_to==="order"?deliveryFeeCents:0),discountAmountForBase(selectedRule,eligibleSubtotalCents)));
 return{ok:true,snapshot:{discountId:rule.id,name:rule.name,code:normalizePromoCode(rule.code),tier:tier?{...tier}:null,tierLabel:tier?discountTierLabel(tier):null,discountType:selectedRule.discount_type,discountValue:selectedRule.discount_value,appliesTo:rule.applies_to,qualifyingSubtotalCents,eligibleSubtotalCents,deliveryFeeCents,discountCents},discountId:rule.id,name:rule.name,code:normalizePromoCode(rule.code),subtotalCents,deliveryFeeCents,qualifyingSubtotalCents,eligibleSubtotalCents,discountCents,totalCents:subtotalCents+deliveryFeeCents-discountCents};
}

export async function validateRentalPromo(db:any,input:{businessId:string;code:string;items:PricedItem[];deliveryFeeCents?:number;email?:string;customerId?:string;excludeJobId?:string;excludeInvoiceId?:string}){
 const code=normalizePromoCode(input.code);if(!code)return{ok:false as const,error:"Enter a promo code."};
 const {data:rule}=await db.from("discounts").select("*").eq("business_id",input.businessId).eq("normalized_code",code).maybeSingle();
 if(!rule)return{ok:false as const,error:"Promo code not found."};
 let existingRedemptionId:string|undefined;
 if(input.excludeJobId||input.excludeInvoiceId){const {data:existing}=await db.from("discount_redemptions").select("id").eq("business_id",input.businessId).eq(input.excludeJobId?"job_id":"invoice_id",input.excludeJobId??input.excludeInvoiceId).maybeSingle();existingRedemptionId=existing?.id;}
 const withoutCurrent=(query:any)=>existingRedemptionId?query.neq("id",existingRedemptionId):query;
 const [eligibility,{count:totalUses}]=await Promise.all([
  loadPromotionEligibility(db,input.businessId,rule.id),
  withoutCurrent(db.from("discount_redemptions").select("id",{count:"exact",head:true}).eq("discount_id",rule.id).in("status",["pending","redeemed"])),
 ]);
 if(rule.usage_limit!=null&&Number(totalUses??0)>=rule.usage_limit)return{ok:false as const,error:"This promo code has reached its usage limit."};
 let customerId=input.customerId;
 if(!customerId&&input.email){const {data:customer}=await db.from("customers").select("id").eq("business_id",input.businessId).ilike("email",input.email.trim()).eq("is_deleted",false).maybeSingle();customerId=customer?.id;}
 if(customerId&&rule.per_customer_limit!=null){const {count}=await withoutCurrent(db.from("discount_redemptions").select("id",{count:"exact",head:true}).eq("discount_id",rule.id).eq("customer_id",customerId).in("status",["pending","redeemed"]));if(Number(count??0)>=rule.per_customer_limit)return{ok:false as const,error:"This promo code has already been used the maximum number of times for this customer."};}
 if(rule.first_time_customer_only&&customerId){const {count}=await db.from("bookings").select("id",{count:"exact",head:true}).eq("business_id",input.businessId).eq("customer_id",customerId).in("status",["confirmed","paid","completed"]);if(Number(count??0)>0)return{ok:false as const,error:"This promo code is only available to first-time customers."};}
 const result=calculateDiscount(rule,input.items,eligibility.eligibleIds,new Date(),{totalUses:Number(totalUses??0),customerUses:0,hasPriorBooking:false},input.deliveryFeeCents??0);
 if(!result.ok)return result;
 result.snapshot.promotionId=eligibility.promotionId;
 return {...result,eligibleItemIds:eligibility.eligibleIds};
}
