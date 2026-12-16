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
 const {error}=await db.rpc("resolve_quarantined_completed_job_payment_operation",{p_operation_id:input.operationId,p_provider_payment_intent_id:input.providerPaymentIntentId,p_evidence:input.evidence});
 if(error)throw new Error("The quarantined operation could not be resolved.");
}
