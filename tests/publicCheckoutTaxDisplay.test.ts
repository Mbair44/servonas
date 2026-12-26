import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

test("public checkout shows the authoritative sales-tax amount with the payment summary",async()=>{
 const [client,panel]=await Promise.all([
  readFile(new URL("../components/PartyRentalBookingClient.tsx",import.meta.url),"utf8"),
  readFile(new URL("../components/CheckoutOrderPanel.tsx",import.meta.url),"utf8"),
 ]);
 assert.match(client,/<CheckoutOrderPanel[\s\S]*?quote=\{automaticQuote\.quote===updatedQuote\?updatedQuote:null\}/);
 assert.match(panel,/displayed\.displayMode==="inclusive"\?"Included sales tax":"Sales tax"/);
 assert.match(panel,/money\(displayed\.taxCents\)/);
});
