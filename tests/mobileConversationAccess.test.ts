import test from "node:test";
import assert from "node:assert/strict";
import {canAccessCustomerMessaging} from "../lib/mobileConversationAccess";
test("general customer messaging is limited to office roles",()=>{
 for(const role of ["owner","admin","manager"])assert.equal(canAccessCustomerMessaging(role),true);
 for(const role of ["staff","technician","member",""])assert.equal(canAccessCustomerMessaging(role),false);
});
