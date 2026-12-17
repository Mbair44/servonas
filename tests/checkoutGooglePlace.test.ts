import test from "node:test";
import assert from "node:assert/strict";
import {createCheckoutPlaceVerifier} from "../lib/checkoutGooglePlace.ts";
import type {VerifiedGoogleAddress} from "../lib/googleAddress.ts";

const address:VerifiedGoogleAddress={formattedAddress:"Example",streetAddress:"Example",unit:"",city:"City",state:"AZ",postalCode:"00000",country:"US",latitude:1,longitude:2};
test("checkout address verification coalesces identical requests and scopes cache to tenant",async()=>{
 let calls=0,now=0;
 const verify=createCheckoutPlaceVerifier(async()=>{calls++;return address;},()=>now);
 const [a,b]=await Promise.all([verify("tenant-a","place"),verify("tenant-a","place")]);
 assert.deepEqual(a,b);assert.equal(calls,1);
 await verify("tenant-b","place");assert.equal(calls,2);
 now=60_001;await verify("tenant-a","place");assert.equal(calls,3);
});
test("failed or unverified addresses are not cached",async()=>{
 let calls=0;
 const verify=createCheckoutPlaceVerifier(async()=>{calls++;if(calls===1)throw Error("provider");return null;});
 await assert.rejects(verify("tenant","place"));assert.equal(await verify("tenant","place"),null);
 assert.equal(await verify("tenant","place"),null);assert.equal(calls,3);
});
