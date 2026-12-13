import assert from "node:assert/strict";
import test from "node:test";
import {publicRentalPriceFailureMessage} from "../lib/publicRentalPriceError";
test("multi-day restrictions are explained accurately in rental pricing responses",()=>{
 assert.match(publicRentalPriceFailureMessage(new Error("This rental is limited to one standard rental period.")),/limited to one rental day/);
 assert.match(publicRentalPriceFailureMessage(new Error("This rental is limited to 2 rental days.")),/limited to 2 rental days/);
 assert.equal(publicRentalPriceFailureMessage(new Error("database unavailable")),"Price unavailable for these dates.");
});
