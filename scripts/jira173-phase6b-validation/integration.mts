// Isolated accounts, local Auth emulator, PostgreSQL RLS via PostgREST, and a fake SMS provider.
import {PGlite} from "@electric-sql/pglite";
import {createClient} from "@supabase/supabase-js";
import {createHmac,scryptSync,timingSafeEqual} from "node:crypto";
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import {readFile,readdir} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";

const bridge=process.env.JIRA173_PGLITE_SOCKET_MODULE,postgrest=process.env.JIRA173_POSTGREST;
if(!bridge||!postgrest)throw Error("Set JIRA173_PGLITE_SOCKET_MODULE and JIRA173_POSTGREST to local binaries.");
const {PGLiteSocketServer}=await import(pathToFileURL(bridge).href);
const db=await PGlite.create(),socket=new PGLiteSocketServer({db,host:"127.0.0.1",port:18983});
const secret="phase6b-local-only-jwt-secret-0123456789abcdef",id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const accounts=[["owner",1],["admin",2],["manager",3],["staff",4],["technician",5],["inactive",6],["revoked",7],["other",8]] as const;
const passwords=new Map(accounts.map(([name])=>[name,scryptSync("fixture-password-"+name,"local-fixture",32)]));
const jwt=(sub:string,role="authenticated")=>{
 const head=Buffer.from(JSON.stringify({alg:"HS256",typ:"JWT"})).toString("base64url");
 const body=Buffer.from(JSON.stringify({sub,role,exp:Math.floor(Date.now()/1000)+3600})).toString("base64url");
 return head+"."+body+"."+createHmac("sha256",secret).update(head+"."+body).digest("base64url");
};
function verify(token:string){
 try{const [a,b,c]=token.split(".");const expected=createHmac("sha256",secret).update(a+"."+b).digest();
  if(!c||!timingSafeEqual(expected,Buffer.from(c,"base64url")))return null;
  const data=JSON.parse(Buffer.from(b,"base64url").toString());return data.exp> Date.now()/1000?data:null;
 }catch{return null;}
}
let pg:ReturnType<typeof spawn>|undefined,server:ReturnType<typeof createServer>|undefined;
let checks=0;
const check=(value:unknown,message:string)=>{assert.ok(value,message);checks++;};
try{
 await db.exec(await readFile(new URL("./fixture.sql",import.meta.url),"utf8"));
 for(const [name,n] of accounts){
  await db.query("insert into auth.users values($1,$2,$3)",[id(n),name+"@fixture.test",passwords.get(name)!.toString("hex")]);
 }
 await db.exec(`
 insert into businesses values('${id(20)}','Office','${id(1)}',false),('${id(21)}','Other','${id(8)}',false);
 insert into business_members values
 ('${id(20)}','${id(1)}','owner'),('${id(20)}','${id(2)}','admin'),('${id(20)}','${id(3)}','manager'),
 ('${id(20)}','${id(4)}','staff'),('${id(20)}','${id(5)}','staff'),('${id(20)}','${id(6)}','manager'),
 ('${id(21)}','${id(8)}','owner');
 insert into employees values ${accounts.map(([,n])=>`('${id(30+n)}','${id(n===8?21:20)}','${id(n)}',${n===6?"false":"true"})`).join(",")};
 insert into technician_profiles values('${id(50)}','${id(20)}','${id(35)}','${id(5)}',true,true,true);
 insert into customers(id,business_id,first_name,last_name,phone,phone_normalized) values
 ('${id(60)}','${id(20)}','Taylor','Example','+16025550123','+16025550123'),
 ('${id(61)}','${id(20)}','Morgan','Example','+16025550124','+16025550124'),
 ('${id(62)}','${id(21)}','Private','Other','+16025550125','+16025550125');
 insert into jobs values('${id(70)}','${id(20)}','${id(60)}',false);
 insert into job_assignments values('${id(20)}','${id(70)}','${id(50)}','primary',true);
 insert into customer_messages(id,business_id,customer_id,counterparty_phone_e164,direction,body,status,source_type,created_at,received_at) values
 ('${id(80)}','${id(20)}','${id(60)}','+16025550123','inbound','First','received','inbound_sms','2026-12-20 10:00Z','2026-12-20 10:00Z'),
 ('${id(81)}','${id(20)}','${id(61)}','+16025550124','inbound','Second','received','inbound_sms','2026-12-21 10:00Z','2026-12-21 10:00Z'),
 ('${id(82)}','${id(21)}','${id(62)}','+16025550125','inbound','Other tenant','received','inbound_sms','2026-12-21 11:00Z','2026-12-21 11:00Z');
 insert into customer_message_attachments(business_id,message_id,storage_path,content_type,processing_status)
 values('${id(20)}','${id(80)}','${id(20)}/photo.jpg','image/jpeg','ready'),('${id(21)}','${id(82)}','${id(21)}/photo.jpg','image/jpeg','ready');
 insert into storage.objects(bucket_id,name) values('customer-message-media','${id(20)}/photo.jpg'),
 ('customer-message-media','${id(21)}/photo.jpg'),('other-bucket','unrelated/file');
 insert into customer_contact_channels(business_id,customer_id,channel_type,normalized_value,is_active,consent_status) values('${id(20)}','${id(60)}','phone','+16025550123',true,'express'),
 ('${id(20)}','${id(61)}','phone','+16025550124',true,'opted_out');
 `);
 await db.exec(await readFile(new URL("../../supabase/migrations/20261212000200_mobile_technician_messaging_access.sql",import.meta.url),"utf8"));
 const migration=(await readdir(new URL("../../supabase/migrations/",import.meta.url))).find(n=>n.endsWith("_jira173_customer_messaging_access_control.sql"));
 if(!migration)throw Error("Migration missing.");
 await db.exec(await readFile(new URL("../../supabase/migrations/"+migration,import.meta.url),"utf8"));
 await socket.start();
 pg=spawn(postgrest,[],{env:{...process.env,PGRST_DB_URI:"postgresql://postgres@127.0.0.1:18983/postgres",
  PGRST_DB_ANON_ROLE:"anon",PGRST_DB_SCHEMAS:"public,storage",PGRST_JWT_SECRET:secret,
  PGRST_SERVER_HOST:"127.0.0.1",PGRST_SERVER_PORT:"18984",PGRST_DB_POOL:"1",PGRST_DB_PREPARED_STATEMENTS:"false",
  PGRST_DB_CHANNEL_ENABLED:"false",PGRST_DB_CONFIG:"false"},stdio:["ignore","pipe","pipe"]});
 let logs="";pg.stdout?.on("data",b=>logs+=b);pg.stderr?.on("data",b=>logs+=b);
 let ready=false;for(let i=0;i<100;i++){if(pg.exitCode!==null)break;try{if((await fetch("http://127.0.0.1:18984/")).status<500){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 if(!ready)throw Error("PostgREST failed: "+logs);
 server=createServer(async(req,res)=>{
  const url=new URL(req.url??"/","http://127.0.0.1:18985");
  if(url.pathname==="/auth/v1/token"&&req.method==="POST"){
   let body="";for await(const chunk of req)body+=chunk;
   const {email,password}=JSON.parse(body),name=String(email).split("@")[0],account=accounts.find(a=>a[0]===name);
   const hash=passwords.get(name);
   if(!account||!hash||!timingSafeEqual(hash,scryptSync(String(password),"local-fixture",32))){res.writeHead(401).end();return;}
   const user={id:id(account[1]),email,role:"authenticated",aud:"authenticated",created_at:"2026-01-01T00:00:00Z"};
   res.setHeader("content-type","application/json");res.end(JSON.stringify({access_token:jwt(user.id),refresh_token:"local",token_type:"bearer",expires_in:3600,user}));return;
  }
  if(url.pathname==="/auth/v1/user"){
   const claims=verify((req.headers.authorization??"").replace(/^Bearer /i,"")),account=accounts.find(a=>id(a[1])===claims?.sub);
   if(!account){res.writeHead(401,{"content-type":"application/json"}).end('{"message":"Invalid token"}');return;}
   res.setHeader("content-type","application/json");res.end(JSON.stringify({id:claims.sub,email:account[0]+"@fixture.test",role:"authenticated",aud:"authenticated",created_at:"2026-01-01T00:00:00Z"}));return;
  }
  if(url.pathname.startsWith("/rest/v1/")){
   const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v&&k!=="host"&&k!=="connection")headers.set(k,Array.isArray(v)?v.join(","):v);
   const chunks:Buffer[]=[];for await(const c of req)chunks.push(Buffer.from(c));
   const response=await fetch("http://127.0.0.1:18984/"+url.pathname.slice(9)+url.search,{method:req.method,headers,
    body:["GET","HEAD"].includes(req.method??"GET")?undefined:Buffer.concat(chunks)});
   res.writeHead(response.status,Object.fromEntries(response.headers.entries()));res.end(Buffer.from(await response.arrayBuffer()));return;
  }
  res.writeHead(404).end();
 });
 await new Promise<void>(r=>server!.listen(18985,"127.0.0.1",r));
 process.env.NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:18985";
 process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY="local-fixture-anon";
 process.env.SUPABASE_SERVICE_ROLE_KEY=jwt(id(99),"service_role");
 const {GET:list}=await import("../../app/api/v1/mobile/businesses/[businessId]/conversations/route");
 const {GET:history,POST:send}=await import("../../app/api/v1/mobile/businesses/[businessId]/conversations/[conversationKey]/messages/route");
 const {POST:read}=await import("../../app/api/v1/mobile/businesses/[businessId]/conversations/[conversationKey]/read/route");
 const {POST:upload}=await import("../../app/api/v1/mobile/businesses/[businessId]/conversation-attachments/route");
 const {GET:media}=await import("../../app/api/v1/mobile/businesses/[businessId]/conversation-media/[attachmentId]/route");
 const {POST:newSend}=await import("../../app/api/v1/mobile/businesses/[businessId]/conversations/new/route");
 const {POST:jobSend}=await import("../../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/customer-message/route");
 const {POST:jobUpload}=await import("../../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/customer-message/attachments/route");
 const {GET:count}=await import("../../app/api/v1/mobile/businesses/[businessId]/conversations/unread-count/route");
 const {createMobileAuthorizationContext}=await import("../../lib/mobileApi.ts");
 const {requireAssignedJobCustomer,requireActiveCustomerMessagingPhone,requireConfirmedMessagePersistence}=await import("../../lib/mobileCustomerMessaging.ts");
 const {replyToConversation}=await import("../../lib/customerMessages/service.ts");
 const {canSendExactChannel,requireExpressCustomerMessageConsent}=await import("../../lib/communications/exactChannelConsent.ts");
 const tokens=new Map<string,string>();
 for(const [name] of accounts){
  const r=await fetch("http://127.0.0.1:18985/auth/v1/token",{method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({email:name+"@fixture.test",password:"fixture-password-"+name})});
  check(r.ok,"login "+name);tokens.set(name,(await r.json()).access_token);
 }
 const req=(name:string,body?:unknown,url="http://localhost/")=>new Request(url,{method:body===undefined?"GET":"POST",
  headers:{authorization:"Bearer "+tokens.get(name),"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
 const params=(businessId=id(20))=>({params:Promise.resolve({businessId})});
 const thread={params:Promise.resolve({businessId:id(20),conversationKey:"customer:"+id(60)})};
 for(const [name] of accounts){
  const allowed=["owner","admin","manager"].includes(name);
  const response=await list(req(name),params());
  check(response.status===(allowed?200:403),"inbox "+name+" "+response.status);
  const h=await history(req(name),thread);check(h.status===(allowed?200:403),"history "+name+" "+h.status);
  const c=await count(req(name),params());check(c.status===(allowed?200:403),"count "+name);
  if(!allowed){
   const body={body:"never send",idempotencyKey:id(90),attachmentIds:[]};
   check((await send(req(name,body),thread)).status===403,"send denied "+name);
   check((await newSend(req(name,{customerId:id(60),phone:"+16025550123",message:body}),params())).status===403,"new send denied "+name);
   const jobParams={params:Promise.resolve({businessId:id(20),jobId:id(71)})};
   check([403,404].includes((await jobSend(req(name,body),jobParams)).status),"unassigned job send denied "+name);
   check([403,404].includes((await jobUpload(req(name,{name:"photo.jpg",contentType:"image/jpeg",fileSizeBytes:100,ordinal:0}),jobParams)).status),"unassigned job upload denied "+name);
   check((await read(req(name,{}),thread)).status===403,"read denied "+name);
   check((await upload(req(name,{name:"photo.jpg",contentType:"image/jpeg",fileSizeBytes:100,ordinal:0}),params())).status===403,"upload denied "+name);
   check((await media(req(name),{params:Promise.resolve({businessId:id(20),attachmentId:id(91)})})).status===403,"media denied "+name);
  }
  const client=createClient("http://127.0.0.1:18985","local-anon",{auth:{persistSession:false,autoRefreshToken:false},
   global:{headers:{Authorization:"Bearer "+tokens.get(name)}}});
  const rows=await client.from("customer_messages").select("id").eq("business_id",id(20));
  check(!rows.error&&(rows.data?.length??0)===(allowed?2:0),"direct message RLS "+name);
  const attachments=await client.from("customer_message_attachments").select("id").eq("business_id",id(20));
  check(!attachments.error&&(attachments.data?.length??0)===(allowed?1:0),"attachment RLS "+name);
  const storage=await client.schema("storage").from("objects").select("name").eq("bucket_id","customer-message-media");
  const expected=name==="other"?1:allowed?1:0;
  check(!storage.error&&(storage.data?.length??0)===expected,"storage RLS "+name);
  const directWrite=await client.schema("storage").from("objects").insert({bucket_id:"customer-message-media",name:id(20)+"/test-"+name+".jpg"});
  check(!!directWrite.error,"storage write denied "+name);
  const forged=await client.from("customer_messages").insert({business_id:id(20),body:"forged",direction:"outbound"});
  check(!!forged.error,"direct message mutation denied "+name);
  const forgedAttachment=await client.from("customer_message_attachments").insert({business_id:id(20),storage_path:id(20)+"/forged"});
  check(!!forgedAttachment.error,"direct attachment mutation denied "+name);
  await db.exec(`delete from storage.objects where name='${id(20)}/test-${name}.jpg'`);
  const foreign=await client.from("customer_messages").select("id").eq("business_id",id(21));
  check(!foreign.error&&(foreign.data?.length??0)===(name==="other"?1:0),"cross tenant RLS "+name);
 }
 check((await list(req("owner"),params(id(21)))).status===403,"cross tenant API");
 const first=await (await list(req("owner",undefined,"http://localhost/?limit=1"),params())).json();
 const second=await (await list(req("owner",undefined,"http://localhost/?limit=1&cursor="+encodeURIComponent(first.data.nextCursor)),params())).json();
 check(first.data.items[0].key!==second.data.items[0].key,"stable pagination");
 const search=await (await list(req("owner",undefined,"http://localhost/?q=Taylor&unread=true"),params())).json();
 check(search.data.items.length===1&&search.data.items[0].key==="customer:"+id(60),"search before pagination");
 const unread=await (await count(req("owner"),params())).json();check(unread.data.count===2,"unread conversations");
 check((await read(req("owner",{}),thread)).status===200,"mark read");
 check((await (await count(req("owner"),params())).json()).data.count===1,"count reconciles");
 await db.exec(`insert into customer_messages(id,business_id,customer_id,counterparty_phone_e164,direction,body,status,source_type)
 values('${id(83)}','${id(20)}',null,'+16025550123','inbound','Unlinked inbound','received','inbound_sms')`);
 const merged=await (await history(req("owner"),thread)).json();
 check(merged.data.items.some((m:any)=>m.id===id(83)),"unlinked inbound included in canonical customer history");
 const mergedCount=await (await count(req("owner"),params())).json();
 check(mergedCount.data.count===2,"unlinked inbound counts toward same conversation");
 check((await read(req("owner",{}),thread)).status===200,"read merged conversation");
 const tech=await createMobileAuthorizationContext(req("technician"));
 check((await requireAssignedJobCustomer(tech,id(20),id(70))).id===id(60),"assigned job customer");
 await assert.rejects(()=>requireAssignedJobCustomer(tech,id(20),id(71)));checks++;
 const admin=createClient("http://127.0.0.1:18985",jwt(id(99),"service_role"),{auth:{persistSession:false,autoRefreshToken:false}});
 assert.throws(()=>requireConfirmedMessagePersistence({id:"fixture",persistenceWarning:"unconfirmed"}));checks++;
 check(requireConfirmedMessagePersistence({id:"fixture"}).id==="fixture","confirmed persistence");
 await requireExpressCustomerMessageConsent(admin,id(20),"+16025550123");checks++;
 await assert.rejects(()=>requireExpressCustomerMessageConsent(admin,id(20),"+16025550124"));checks++;
 await assert.rejects(()=>requireExpressCustomerMessageConsent(admin,id(20),"+16025550999"));checks++;
 await requireActiveCustomerMessagingPhone(admin,id(20),id(60),"+16025550123");checks++;
 await assert.rejects(()=>requireActiveCustomerMessagingPhone(admin,id(20),id(60),"+16025550124"));checks++;
 await assert.rejects(()=>requireActiveCustomerMessagingPhone(admin,id(21),id(60),"+16025550123"));checks++;
 let providerCalls=0;
 const fakeSend=async(input:any)=>{
  await requireExpressCustomerMessageConsent(admin,input.businessId,input.to);
  providerCalls++;
  const sid="SMfixture"+providerCalls;
  const {error}=await admin.from("customer_messages").insert({id:id(100+providerCalls),business_id:input.businessId,
   customer_id:input.customerId,counterparty_phone_e164:input.to,direction:"outbound",body:input.body,status:"accepted",source_type:"manual_reply",provider:"twilio",provider_message_id:sid});
  if(error)throw error;return {sid};
 };
 const input={key:"customer:"+id(60),body:"Fixture reply",requestId:id(200),attachmentIds:[],attachmentOwnerId:id(1)};
 const one=await replyToConversation(admin,id(20),input,fakeSend);
 const two=await replyToConversation(admin,id(20),input,fakeSend);
 check(one.id===two.id&&providerCalls===1,"idempotent fake delivery");
 await assert.rejects(()=>replyToConversation(admin,id(20),{...input,requestId:id(201),key:"customer:"+id(61)},fakeSend));checks++;
 check(providerCalls===1,"opt-out never reaches provider");
 await db.exec(`delete from business_members where business_id='${id(20)}' and user_id='${id(2)}'`);
 check((await list(req("admin"),params())).status===403,"revoked membership with existing token");
 const rollback=await readFile(new URL("../../docs/jira-173-phase6b-review/sql/03-rollback.sql",import.meta.url),"utf8");
 await db.exec(rollback.replace(/rollback;\s*$/i,""));
 const restored=await db.query("select policyname from pg_policies where policyname='customer messaging role guard'");
 check(restored.rows.length===0,"rollback removes restrictive guard");
 await db.exec("rollback");
 console.log(JSON.stringify({result:"PASS",checks,providerCalls,auth:"distinct password-authenticated fixture accounts; local Auth emulator",
  database:"PostgreSQL RLS via PGlite and PostgREST",provider:"injected fake only"}));
}finally{server?.close();pg?.kill();await socket.stop().catch(()=>undefined);await db.close();}
