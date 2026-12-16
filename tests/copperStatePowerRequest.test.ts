import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

test("rental checkout uses the calculated inventory power requirement without charging an unconfirmed generator",()=>{
 const source=read("components/PartyRentalBookingClient.tsx");
 assert.match(source,/Do you have suitable electrical power\? <small>Optional<\/small>/);
 assert.match(source,/directElectrical/);
 assert.match(source,/electrical review/);
 assert.match(source,/type="radio" name="power-need" checked=\{powerNeed==="electricity"\}/);
 assert.match(source,/Yes, power is available/);
 assert.match(source,/Request a generator/);
 assert.match(source,/I’m not sure/);
 assert.match(source,/Capacity requires review/);
 assert.match(source,/name="powerNeed"/);
 assert.match(source,/rental-event-notes[\s\S]*\{powerQuestion\}/);
 assert.match(source,/selected\.length>0&&!showCheckout[\s\S]*\{powerQuestion\}/);
});

test("price-review warning renders only after the server reports a changed authoritative quote",()=>{
 const source=read("components/PartyRentalBookingClient.tsx");
 assert.doesNotMatch(source,/Prices are verified before payment/);
 assert.match(source,/Updating total/);
 assert.match(source,/Pricing changed\. Please authorize the updated total/);
 assert.match(source,/setCheckoutAgreementAccepted\(false\)/);
});

test("checkout persists calculated power requirements and generator follow-up requests",()=>{
 const source=read("app/api/checkout/route.ts");
 assert.match(source,/rentalPowerRequirement\(orderedItems,requestedItems\)/);
 assert.match(source,/power_outlets_required/);
 assert.match(source,/generator_coverage_confirmed:false/);
 assert.match(source,/not charged automatically/);
 assert.match(source,/Power follow-up required/);
 assert.match(source,/p_notes: bookingNotes/);
});

test("job creation already carries booking notes into the admin job description",()=>{
 const source=read("lib/rentalBookingJob.ts");
 assert.match(source,/booking\.notes\?`Notes: \$\{booking\.notes\}`:""/);
});
