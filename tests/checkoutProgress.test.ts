import assert from "node:assert/strict";
import {test} from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {CheckoutProgress,paymentReturnStage,type CheckoutStage} from "../components/CheckoutProgress";

test("progress identifies exactly one current stage and only earlier stages as complete",()=>{
 const stages:CheckoutStage[]=["rentals","details","payment","confirmed"];
 for(const [index,stage] of stages.entries()){
  const html=renderToStaticMarkup(createElement(CheckoutProgress,{stage}));
  assert.equal((html.match(/aria-current="step"/g)??[]).length,1);
  assert.equal((html.match(/class="complete"/g)??[]).length,index);
 }
});

test("payment return confirms only after payment and booking are both verified",()=>{
 for(const paid of [false,true])for(const confirmed of [false,true]){
  assert.equal(paymentReturnStage(paid,confirmed),paid&&confirmed?"confirmed":"payment");
 }
});
