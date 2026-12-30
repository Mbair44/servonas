import {sendExpoPush} from "./mobilePush/expoPush";
type Db=any;
export async function deliverRentalIncidentOwners(db:Db){
 const claim=await db.rpc("claim_rental_incident_owner_deliveries",{p_limit:10});
 if(claim.error)throw Error("Owner incident delivery queue unavailable");
 let accepted=0;
 for(const row of claim.data??[]){
  let status="unavailable",outcome="recipient_unavailable",reference:string|null=null;
  try{
   const [notice,business]=await Promise.all([
    db.from("business_notifications").select("id,status,title,body,action_url").eq("business_id",row.business_id).eq("id",row.notification_id).maybeSingle(),
    db.from("businesses").select("owner_user_id,email,slug").eq("id",row.business_id).maybeSingle(),
   ]);
   if(notice.error||business.error||!notice.data||!business.data)throw Error("storage_unavailable");
   if(notice.data.status==="resolved"){outcome="resolved";}else if(row.channel==="email"){
    const profile=business.data.owner_user_id?await db.from("profiles").select("email").eq("id",business.data.owner_user_id).maybeSingle():null;
    const email=profile?.data?.email||business.data.email;
    if(email&&process.env.RESEND_API_KEY&&process.env.EMAIL_FROM){
     const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{
      Authorization:`Bearer ${process.env.RESEND_API_KEY}`,"Content-Type":"application/json",
      "Idempotency-Key":`rental-incident/${row.id}`
     },body:JSON.stringify({from:process.env.EMAIL_FROM,to:[email],subject:"Servonas payment incident requires review",
      text:[notice.data.title,notice.data.body,
       (()=>{try{const base=new URL(process.env.NEXT_PUBLIC_SITE_URL||"");const path=notice.data.action_url;
        return base.protocol==="https:"&&path?.startsWith("/app/")?new URL(path,base.origin).toString():"Open the Servonas dashboard for details.";
       }catch{return "Open the Servonas dashboard for details.";}})()].filter(Boolean).join("\n\n")})});
     if(response.ok){status="accepted";reference=(await response.json().catch(()=>({}))).id??null;outcome="provider_accepted";}
     else if(response.status===429){status="pending";outcome="rate_limited";}
     else{status="uncertain";outcome=`email_http_${response.status}`;}
    }
   }else if(business.data.owner_user_id){
    const device=await db.from("mobile_device_registrations").select("expo_push_token")
     .eq("business_id",row.business_id).eq("user_id",business.data.owner_user_id).eq("is_active",true)
     .order("updated_at",{ascending:false}).limit(1).maybeSingle();
    if(device.error)throw Error("storage_unavailable");
    if(device.data?.expo_push_token){
     const result=await sendExpoPush({token:device.data.expo_push_token,title:"Payment needs review",
      body:"Open Servonas to review a critical payment incident.",data:{type:"payment_incident",notificationId:row.notification_id}});
     if(result.kind==="accepted"){status="accepted";reference=result.ticketId;outcome="provider_accepted";}
     else if(result.kind==="temporary"){status="pending";outcome=result.reason;}
     else{status=result.kind==="uncertain"?"uncertain":"unavailable";outcome=result.reason;}
    }
   }
  }catch{status="uncertain";outcome="submission_or_storage_uncertain";}
  if(status==="unavailable"&&outcome!=="resolved"&&row.attempts<8)status="pending";
  const next=new Date(Date.now()+Math.min(3600,30*2**Math.min(row.attempts,7))*1000).toISOString();
  const saved=await db.from("rental_incident_owner_deliveries").update({status,outcome,provider_reference:reference,
   next_attempt_at:next,lease_token:null,lease_until:null,updated_at:new Date().toISOString()})
   .eq("id",row.id).eq("business_id",row.business_id).eq("lease_token",row.lease_token);
  if(saved.error)throw Error("Owner incident delivery result unavailable");
  if(status==="accepted")accepted++;
 }
 return {accepted,claimed:claim.data?.length??0};
}
