import test from "node:test";
import assert from "node:assert/strict";
import {invalidateSelectionsOnContextChange,resolveAccessorySelection} from "../lib/accessorySelectionFreshness.ts";

test("equipment or schedule changes retain selections but require explicit accessory resolution",()=>{
 const stale= invalidateSelectionsOnContextChange("equipment-a","equipment-b",["generator","banner"],[]);
 assert.deepEqual([...stale].sort(),["banner","generator"]);
 assert.deepEqual([...resolveAccessorySelection(stale,"generator")],["banner"]);
 assert.deepEqual([...invalidateSelectionsOnContextChange("same","same",["new-addon"],stale)].sort(),["banner","generator"]);
});
