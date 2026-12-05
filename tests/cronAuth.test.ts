import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {cronJobs,isAuthorizedCronRequest} from "../lib/cronAuth.ts";

const request=(authorization?:string)=>new Request("https://example.test/api/cron",authorization?{headers:{authorization}}:undefined);
const original={secret:process.env.CRON_SECRET,allowlist:process.env.CRON_RECOVERY_ALLOWLIST};
const restore=()=>{if(original.secret===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=original.secret;if(original.allowlist===undefined)delete process.env.CRON_RECOVERY_ALLOWLIST;else process.env.CRON_RECOVERY_ALLOWLIST=original.allowlist;};

test("cron authentication and recovery allowlist fail closed",()=>{
 process.env.CRON_SECRET="unit-secret";
 delete process.env.CRON_RECOVERY_ALLOWLIST;
 assert.equal(isAuthorizedCronRequest(request("Bearer unit-secret"),"mobile-inbound-push"),false);
 process.env.CRON_RECOVERY_ALLOWLIST="mobile-inbound-push";
 assert.equal(isAuthorizedCronRequest(request(),"mobile-inbound-push"),false);
 assert.equal(isAuthorizedCronRequest(request("Bearer wrong"),"mobile-inbound-push"),false);
 assert.equal(isAuthorizedCronRequest(request("Bearer unit-secret"),"messages"),false);
 assert.equal(isAuthorizedCronRequest(request("Bearer unit-secret"),"mobile-inbound-push"),true);
 restore();
});

test("wildcard restoration is explicit and invalid configuration stays closed",()=>{
 process.env.CRON_SECRET="unit-secret";
 process.env.CRON_RECOVERY_ALLOWLIST="*";
 assert.equal(isAuthorizedCronRequest(request("Bearer unit-secret"),"messages"),true);
 process.env.CRON_RECOVERY_ALLOWLIST="*,messages";
 assert.equal(isAuthorizedCronRequest(request("Bearer unit-secret"),"messages"),false);
 process.env.CRON_RECOVERY_ALLOWLIST="not-a-cron-job";
 assert.equal(isAuthorizedCronRequest(request("Bearer unit-secret"),"mobile-inbound-push"),false);
 restore();
});

test("all production cron routes use named staged authorization",async()=>{
 const vercel=JSON.parse(await readFile(new URL("../vercel.json",import.meta.url),"utf8")) as {crons:{path:string}[]};
 const routes=await Promise.all(vercel.crons.map(async ({path})=>({path,source:await readFile(new URL(`../app${path}/route.ts`,import.meta.url),"utf8")})));
 assert.deepEqual(routes.map(route=>route.path.replace(/^\/api\/cron\//,"")),cronJobs);
 for(const route of routes){const job=route.path.replace(/^\/api\/cron\//,"");assert.match(route.source,new RegExp(`isAuthorizedCronRequest\\(request[,\\s]*["']${job}["']\\)`));}
});
