import {sendExpoPush} from "../mobilePush/expoPush";
import {resolveSmsConsent} from "../communications/smsConsentResolution";
import {sendTenantTwilioMessage} from "../twilio/messageUsage";
import {createAdditionalBookingPaymentRequestToken} from "../bookingManage/tokens";
import {deliverFailure,formatFailurePush,formatFailureSms,type FailureContext,type FailureDeliveryDependencies} from "./delivery";

type Db=any;
async function rpc(db:Db,name:string,args:Record<string,unknown>){
 const {data,error}=await db.rpc(name,args);
 if(error)throw Error("Payment failure delivery storage unavailable");
 return data;
}
export async function dispatchPaymentFailures(db:Db, testDependencies?:FailureDeliveryDependencies){
 // Deliberately requires both release activation in the database and runtime opt-in.
 if(process.env.JIRA183_FAILURE_DELIVERY_MODE!=="live")return {claimed:0};
 const rows=await rpc(db,"claim_payment_failure_deliveries",{p_limit:10})??[];
 await Promise.all(rows.map(async(row:{id:string;incident_id:string;channel:"push"|"sms"})=>{
  const context=await rpc(db,"payment_failure_delivery_context",{p_id:row.id}) as FailureContext|null;
  let phone:string|null=null;
  const result=await deliverFailure(row.channel,context,row.incident_id,testDependencies??{
   async consent(c){
    if(process.env.SMS_DELIVERY_MODE!=="live")return {allowed:false,reason:"sms_delivery_disabled"};
    const {data,error}=await db.from("customers").select("phone_normalized").eq("business_id",c.businessId).eq("id",c.customerId).maybeSingle();
    if(error||!data?.phone_normalized)return {allowed:false,reason:"phone_unavailable"};
    phone=data.phone_normalized;
    return resolveSmsConsent(db,{businessId:c.businessId,customerId:c.customerId!,phone:phone!,purpose:"marketing"});
   },
   async sms(c,incidentId){
    const site=new URL(process.env.NEXT_PUBLIC_SITE_URL||"");
    if(site.protocol!=="https:"||site.username||site.password||!phone)throw Error("Secure site unavailable");
    const token=await createAdditionalBookingPaymentRequestToken(c.bookingId,c.businessId,null);
    const link=new URL("/manage-booking/"+encodeURIComponent(token),site.origin).toString();
    const sent=await sendTenantTwilioMessage({businessId:c.businessId,customerId:c.customerId!,
     to:phone,body:formatFailureSms(c,link),sourceType:"payment_failure_recovery",sourceId:incidentId,purpose:"marketing"});
    return {sid:sent.sid};
   },
   async push(c){return sendExpoPush(formatFailurePush(c));}
  });
  await rpc(db,"finish_payment_failure_delivery",{p_id:row.id,p_status:result.status,p_outcome:result.outcome,p_reference:result.reference??null});
 }));
 return {claimed:rows.length};
}
