import type Stripe from "stripe";

export function isVerifiedUnpaidBalanceCheckout(
 session: Stripe.Checkout.Session,
 input: {sessionId:string;bookingId:string;businessId:string;amountCents:number},
 terminal = false,
){
 if(session.id!==input.sessionId||session.metadata?.booking_id!==input.bookingId||
    session.metadata?.business_id!==input.businessId||session.metadata?.payment_kind!=="customer_balance"||
    session.mode!=="payment"||session.currency!=="usd"||session.amount_total!==input.amountCents||
    session.payment_status!=="unpaid")return false;
 if(!terminal)return session.status==="open"||session.status==="expired";
 const intent=session.payment_intent;
 return session.status==="expired"&&(!intent||
  (typeof intent==="object"&&["canceled","requires_payment_method"].includes(intent.status)));
}
