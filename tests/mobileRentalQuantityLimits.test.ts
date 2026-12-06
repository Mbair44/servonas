import test from "node:test";
import assert from "node:assert/strict";
import { normalizeRentalQuantity, rentalQuantityLimit } from "../apps/mobile/lib/rentalQuantity.ts";

test("rental quantity limits respect configured stock and single-unit products",()=>{
 assert.equal(rentalQuantityLimit({stockQuantity:1,allowQuantity:false}),1);
 assert.equal(rentalQuantityLimit({stockQuantity:10,allowQuantity:true}),10);
 assert.equal(rentalQuantityLimit({stockQuantity:60,allowQuantity:true}),60);
 assert.equal(rentalQuantityLimit({stockQuantity:0,allowQuantity:true}),0);
});

test("manual and button quantities are normalized into the authoritative configured limit",()=>{
 assert.equal(normalizeRentalQuantity("5",1),1);
 assert.equal(normalizeRentalQuantity("60",60),60);
 assert.equal(normalizeRentalQuantity("-2",10),0);
 assert.equal(normalizeRentalQuantity("not-a-number",10),0);
});
