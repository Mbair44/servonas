import test from "node:test";
import assert from "node:assert/strict";
import {classifyRentalDelivery,rentalDeliveryRuleFromRows,type RentalDeliveryRule} from "../lib/rentalDeliveryRules";
import {resolveRentalDeliveryPricing,type DeliveryPricingBasis} from "../lib/rentalDeliveryPricing";
import {parseRentalDeliveryRuleForm,rentalDeliveryOverrideMode} from "../lib/rentalDeliveryRuleForm";
import {invalidateDeliveryFields,canAuthorizeDeliveryQuote} from "../lib/checkoutDeliveryState";
import {matchesVerifiedDeliveryAddress,verifyCheckoutDeliveryAddress} from "../lib/checkoutDeliveryAddress";
import {AutomaticCheckoutQuoteStore} from "../lib/automaticCheckoutQuote";

const furniture=classifyRentalDelivery([{kind:"rental",category:"Tables & Chairs",quantity:1}]);
const inflatable=classifyRentalDelivery([{kind:"rental",category:"Bounce House",quantity:1}]);
const mixed=classifyRentalDelivery([{kind:"rental",category:"Tables & Chairs",quantity:1},{kind:"rental",category:"Bounce House",quantity:1}]);
const rule:RentalDeliveryRule={id:"test",active:true,categories:["Tables & Chairs"],minimumRentalSubtotalCents:4000,
 deliveryFeeOverrideCents:null,zoneOverrides:{"20":2500,"30":5000,"40":10000,"50":15000,"75":20000}};
const basis:DeliveryPricingBasis={enabled:true,eligible:true,feeCents:0,distanceMiles:15,zoneBoundariesMiles:[20,30,40,50,75]};
const resolve=(changes:{rule?:RentalDeliveryRule;base?:DeliveryPricingBasis|null;classification?:typeof furniture;subtotal?:number;disabled?:boolean;pickup?:boolean}={})=>
 resolveRentalDeliveryPricing(changes.rule??rule,{classification:changes.classification??furniture,rentalSubtotalCents:changes.subtotal??4500,
  base:changes.base===undefined?basis:changes.base,explicitlyDisabled:changes.disabled??false,pickup:changes.pickup??false});
const fee=(r:ReturnType<typeof resolve>)=>r.eligible?r.feeCents:null;
for(const [city,miles,cents] of [["Gilbert",15,2500],["Chandler",19,2500],["Mesa",25,5000],["Queen Creek",29,5000]] as const)
 test("synthetic "+city+" resolves by mileage",()=>assert.equal(fee(resolve({base:{...basis,distanceMiles:miles}})),cents));
test("inclusive and subsequent mileage boundaries",()=>{
 for(const [m,c] of [[20,2500],[20.1,5000],[30,5000],[40,10000],[50,15000],[75,20000]] as const)
  assert.equal(fee(resolve({base:{...basis,distanceMiles:m}})),c);
 assert.equal(resolve({base:{...basis,distanceMiles:75.1}}).eligible,false);
});
test("explicit zone free wins over general",()=>assert.equal(fee(resolve({rule:{...rule,deliveryFeeOverrideCents:5000,zoneOverrides:{"20":0}}})),0));
test("null zone inherits general including zero",()=>assert.equal(fee(resolve({rule:{...rule,deliveryFeeOverrideCents:0,zoneOverrides:{"20":null}}})),0));
test("null general inherits base",()=>assert.equal(fee(resolve({rule:{...rule,zoneOverrides:{}}})),0));
test("missing required quote blocks even explicit zero",()=>assert.equal(resolve({base:null,rule:{...rule,deliveryFeeOverrideCents:0}}).eligible,false));
test("explicit disabled delivery can be free",()=>assert.equal(fee(resolve({base:null,disabled:true,rule:{...rule,zoneOverrides:{}}})),0));
test("ineligible route cannot be overridden",()=>assert.equal(resolve({base:{...basis,eligible:false}}).eligible,false));
test("invalid zone keys and invalid cents fail closed",()=>{
 assert.equal(resolve({rule:{...rule,zoneOverrides:{Gilbert:2500}}}).eligible,false);
 assert.equal(resolve({rule:{...rule,deliveryFeeOverrideCents:-1}}).eligible,false);
 assert.equal(resolve({base:{...basis,zoneBoundariesMiles:[20,20]}}).eligible,false);
});
test("furniture minimum excludes delivery",()=>{
 assert.equal(resolve({subtotal:3999}).eligible,false);assert.equal(resolve({subtotal:4000}).eligible,true);
});
test("inflatable and mixed carts inherit base for furniture-specific rule",()=>{
 assert.equal(fee(resolve({classification:inflatable,base:{...basis,feeCents:1234}})),1234);
 assert.equal(fee(resolve({classification:mixed,base:{...basis,feeCents:1234}})),1234);
});
test("expanded package classification matches individual equipment",()=>{
 const pkg=classifyRentalDelivery([{kind:"package",quantity:1,components:[{category:"Tables & Chairs",quantity:2}]}]);
 assert.equal(fee(resolve({classification:pkg})),2500);
});
test("duplicate active rules fail closed",()=>assert.throws(()=>rentalDeliveryRuleFromRows([
 {id:"a",active:true,minimum_rental_subtotal_cents:4000},{id:"b",active:true,minimum_rental_subtotal_cents:4000}
 ]),/Multiple active/));
const form=(mode?:string,value?:string)=>{
 const f=new FormData();f.set("minimumRentalSubtotal","40");
 if(mode!==undefined)f.set("deliveryFeeMode",mode);
 if(value!==undefined)f.set("deliveryFeeOverride",value);return f;
};
test("blank legacy save inherits",()=>assert.equal(parseRentalDeliveryRuleForm(form(undefined,"")).delivery_fee_override_cents,null));
test("explicit free saves zero",()=>assert.equal(parseRentalDeliveryRuleForm(form("free","")).delivery_fee_override_cents,0));
test("custom saves cents and reloads as custom",()=>{
 const saved=parseRentalDeliveryRuleForm(form("custom","25.50"));
 assert.equal(saved.delivery_fee_override_cents,2550);assert.equal(rentalDeliveryOverrideMode(saved.delivery_fee_override_cents),"custom");
});
test("editing and clearing an override reloads as inherit",()=>{
 const saved=parseRentalDeliveryRuleForm(form("inherit","25.50"));
 assert.equal(saved.delivery_fee_override_cents,null);assert.equal(rentalDeliveryOverrideMode(saved.delivery_fee_override_cents),"inherit");
 assert.equal(rentalDeliveryOverrideMode(0),"free");
});
test("blank custom and invalid money are rejected",()=>{
 for(const value of ["","-1","NaN","1.001"])assert.throws(()=>parseRentalDeliveryRuleForm(form("custom",value)));
});
test("zone save, edit, clear and reload preserve zero and null",()=>{
 const f=form("inherit");f.set("zoneOverride_20","custom");f.set("zoneFee_20","25");
 assert.equal(parseRentalDeliveryRuleForm(f).zone_overrides["20"],2500);
 f.set("zoneOverride_20","free");assert.equal(parseRentalDeliveryRuleForm(f).zone_overrides["20"],0);
 f.set("zoneOverride_20","inherit");f.set("zoneFee_20","");
 assert.equal(parseRentalDeliveryRuleForm(f).zone_overrides["20"],null);
 f.set("zoneOverride_20","custom");assert.throws(()=>parseRentalDeliveryRuleForm(f));
});
const fields={address:"123 Test Way",city:"Gilbert",zipCode:"85234",googlePlaceId:"synthetic"};
test("street edit clears old city ZIP and place",()=>{
 assert.deepEqual(invalidateDeliveryFields({...fields,address:"456 Test Way"},"address"),
  {address:"456 Test Way",city:"",zipCode:"",googlePlaceId:""});
});
test("city and ZIP edits invalidate the other dependent field",()=>{
 assert.equal(invalidateDeliveryFields({...fields,city:"Mesa"},"city").zipCode,"");
 assert.equal(invalidateDeliveryFields({...fields,zipCode:"85201"},"zipCode").city,"");
});
const verified={streetAddress:"123 Test Way",city:"Gilbert",postalCode:"85234",state:"AZ",country:"US",
 formattedAddress:"123 Test Way, Gilbert, AZ 85234",unit:"",latitude:33,longitude:-112};
test("server rejects stale or mismatched place address",async()=>{
 const deps={verifyPlace:async()=>verified};
 assert.equal(await verifyCheckoutDeliveryAddress("synthetic",{...fields,city:"Mesa"},"synthetic",deps),null);
 assert.deepEqual(await verifyCheckoutDeliveryAddress("synthetic",fields,"synthetic",deps),verified);
 assert.equal(matchesVerifiedDeliveryAddress({...fields,zipCode:"85234-1234"},verified),true);
});
test("unverified place cannot authorize delivery",async()=>{
 assert.equal(await verifyCheckoutDeliveryAddress("synthetic",fields,"bad",{verifyPlace:async()=>null}),null);
});
test("terms and reserve require current unexpired quote and consent",()=>{
 const quote={expiresAt:2000,consentTermsKey:"a"};
 const input={ready:true,quote,currentQuote:quote,acceptedTermsKey:"a",now:1000};
 assert.equal(canAuthorizeDeliveryQuote(input),true);
 assert.equal(canAuthorizeDeliveryQuote({...input,ready:false}),false);
 assert.equal(canAuthorizeDeliveryQuote({...input,now:2000}),false);
 assert.equal(canAuthorizeDeliveryQuote({...input,acceptedTermsKey:"old"}),false);
 assert.equal(canAuthorizeDeliveryQuote({...input,currentQuote:{...quote}}),false);
});
test("stale requests cannot restore an old quote",async()=>{
 const store=new AutomaticCheckoutQuoteStore<{expiresAt:number}>(()=>1000);
 let finish!:(q:{expiresAt:number})=>void;
 const old=store.request("old",()=>new Promise(resolve=>{finish=resolve;}));
 await Promise.resolve();const next=store.request("new",async()=>({expiresAt:10000}));
 finish({expiresAt:10000});await assert.rejects(old);assert.equal((await next).expiresAt,10000);
});
