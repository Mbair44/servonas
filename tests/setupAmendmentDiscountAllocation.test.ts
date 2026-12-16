import {test} from "node:test";
import assert from "node:assert/strict";
import {allocateSetupAmendmentDiscount,type SavedTaxLine} from "../lib/bookingManage/setupDiscountAllocation.ts";
import type {DiscountSnapshot} from "../lib/discounts.ts";

const rental=(amountCents:number,discountCents:number):SavedTaxLine=>({id:"table",amountCents,discountCents,taxCents:500,taxable:true,discountEligible:true});
const setup=(amountCents:number,discountCents=0):SavedTaxLine=>({id:"rental_setup_service:product:chair",amountCents,discountCents,taxCents:80,taxable:true,discountEligible:true});
const proposed=(amountCents:number)=>[{id:"rental_setup_service:product:chair",amountCents,taxable:true,taxCode:null,discountEligible:true}];
const snapshot=(discountType:"fixed"|"percentage",discountValue:number,appliesTo:"order"|"selected_items"="order")=>({discountType,discountValue,appliesTo} as DiscountSnapshot);

test("percentage setup addition preserves accepted rental discount and tax",()=>{
 const result=allocateSetupAmendmentDiscount({retained:[rental(9000,1000)],previousSetup:[],proposedSetup:proposed(2400),savedDiscountCents:1000,snapshot:snapshot("percentage",1000)});
 assert.equal(result.retained[0].taxCents,500);
 assert.equal(result.retained[0].discountCents,1000);
 assert.equal(result.proposed[0].discountCents,240);
 assert.equal(result.proposed[0].amountCents,2160);
 assert.equal(result.revisedDiscountCents,1240);
 assert.deepEqual(result.changedRetained,[]);
});

test("fixed discount removal reallocates saved setup share onto eligible rental",()=>{
 const result=allocateSetupAmendmentDiscount({retained:[rental(9200,800)],previousSetup:[setup(2200,200)],proposedSetup:[],savedDiscountCents:1000,snapshot:snapshot("fixed",1000)});
 assert.equal(result.retained[0].discountCents,1000);
 assert.equal(result.retained[0].amountCents,9000);
 assert.equal(result.revisedDiscountCents,1000);
 assert.equal(result.changedRetained.length,1);
});

test("percentage setup modification replaces only the setup allocation",()=>{
 const result=allocateSetupAmendmentDiscount({retained:[rental(9000,1000)],previousSetup:[setup(1350,150)],proposedSetup:proposed(2400),savedDiscountCents:1150,snapshot:snapshot("percentage",1000)});
 assert.equal(result.retained[0].taxCents,500);
 assert.equal(result.proposed[0].discountCents,240);
 assert.equal(result.revisedDiscountCents,1240);
 assert.deepEqual(result.changedRetained,[]);
});

test("selected-item discount stays on accepted rentals when setup is added",()=>{
 const result=allocateSetupAmendmentDiscount({retained:[rental(9000,1000)],previousSetup:[],proposedSetup:proposed(1500),savedDiscountCents:1000,snapshot:snapshot("percentage",1000,"selected_items")});
 assert.equal(result.proposed[0].discountCents,0);
 assert.equal(result.revisedDiscountCents,1000);
});

test("unreconciled saved discount fails closed",()=>{
 assert.throws(()=>allocateSetupAmendmentDiscount({retained:[rental(9000,500)],previousSetup:[],proposedSetup:proposed(1500),savedDiscountCents:1000,snapshot:snapshot("fixed",1000)}),/cannot be reconciled/);
});
