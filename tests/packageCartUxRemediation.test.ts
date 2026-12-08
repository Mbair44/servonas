import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const card=readFileSync(new URL("../components/PublicRentalPackageCard.tsx",import.meta.url),"utf8");
const website=readFileSync(new URL("../app/website.css",import.meta.url),"utf8");
const booking=readFileSync(new URL("../components/PartyRentalBookingClient.tsx",import.meta.url),"utf8");

test("package confirmation is tied to the authoritative selected quantity",()=>{
 assert.match(card,/confirmationQuantity/);
 assert.match(card,/confirmationQuantity===selectedQuantity/);
 assert.match(card,/setConfirmationQuantity\(quantity\)/);
});

test("package quantity changes clear the shared booking notice",()=>{
 const packageCallbacks=booking.match(/setPartyNotice\(""\);mixed\.setPackageQuantity\(pkg\.id,quantity\)/g)??[];
 assert.equal(packageCallbacks.length,1);
 assert.match(booking,/if\(line\.kind==="package"\)\{setPartyNotice\(""\);mixed\.setPackageQuantity\(line\.id,quantity\);\}/);
});

test("package add action remains rendered and usable at narrow widths",()=>{
 assert.match(website,/\.package-card-actions\{display:grid;width:100%/);
 assert.match(website,/\.package-quantity-picker\{display:grid;width:100%;grid-template-columns:minmax\(0,1fr\)/);
 assert.match(website,/\.package-quantity-picker \.package-add-button\{display:flex;width:100%;min-width:0;min-height:44px/);
 assert.match(website,/white-space:normal;overflow-wrap:anywhere/);
});

test("package controls use booking theme fallbacks outside business-site pages",()=>{
 assert.match(website,/var\(--booking-brand,var\(--site-primary,#4f46e5\)\)/);
 assert.match(website,/var\(--booking-brand,var\(--site-secondary,#0b1733\)\)/);
 assert.match(website,/\.package-quantity-picker \.package-add-button:disabled\{border-color:#d7dfeb;background:#f4f4f6;color:#777\}/);
});
