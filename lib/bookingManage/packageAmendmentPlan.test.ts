import test from "node:test";
import assert from "node:assert/strict";
import { planPackageAmendment, finalizePackageAmendment } from "./packageAmendmentPlan.ts";
import { calculateBookingTax } from "../bookingTax.ts";

const saved = { subtotalCents: 5500, discountCents: 1650, taxCents: 320, totalCents: 4170,
  deliveryCents: 0, paidCents: 2085, refundedCents: 0 };
const discount = { basisPoints: 3000, authorization: "approved historical percentage" };
const additions = [{ inventoryItemId: "table", quantity: 1, unitPriceCents: 1000 },
  { inventoryItemId: "chair", quantity: 4, unitPriceCents: 250 }];
test("preserves the accepted package and extends the authorized discount", () => {
  const plan = planPackageAmendment({ saved, discount, additions });
  assert.equal(plan.grossCents, 2000);
  assert.equal(plan.discountCents, 600);
  assert.deepEqual(plan.lines.map(x => x.netCents), [700, 700]);
  // Synthetic provider response, not a production tax quote.
  const revised = finalizePackageAmendment({ saved, plan, taxLines: [{ id: "table", taxCents: 58 }, { id: "chair", taxCents: 58 }] });
  assert.deepEqual(revised, { subtotalCents: 7500, discountCents: 2250, taxCents: 436,
    totalCents: 5686, balanceDueCents: 3601, overpaymentCents: 0, additionalTaxCents: 116 });
  assert.equal(saved.paidCents, 2085);
});
test("rejects unreconciled historical discounts and incomplete tax", () => {
  assert.throws(() => planPackageAmendment({ saved, discount: { ...discount, basisPoints: 2000 }, additions }));
  const plan = planPackageAmendment({ saved, discount, additions });
  assert.throws(() => finalizePackageAmendment({ saved, plan, taxLines: [{ id: "table", taxCents: 58 }] }));
});
test("rejects duplicate products and invalid quantities", () => {
  assert.throws(() => planPackageAmendment({ saved, discount, additions: [additions[0], additions[0]] }));
  assert.throws(() => planPackageAmendment({ saved, discount, additions: [{ ...additions[0], quantity: -1 }] }));
});
test("canonical tax receives discounted additions and failures abort the quote", async () => {
  const plan = planPackageAmendment({ saved, discount, additions });
  const input = {
    lines: plan.lines.map(line=>({id:line.inventoryItemId,amountCents:line.grossCents,taxable:true,taxCode:"txcd_99999999"})),
    discountCents:plan.discountCents,delivery:{id:"delivery",amountCents:0,taxable:false},
    settings:{taxEnabled:true,calculationMethod:"automatic" as const,displayMode:"exclusive" as const,
      manualTaxRateBasisPoints:620,defaultInvoiceItemTaxable:true},exempt:false,depositPercent:0,
  };
  const quote = await calculateBookingTax(input,async lines=>{
    assert.deepEqual(lines.map(line=>line.amountCents),[700,700]);
    return {calculationId:"synthetic",lines:lines.map(line=>({id:line.id,taxCents:58}))};
  });
  assert.equal(quote.taxCents,116);
  assert.equal(quote.totalCents,1516);
  await assert.rejects(calculateBookingTax(input,async()=>{throw new Error("Tax unavailable");}));
});
