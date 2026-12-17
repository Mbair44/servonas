import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {checkoutNavigationAllowed,hasUnresolvedAccessories,unresolvedAccessories,checkoutCartsOverlap} from "../lib/checkoutAccessoryState.ts";

const client=readFileSync(new URL("../components/PartyRentalBookingClient.tsx",import.meta.url),"utf8");

for(const path of ["direct","package","mixed"]){
 test(`${path} checkout waits for every accessory to be resolved`,()=>{
  const base={hydrated:true,eligibilityReady:true,unresolvedAddons:["generator","chair-cover"],unresolvedBanners:["castle"]};
  assert.equal(checkoutNavigationAllowed(base),false);
  assert.equal(checkoutNavigationAllowed({...base,unresolvedAddons:["chair-cover"]}),false);
  assert.equal(checkoutNavigationAllowed({...base,unresolvedAddons:[]}),false);
  assert.equal(checkoutNavigationAllowed({...base,unresolvedAddons:[],unresolvedBanners:[]}),true);
 });
}

test("restored carts cannot proceed before hydration and current eligibility",()=>{
 const base={hydrated:false,eligibilityReady:false,unresolvedAddons:[],unresolvedBanners:[]};
 assert.equal(checkoutNavigationAllowed(base),false);
 assert.equal(checkoutNavigationAllowed({...base,hydrated:true}),false);
 assert.equal(checkoutNavigationAllowed({...base,eligibilityReady:true}),false);
 assert.equal(checkoutNavigationAllowed({...base,hydrated:true,eligibilityReady:true,unresolvedBanners:["castle"]}),false);
 assert.equal(checkoutNavigationAllowed({...base,hydrated:true,eligibilityReady:true}),true);
});

test("restored changes retain review for related carts without attaching notices to unrelated carts",()=>{
 const saved=JSON.stringify([[["castle",1]],[["tables",1]]]);
 const changed=JSON.stringify([[["castle",2]],[["tables",1]]]);
 const unrelated=JSON.stringify([[["mega-rush",1]],[]]);
 assert.equal(checkoutCartsOverlap(saved,changed),true);
 assert.equal(checkoutCartsOverlap(saved,unrelated),false);
 assert.equal(checkoutCartsOverlap(saved,JSON.stringify([[],[["castle",1]]])),false);
});

test("newly incompatible selections block before the stale state effect runs",()=>{
 const unresolved=unresolvedAccessories({generator:1},{castle:"birthday"},new Set(),new Set(),[],[]);
 assert.equal(hasUnresolvedAccessories(unresolved.addons,unresolved.banners),true);
 assert.equal(checkoutNavigationAllowed({hydrated:true,eligibilityReady:true,
  unresolvedAddons:unresolved.addons,unresolvedBanners:unresolved.banners}),false);
});

test("navigation and submission share the resolution gate",()=>{
 assert.match(client,/function showReservationPage[\s\S]*?if\(!checkoutEntryAllowed\)/);
 assert.match(client,/function openCheckout\(\)\{if\(unresolvedForNavigation\)/);
 assert.match(client,/onClick=\{goToCart\} disabled=\{!checkoutEntryAllowed\|\|handoffPending\}/);
 assert.match(client,/disabled=\{Boolean\(sharedCartConflict\)\|\|!checkoutEntryAllowed\}/);
 assert.match(client,/disabled=\{!checkoutEntryAllowed\|\|handoffPending\|\|mixed.loading\|\|mixed.changing/);
 assert.match(client,/if\(!initialCheckout\|\|initialCheckoutChecked[\s\S]*?setShowCheckout\(!hasCartEquipment\|\|!unresolvedForNavigation\)/);
 assert.match(client,/function completeBooking[\s\S]*?hasUnresolvedAccessories\(staleAddonSelections,staleBannerSelections\)/);
 assert.ok(client.includes("Remove or reselect the marked accessories before continuing."));
});
