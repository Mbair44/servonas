import test from "node:test";
import assert from "node:assert/strict";
import {
 accessoryEligibilityReady,checkoutPowerAnswer,checkoutEstimateAmounts,unresolvedAccessories,removedAccessorySelections
} from "../lib/checkoutAccessoryState.ts";

test("no electrical or banner controls until eligibility matches the current cart",()=>{
 const furniture="tables:1",castle="castle:1";
 assert.equal(accessoryEligibilityReady(null,furniture),false);
 assert.equal(accessoryEligibilityReady(castle,furniture),false);
 assert.equal(accessoryEligibilityReady(furniture,furniture),true);
 assert.equal(accessoryEligibilityReady(furniture,null),false);
});

test("removing powered equipment leaves accessories unresolved even after compatibility returns",()=>{
 const addons={generator:1},banners={castle:"birthday"};
 const removed=unresolvedAccessories(addons,banners,new Set(),new Set(),[],[]);
 assert.deepEqual(removed,{addons:["generator"],banners:["castle"]});
 const restored=unresolvedAccessories(addons,banners,new Set(["generator"]),
  new Set([JSON.stringify(["castle","birthday"])]),removed.addons,removed.banners);
 assert.deepEqual(restored,removed);
 const amounts=checkoutEstimateAmounts({baseCents:39000,addonCents:0,bannerCents:0,
  packagePreview:false,authoritative:false,depositPercent:50,setupCents:0});
 assert.deepEqual(amounts,{totalCents:39000,depositCents:19500});
});

test("removing the powered item immediately marks the banner and generator unresolved",()=>{
 const removed=removedAccessorySelections({selectedItemIds:new Set(["table"]),bannerItemIds:["castle"],
  previouslyPoweredIds:["castle"],generatorId:"generator",addonQuantities:{generator:1}});
 assert.deepEqual(removed,{banners:["castle"],addons:["generator"]});
 const stillPowered=removedAccessorySelections({selectedItemIds:new Set(["combo"]),bannerItemIds:[],
  previouslyPoweredIds:["castle","combo"],generatorId:"generator",addonQuantities:{generator:1}});
 assert.deepEqual(stillPowered,{banners:[],addons:[]});
});

test("generator card and radio use one billable selection",()=>{
 assert.equal(checkoutPowerAnswer(true,""),"generator_request");
 assert.equal(checkoutPowerAnswer(true,"unsure"),"generator_request");
 assert.equal(checkoutPowerAnswer(false,"generator_request"),"");
 assert.equal(checkoutPowerAnswer(false,"unsure"),"unsure");
});

test("estimates include valid accessories once for individual and package previews",()=>{
 const common={addonCents:5000,bannerCents:4000,authoritative:false,depositPercent:50,setupCents:0};
 assert.deepEqual(checkoutEstimateAmounts({...common,baseCents:39000,packagePreview:false}),
  {totalCents:48000,depositCents:24000});
 assert.deepEqual(checkoutEstimateAmounts({...common,baseCents:44000,packagePreview:true}),
  {totalCents:48000,depositCents:24000});
 assert.equal(checkoutEstimateAmounts({...common,baseCents:48750,packagePreview:false,authoritative:true}).totalCents,48750);
});

test("setup remains outside the estimated partial deposit",()=>{
 assert.deepEqual(checkoutEstimateAmounts({baseCents:44000,addonCents:5000,bannerCents:0,
  packagePreview:false,authoritative:false,depositPercent:50,setupCents:4000}),
  {totalCents:49000,depositCents:22500});
});
