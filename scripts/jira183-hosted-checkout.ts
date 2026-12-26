import Stripe from "stripe";
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {createServer, type IncomingMessage, type ServerResponse} from "node:http";
import {execFileSync, spawn} from "node:child_process";
import {chromium} from "playwright-core";
import {reconcileAutomaticFailure} from "../lib/financial/reconcileAutomaticFailure";

const key=process.env.JIRA183_STRIPE_TEST_SECRET_KEY??"", account=process.env.JIRA183_STRIPE_TEST_ACCOUNT_ID??"";
const psql=process.env.JIRA183_PSQL, socket=process.env.JIRA183_PG_SOCKET;
if(!/^sk_test_[A-Za-z0-9]+$/.test(key)||!/^acct_[A-Za-z0-9]+$/.test(account)||!psql||!socket?.startsWith("/private/tmp/jira183-stripe-pg-"))
 throw Error("Dedicated test credentials and disposable database required");
const stripe=new Stripe(key);
const business="00000000-0000-0000-0000-000000000001",job="00000000-0000-0000-0000-000000000002",
 booking="00000000-0000-0000-0000-000000000003",payment=randomUUID();
const token="a".repeat(43),revision="2026-12-25T18:00:00+00:00";
const literal=(v:unknown)=>v==null?"null":"'"+String(typeof v==="object"?JSON.stringify(v):v).replaceAll("'","''")+"'";
function sql(query:string):string{
 try{return execFileSync(psql!,["-X","-qAt","-h",socket!,"-d","postgres","-v","ON_ERROR_STOP=1","-v","VERBOSITY=sqlstate","-c",
  "set request.jwt.claim.role='service_role'; "+query],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();}
 catch(error){const code=String((error as {stderr?:string}).stderr??"").match(/ERROR:\s*([0-9A-Z]{5})/)?.[1];
  throw Error("Local SQL failure"+(code?" "+code:""));}
}
function rpc(name:string,args:Record<string,unknown>){
 const allowed=["lock_booking_financial_operations","claim_jira183_booking_checkout","claim_invoice_webhook_event",
  "record_rental_stripe_payment","record_automatic_decline_evidence","reconcile_retired_automatic_payment"];
 if(!allowed.includes(name)||Object.keys(args).some(k=>!/^p_[a-z_]+$/.test(k)))throw Error("Unexpected RPC");
 const call=name==="lock_booking_financial_operations"
  ?"public."+name+"("+literal(args.p_business_id)+","+literal(args.p_booking_id)+")"
  :"public."+name+"("+Object.entries(args).map(([k,v])=>k+" => "+literal(v)).join(",")+")";
 if(name==="claim_invoice_webhook_event")return JSON.parse(sql("select coalesce(jsonb_agg(to_jsonb(t)),'[]') from "+call+" t"));
 const result=sql("select coalesce(to_jsonb("+call+")::text,'null')");
 return JSON.parse(result||"null");
}
const db={async rpc(name:string,args:Record<string,unknown>){return {data:rpc(name,args),error:null};}};
const tables=new Set(["booking_manage_tokens","bookings","completed_job_payment_operations","business_payment_accounts",
 "p0_booking_checkout_claims","payment_webhook_events","invoices","booking_bundle_selections","business_pricing_profiles",
 "booking_change_audit","billing_audit_events","job_communication_events"]);
function where(url:URL){
 const parts:string[]=[];
 for(const [k,v] of url.searchParams){
  if(["select","limit","order","or"].includes(k))continue;
  if(!/^[a-z_]+$/.test(k))throw Error("Invalid filter");
  if(v.startsWith("eq."))parts.push(k+"="+literal(v.slice(3)));
  else if(v==="is.null")parts.push(k+" is null");
  else if(v.startsWith("in.(")&&v.endsWith(")"))parts.push(k+" in ("+v.slice(4,-1).split(",").map(literal).join(",")+")");
  else if(v.startsWith("not.in.(")&&v.endsWith(")"))parts.push(k+" not in ("+v.slice(8,-1).split(",").map(literal).join(",")+")");
  else throw Error("Unsupported filter");
 }
 return parts.length?" where "+parts.join(" and "):"";
}
let bridgeFailure="";
async function bridge(req:IncomingMessage,res:ServerResponse){
 const reply=(status:number,obj:unknown)=>{res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(obj));};
 try{
  const url=new URL(req.url!,"http://localhost"),name=url.pathname.split("/").at(-1)!;
  let raw="";for await(const chunk of req)raw+=chunk;
  if(url.pathname.startsWith("/rest/v1/rpc/"))return reply(200,rpc(name,JSON.parse(raw||"{}")));
  if(!tables.has(name))return reply(404,{code:"fixture",message:"Unexpected fixture table"});
  if(["booking_bundle_selections","business_pricing_profiles","job_communication_events"].includes(name))return reply(200,[]);
  if(["booking_change_audit","billing_audit_events"].includes(name)&&req.method==="POST"){
   sql("insert into jira183_test_audits(kind,payload) values ("+literal(name)+","+literal(JSON.parse(raw))+")");return reply(201,null);
  }
  if(req.method==="GET"){
   const limit=Number(url.searchParams.get("limit")??100);
   if(!Number.isInteger(limit)||limit<1||limit>1000)throw Error("Invalid limit");
   const rows=JSON.parse(sql("select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (select * from public."+name+where(url)+" limit "+limit+") q"));
   return reply(200,String(req.headers.accept).includes("vnd.pgrst.object")?rows[0]??null:rows);
  }
  if(req.method==="PATCH"){
   const data=JSON.parse(raw),keys=Object.keys(data);
   if(!keys.length||keys.some(k=>!/^[a-z_]+$/.test(k)))throw Error("Invalid update");
   const permitted:Record<string,string[]>={booking_manage_tokens:["last_used_at"],p0_booking_checkout_claims:["session_id","status","updated_at"],
    payment_webhook_events:["processing_status","processed_at","last_error","safe_metadata"]};
   if(keys.some(k=>!permitted[name]?.includes(k)))throw Error("Unexpected update");
   const assignments=keys.map(k=>k+"=(jsonb_populate_record(null::public."+name+","+literal(data)+"::jsonb))."+k);
   const filter=where(url);if(!filter)throw Error("Unscoped update");
   sql("update public."+name+" set "+assignments.join(",")+filter);return reply(200,null);
  }
  return reply(405,{message:"Unsupported fixture method"});
 }catch(error){
  const message=error instanceof Error?error.message:"";
  bridgeFailure=/^(Local SQL failure(?: [0-9A-Z]{5})?|Unexpected RPC|Unexpected fixture table|Invalid filter|Unsupported filter|Invalid limit|Invalid update|Unexpected update|Unscoped update)$/.test(message)?message:"Local bridge error";
  return reply(500,{code:"fixture_error",message:"Local fixture operation failed"});
 }
}
const listen=async(server:ReturnType<typeof createServer>)=>{await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));return (server.address() as {port:number}).port;};
let stage="initialization";
async function main(){
 assert.equal((await stripe.balance.retrieve({},{stripeAccount:account})).livemode,false);
 const original="00000000-0000-0000-0000-000000000004";
 sql("update payments set id="+literal(payment)+" where id="+literal(original));
 sql("update payment_attempts set payment_id="+literal(payment)+" where payment_id="+literal(original));
 sql("update completed_job_payment_operations set payment_id="+literal(payment)+" where payment_id="+literal(original));
 sql("update booking_manage_tokens set token_hash="+literal(createHash("sha256").update(token).digest("hex")));
 sql("update bookings set updated_at="+literal(revision)+" where id="+literal(booking));
 stage="automatic decline";
 if(process.env.JIRA183_HOSTED_DIAGNOSTIC==="true"||process.env.JIRA183_HOSTED_RESUME==="true"){
  const evidence={p_business:business,p_payment:payment,p_account:account,p_intent:"pi_fixture",
   p_error:"card_declined",p_decline:"insufficient_funds",p_network:"51",p_reason:"Synthetic decline",p_occurred:null};
  assert.equal(rpc("record_automatic_decline_evidence",evidence),true);
  assert.equal(rpc("reconcile_retired_automatic_payment",{...evidence,
   p_evidence:{source:"connected_account_retrieval",provider_status:"canceled",classification:"decline"},p_actor:null}),true);
 }else{
 let failed:Stripe.PaymentIntent|undefined;
 try{
  await stripe.paymentIntents.create({amount:9250,currency:"usd",payment_method_types:["card"],
   payment_method:"pm_card_visa_chargeDeclinedInsufficientFunds",confirm:true,off_session:true,
   metadata:{business_id:business,payment_id:payment,servonas_kind:"rental_completion_autopay"}},{stripeAccount:account});
 }catch(e){if(!(e instanceof Stripe.errors.StripeCardError))throw e;failed=e.payment_intent;}
 assert.ok(failed&&failed.livemode===false);
 stage="automatic reconciliation";
 assert.equal(await reconcileAutomaticFailure(db,{stripe,accountId:account,businessId:business,paymentId:payment,
  intentId:failed.id,amountCents:9250,currency:"USD",occurredAt:null}),true);
 }
 assert.equal(sql("select decline_code from automatic_payment_failure_evidence where payment_id="+literal(payment)),"insufficient_funds");
 assert.equal(sql("select status from payments where id="+literal(payment)),"failed");
 assert.equal(sql("select status from completed_job_payment_operations where payment_id="+literal(payment)),"failed");
 assert.equal(sql("select status from payment_attempts where payment_id="+literal(payment)),"failed");
 assert.equal(sql("select amount_paid_cents||'|'||balance_due_cents from bookings where id="+literal(booking)),"9250|9250");
 const mock=createServer(bridge);const mockPort=await listen(mock);
 const socketServer=createServer();const port=await listen(socketServer);await new Promise<void>(r=>socketServer.close(()=>r()));
 const site="http://127.0.0.1:"+port;
 const child=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port",String(port)],{
  env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:"development",NEXT_TELEMETRY_DISABLED:"1",
   NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:"+mockPort,SUPABASE_SERVICE_ROLE_KEY:"fixture",
   STRIPE_SECRET_KEY:key,STRIPE_CONNECT_WEBHOOK_SECRET:"whsec_local_jira183",NEXT_PUBLIC_SITE_URL:site,
   EMAIL_DELIVERY_MODE:"stub"},stdio:"ignore"});
 let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
 let createdSession:string|undefined;
 let sessionId:string;
 try{
  stage="local server";
  let ready=false;
  for(let i=0;i<120;i++){try{const response=await fetch(site+"/api/stripe/webhook",{method:"POST"});if(response.status===400){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
  assert.ok(ready);
  if(process.env.JIRA183_HOSTED_RESUME==="true"){
   stage="existing paid checkout";
   const matches:Stripe.Checkout.Session[]=[];
   for await(const session of stripe.checkout.sessions.list({limit:100},{stripeAccount:account})){
    if(session.livemode!==false)throw Error("Test sessions required");
    if(session.payment_status==="paid"&&session.metadata?.booking_id===booking&&session.metadata?.business_id===business&&
      session.metadata?.payment_kind==="customer_balance"&&session.amount_total===9250)matches.push(session);
   }
   assert.ok(matches.length>0,"Paid synthetic checkout required");
   matches.sort((a,b)=>b.created-a.created);
   sessionId=matches[0].id;
   const currentRevision=JSON.parse(sql("select to_jsonb(updated_at)::text from bookings where id="+literal(booking)));
   const claim=rpc("claim_jira183_booking_checkout",{p_business:business,p_booking:booking,p_amount:9250,
    p_request:"jira183-resume-"+randomUUID(),p_revision:currentRevision});
   sql("update p0_booking_checkout_claims set session_id="+literal(sessionId)+" where id="+literal(claim));
  }else{
  stage="Manage Booking checkout claim";
  const attemptKey="jira183-"+randomUUID();
  const currentRevision=JSON.parse(sql("select to_jsonb(updated_at)::text from bookings where id="+literal(booking)));
  const pay=()=>fetch(site+"/api/manage-booking/"+token+"/pay",{method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({bookingRevision:currentRevision,expectedBalanceCents:9250,paymentAttemptKey:attemptKey})});
  const response=await pay();
  if(response.status!==200){
   const data=await response.json() as {error?:string};
   const reason=data.error?.includes("balance has changed")?"Booking revision mismatch":
    data.error?.includes("payment is in progress")?"Collection claim rejected":
    data.error?.includes("being updated")?"Booking lock rejected":
    data.error?.includes("start your payment")?"Stripe session creation rejected":"Checkout route rejected";
   console.error("Checkout HTTP "+response.status+" "+reason+(bridgeFailure?" "+bridgeFailure:""));
   throw Error("Checkout rejected");
  }
  const checkoutUrl=(await response.json()).checkoutUrl as string;
  assert.ok(checkoutUrl.startsWith("https://checkout.stripe.com/"));
  const created=checkoutUrl.match(/cs_test_[A-Za-z0-9]+/)?.[0];assert.ok(created);sessionId=created;createdSession=sessionId;
  const session=await stripe.checkout.sessions.retrieve(sessionId,{stripeAccount:account});
  assert.equal(session.livemode,false);assert.equal(session.amount_total,9250);
  const replay=await pay();assert.equal(replay.status,200);
  assert.equal((await replay.json()).checkoutUrl,checkoutUrl);
  stage="hosted Stripe Checkout browser";
  browser=await chromium.launch({executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,
   env:{PATH:process.env.PATH??"",HOME:process.env.HOME??""}});
  const page=await browser.newPage();
  const network=new Set<string>();
  page.on("requestfailed",request=>{
   try{
    const host=new URL(request.url()).hostname,code=request.failure()?.errorText??"";
    if((host.endsWith(".stripe.com")||host.endsWith(".stripe.network"))&&/^net::ERR_[A-Z_]+$/.test(code))
     network.add(host+" "+code);
   }catch{}
  });
  page.on("response",response=>{
   try{const host=new URL(response.url()).hostname;
    if(response.status()>=400&&(host.endsWith(".stripe.com")||host.endsWith(".stripe.network")))
     network.add(host+" HTTP "+response.status());
   }catch{}
  });
  await page.route(site+"/**",route=>route.fulfill({status:200,body:"Synthetic checkout complete"}));
  stage="hosted page navigation";
  await page.goto(checkoutUrl,{waitUntil:"domcontentloaded",timeout:60000});
  async function field(names:string[],value:string,attempts=30){
   for(let attempt=0;attempt<attempts;attempt++){
    for(const frame of page.frames())for(const name of names){
     const input=frame.locator('input[name="'+name+'"], input[autocomplete="'+name+'"]');
     try{if(await input.count()===1&&await input.isVisible()&&await input.isEnabled()){await input.fill(value);return true;}}catch{}
    }
    await new Promise(r=>setTimeout(r,500));
   }
   return false;
  }
  stage="hosted email field";
  if(!await field(["email","emailAddress"],"jira183-synthetic-"+randomUUID()+"@example.com")){
   let inputs=0,frames=0;const recognized=new Set<string>();
   for(const frame of page.frames()){
    frames++;
    try{
     const fields=await frame.locator("input").evaluateAll(nodes=>nodes.map(n=>({name:n.getAttribute("name")??""})));
     inputs+=fields.length;
     for(const field of fields)for(const x of ["email","cardNumber","cardExpiry","cardCvc","billingName","billingPostalCode"])
      if(field.name===x)recognized.add(x);
    }catch{}
   }
   const body=(await page.locator("body").innerText().catch(()=>"")).toLowerCase();
   const flags=["captcha","checking your browser","unavailable","not found","error","email","payment","link"].filter(x=>body.includes(x));
   console.error("Hosted UI diagnostics "+JSON.stringify({inputs,frames,recognized:[...recognized],flags}));
   console.error("Hosted network diagnostics "+[...network].sort().join(","));
   throw Error("Hosted field unavailable");
  }
  stage="hosted card fields";
  let cardSelected=false;
  for(const frame of page.frames()){
   for(const role of ["radio","button","link"] as const){
    const control=frame.getByRole(role,{name:"Card",exact:true});
    if(!cardSelected&&await control.count()&&await control.first().isVisible()){
     await control.first().click();cardSelected=true;
    }
   }
  }
  if(!await field(["cardNumber","number"],"4242424242424242")){
   const fields=new Set<string>(),buttons=new Set<string>();
   for(const frame of page.frames()){
    try{
     for(const input of await frame.locator("input").all()){
      if(!await input.isVisible())continue;
      const name=await input.getAttribute("name")??"",type=await input.getAttribute("type")??"";
      if(/^(email|emailAddress|cardNumber|number|cardExpiry|expiry|cardCvc|cvc|billingName|billingPostalCode|paymentMethod|radio|checkbox|text|tel)$/.test(name))fields.add(name);
      if(/^(email|radio|checkbox|text|tel)$/.test(type))fields.add("type-"+type);
     }
     const body=(await frame.locator("body").innerText({timeout:1000}).catch(()=>"")).toLowerCase();
     for(const word of ["card","link","payment","continue","pay","captcha","error"])if(body.includes(word))buttons.add(word);
    }catch{}
   }
   const controls=new Set<string>();
   for(const label of ["Continue","Continue to payment","Pay as guest","Pay without Link","Continue as guest","Pay with card","Card","Credit card","Use a different payment method","Sign in","Log in"]){
    for(const frame of page.frames())for(const role of ["button","radio","link"] as const){
     try{const loc=frame.getByRole(role,{name:label,exact:true});if(await loc.count()&&await loc.first().isVisible())controls.add(label);}catch{}
    }
   }
   console.error("Hosted control diagnostics "+[...controls].join("|"));
   console.error("Hosted card diagnostics "+JSON.stringify({fields:[...fields].sort(),words:[...buttons].sort()}));
   console.error("Hosted network diagnostics "+[...network].sort().join(","));
   throw Error("Hosted card field unavailable");
  }
  assert.ok(await field(["cardExpiry","expiry"],"1235"));
  assert.ok(await field(["cardCvc","cvc"],"123"));
  await field(["billingName","name","cardholderName","billing_name"],"Synthetic Customer",3);
  await field(["billingPostalCode","postal-code","postalCode","zip"],"85001",3);
  await field(["address-line1","addressLine1","billingAddressLine1"],"123 Test Street",2);
  await field(["address-level2","city","billingCity"],"Phoenix",2);
  if(process.env.JIRA183_HOSTED_DIAGNOSTIC==="true"||process.env.JIRA183_HOSTED_RESUME==="true"){
   const invalid=new Set<string>();
   for(const frame of page.frames())for(const input of await frame.locator("input:invalid, select:invalid, textarea:invalid").all()){
    try{
     if(!await input.isVisible())continue;
     const attrs=await input.evaluate(el=>[el.tagName,el.getAttribute("name")??"",el.getAttribute("autocomplete")??"",el.getAttribute("type")??""]);
     invalid.add(attrs.map(x=>/^[A-Za-z0-9_-]{0,50}$/.test(x)&&!/^sk_|^acct_/.test(x)?x:"redacted").join(":"));
    }catch{}
   }
   console.error("Hosted form diagnostics "+JSON.stringify([...invalid].sort()));
   console.log("Hosted diagnostic form reached");return;
  }
  // This is a one-time recovery. Decline optional Link saving when offered.
  for(const frame of page.frames()){
   const save=frame.getByRole("checkbox",{name:/save.*(?:information|info)|remember.*(?:me|details)/i});
   try{if(await save.count()===1&&await save.isVisible()&&await save.isChecked())await save.uncheck();}catch{}
  }
  stage="hosted payment submission";
  let submitted=false;
  for(const frame of page.frames()){
   const button=frame.getByRole("button",{name:/^Pay(?: \$[0-9]| now|$)/});
   if(!submitted&&await button.count()&&await button.first().isVisible()&&await button.first().isEnabled()){
    await button.first().click({timeout:10000});submitted=true;
   }
  }
  if(!submitted){
   const invalid=new Set<string>();
   for(const frame of page.frames())for(const name of ["email","emailAddress","cardNumber","number","cardExpiry","expiry","cardCvc","cvc","billingName","billingPostalCode"]){
    try{if(await frame.locator('input[name="'+name+'"]:invalid, input[name="'+name+'"][aria-invalid="true"]').count())invalid.add(name);}catch{}
   }
   console.error("Hosted submit diagnostics "+[...invalid].sort().join("|"));
   throw Error("Checkout submit unavailable");
  }
  stage="hosted payment confirmation";
  let confirmed=false;
  for(let i=0;i<30;i++){
   const current=await stripe.checkout.sessions.retrieve(sessionId,{stripeAccount:account});
   if(current.livemode===false&&current.payment_status==="paid"){confirmed=true;break;}
   await new Promise(r=>setTimeout(r,1000));
  }
  if(!confirmed){
   const invalid=new Set<string>(),flags=new Set<string>();
   for(const frame of page.frames()){
    try{
     const fields=await frame.locator("input:invalid, input[aria-invalid=true]").evaluateAll(nodes=>nodes.map(n=>({
      name:n.getAttribute("name")??"",auto:n.getAttribute("autocomplete")??"",type:n.getAttribute("type")??""})));
     for(const f of fields){
      const category=[f.name,f.auto,f.type].find(x=>/^(email|emailAddress|cardNumber|number|cardExpiry|expiry|cardCvc|cvc|billingName|billingPostalCode|name|postal-code|country|address-line1|tel|cardholderName|billing_name|postalCode|zip|text|checkbox|radio)$/.test(x));
      invalid.add(category??"other");
     }
     const body=(await frame.locator("body").innerText({timeout:1000}).catch(()=>"")).toLowerCase();
     for(const word of ["captcha","authentication","declined","error","processing","required","invalid","failed","postal","address","country"])if(body.includes(word))flags.add(word);
    }catch{}
   }
   const current=await stripe.checkout.sessions.retrieve(sessionId,{expand:["payment_intent"]},{stripeAccount:account});
   const intent=typeof current.payment_intent==="object"?current.payment_intent:null;
   const details=new Set<string>();
   for(const frame of page.frames())for(const input of await frame.locator("input:invalid, select:invalid, textarea:invalid, [aria-invalid=true]").all()){
    try{
     const attrs=await input.evaluate(el=>[el.tagName,el.getAttribute("name")??"",el.getAttribute("autocomplete")??"",el.getAttribute("type")??""]);
     details.add(attrs.map(x=>/^[A-Za-z0-9_-]{0,50}$/.test(x)&&!/^sk_|^acct_/.test(x)?x:"redacted").join(":"));
    }catch{}
   }
   console.error("Hosted form diagnostics "+JSON.stringify([...details].sort()));
   console.error("Hosted confirmation diagnostics "+JSON.stringify({session:current.status,payment:current.payment_status,
    intent:intent?.status??"none",invalid:[...invalid].sort(),flags:[...flags].sort()}));
   console.error("Hosted network diagnostics "+[...network].sort().join(","));
   throw Error("Checkout not confirmed");
  }
  }
  stage="signed webhook and replay";
  const paid=await stripe.checkout.sessions.retrieve(sessionId,{expand:["payment_intent"]},{stripeAccount:account});
  assert.equal(paid.livemode,false);
  assert.equal(paid.payment_status,"paid");
  assert.ok(paid.payment_intent&&typeof paid.payment_intent==="object");
  assert.equal(paid.payment_intent.setup_future_usage,null);
  assert.equal(paid.livemode,false);assert.equal(paid.payment_status,"paid");
  const raw=JSON.stringify({id:"evt_jira183_"+sessionId,object:"event",type:"checkout.session.completed",
   created:Math.floor(Date.now()/1000),livemode:false,account,data:{object:{id:paid.id,payment_status:paid.payment_status,metadata:paid.metadata}}});
  const signature=stripe.webhooks.generateTestHeaderString({payload:raw,secret:"whsec_local_jira183"});
  const webhook=()=>fetch(site+"/api/stripe/webhook",{method:"POST",headers:{"content-type":"application/json","stripe-signature":signature},body:raw});
  let accepted=false;
  for(const delay of [0,1000,2000,4000,8000,16000]){
   if(delay)await new Promise(r=>setTimeout(r,delay));
   const response=await webhook();
   if(response.status===200){accepted=true;break;}
   if(response.status!==500&&response.status!==503)break;
   const reason=sql("select coalesce(last_error,'') from payment_webhook_events where provider_event_id="+literal("evt_jira183_"+sessionId));
   const category=reason.includes("fee evidence")?"fee evidence pending":
    reason.includes("account or checkout claim mismatch")?"account claim mismatch":
    reason.includes("reconciliation failed")?"ledger reconciliation failed":"processing failed";
   console.error("Hosted webhook retry "+category);
  }
  assert.ok(accepted,"Webhook did not reconcile");
  assert.equal((await webhook()).status,200);
  stage="booking balance";
  assert.equal(sql("select amount_paid_cents||'|'||balance_due_cents from bookings where id="+literal(booking)),"18500|0");
  stage="job projection";
  assert.equal(sql("select payment_status||'|'||status from jobs where id="+literal(job)),"paid|completed");
  stage="payment count";
  assert.equal(sql("select count(*) from payments where provider_checkout_session_id="+literal(sessionId)),"1");
  stage="failure history";
  assert.equal(sql("select status from payments where id="+literal(payment)),"failed");
  stage="deposit history";
  assert.equal(sql("select count(*) from payments where id='00000000-0000-0000-0000-000000000007' and status='succeeded'"),"1");
  stage="checkout claim status";
  assert.equal(sql("select status from p0_booking_checkout_claims where session_id="+literal(sessionId)),"paid");
  stage="audit count";
  assert.equal(sql("select count(*) from jira183_test_audits where kind='billing_audit_events'"),"1");
  assert.equal(sql("select count(*) from jira183_test_audits where kind='booking_change_audit'"),
   process.env.JIRA183_HOSTED_RESUME==="true"?"0":"2");
  console.log("PASS: hosted Checkout, signed webhook replay, canonical balance and completed-job synchronization");
 }finally{
  await browser?.close();
  if(createdSession){
   try{const session=await stripe.checkout.sessions.retrieve(createdSession,{stripeAccount:account});
    if(session.livemode===false&&session.status==="open")await stripe.checkout.sessions.expire(createdSession,{}, {stripeAccount:account});
   }catch{}
  }
  child.kill("SIGTERM");await new Promise<void>(r=>mock.close(()=>r()));
 }
}
main().catch(error=>{
 const message=error instanceof Error?error.message:"";
 const safe=/^(Local SQL failure(?: [0-9A-Z]{5})?|Automatic payment identity mismatch|Automatic payment amount mismatch|Automatic payment retirement is unverified|Decline evidence could not be preserved|Automatic failure reconciliation was not applied|Unexpected RPC)$/.test(message)?message:"";
 console.error("Hosted acceptance failed at "+stage+" ("+(error instanceof Error?error.name:"unknown")+")");
 if(safe)console.error(safe);
 if(bridgeFailure)console.error("Bridge diagnostic "+bridgeFailure);
 process.exitCode=1;
});
