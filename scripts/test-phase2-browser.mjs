import {execFileSync,spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {dirname,resolve} from "node:path";
import {mkdirSync,writeFileSync} from "node:fs";
import {chromium} from "playwright-core";

// Run from the generated disposable Supabase directory while its stack is up.
if(process.env.CI!=="true"||process.env.PHASE2_BROWSER!=="true")throw Error("Disposable CI only");
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const status=execFileSync("pnpm",["dlx","supabase@3.5.0","status","-o","env"],{encoding:"utf8",stdio:["ignore","pipe","pipe"]});
const vars=Object.fromEntries(status.split("\n").filter(l=>/^[A-Z_]+=/.test(l)).map(l=>{
 const i=l.indexOf("=");return [l.slice(0,i),l.slice(i+1).replace(/^["']|["']$/g,"")];
}));
const api=vars.API_URL,anon=vars.ANON_KEY||vars.PUBLISHABLE_KEY,service=vars.SERVICE_ROLE_KEY||vars.SECRET_KEY;
if(!api||new URL(api).hostname!=="127.0.0.1"||!anon||!service)throw Error("Local Supabase credentials unavailable");
const origin="http://localhost:3000";
const artifactDir=resolve(process.env.RUNNER_TEMP||"/tmp","phase2-browser-artifacts");
mkdirSync(artifactDir,{recursive:true,mode:0o700});
// Never record raw URLs, request bodies, headers, cookies or console messages.
const trace=[];
const safeLocation=raw=>{
 try{
  const url=new URL(raw);
  const host=url.origin===origin?"app":url.hostname==="127.0.0.1"&&url.port==="54321"?"local-auth":"other";
  const path=["/signup","/login","/auth/confirm","/auth/callback","/auth/v1/verify","/setup"].includes(url.pathname)?url.pathname:"other";
  return {host,path};
 }catch{return {host:"unknown",path:"other"};}
};
const record=event=>{trace.push(event);if(trace.length>500)trace.shift();};
const server=spawn("pnpm",["exec","next","dev","--hostname","localhost","--port","3000"],{
 cwd:root,detached:true,stdio:["ignore","pipe","pipe"],env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:api,
  NEXT_PUBLIC_SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:service,
  NEXT_PUBLIC_SITE_URL:origin,NEXT_PUBLIC_APP_URL:origin,STRIPE_SECRET_KEY:"",SERVONAS_SUBDOMAINS_ENABLED:"false"}
});
// Record categories only. URLs, query strings, form values and raw errors can
// contain verification tokens or credentials.
const signals=[];
const signal=value=>{signals.push(value);if(signals.length>30)signals.shift();};
for(const stream of [server.stdout,server.stderr]){
 let pending="";
 stream.on("data",chunk=>{
  pending+=chunk.toString();
  const lines=pending.split("\n");pending=lines.pop()??"";
  for(const line of lines){
   if(line.includes("Signup failed"))signal("server: signup failed");
   else if(line.includes("Signup accepted by Supabase Auth"))signal("server: signup accepted");
   else if(/(?:Unhandled Runtime Error|Error:|Module not found)/.test(line))signal("server: runtime error");
  }
 });
}
let activePage,stage="startup";
function observe(page){
 activePage=page;
 page.on("pageerror",error=>signal(/hydration/i.test(error.message)?"browser: hydration error":"browser: page error"));
 page.on("console",message=>{
  if(message.type()==="error")signal(/hydration/i.test(message.text())?"browser: hydration console error":"browser: console error");
 });
 page.on("response",response=>{
  const request=response.request();
  if(request.isNavigationRequest()||request.method()==="POST")
   record({event:"response",...safeLocation(response.url()),status:response.status()});
  if(request.method()==="POST"){
   const path=new URL(response.url()).pathname;
   signal("network: POST "+(["/signup","/login"].includes(path)?path:"other")+" "+response.status());
  }
 });
 page.on("requestfailed",request=>{
  signal("network: request failed");
  record({event:"request-failed",...safeLocation(request.url())});
 });
}
async function screenshot(page,name){
 // Synthetic tenant screens only. Mask inputs and identity text before saving.
 await page.screenshot({path:resolve(artifactDir,name+".png"),animations:"disabled",
  mask:[page.locator("input,textarea,[contenteditable=true]"),page.getByText(/signed in as|[^\s]+@[^\s]+\.[^\s]+/i)]});
}
async function sessionPresent(context){
 // Inspect names only. Never serialize cookie values.
 const cookies=await context.cookies(origin);
 return cookies.some(cookie=>cookie.name.startsWith("sb-")&&cookie.name.includes("auth-token")&&!cookie.name.includes("code-verifier"));
}
async function waitForPasswordHydration(page){
 // Wait for the form's client effect before interacting with controlled fields.
 await page.locator('form.auth-form[data-hydrated="true"]').waitFor({timeout:15000});
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,description){
 for(let i=0;i<120;i++){try{const result=await fn();if(result)return result;}catch{}await sleep(1000);}
 throw Error("Timed out: "+description);
}
async function verificationLink(email){
 // Supabase's local mail viewer may be Mailpit or Inbucket.
 return waitFor(async()=>{
  const list=await fetch("http://127.0.0.1:54324/api/v1/messages");
  if(list.ok){
   const messages=(await list.json()).messages??[];
   const match=messages.find(m=>JSON.stringify(m.To??m.to??[]).toLowerCase().includes(email));
   if(match){const msg=await (await fetch("http://127.0.0.1:54324/api/v1/message/"+(match.ID??match.id))).json();
    return findLink(msg.HTML??msg.html??msg.Text??msg.text??"");}
  }
  for(const mailbox of [email,email.split("@")[0]]){
   const response=await fetch("http://127.0.0.1:54324/api/v1/mailbox/"+encodeURIComponent(mailbox));
   if(!response.ok)continue;
   const messages=await response.json(),id=messages[0]?.id;
   if(id){const msg=await (await fetch("http://127.0.0.1:54324/api/v1/mailbox/"+encodeURIComponent(mailbox)+"/"+id)).json();
    return findLink(msg.body?.html??msg.body?.text??"");}
  }
  return null;
 },"verification email");
}
function findLink(body){
 const match=String(body).match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify\?[^\s"'<>]+/);
 if(!match)return null;
 const url=new URL(match[0].replaceAll("&amp;","&"));
 if(url.hostname!=="127.0.0.1"||url.port!=="54321")throw Error("Nonlocal verification URL");
 const redirect=url.searchParams.get("redirect_to");
 if(!redirect||new URL(redirect).origin!==origin||new URL(redirect).pathname!=="/auth/callback")
  throw Error("Unexpected verification callback origin");
 return url.href;
}
let browser,otherPreviewUrl;
const results=[];
try{
 await waitFor(async()=>{const r=await fetch(origin+"/signup");return r.ok;},"local app");
 browser=await chromium.launch({headless:true});
 const consentContext=await browser.newContext();
 await consentContext.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const consentPage=await consentContext.newPage();
 await consentPage.goto(origin+"/signup",{waitUntil:"domcontentloaded"});
 await waitForPasswordHydration(consentPage);
 for(const granted of [true,false]){
  await consentPage.evaluate(granted=>{
   localStorage.setItem("servonas.analytics_consent",granted?"granted":"denied");
   window.dispatchEvent(new Event("storage"));
  },granted);
  await consentPage.waitForFunction(value=>window.__servonasGoogleConsent===value,granted);
 }
 console.log("Consent grant and revocation passed with external requests blocked.");
 await consentContext.close();
 for(const scenario of [
  {name:"desktop",viewport:{width:1440,height:900},journey:"new"},
  {name:"mobile",viewport:{width:390,height:844},journey:"migrate"},
  {name:"external",viewport:{width:390,height:844},journey:"external"}
 ]){
  const context=await browser.newContext({viewport:scenario.viewport});
  try{
  await context.route("**/*",route=>{
   const host=new URL(route.request().url()).hostname;
   return ["127.0.0.1","localhost"].includes(host)?route.continue():route.abort();
  });
  const page=await context.newPage(),email="phase2-"+scenario.name+"@example.com";
  observe(page);
  stage=scenario.name+": signup";
  await page.goto(origin+"/setup",{waitUntil:"domcontentloaded"});
  await page.waitForURL(url=>url.origin===origin&&url.pathname==="/signup");
  if(await sessionPresent(context))throw Error("Unexpected session before signup");
  await page.goto(origin+"/signup",{waitUntil:"domcontentloaded"});
  const dismiss=page.getByRole("button",{name:"Not now"});if(await dismiss.count())await dismiss.click();
  await waitForPasswordHydration(page);
  await screenshot(page,scenario.name+"-01-registration");
  await page.locator('[name="firstName"]').fill("Test");
  await page.locator('[name="lastName"]').fill("Owner");
  await page.locator('[name="email"]').fill(email);
  await page.locator('[name="password"]').fill("Local-test-password-42!");
  await page.getByRole("button",{name:"Create account"}).click();
  await page.waitForURL(url=>url.origin===origin&&url.pathname==="/auth/confirm",{timeout:90000});
  stage=scenario.name+": verification";
  await page.goto(await verificationLink(email),{waitUntil:"domcontentloaded",timeout:90000});
  record({event:"after-verification",...safeLocation(page.url()),sessionPresent:await sessionPresent(context)});
  stage=scenario.name+": setup";
  await page.locator('[name="name"]').waitFor({timeout:90000});
  if(!await sessionPresent(context))throw Error("Verified session missing");
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator('[name="name"]').waitFor();
  if(!await sessionPresent(context))throw Error("Session lost on refresh");
  await screenshot(page,scenario.name+"-02-business");
  await page.locator('[name="name"]').fill("Disposable "+scenario.name+" Rentals");
  await page.locator('[name="journey"][value="'+scenario.journey+'"]').check();
  await page.getByRole("button",{name:"Save and continue"}).click();
  if(otherPreviewUrl){
   await page.waitForURL(url=>url.origin===origin&&url.pathname==="/setup"&&url.searchParams.has("business"),{timeout:90000});
   const ownUrl=page.url();
   await page.goto(otherPreviewUrl,{waitUntil:"domcontentloaded"});
   if(await page.getByRole("heading",{name:"Welcome to desktop rentals"}).count())
    throw Error("Another tenant's preview was visible");
   await page.goto(ownUrl);
  }
  const png=Buffer.from((await page.evaluate(()=>{
   const canvas=document.createElement("canvas");canvas.width=32;canvas.height=32;
   const ctx=canvas.getContext("2d");ctx.fillStyle="#2563eb";ctx.fillRect(0,0,32,32);
   return canvas.toDataURL("image/png").split(",")[1];
  })),"base64");
  if(scenario.journey!=="external"){
   stage=scenario.name+": branding";
   await page.getByRole("heading",{name:"Make it yours"}).waitFor({timeout:90000});
   await screenshot(page,scenario.name+"-03-branding");
   await page.locator('input[type="file"]').setInputFiles({name:"logo.png",mimeType:"image/png",buffer:png});
   await page.getByRole("button",{name:"Save and continue"}).click();
  }else{
   await page.getByRole("heading",{name:"Add your rentals"}).waitFor({timeout:90000});
   if(await page.getByRole("heading",{name:"Make it yours"}).count())throw Error("External journey requested branding");
  }
   await page.locator('[name="price"]').waitFor({timeout:90000});
   stage=scenario.name+": rentals";
   await screenshot(page,scenario.name+"-04-rentals");
   await page.locator('[name="name"]').fill("Castle");
   await page.locator('[name="category"]').fill("Bounce");
   await page.locator('[name="price"]').fill("125");
   await page.locator('[name="quantity"]').fill("2");
   await page.locator('input[type="file"]').setInputFiles({name:"rental.png",mimeType:"image/png",buffer:png});
   await page.getByText("Photo ready to save.").waitFor({timeout:90000});
   await page.getByRole("button",{name:"Save rental draft"}).click();
   await page.locator('[name="outlets"]').waitFor({timeout:90000});
   stage=scenario.name+": safety";
   await screenshot(page,scenario.name+"-05-safety");
   await page.locator('[name="outlets"]').fill("0");
   await page.locator('[name="operator"]').selectOption("no");
   await page.locator('input[name="confirm"]').check();
   await page.getByRole("button",{name:"Activate rental"}).click();
   await page.getByRole("button",{name:"Activate rental"}).waitFor({state:"detached",timeout:90000});
   await page.getByRole("button",{name:"Save checkpoint and exit"}).click();
   await page.waitForURL(url=>url.origin===origin&&(url.pathname==="/app"||url.pathname.startsWith("/app/")),{timeout:90000});
   await page.goto(origin+"/setup");
   await page.getByRole("link",{name:"Resume setup"}).click();
   if(scenario.journey==="external")await page.getByRole("link",{name:"Add or review rentals"}).click();
   await page.getByRole("button",{name:"Continue to operations"}).click();
  stage=scenario.name+": operations";
  await page.locator('[name="timezone"]').waitFor({timeout:90000});
  await screenshot(page,scenario.name+"-06-operations");
  await page.locator('[name="timezone"]').selectOption("America/Phoenix");
  await page.locator('[name="deposit"]').fill("0");
  await page.locator('[name="delivery"]').check();
  await page.locator("summary").filter({hasText:"Delivery area and charges"}).click();
  for(const [name,value] of Object.entries({address:"123 Main",cityDelivery:"Phoenix",state:"AZ",zip:"85001",maxMiles:"25",mileRate:"2"}))
   await page.locator('[name="'+name+'"]').fill(value);
  await page.locator('[name="agreement"]').selectOption(scenario.journey==="external"?"none":"existing");
  await page.locator('[name="payment"]').selectOption("manual");
  for(const name of ["confirmOperations","confirmTimezone","confirmTax","confirmAgreement","confirmPayment"])
   await page.locator('[name="'+name+'"]').check();
  await page.getByRole("button",{name:"Save and continue"}).click();
  await page.getByRole("heading",{name:scenario.journey==="external"?"Activate booking":"Launch your website"}).waitFor({timeout:90000});
  if(scenario.journey==="external"&&await page.getByRole("button",{name:"Publish website"}).count())
   throw Error("External journey requested website publication");
  stage=scenario.name+": launch";
  await screenshot(page,scenario.name+"-07-launch");
  if(scenario.journey!=="external"){
   await page.getByRole("button",{name:"Desktop preview"}).click();
   await page.locator('iframe[title="desktop website preview"]').waitFor();
   const preview=page.locator('iframe[title="desktop website preview"]');
   if(scenario.name==="desktop")otherPreviewUrl=new URL(await preview.getAttribute("src"),origin).href;
   await page.frameLocator('iframe[title="desktop website preview"]').getByRole("heading",{name:"Disposable "+scenario.name+" Rentals"}).waitFor({timeout:90000});
   await screenshot(page,scenario.name+"-08-preview");
   await page.getByRole("button",{name:"Mobile preview"}).click();
   await page.locator('iframe[title="mobile website preview"]').waitFor();
   await page.getByRole("button",{name:"Close preview"}).click();
   await page.locator('input[name="confirm"]').first().check();
   await page.getByRole("button",{name:"Publish website"}).click();
   await page.getByRole("link",{name:"Published website"}).waitFor({timeout:90000});
   await screenshot(page,scenario.name+"-09-published");
   await page.getByText("Edit published website content").click();
   await page.locator('[name="heading"]').fill("Welcome to "+scenario.name+" rentals");
   await page.locator('input[name="confirm"]').first().check();
   await page.getByRole("button",{name:"Save live content"}).click();
   await page.getByRole("link",{name:"Published website"}).waitFor({timeout:90000});
   const publicUrl=await page.getByRole("link",{name:"Published website"}).getAttribute("href");
   const publicPage=await context.newPage();
   await publicPage.goto(new URL(publicUrl,origin).href);
   await publicPage.getByRole("heading",{name:"Welcome to "+scenario.name+" rentals"}).waitFor({timeout:90000});
   await publicPage.close();
  }
  stage=scenario.name+": booking activation";
  await page.locator('input[name="confirm"]').last().check();
  await page.getByRole("button",{name:"Enable bookings"}).click();
  await page.getByText("Bookings are enabled.").waitFor({timeout:90000});
  await screenshot(page,scenario.name+"-10-booking");
  const resumeUrl=page.url();
  stage=scenario.name+": sign-in and resume";
  await context.clearCookies();
  await page.goto(origin+"/login?next=/setup");
  await waitForPasswordHydration(page);
  await page.locator('[name="email"]').fill(email);
  await page.locator('[name="password"]').fill("Local-test-password-42!");
  await page.getByRole("button",{name:"Log in"}).click();
  await page.waitForURL(url=>url.origin===origin&&url.pathname==="/setup",{timeout:90000});
  if(!await sessionPresent(context))throw Error("Sign-in session missing");
  if(!resumeUrl.includes("business="))throw Error("Missing saved workspace");
  await page.goto(resumeUrl);
  await page.getByText("Bookings are enabled.").waitFor({timeout:90000});
  if(scenario.journey==="external")await page.getByRole("link",{name:"Open booking page"}).waitFor();
  console.log("Authenticated disposable journey passed:",scenario.name);
  results.push({scenario:scenario.name,result:"passed"});
  }catch{
   if(activePage&&!activePage.isClosed())try{await screenshot(activePage,scenario.name+"-failure");}catch{}
   results.push({scenario:scenario.name,result:"failed",stage});
   console.error("Disposable journey failed:",scenario.name,stage);
  }finally{await context.close();}
 }
 writeFileSync(resolve(artifactDir,"journey-results.json"),JSON.stringify(results,null,2),{mode:0o600});
 if(results.some(result=>result.result==="failed"))throw Error("One or more disposable journeys failed");
 console.log("Google OAuth and Stripe provider flows require external configuration and remain blocked.");
}catch{
 let path="unavailable",validation=[];
 try{
  const current=new URL(activePage.url()).pathname;
  if(["/signup","/login","/auth/confirm","/setup"].includes(current))path=current;
  const messages=await activePage.locator(".auth-error,[id='password-error'],[role='alert']").allTextContents();
  validation=messages.map(message=>/password/i.test(message)?"password validation":/email/i.test(message)?"email validation":/name/i.test(message)?"name validation":"other validation");
 }catch{}
 console.error("Browser acceptance failed",JSON.stringify({stage,path,visibleValidation:validation,signals}));
 if(activePage&&!activePage.isClosed())try{await screenshot(activePage,"failure");}catch{}
 throw Error("Disposable browser acceptance failed at "+stage);
}finally{
 writeFileSync(resolve(artifactDir,"redacted-navigation.json"),JSON.stringify(trace,null,2),{mode:0o600});
 if(browser)await browser.close();
 try{process.kill(-server.pid,"SIGTERM");}catch{}
}
