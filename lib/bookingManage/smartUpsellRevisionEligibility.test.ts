import test from "node:test";
import assert from "node:assert/strict";
import {smartUpsellRevisionPriceSupported as supported} from "./smartUpsellRevisionEligibility";
test("revision checkout rejects unsupported delivery and ambiguous or inclusive tax",()=>{
 assert.equal(supported({additionalDeliveryFeeCents:0,taxCents:100,taxSnapshot:{display_mode:"exclusive"}}),true);
 assert.equal(supported({additionalDeliveryFeeCents:0,taxCents:100,taxSnapshot:{display_mode:"inclusive"}}),false);
 assert.equal(supported({additionalDeliveryFeeCents:0,taxCents:100,taxSnapshot:{}}),false);
 assert.equal(supported({additionalDeliveryFeeCents:10,taxCents:0,taxSnapshot:{}}),false);
 assert.equal(supported({additionalDeliveryFeeCents:0,taxCents:0,taxSnapshot:{}}),true);
});
