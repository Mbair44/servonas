import test from "node:test";
import assert from "node:assert/strict";
import {parseBookingNotification,bookingDestination,bookingPendingAccountAllowed} from "../packages/shared/src/bookingNotification";
import {bookingPushData} from "../lib/bookingPush/format";
import {parsePersonalBookingSettings,personalBookingSettingsRpc} from "../lib/bookingPush/mobileSettings";
import {canManageFinancials} from "../lib/access";
const business="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",id="33333333-3333-4333-8333-333333333333";
const ws=(id:string,allowed=true)=>({id,availableCapabilities:allowed?["operational_dashboard"]:[]});
const rental={type:"booking_confirmed",version:1,businessId:business,bookingId:id} as const;
const service={type:"booking_confirmed",version:1,businessId:business,serviceJobId:id} as const;
test("Phase 3B rental and service payloads round trip without financial or customer data",()=>{
 for(const kind of ["rental","service"]){
  const data=bookingPushData({businessId:business,bookingId:kind==="rental"?id:null,serviceJobId:kind==="service"?id:null,snapshot:{customerName:"Private",totalCents:123},financial:true,privacy:false});
  assert.deepEqual(parseBookingNotification(data),kind==="rental"?rental:service);
  assert.equal(Object.keys(data).length,4);
 }
 assert.deepEqual(parseBookingNotification({...rental,totalCents:123,customerName:"Private"}),rental);
});
test("invalid, ambiguous and future payloads are rejected",()=>{
 for(const value of [null,[],{}, {...rental,version:2},{...rental,businessId:"bad"},{...rental,bookingId:null},{...rental,serviceJobId:id},{...rental,type:"message"}])
  assert.equal(parseBookingNotification(value),null);
});
test("foreground, background and cold-start targets use the same authorized destinations",()=>{
 for(const lifecycle of ["foreground","background","cold-start"]){
  for(const [target,kind] of [[rental,"rental"],[service,"service"]] as const){
   assert.deepEqual(bookingDestination(parseBookingNotification(target)!,[ws(other),ws(business)]),{kind,id,businessId:business},lifecycle);
   assert.equal(bookingDestination(target,[ws(other)]),null);
   assert.equal(bookingDestination(target,[ws(business,false)]),null);
  }
 }
});
test("restored destinations remain bound to the original account",()=>{
 assert.equal(bookingPendingAccountAllowed(null,id),true);
 assert.equal(bookingPendingAccountAllowed(id,id),true);
 assert.equal(bookingPendingAccountAllowed(other,id),false);
});
test("personal settings cannot grant manager eligibility or override identity",()=>{
 for(const input of [{managerEnabled:true},{privacyMode:true,p_manager:true},{userId:other,receiveNewBookings:true},{},[],{privacyMode:1}])
  assert.equal(parsePersonalBookingSettings(input),null);
 const input=parsePersonalBookingSettings({receiveNewBookings:false,privacyMode:true})!;
 assert.deepEqual(personalBookingSettingsRpc(business,id,input),{p_business:business,p_user:id,p_receive:false,p_privacy:true,p_manager:null});
});
test("financial authority remains independent of manager eligibility",()=>{
 assert.equal(canManageFinancials("owner"),true);assert.equal(canManageFinancials("admin"),true);
 assert.equal(canManageFinancials("manager"),false);assert.equal(canManageFinancials("staff"),false);
});

import {projectMobileRentalDetail,isAvailableBookingStatus} from "../lib/bookingPush/mobileRentalDetail";
const base={id,businessId:business,financial:false,customer:{first_name:"Jane",last_name:"Doe"},timezone:"America/Phoenix",
 booking:{booking_number:42,status:"confirmed",rental_starts_at:"2026-12-20T10:00:00Z",rental_ends_at:"2026-12-22T10:00:00Z",
 delivery_address:"10 Main",delivery_city:"Phoenix",delivery_state:"AZ",delivery_zip:null,job_id:null,total_cents:12345},
 items:[{quantity:2,rental_date:"2026-12-20",item_name_snapshot:"Tent"}],bundle:null};
test("individual, seasonal and manual rentals preserve authoritative schedule and suppress restricted totals",()=>{
 for(const source of ["individual","seasonal","manual"]){
  const detail=projectMobileRentalDetail(base);
  assert.equal(detail.totalCents,null,source);assert.equal(detail.eventDate,"2026-12-20");
  assert.equal(detail.pickupDate,base.booking.rental_ends_at);assert.equal(detail.customerName,"Jane Doe");
  assert.deepEqual(detail.items,[{name:"Tent",quantity:2}]);
 }
 for(const role of ["owner","admin","manager"]){
  const detail=projectMobileRentalDetail({...base,financial:canManageFinancials(role)});
  assert.equal(detail.totalCents,role==="manager"?null:12345);
 }
});
test("standalone and mixed packages use names without exposing snapshot prices",()=>{
 const standalone=projectMobileRentalDetail({...base,bundle:{bundle_snapshot:{name:"Party package",weekdayPriceCents:500}}});
 assert.deepEqual(standalone.packages,["Party package"]);
 const mixed=projectMobileRentalDetail({...base,bundle:{rental_subtotal_cents:150,bundle_snapshot:{version:2,packages:[{id,name:"Package",quantity:1,unitPriceCents:100,components:[{name:"Chair",quantity:1}]}]},selection_snapshot:{direct:[{inventoryItemId:other,name:"Tent",quantity:1,unitPriceCents:50}]}}});
 assert.deepEqual(mixed.packages,["Package"]);assert.deepEqual(mixed.items,[{name:"Tent",quantity:1}]);
 assert.equal(JSON.stringify(mixed).includes("unitPrice"),false);assert.equal(mixed.totalCents,null);
});
test("unconfirmed and canceled resources cannot be opened",()=>{
 for(const status of ["pending","pending_payment","cancelled","canceled","deleted"]){
  assert.equal(isAvailableBookingStatus(status,"rental"),false);assert.equal(isAvailableBookingStatus(status,"service"),false);
 }
 assert.equal(isAvailableBookingStatus("confirmed","service"),true);
});
test("inventory fallback never exposes another tenant's name",()=>{
 const result=projectMobileRentalDetail({...base,items:[{quantity:1,rental_date:"2026-12-20",inventory_items:{business_id:other,name:"Other tenant"}}]});
 assert.equal(result.items[0].name,"Rental item");
});
