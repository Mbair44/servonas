import type Stripe from "stripe";

/** Connect charge events do not reliably embed the refunds collection. */
export async function succeededChargeRefunds(stripe:Pick<Stripe,"refunds">,chargeId:string,accountId:string){
 const refunds:Stripe.Refund[]=[];
 for await(const refund of stripe.refunds.list({charge:chargeId,limit:100},{stripeAccount:accountId})){
  if(refund.status==="succeeded")refunds.push(refund);
 }
 return refunds;
}
