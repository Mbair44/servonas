import test from "node:test";
import assert from "node:assert/strict";
import {sendTenantTwilioMessage} from "../lib/twilio/messageUsage.ts";

test("gateway submits zero, one and two attachments in requested order, including duplicate upload ordinals",async()=>{
 const business="00000000-0000-4000-8000-000000000001",account="AC"+"1".repeat(32),service="MG"+"2".repeat(32);
 const attachmentA="00000000-0000-4000-8000-000000000002",attachmentB="00000000-0000-4000-8000-000000000003";
 const keys=["NEXT_PUBLIC_SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","TWILIO_INBOUND_WEBHOOK_URL","TWILIO_TENANT_MESSAGE_STATUS_WEBHOOK_URL"];
 const previous=keys.map(key=>process.env[key]),originalFetch=globalThis.fetch;
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:"https://sms-test.invalid",SUPABASE_SERVICE_ROLE_KEY:"fixture",
  TWILIO_INBOUND_WEBHOOK_URL:"https://example.invalid/api/twilio/inbound",TWILIO_TENANT_MESSAGE_STATUS_WEBHOOK_URL:"https://example.invalid/api/twilio/tenant-message-status"});
 const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json"}});
 const receipts=new Map<string,Record<string,unknown>>(),sentForms:URLSearchParams[]=[],historyCalls:Record<string,unknown>[]=[];
 const usage=new Map<string,Record<string,unknown>>();
 let failHistory=false,failUsage=false;
 const files=[attachmentB,attachmentA].map(id=>({id,storage_path:`${business}/drafts/${id}.jpg`,content_type:"image/jpeg",file_size_bytes:10,uploaded_by_user_id:business,ordinal:1,processing_status:"uploaded",business_id:business,direction:"outbound"}));
 globalThis.fetch=async(input,init={})=>{
  const url=new URL(String(input)),method=init.method??"GET";
  if(url.hostname==="api.twilio.com"){
   assert.equal(method,"POST");assert.match(url.pathname,/\/Messages\.json$/);
   sentForms.push(new URLSearchParams(String(init.body)));
   const sid="SM"+String(sentForms.length).padStart(32,"0");
   return json({sid,account_sid:account,direction:"outbound-api",status:"accepted",to:"+16025550123",from:"+16025550124",num_segments:"1",num_media:String(sentForms.at(-1)!.getAll("MediaUrl").length),messaging_service_sid:service},201);
  }
  assert.equal(url.hostname,"sms-test.invalid","No external network requests are allowed.");
  const path=url.pathname;
  if(path.endsWith("/rpc/platform_access_snapshot"))return json({plan:"growth",suspended:false,complimentary:false,overrides:{}});
  if(path.endsWith("/rpc/record_entitlement_access_denied"))return json(null);
  if(path.endsWith("/customer_sms_consents"))return json({status:"express",source:"web_booking",evidence:{granted:true,booking_id:"booking",disclosure:"test",disclosure_version:"1"}});
  if(path.endsWith("/business_pricing_profiles"))return json([]);
  if(path.endsWith("/business_twilio_access"))return json([{enabled:true}]);
  if(path.endsWith("/business_entitlements"))return json([{id:"e",business_id:business,entitlement_key:"growth",source:"system",status:"active",starts_at:"2020-01-01T00:00:00Z",ends_at:null}]);
  if(path.endsWith("/twilio_tenant_activations"))return json([{status:"active",outbound_sender_mode:"messaging_service",messaging_service_sid:service,phone_number_sid:"PN"+"3".repeat(32),business_twilio_accounts:{id:"account-row",business_id:business,provisioning_status:"active",twilio_subaccount_sid:account,webhook_secret_status:"available"}}]);
  if(path.endsWith("/business_twilio_accounts"))return json([{id:"account-row",business_id:business,twilio_subaccount_sid:account}]);
  if(path.endsWith("/twilio_phone_numbers"))return json([{phone_number_e164:"+16025550124",twilio_phone_number_sid:"PN"+"3".repeat(32)}]);
  if(path.endsWith("/rpc/get_twilio_subaccount_auth_token"))return json("fixture-token");
  if(path.endsWith("/customer_contact_channels"))return json([{consent_status:"express"}]);
  if(path.endsWith("/customers"))return json([]);
  if(path.endsWith("/customer_message_attachments"))return json(files.filter(file=>url.searchParams.get("id")?.includes(file.id)));
  if(path.includes("/storage/v1/object/customer-message-media/"))return new Response(Buffer.from([255,216,255,224,0,2,0,0,255,217]));
  if(path.includes("/storage/v1/object/sign/"))return json({signedURL:`/object/sign/${path.split("/object/sign/")[1]}?token=fixture`});
  if(path.endsWith("/tenant_sms_send_receipts")){
   if(method==="POST"){
    const row=JSON.parse(String(init.body)),key=String(row.source_id);
    if(receipts.has(key))return json({code:"23505",message:"duplicate"},409);
    const record={...row,id:`00000000-0000-4000-8000-${String(receipts.size+10).padStart(12,"0")}`,message_sid:null,state:"reserved",created_at:"2026-12-21T00:00:00Z"};
    receipts.set(key,record);return json(record,201);
   }
   if(method==="PATCH"){
    const id=url.searchParams.get("id")?.slice(3),row=[...receipts.values()].find(r=>r.id===id);
    if(row)Object.assign(row,JSON.parse(String(init.body)));
    return json(row?[{id:row.id}]:[]);
   }
   const key=url.searchParams.get("source_id")?.slice(3);
   return json(key?receipts.get(key):null);
  }
  if(path.endsWith("/twilio_message_usage")){
   const sid=url.searchParams.get("twilio_message_sid")?.slice(3);
   if(method==="POST"){if(failUsage)return json({code:"XX000",message:"unavailable"},500);const row=JSON.parse(String(init.body));usage.set(row.twilio_message_sid,{...row,id:row.twilio_message_sid});return json({id:row.twilio_message_sid},201);}
   if(method==="PATCH"){const id=url.searchParams.get("id")?.slice(3);if(id)usage.set(id,{...usage.get(id),...JSON.parse(String(init.body))});return json({id});}
   return json(sid&&usage.has(sid)?[usage.get(sid)]:[]);
  }
  if(path.endsWith("/rpc/persist_tenant_sms_history")){historyCalls.push(JSON.parse(String(init.body)));return failHistory?json({code:"XX000",message:"unavailable"},500):json("history");}
  throw new Error(`Unexpected mock endpoint ${method} ${path}`);
 };
 try{
  for(const ids of [[],[attachmentA],[attachmentA,attachmentB]]){
   const input={businessId:business,to:"+16025550123",body:"hello",sourceType:"manual_reply",sourceId:`request-${ids.length}`,attachmentIds:ids,attachmentOwnerId:business};
   const first=await sendTenantTwilioMessage(input);
   assert.ok(!first.persistenceWarning);
   const replay=await sendTenantTwilioMessage(input);
   assert.equal(replay.sid,first.sid);
   assert.deepEqual(historyCalls.at(-1)?.p_attachments,ids);
   const media=sentForms.at(-1)!.getAll("MediaUrl");
   assert.equal(media.length,ids.length);
   for(let i=0;i<ids.length;i++)assert.ok(media[i].includes(ids[i]));
  }
  assert.equal(sentForms.length,3);assert.equal(usage.size,3);assert.equal(historyCalls.length,3);
  for(const stage of ["history","usage"] as const){
   failHistory=stage==="history";failUsage=stage==="usage";
   const input={businessId:business,to:"+16025550123",body:"hello",sourceType:"manual_reply",sourceId:`failure-${stage}`};
   const accepted=await sendTenantTwilioMessage(input);
   assert.match(accepted.persistenceWarning??"",new RegExp(`${stage}.*Do not resend`));
   const replay=await sendTenantTwilioMessage(input);
   assert.equal(replay.sid,accepted.sid);
   assert.match(replay.persistenceWarning??"",/Do not resend/);
   assert.equal(receipts.get(input.sourceId)?.state,"pending");
  }
  assert.equal(sentForms.length,5,"retries must not submit again after acceptance");
 }finally{
  globalThis.fetch=originalFetch;
  keys.forEach((key,i)=>{if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i];});
 }
});
