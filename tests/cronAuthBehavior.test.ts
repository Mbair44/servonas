import assert from "node:assert/strict";
import test from "node:test";
import {isAuthorizedCronRequest} from "../lib/cronAuth.ts";
const request=(authorization?:string)=>new Request("https://example.test",{headers:authorization?{authorization}:undefined});
test("cron authorization requires configured bearer secret",()=>{const previous=process.env.CRON_SECRET;try{process.env.CRON_SECRET="test-secret";assert.equal(isAuthorizedCronRequest(request("Bearer test-secret")),true);assert.equal(isAuthorizedCronRequest(request()),false);assert.equal(isAuthorizedCronRequest(request("Bearer wrong")),false);delete process.env.CRON_SECRET;assert.equal(isAuthorizedCronRequest(request("Bearer test-secret")),false);}finally{if(previous===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=previous;}});
