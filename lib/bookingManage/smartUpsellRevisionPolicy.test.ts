import test from "node:test";
import assert from "node:assert/strict";
import {smartUpsellRevisionCheckoutEnabled} from "./smartUpsellRevisionPolicy";
import {prepareRevisionSmartUpsellCheckout} from "./smartUpsellRevisionCheckout";

test("revision checkout stays disabled unless explicitly enabled", async()=>{
 assert.equal(smartUpsellRevisionCheckoutEnabled({}),false);
 assert.equal(smartUpsellRevisionCheckoutEnabled({JIRA136_SMART_UPSELL_REVISION_ENABLED:"false"}),false);
 assert.equal(smartUpsellRevisionCheckoutEnabled({JIRA136_SMART_UPSELL_REVISION_ENABLED:"true"}),true);
 if(!smartUpsellRevisionCheckoutEnabled()) {
  let accessed=false;
  await assert.rejects(()=>prepareRevisionSmartUpsellCheckout({from:()=>{accessed=true;}} as any,
   {token:"synthetic",origin:"http://localhost"}),/unavailable/);
  assert.equal(accessed,false);
 }
});
