import type Stripe from "stripe";

export function paymentDiagnostic(session:Stripe.Checkout.Session, input:{
 sessionId:string;businessId:string;bookingId:string;amount:number;now?:number;
}){
 const intent=session.payment_intent;
 const intentStatus=intent===null?null:typeof intent==="object"?intent.status:"unexpanded";
 const matches=session.id===input.sessionId&&session.mode==="payment"&&
  session.metadata?.business_id===input.businessId&&session.metadata?.booking_id===input.bookingId&&
  session.metadata?.payment_kind==="customer_balance"&&session.amount_total===input.amount&&session.currency==="usd";
 const safe=matches&&session.status==="open"&&session.payment_status==="unpaid"&&
  session.expires_at*1000>(input.now??Date.now())&&(intentStatus===null||intentStatus==="requires_payment_method")&&
  typeof session.url==="string"&&session.url.startsWith("https://");
 return {status:session.status,paymentStatus:session.payment_status,
  expiresAt:session.expires_at?new Date(session.expires_at*1000).toISOString():null,
  amount:session.amount_total,currency:session.currency,paymentIntentStatus:intentStatus,
  checkoutUrl:safe?session.url:null};
}

export function diagnosticMemberAllowed(role:unknown){return role==="owner"||role==="admin";}
export function diagnosticRecoveryAdvice(status:string|null,paymentStatus:string){
 if(paymentStatus==="paid")return "Review payment reconciliation before requesting another payment.";
 if(status==="expired")return "Ask the owner to review the expired checkout before creating another link.";
 if(status==="open"&&paymentStatus==="unpaid")return "Copy the link only if it is available below. Otherwise review the booking ledger.";
 return "Preserve the checkout claim and review the payment with the rental business.";
}
