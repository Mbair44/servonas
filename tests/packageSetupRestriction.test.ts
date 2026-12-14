import test from "node:test";
import assert from "node:assert/strict";
import {quoteMixedCheckout} from "../lib/mixedCheckoutQuote.ts";
import {PACKAGE_SETUP_UNAVAILABLE_MESSAGE,packageSetupTemporarilyUnavailable,packageSetupTemporarilyUnavailableForSlug} from "../lib/packageSetupRestriction.ts";

const copperState="cb25acc0-3623-4c06-9041-89a88f4ad6ed";
const packageId="00000000-0000-4000-8000-000000000002";
const itemId="00000000-0000-4000-8000-000000000003";
const base={selections:[{kind:"package",id:packageId,quantity:1}],start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"test@example.invalid"};
const context={businessId:copperState,destination:{streetAddress:"123 Test St",city:"Mesa",state:"AZ",postalCode:"85201",country:"US",formattedAddress:"123 Test St",unit:"",latitude:null,longitude:null},onlinePaymentsReady:true};

test("temporary package setup block is scoped to Copper State Bounce",()=>{
 assert.equal(packageSetupTemporarilyUnavailable(copperState),true);
 assert.equal(packageSetupTemporarilyUnavailable("another-tenant"),false);
 assert.equal(packageSetupTemporarilyUnavailableForSlug("copper-state-bounce"),true);
 assert.equal(packageSetupTemporarilyUnavailableForSlug("another-business"),false);
});

test("package setup is rejected before tax, inventory, or booking operations",async()=>{
 let called=false;
 const db={from(){called=true;throw Error("database access must not occur");}};
 for(const request of [{...base,setupSelected:true,setupProductIds:[itemId]},{...base,setupSelected:true},{...base,setupProductIds:[itemId]}]){
  await assert.rejects(quoteMixedCheckout(db as never,context as never,request),error=>{
   assert.match((error as Error).message,new RegExp(PACKAGE_SETUP_UNAVAILABLE_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")));
   return true;
  });
 }
 assert.equal(called,false);
});

test("ordinary Copper State package passes the temporary gate",async()=>{
 let databaseCalls=0;
 const db={from(){databaseCalls++;throw Error("fixture reached package loading");}};
 await assert.rejects(quoteMixedCheckout(db as never,context as never,{...base,setupSelected:false}),/fixture reached package loading/);
 assert.equal(databaseCalls,1);
});
