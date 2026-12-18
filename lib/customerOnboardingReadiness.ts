import {stripePaymentsReady} from "./stripeConnect";

// Configuration evidence is separate from task skips. Later phases supply
// explicit operations and payment-policy confirmations.
export function customerOnboardingReadiness(input:{
 journey:string; websiteStatus:string|null; activeInventory:number|null;
 paymentAccount:{onboarding_status?:string|null;charges_enabled?:boolean|null;payouts_enabled?:boolean|null}|null;
 operationsConfirmed:boolean; paymentPolicyConfirmed:boolean; stripeConfigured:boolean;
}){
 const inventoryReady=input.activeInventory!==null&&input.activeInventory>0;
 const website=input.journey==="external"?"external":input.websiteStatus==="published"?"published":input.websiteStatus==="draft"?"draft":"not_started";
 const bookingReady=inventoryReady&&input.operationsConfirmed&&input.paymentPolicyConfirmed;
 const stripeReady=input.stripeConfigured&&stripePaymentsReady(input.paymentAccount??{});
 return {website,inventoryReady,bookingReady,stripeReady,onlinePaymentReady:bookingReady&&stripeReady};
}
