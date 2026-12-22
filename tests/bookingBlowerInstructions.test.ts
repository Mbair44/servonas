import test from "node:test";
import assert from "node:assert/strict";
import {bookingBlowerInstructions} from "../lib/bookingBlowerInstructions";

test("shows configured blower horsepower and multiplies counts by booked quantity",()=>{
 const items=[{inventory_item_id:"a",quantity:2,item_name_snapshot:"Slide"}];
 const profiles=[{inventory_item_id:"a",state:"powered",devices:[{kind:"blower",count:2,horsepower:1.5},{kind:"other",count:1},{kind:"blower",count:1,horsepower:2}]}];
 assert.deepEqual(bookingBlowerInstructions(items,profiles,"business"),[
  {name:"Slide",quantity:4,horsepower:1.5},{name:"Slide",quantity:2,horsepower:2}]);
});
test("legacy outlet counts never imply a blower size or quantity",()=>{
 const items=[{inventory_item_id:"a",quantity:1,inventory_items:{business_id:"business",name:"Castle",power_outlets_required:1}}];
 assert.deepEqual(bookingBlowerInstructions(items,[],"business"),[{name:"Castle",quantity:null,horsepower:null}]);
 assert.deepEqual(bookingBlowerInstructions(items,[],"other"),[]);
 assert.deepEqual(bookingBlowerInstructions(items,[{inventory_item_id:"a",state:"nonpowered",devices:[]}],"business"),[]);
});
test("missing or invalid horsepower remains unconfigured",()=>{
 assert.deepEqual(bookingBlowerInstructions([{inventory_item_id:"a",quantity:1,item_name_snapshot:"Castle"}],
  [{inventory_item_id:"a",state:"powered",devices:[{kind:"blower",count:1,horsepower:-2}]}],"business"),
  [{name:"Castle",quantity:1,horsepower:null}]);
});
