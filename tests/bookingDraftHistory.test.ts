import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
 bookingDraftMayWrite,chooseBookingDraft,emptyBookingDraft,parseBookingDraft,readBookingDraft,readBookingHandoff,
 type BookingDraftEnvelope
} from "../lib/bookingDraft.ts";

const draft=(date:string,quantity:number)=>parseBookingDraft({
 date,endDate:date,startTime:"09:00",endTime:"17:00",
 rentals:{castle:quantity},packages:{tables:1},addons:{generator:1},banners:{castle:"birthday"},
 staleAddons:["cover"],staleBanners:[],names:{cover:"Cover"},operators:{castle:true},
 options:{castle:"blue"},setupSelected:true,setupProducts:["tables"],
 powerAnswer:{key:"castle",answer:"generator_request"}
});
const envelope=(revision:string,updatedAt:number,date:string,quantity:number):BookingDraftEnvelope=>({
 version:1,revision,updatedAt,draft:draft(date,quantity)
});

test("back and forward retain the newest complete draft instead of old URL state",()=>{
 const latest=envelope("new",200,"2027-01-14",3);
 const old=draft("2027-01-10",1);
 assert.deepEqual(chooseBookingDraft(latest,old),latest.draft);
 assert.equal(bookingDraftMayWrite("old",latest.revision),false);
 assert.equal(bookingDraftMayWrite("new",latest.revision),true);
 assert.deepEqual(readBookingDraft(JSON.stringify(latest)),latest);
});

test("cross-page handoff seeds a fresh draft without overwriting a newer checkout",()=>{
 const handoff={id:"handoff",createdAt:150,draft:draft("2027-01-10",1)};
 assert.deepEqual(chooseBookingDraft(null,emptyBookingDraft(),handoff),handoff.draft);
 const latest=envelope("new",200,"2027-01-14",3);
 assert.deepEqual(chooseBookingDraft(latest,emptyBookingDraft(),handoff),latest.draft);
 assert.deepEqual(chooseBookingDraft(envelope("old",100,"2027-01-01",1),emptyBookingDraft(),handoff),handoff.draft);
});

test("expired, future and malformed handoffs cannot restore selections",()=>{
 const raw=JSON.stringify({id:"h",createdAt:100,draft:draft("2027-01-10",1)});
 assert.ok(readBookingHandoff(raw,200));
 assert.equal(readBookingHandoff(raw,120101),null);
 assert.equal(readBookingHandoff(raw,99),null);
 assert.equal(readBookingHandoff("{",200),null);
 assert.equal(readBookingDraft('{"version":1,"revision":"x","draft":null}'),null);
});

test("restoration rejects invalid quantities and preserves accessory resolution state",()=>{
 const restored=parseBookingDraft({rentals:{castle:2,bad:-1,fraction:1.5},addons:{generator:1},
  banners:{castle:"birthday"},staleAddons:["generator"],staleBanners:["castle"]});
 assert.deepEqual(restored.rentals,{castle:2});
 assert.deepEqual(restored.staleAddons,["generator"]);
 assert.deepEqual(restored.staleBanners,["castle"]);
});

const client=readFileSync(new URL("../components/PartyRentalBookingClient.tsx",import.meta.url),"utf8");
const hook=readFileSync(new URL("../components/useBookingDraft.ts",import.meta.url),"utf8");
test("history restoration revalidates eligibility and guards stale writes",()=>{
 assert.match(hook,/addEventListener\("pageshow",restore\)/);
 assert.match(hook,/addEventListener\("popstate",restore\)/);
 assert.match(hook,/bookingDraftMayWrite\(observed.current,latest\?\.revision\?\?null\)/);
 assert.match(client,/cartEquipmentKey,date,endDate,startTime,endTime,refreshVersion/);
 assert.match(client,/if\(!ensureCurrent\(\)\|\|handoffPending\)/);
});

test("in-card review is disabled and described when accessories need resolution",()=>{
 assert.match(client,/catalog-inline-cart-button[\s\S]*?disabled=\{!checkoutEntryAllowed\|\|handoffPending\|\|Boolean\(sharedCartConflict\)\}/);
 assert.match(client,/aria-describedby=\{unresolvedForNavigation\?"accessory-navigation-guidance":undefined\}/);
});
