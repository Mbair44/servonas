import test from "node:test";
import assert from "node:assert/strict";
import {validDefaultsInput} from "../lib/businessDefaults";
const valid={timezone:"America/Phoenix",days:[1,2,3,4,5],opens:"08:00",closes:"20:00",deposit:50,confirmDeposit:true};
test("valid suggestions and explicit financial values",()=>{
 assert.equal(validDefaultsInput(valid),true);
 for(const deposit of [0,0.29,50,100])assert.equal(validDefaultsInput({...valid,deposit}),true);
});
test("reject invalid timezones, hours, days and confirmed deposits",()=>{
 for(const patch of [{timezone:"Mars/Base"},{days:[]},{days:[1,1]},{days:[7]},{opens:"21:00"},{closes:"25:00"},{deposit:-1},{deposit:101},{deposit:0.123}])
  assert.equal(validDefaultsInput({...valid,...patch}),false);
 assert.equal(validDefaultsInput({...valid,deposit:101,confirmDeposit:false}),true);
});
