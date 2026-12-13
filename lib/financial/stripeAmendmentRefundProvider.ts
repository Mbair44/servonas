import {stripeClient} from "@/lib/stripeConnect";
import type {AmendmentRefundProvider} from "./amendmentRefundWorker";

export function stripeAmendmentRefundProvider(accountId:string):AmendmentRefundProvider{
 const stripe=stripeClient();
 return {refunds:{create:async(input,options)=>{const refund=await stripe.refunds.create({payment_intent:input.payment_intent,amount:input.amount,metadata:input.metadata},{stripeAccount:accountId,idempotencyKey:options.idempotencyKey});return {id:refund.id,status:refund.status??undefined};}}};
}
