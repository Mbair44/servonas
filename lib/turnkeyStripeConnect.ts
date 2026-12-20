import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {createStripeOnboardingLink,stripeConnectState} from "./stripeConnect";

export type PaymentSetupStatus={label:string;detail:string;action:string;kind:"new"|"progress"|"required"|"pending"|"ready"|"payouts"|"restricted"};
export function paymentSetupStatus(a:{provider_account_id?:string|null;charges_enabled?:boolean|null;payouts_enabled?:boolean|null;details_submitted?:boolean|null;disabled_reason?:string|null;requirements_currently_due?:string[]|null;requirements_past_due?:string[]|null;requirements_pending_verification?:string[]|null;capabilities?:Record<string,string>|null}|null):PaymentSetupStatus{
 if(!a?.provider_account_id)return {kind:"new",label:"Not connected",detail:"Payments are optional. Start secure verification when you are ready.",action:"Enable payments"};
 const due=(a.requirements_currently_due?.length??0)+(a.requirements_past_due?.length??0);
 const charges=a.charges_enabled===true&&(!a.capabilities?.card_payments||a.capabilities.card_payments==="active");
 if(charges&&a.payouts_enabled)return {kind:"ready",label:"Ready to accept payments",detail:"Payment and payout capabilities are enabled.",action:"View payment account"};
 if(charges&&!a.payouts_enabled)return {kind:"payouts",label:"Payouts restricted",detail:"Payouts are unavailable. Review outstanding requirements or contact support.",action:"Resolve verification requirements"};
 if(due)return {kind:"required",label:"Additional information required",detail:"Provide the requested information in the secure verification flow.",action:"Resolve verification requirements"};
 if(a.requirements_pending_verification?.length)return {kind:"pending",label:"Verification pending",detail:"Verification is being reviewed. Refresh status later.",action:"Continue payment setup"};
 if(a.disabled_reason)return {kind:"restricted",label:"Payments restricted",detail:"Payments are restricted. Review the account requirements or contact support.",action:"Resolve verification requirements"};
 return {kind:"progress",label:"Setup in progress",detail:"Continue secure verification to finish payment setup.",action:"Continue payment setup"};
}
type Reservation={reservation_id?:string;account_id?:string;payload?:{country:string;email:string|null;name:string}};
export class PaymentSetupError extends Error{}
export function assertStripeAccountOwner(account:Stripe.Account,businessId:string){
 if(account.metadata?.business_id&&account.metadata.business_id!==businessId)throw new PaymentSetupError("Account ownership needs support review.");
}
export async function refreshMappedStripeAccount(admin:SupabaseClient,stripe:Stripe,businessId:string,accountId:string){
 const account=await stripe.accounts.retrieve(accountId);
 if("deleted" in account&&account.deleted)throw new PaymentSetupError("The connected account was deleted. Contact support.");
 assertStripeAccountOwner(account as Stripe.Account,businessId);
 const {error}=await admin.from("business_payment_accounts").update(stripeConnectState(account as Stripe.Account))
  .eq("business_id",businessId).eq("provider","stripe").eq("provider_account_id",accountId);
 if(error)throw new PaymentSetupError("Payment status could not be saved. Please retry.");
 return account as Stripe.Account;
}
// Dependencies are injectable for isolated provider tests. Only the server supplies the privileged client.
export async function prepareStripeAccount(session:SupabaseClient,admin:SupabaseClient,stripe:Stripe,businessId:string){
 const {data,error}=await session.rpc("reserve_stripe_connect",{p_business:businessId});
 if(error||!data)throw new PaymentSetupError(error?.code==="55000"?"Account setup needs support reconciliation. Contact support before retrying.":error?.code==="22023"?"Online payments currently require a US business. Contact support for help.":"Payment setup is unavailable. Check your workspace access.");
 const r=data as Reservation;
 let accountId=r.account_id;
 if(!accountId){
  if(!r.reservation_id||!r.payload||r.payload.country!=="US")throw new PaymentSetupError("Payment setup is unavailable.");
  const account=await stripe.accounts.create({type:"express",country:r.payload.country,email:r.payload.email||undefined,
   capabilities:{card_payments:{requested:true},transfers:{requested:true}},business_profile:{name:r.payload.name},
   metadata:{business_id:businessId,platform:"servonas"}}, {idempotencyKey:`servonas-connect:${r.reservation_id}`});
  if(account.metadata?.business_id!==businessId)throw new PaymentSetupError("Account ownership needs support review.");
  const {error:finalizeError}=await admin.rpc("finalize_stripe_connect",{p_business:businessId,p_reservation:r.reservation_id,p_account:account.id});
  if(finalizeError)throw new PaymentSetupError("Account association needs reconciliation. Retry setup or contact support.");
  accountId=account.id;
 }
 return refreshMappedStripeAccount(admin,stripe,businessId,accountId);
}
export async function stripeAccountDestination(account:Stripe.Account,slug:string,stripe:Stripe,view=false){
 if(view&&account.type==="express")return (await stripe.accounts.createLoginLink(account.id)).url;
 if(view&&account.type==="standard")return "https://dashboard.stripe.com/";
 return (await createStripeOnboardingLink(account.id,slug,stripe)).url;
}
