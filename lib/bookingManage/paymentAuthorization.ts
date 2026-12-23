import {randomBytes} from "node:crypto";
import {getSupabaseAdmin} from "../supabaseAdmin";
import {stripeClient} from "../stripeConnect";
import {ensureBookingStripeCustomer} from "./stripeCustomer";
import {resolveBookingManageToken} from "./tokens";
import {bookingManageTokenHash} from "./tokenHash";
import {authorizationEnabled} from "./paymentAuthorizationPolicy";
export {AUTH_TERMS_VERSION,authorizationEnabled,authorizationCurrent,authorizationAcceptedCurrent} from "./paymentAuthorizationPolicy";

const idOf=(v:any):string|null=>typeof v==="string"?v:v?.id??null;
export async function authorizationContext(token:string,requestId:string){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))return null;
 const db=getSupabaseAdmin(),access=await resolveBookingManageToken(token);
 if(!db||!access||!authorizationEnabled(access.business_id))return null;
 const [ar,br,pr]=await Promise.all([
  db.from("booking_payment_authorizations").select("*").eq("id",requestId).eq("business_id",access.business_id).eq("booking_id",access.booking_id).maybeSingle(),
  db.from("bookings").select("id,business_id,booking_number,customer_id,status,updated_at,total_cents,amount_paid_cents,balance_due_cents,payment_reconciliation_status,stripe_customer_id,stripe_payment_method_id,final_payment_authorized_at,final_payment_authorization_version,balance_charge_scheduled_for").eq("id",access.booking_id).eq("business_id",access.business_id).maybeSingle(),
  db.from("business_payment_accounts").select("provider_account_id,charges_enabled").eq("business_id",access.business_id).eq("provider","stripe").maybeSingle(),
 ]);
 if(ar.error||br.error||pr.error||!ar.data||!br.data||!pr.data?.charges_enabled||!pr.data.provider_account_id)return null;
 return {db,authorization:ar.data,booking:br.data,account:pr.data.provider_account_id};
}
export async function savedAuthorizationCard(account:string,customer:string,method:string|null){
 if(!method)return null;
 try{
  const card=await stripeClient().paymentMethods.retrieve(method,{stripeAccount:account});
  return card.type==="card"&&idOf(card.customer)===customer&&card.card
   ?{id:card.id,brand:card.card.brand,last4:card.card.last4}:null;
 }catch{return null;}
}
export async function createAuthorizationRequest(input:{businessId:string;bookingId:string;actorId:string;key:string}){
 const db=getSupabaseAdmin();if(!db||!authorizationEnabled(input.businessId))throw new Error("Authorization requests are disabled.");
 const site=(process.env.NEXT_PUBLIC_SITE_URL??"").replace(/\/$/,"");
 if(!site.startsWith("https://")&&process.env.NODE_ENV==="production")throw new Error("Secure site URL is not configured.");
 const {data:b,error}=await db.from("bookings").select("id,customer_id,stripe_customer_id,stripe_payment_method_id").eq("id",input.bookingId).eq("business_id",input.businessId).maybeSingle();
 const {data:p,error:pe}=await db.from("business_payment_accounts").select("provider_account_id,charges_enabled").eq("business_id",input.businessId).eq("provider","stripe").maybeSingle();
 if(error||pe||!b?.customer_id||!p?.charges_enabled||!p.provider_account_id)throw new Error("A connected payment account and booking customer are required.");
 const customerId=b.stripe_customer_id??await ensureBookingStripeCustomer({bookingId:input.bookingId,businessId:input.businessId,
  providerAccountId:p.provider_account_id,customerId:b.customer_id});
 const customer=await stripeClient().customers.retrieve(customerId,{stripeAccount:p.provider_account_id});
 if("deleted" in customer&&customer.deleted)throw new Error("The saved Stripe customer is unavailable.");
 const card=await savedAuthorizationCard(p.provider_account_id,customerId,b.stripe_payment_method_id);
 const token=randomBytes(32).toString("base64url"),hash=bookingManageTokenHash(token);
 const {data:id,error:rpcError}=await db.rpc("request_booking_payment_authorization",{p_business:input.businessId,p_booking:input.bookingId,p_actor:input.actorId,p_key:input.key,p_customer:customerId,p_method:card?.id??null,p_token_hash:hash});
 if(rpcError||!id)throw new Error("Booking changed or requires payment review. Refresh before requesting authorization.");
 const {data:mine,error:tokenError}=await db.from("booking_manage_tokens").select("id").eq("token_hash",hash).eq("business_id",input.businessId).maybeSingle();
 if(tokenError||!mine)return {duplicate:true as const,id:String(id)};
 return {duplicate:false as const,id:String(id),url:`${site||"http://localhost:3000"}/manage-booking/${token}?authorization=${id}`};
}
export {idOf};
