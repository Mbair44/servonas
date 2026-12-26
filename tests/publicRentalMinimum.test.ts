import test from "node:test";
import assert from "node:assert/strict";
import {publicRentalMinimum} from "../lib/publicRentalMinimum";

const rule={id:"tenant-rule",active:true,categories:[],minimumRentalSubtotalCents:10000};
const furniture=[{category:"Tables",quantity:1},{category:"Chairs",quantity:6}];

test("shows the configured furniture minimum and remaining rental subtotal",()=>{
 assert.deepEqual(publicRentalMinimum(rule,furniture,6500),{minimumCents:10000,remainingCents:3500,blocked:true});
 assert.deepEqual(publicRentalMinimum(rule,furniture,10000),{minimumCents:10000,remainingCents:0,blocked:false});
});
test("hides messaging for unconfigured or inapplicable rules",()=>{
 assert.equal(publicRentalMinimum(undefined,furniture,100),null);
 assert.equal(publicRentalMinimum({...rule,active:false},furniture,100),null);
 assert.equal(publicRentalMinimum({...rule,minimumRentalSubtotalCents:0},furniture,100),null);
 assert.equal(publicRentalMinimum(rule,[...furniture,{category:"Bounce houses",quantity:1}],100),null);
 assert.equal(publicRentalMinimum(rule,[],0),null);
 assert.equal(publicRentalMinimum(rule,furniture,NaN),null);
});
