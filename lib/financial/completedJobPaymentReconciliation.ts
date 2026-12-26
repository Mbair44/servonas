import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeClient} from "@/lib/stripeConnect";
import {reconcileAutomaticFailure} from "./reconcileAutomaticFailure";
"use server";

import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isServonasPlatformAdmin } from "@/lib/platformAccess";

const operationId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function investigateCompletedJobPaymentOperation(id:string){
 const db=await createSupabaseServerClient(); const {data:{user}}=await db.auth.getUser();
 if(!user||!await isServonasPlatformAdmin(user))throw new Error("Platform finance authorization required.");
 if(!operationId.test(id))throw new Error("Invalid payment operation.");
 const {data,error}=await db.rpc("platform_finance_payment_operation",{p_operation_id:id});
 if(error||!data?.[0])throw new Error("Payment operation is unavailable.");
 return data[0];
}

export async function resolveQuarantinedCompletedJobPaymentOperation(input:{operationId:string;providerPaymentIntentId:string;evidence:Record<string,unknown>}){
 const db=await createSupabaseServerClient(); const {data:{user}}=await db.auth.getUser();
 if(!user||!await isServonasPlatformAdmin(user))throw new Error("Platform finance authorization required.");
 if(!operationId.test(input.operationId)||!/^pi_[A-Za-z0-9]+$/.test(input.providerPaymentIntentId)||!Object.keys(input.evidence).length)throw new Error("Verified provider evidence is required.");
 // Resolve automatic quarantines using fresh connected-account evidence.
 // The caller's evidence object cannot authorize a lock release.
 const {data:rows,error:lookupError}=await db.rpc("platform_finance_payment_operation",{p_operation_id:input.operationId});
 const row=rows?.[0];
 if(lookupError||!row||row.operation.status!=="quarantined")throw new Error("Quarantined operation unavailable.");
 const admin=getSupabaseAdmin();
 if(!admin)throw new Error("Payment reconciliation unavailable.");
 const reconciled=await reconcileAutomaticFailure(admin,{
  stripe:stripeClient(),businessId:row.operation.business_id,accountId:row.operation.provider_account_id,
  paymentId:row.payment.id,intentId:input.providerPaymentIntentId,
  amountCents:Number(row.payment.amount_cents),currency:row.payment.currency,occurredAt:null,actorId:user.id,
 });
 if(!reconciled)throw new Error("Provider outcome remains protected and requires review.");
 return;
}
