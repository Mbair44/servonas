import test from "node:test";
import assert from "node:assert/strict";
import {activeDestination,destinationRoute,destinations,resolveTabAccess,routeWorkspace} from "../apps/mobile/lib/destinations";
import {activeBookingFilters,bookingLocalDate,bookingWindowLabel,bookingViewKey,clearBookingViews,defaultBookingFilters,getBookingView,saveBookingView} from "../apps/mobile/lib/booking-list-state";
import {palettes,resolveAppearance} from "../apps/mobile/lib/theme";
import {mobileCapabilitiesFor} from "../lib/mobileApi";

test("booking navigation is office-only and preserves the existing creation route",()=>{
  const workspace={id:"workspace",displayName:"Example",membershipRole:"manager" as const,technicianEligible:true,availableCapabilities:mobileCapabilitiesFor("manager",true)};
  assert.equal(destinations(workspace,"office").find(t=>t.id==="bookings")?.available,true);
  assert.equal(destinations(workspace,"technician").some(t=>t.id==="bookings"),false);
  assert.equal(activeDestination("/bookings/workspace"),"bookings");
  assert.deepEqual(routeWorkspace("/bookings/workspace/new"),{id:"workspace",experience:"office"});
  assert.equal(destinationRoute("bookings","workspace")?.pathname,"/bookings/[businessId]");
  assert.equal(resolveTabAccess([workspace],"/bookings/workspace","bookings","workspace","technician")?.experience,"office");
});
test("view state is scoped and cleared on workspace or account changes",()=>{
  const a=bookingViewKey("user","a","owner"),b=bookingViewKey("user","b","owner"),c=bookingViewKey("user","a","manager");
  saveBookingView(a,{filters:{...defaultBookingFilters(),status:"confirmed"},query:"Taylor",offset:320});
  assert.equal(getBookingView(a).offset,320);
  assert.equal(getBookingView(b).query,"");
  assert.equal(getBookingView(c).query,"");
  clearBookingViews();
  assert.equal(getBookingView(a).offset,0);
});
test("business date grouping, active filters and appearance follow existing tokens",()=>{
  assert.equal(bookingLocalDate("2026-03-09T03:30:00Z","America/New_York"),"2026-03-08");
  assert.match(bookingWindowLabel("2026-03-09T03:30:00Z","2026-03-09T06:00:00Z","America/New_York"),/Mar 8.*Mar 9/);
  assert.equal(activeBookingFilters({...defaultBookingFilters(),range:"today",unassigned:true}),2);
  assert.equal(resolveAppearance("system","dark"),"dark");
  assert.notEqual(palettes.light.card,palettes.dark.card);
});
