import type Stripe from "stripe";
import type {EligiblePaymentAllocation} from "./pricing/paymentAllocation";

export type MixedPaymentState={
 booking_id:string;business_id:string;request_id?:string;checkout_attempt_id?:string|null;quote_fingerprint:string;account_id:string|null;stripe_key:string;
 status:string;created_at:string;submitted_at:string|null;session_id:string|null;
 session_parameters:Stripe.Checkout.SessionCreateParams|null;
 accepted_quote:{depositCents:number;totalCents:number;taxCents:number;currency:"USD";paymentAllocation:EligiblePaymentAllocation|null};
};
type ProviderSession=Pick<Stripe.Checkout.Session,"id"|"currency"|"amount_total"|"metadata"|"payment_status"|"status"|"url">;

export function verifyMixedStripeSession(attempt:MixedPaymentState,account:string,session:ProviderSession){
 if(!attempt.account_id||account!==attempt.account_id||!attempt.submitted_at||
   (attempt.session_id&&session.id!==attempt.session_id)||session.currency?.toUpperCase()!==attempt.accepted_quote.currency||
   session.amount_total!==attempt.accepted_quote.depositCents||session.metadata?.mixed_booking_id!==attempt.booking_id||
   session.metadata?.business_id!==attempt.business_id||session.metadata?.mixed_quote_fingerprint!==attempt.quote_fingerprint)
  throw Error("Stripe session does not match the accepted mixed quote.");
 if(session.payment_status==="paid")return "paid_review" as const;
 if(session.status==="expired")return "terminal_review" as const;
 return "session_attached" as const;
}

export async function recoverMixedCheckout(attempt:MixedPaymentState,deps:{
 now:()=>number;
 prepare:(attempt:MixedPaymentState)=>Promise<MixedPaymentState>;
 create:(params:Stripe.Checkout.SessionCreateParams,account:string,key:string)=>Promise<ProviderSession>;
 retrieve:(id:string,account:string)=>Promise<ProviderSession>;
 attach:(attempt:MixedPaymentState,sessionId:string,outcome:ReturnType<typeof verifyMixedStripeSession>)=>Promise<void>;
}){
 if(attempt.status==="finalized")return {kind:"finalized" as const};
 if(attempt.status==="invoice_later")return {kind:"invoice_later" as const};
 if(["paid_review","terminal_review","released","refund_required","refunded"].includes(attempt.status))return {kind:"review" as const};
 const current=attempt.session_parameters?attempt:await deps.prepare(attempt);
 if(["paid_review","terminal_review","released","refund_required","refunded"].includes(current.status))return {kind:"review" as const};
 if(current.status==="finalized")return {kind:"finalized" as const};
 if(!current.account_id||!current.session_parameters||!current.submitted_at)throw Error("Mixed payment state is incomplete.");
 const submitted=Date.parse(current.submitted_at);
 // Stripe retains keys for at least 24h. Use a narrower retry window and the
 // original session deadline. Afterward, require provider reconciliation.
 const deadline=Math.min(submitted+23*3600_000,(current.session_parameters.expires_at??0)*1000);
 if(!current.session_id&&(!Number.isFinite(deadline)||deps.now()>=deadline))return {kind:"review" as const};
 const session=current.session_id?await deps.retrieve(current.session_id,current.account_id):
  await deps.create(current.session_parameters,current.account_id,current.stripe_key);
 const outcome=verifyMixedStripeSession(current,current.account_id,session);
 await deps.attach(current,session.id,outcome);
 return outcome==="session_attached"&&session.status==="open"&&session.url?
  {kind:"checkout" as const,url:session.url}:{kind:"review" as const};
}
