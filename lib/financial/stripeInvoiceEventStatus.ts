import type Stripe from "stripe";

/** Webhook delivery order is not payment state order. */
export function currentInvoiceIntentStatus(intent:Pick<Stripe.PaymentIntent,"status">):
 "succeeded"|"canceled"|"requires_action"|"processing" {
 if(intent.status==="succeeded")return "succeeded";
 if(intent.status==="canceled")return "canceled";
 if(intent.status==="requires_action")return "requires_action";
 // requires_payment_method is still confirmable and cannot release a claim.
 return "processing";
}
