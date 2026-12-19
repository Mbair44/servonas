import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import type { SupabaseClient } from "@supabase/supabase-js";
import { activationPasswordError, invitationFailureMessage } from "../lib/ownerActivation";
import { evaluateCapability } from "../lib/entitlements/evaluate";
import { claimManualBookingAllowance, finalizeManualBookingAllowance } from "../lib/pricing/manualBookings";

test("Starter includes website, inventory and booking without onboarding capability", () => {
 const starter={id:"starter",entitlement_key:"starter",status:"active",starts_at:"2026-01-01T00:00:00Z",ends_at:null};
 for(const capability of ["website_builder","inventory","online_booking","manual_bookings"] as const) assert.equal(evaluateCapability(starter,capability).allowed,true);
 assert.equal(evaluateCapability(starter,"business_onboarding").allowed,false);
 assert.equal(evaluateCapability(null,"website_builder").allowed,false);
 assert.equal(evaluateCapability({...starter,status:"suspended"},"website_builder").allowed,false);
});

test("activation errors are actionable and never echo provider details",()=>{
 assert.match(activationPasswordError("weak_password"),/stronger/);
 assert.match(activationPasswordError("session_not_found"),/Sign in/);
 assert.doesNotMatch(activationPasswordError("secret-token"),/secret-token/);
 assert.match(invitationFailureMessage("email_exists"),/activation link/);
 assert.match(invitationFailureMessage("other"),/preserved/);
});

test("booking allowance fails closed when the RPC is unavailable",async()=>{
 const db={rpc:async()=>({error:{code:"PGRST202"}})} as unknown as SupabaseClient;
 await assert.rejects(claimManualBookingAllowance(db,{businessId:"b",requestKey:"r",actorUserId:"u"}),/could not be checked/);
 await assert.rejects(finalizeManualBookingAllowance(db,{usageId:"u",failed:true}),/could not be finalized/);
});

test("booking allowance forwards tenant and retry key",async()=>{
 let args:unknown;
 const db={rpc:async(_name:string,payload:unknown)=>{args=payload;return {data:[{allowed:false,remaining:0,reason:"limit_reached"}],error:null};}} as unknown as SupabaseClient;
 assert.equal((await claimManualBookingAllowance(db,{businessId:"b",requestKey:"r",actorUserId:"u"})).allowed,false);
 assert.deepEqual(args,{p_business_id:"b",p_request_key:"r",p_actor_user_id:"u"});
});

test("public checkout uses public reservation RPCs without claiming a manual allowance",async()=>{
 const checkout=await readFile(new URL("../app/api/checkout/route.ts",import.meta.url),"utf8");
 const staff=await readFile(new URL("../app/app/[businessSlug]/assisted-booking/actions.ts",import.meta.url),"utf8");
 assert.match(checkout,/create_public_booking_quantities_timed/);
 assert.doesNotMatch(checkout,/claimManualBookingAllowance|claim_manual_booking_allowance/);
 assert.match(staff,/claimManualBookingAllowance/);
});
