import test from "node:test";
import assert from "node:assert/strict";
import {requestHostname} from "../../lib/requestHost";
test("HTTP host normalization supports verified tenant routing without accepting URL syntax",()=>{
 const host=(value:string)=>requestHostname(new Headers({host:value}),"127.0.0.1");
 assert.equal(host("Tenant.Servonas.com:4192"),"tenant.servonas.com");
 assert.equal(host("example.test."),"example.test");
 for(const bad of ["evil.test/path","user@evil.test","evil.test,other.test","evil.test:99999"])
  assert.equal(host(bad),"");
 assert.equal(requestHostname(new Headers(),"localhost"),"localhost");
});
