import test from "node:test";
import assert from "node:assert/strict";
import {setupGoals,validGoals,goalDestination} from "../lib/personalizedSetup";

test("all 128 goal combinations and each individual goal are valid",()=>{
 for(let mask=0;mask<128;mask++){
  const ids=setupGoals.filter((_,i)=>Boolean(mask&(1<<i))).map(g=>g.id);
  assert.equal(validGoals(ids),true);
  for(const id of ids)assert.match(goalDestination("rental-co",id),/^\/app\/rental-co\//);
 }
});
test("reject duplicate, unknown and malformed goals",()=>{
 for(const value of [null,"website",["website","website"],["admin"],[null],Array(8).fill("inventory")])assert.equal(validGoals(value),false);
 assert.equal(goalDestination("a/b","payments"),"/app/a%2Fb/settings/billing#payments");
});
