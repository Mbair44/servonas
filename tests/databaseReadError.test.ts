import test from "node:test";
import assert from "node:assert/strict";
import {databaseReadMessage} from "../lib/databaseReadError.ts";
test("permission failures do not suggest migrations",()=>{
 assert.match(databaseReadMessage({code:"42501"},"inventory"),/permission/);
 assert.doesNotMatch(databaseReadMessage({code:"42501"},"inventory"),/missing/);
});
test("missing tables and other failures are distinct",()=>{
 for(const code of ["42P01","PGRST205"]) assert.match(databaseReadMessage({code},"inventory"),/missing/);
 assert.match(databaseReadMessage({code:"XX000"},"inventory"),/try again/);
});
