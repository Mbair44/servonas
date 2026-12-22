import assert from "node:assert/strict";
import {createClient} from "@supabase/supabase-js";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import {createRequire} from "node:module";
const {decodeMessagePhoto}=createRequire(import.meta.url)("../../apps/mobile/lib/messagePhotoUpload.ts") as typeof import("../../apps/mobile/lib/messagePhotoUpload");

const env=Object.fromEntries(readFileSync(process.env.LOCAL_SUPABASE_STATUS_FILE!,"utf8").split("\n").filter(x=>/^[A-Z_]+=/.test(x)).map(x=>{const i=x.indexOf("=");return [x.slice(0,i),x.slice(i+1).replace(/^"|"$/g,"")];}));
const url=env.API_URL,anon=env.ANON_KEY,secret=env.SERVICE_ROLE_KEY;
const endpoint=new URL(url);
assert.ok(anon&&secret&&endpoint.protocol==="http:"&&["127.0.0.1","localhost"].includes(endpoint.hostname)&&endpoint.port==="54321","Only local Supabase is permitted");
Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:url,NEXT_PUBLIC_SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:secret});
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(url,secret,opts),anonymous=createClient(url,anon,opts);
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const users:Record<string,{id:string;token:string;client:ReturnType<typeof createClient>}>={};
for(const name of ["owner","technician","other","revoked"]){
 const email=name+"-"+randomUUID()+"@fixture.test",password=randomUUID()+randomUUID();
 const created=await admin.auth.admin.createUser({email,password,email_confirm:true});assert.ifError(created.error);assert.ok(created.data.user);
 const client=createClient(url,anon,opts),login=await client.auth.signInWithPassword({email,password});assert.ifError(login.error);assert.ok(login.data.session);
 users[name]={id:created.data.user.id,token:login.data.session.access_token,client};
}
const sql=(s:string)=>execFileSync("psql",["postgresql://postgres:postgres@127.0.0.1:54322/postgres","-X","-q","-v","ON_ERROR_STOP=1"],{input:s,stdio:["pipe","pipe","pipe"]});
sql(`
insert into businesses values('${id(20)}','Local tenant','${users.owner.id}',false),('${id(21)}','Other tenant','${users.other.id}',false);
insert into business_members values ('${id(20)}','${users.owner.id}','owner'),('${id(20)}','${users.technician.id}','staff'),('${id(20)}','${users.revoked.id}','manager'),('${id(21)}','${users.other.id}','owner');
insert into employees values ('${id(30)}','${id(20)}','${users.technician.id}',true);
insert into technician_profiles values ('${id(31)}','${id(20)}','${id(30)}','${users.technician.id}',true,true,true);
insert into customers(id,business_id,first_name,phone,phone_normalized) values ('${id(40)}','${id(20)}','Fixture','+16025550123','+16025550123');
insert into jobs values ('${id(50)}','${id(20)}','${id(40)}',false);
insert into job_assignments values ('${id(20)}','${id(50)}','${id(31)}','primary',true);
`);
const bucket="customer-message-media";
const created=await admin.storage.createBucket(bucket,{public:false,fileSizeLimit:5242880,allowedMimeTypes:["image/jpeg","image/png","image/gif","video/mp4","video/3gpp"]});assert.ifError(created.error);
const {GET:media}=await import("../../app/api/v1/mobile/businesses/[businessId]/conversation-media/[attachmentId]/route");
const {POST:jobUpload}=await import("../../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/customer-message/attachments/route");
const {requireAssignedJobCustomer}=await import("../../lib/mobileCustomerMessaging");
const {createMobileAuthorizationContext}=await import("../../lib/mobileApi");
const {signedOutboundMediaUrls}=await import("../../lib/customerMessages/media");
const {requireExpressCustomerMessageConsent}=await import("../../lib/communications/exactChannelConsent");
const {replyToConversation}=await import("../../lib/customerMessages/service");
const jpeg=readFileSync(new URL("./synthetic-photo.jpg",import.meta.url));
const bytes=Buffer.from(decodeMessagePhoto(jpeg.toString("base64")));
assert.deepEqual(bytes,jpeg);
const request=(name:string,body?:unknown)=>new Request("http://localhost/",{method:body?"POST":"GET",headers:{authorization:"Bearer "+users[name].token,"content-type":"application/json"},body:body?JSON.stringify(body):undefined});
const params=(attachmentId:string)=>({params:Promise.resolve({businessId:id(20),attachmentId})});
const path=id(20)+"/ready/photo.jpg";
assert.ifError((await admin.storage.from(bucket).upload(path,bytes,{contentType:"image/jpeg"})).error);
const row=await admin.from("customer_message_attachments").insert({business_id:id(20),storage_path:path,content_type:"image/jpeg",file_size_bytes:bytes.length,processing_status:"ready",direction:"inbound"}).select("id").single();assert.ifError(row.error);
assert.ifError((await users.owner.client.storage.from(bucket).download(path)).error);
assert.equal((await media(request("owner"),params(row.data!.id))).status,200);
for(const name of ["technician","other"]){
 assert.ok((await users[name].client.storage.from(bucket).download(path)).error);
 assert.equal((await media(request(name),params(row.data!.id))).status,403);
}
assert.ok((await anonymous.storage.from(bucket).download(path)).error);
assert.ok((await users.owner.client.storage.from(bucket).createSignedUploadUrl(id(20)+"/forbidden.jpg")).error);
const revokedToken=users.revoked.client;
assert.ifError((await revokedToken.storage.from(bucket).download(path)).error);
const oldCapability=await admin.storage.from(bucket).createSignedUploadUrl(id(20)+"/drafts/revocation.jpg");assert.ifError(oldCapability.error);
const claims=JSON.parse(Buffer.from(oldCapability.data!.token.split(".")[1],"base64url").toString());
assert.ok(typeof claims.exp==="number"&&claims.exp*1000>Date.now()&&claims.exp*1000<=Date.now()+7260000,"signed upload expiry must be within two hours");
assert.ifError((await admin.from("business_members").delete().eq("business_id",id(20)).eq("user_id",users.revoked.id)).error);
assert.ok((await revokedToken.storage.from(bucket).download(path)).error);
assert.equal((await media(request("revoked"),params(row.data!.id))).status,403);
// A capability already issued is independent of membership until expiration.
assert.ifError((await anonymous.storage.from(bucket).uploadToSignedUrl(id(20)+"/drafts/revocation.jpg",oldCapability.data!.token,bytes,{contentType:"image/jpeg"})).error);
const jobParams={params:Promise.resolve({businessId:id(20),jobId:id(50)})};
const input={name:"fixture.jpg",contentType:"image/jpeg",fileSizeBytes:bytes.length,ordinal:0};
assert.equal((await jobUpload(request("other",input),jobParams)).status,403);
const upload=await jobUpload(request("technician",input),jobParams);assert.equal(upload.status,200);
const draft=(await upload.json()).data;
assert.ok((await anonymous.storage.from(bucket).uploadToSignedUrl(id(21)+"/wrong.jpg",draft.uploadToken,bytes,{contentType:"image/jpeg"})).error);
assert.ifError((await anonymous.storage.from(bucket).uploadToSignedUrl(draft.path,draft.uploadToken,decodeMessagePhoto(jpeg.toString("base64")),{contentType:"image/jpeg"})).error);
const stored=await admin.storage.from(bucket).download(draft.path);assert.ifError(stored.error);assert.ok(stored.data);
assert.equal(stored.data.type,"image/jpeg");assert.deepEqual(Buffer.from(await stored.data.arrayBuffer()),jpeg);
await assert.rejects(()=>signedOutboundMediaUrls(id(20),[draft.attachmentId],"hello",users.owner.id));
await assert.rejects(()=>signedOutboundMediaUrls(id(21),[draft.attachmentId],"hello",users.technician.id));
const urls=await signedOutboundMediaUrls(id(20),[draft.attachmentId],"hello",users.technician.id);assert.equal(urls.length,1);
const ctx=await createMobileAuthorizationContext(request("technician"));
assert.equal((await requireAssignedJobCustomer(ctx,id(20),id(50))).id,id(40));
assert.ifError((await admin.from("customer_contact_channels").insert({business_id:id(20),customer_id:id(40),channel_type:"phone",normalized_value:"+16025550123",is_active:true,consent_status:"express"})).error);
let fakeCalls=0;
const send=async(input:any)=>{
 await requireExpressCustomerMessageConsent(admin,id(20),input.to);
 await signedOutboundMediaUrls(id(20),input.attachmentIds,input.body,input.attachmentOwnerId);
 fakeCalls++;
 const saved=await admin.from("customer_messages").insert({id:id(70),business_id:id(20),customer_id:id(40),counterparty_phone_e164:input.to,direction:"outbound",body:input.body,status:"accepted",source_type:"manual_reply",provider:"twilio",provider_message_id:"SMlocal"});assert.ifError(saved.error);
 return {sid:"SMlocal"};
};
const message={key:"customer:"+id(40),body:"Local fixture",requestId:id(80),target:{customerId:id(40),phone:"+16025550123"},attachmentIds:[draft.attachmentId],attachmentOwnerId:users.technician.id};
await replyToConversation(admin,id(20),message,send);await replyToConversation(admin,id(20),message,send);assert.equal(fakeCalls,1);
// Valid metadata with invalid bytes must never receive a provider URL.
const badPath=id(20)+"/drafts/bad.jpg";
assert.ifError((await admin.storage.from(bucket).upload(badPath,Buffer.alloc(bytes.length,65),{contentType:"image/jpeg"})).error);
const bad=await admin.from("customer_message_attachments").insert({business_id:id(20),uploaded_by_user_id:users.technician.id,storage_path:badPath,content_type:"image/jpeg",file_size_bytes:bytes.length,processing_status:"uploaded",direction:"outbound"}).select("id").single();assert.ifError(bad.error);
await assert.rejects(()=>signedOutboundMediaUrls(id(20),[bad.data!.id],"hello",users.technician.id),/invalid content/);
console.log("PASS real local Supabase Storage/Auth: office, denial, revocation, signed path, outstanding capability, assigned-job photo and fake-provider deduplication");
