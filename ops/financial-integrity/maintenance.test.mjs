import test from 'node:test';
import assert from 'node:assert/strict';
import {decide,localServer} from './maintenance.mjs';
const id='00000000-0000-0000-0000-000000000001';
test('customer and custom-domain checkout are interrupted',()=>{
 for(const path of ['/book/example','/booking/checkout','/sites/domain/example/booking/checkout'])
  assert.equal(decide('GET',path),'page');
 assert.equal(decide('POST','/api/checkout'),'retry');
});
test('webhooks never receive a synthetic success',()=>{
 for(const p of ['/api/stripe/webhook','/api/stripe/subscription-webhook'])assert.equal(decide('POST',p),'retry');
});
test('timekeeping exceptions defer authentication downstream',()=>{
 assert.equal(decide('POST','/api/v1/mobile/businesses/'+id+'/timekeeping/clock-in'),'pass-authenticated');
 assert.equal(decide('GET','/api/v1/mobile/businesses/'+id+'/timekeeping/timecards'),'pass-authenticated');
 assert.equal(decide('POST','/api/v1/mobile/businesses/'+id+'/timekeeping/timecards'),'retry');
});
test('cron and server actions stop, ambiguous paths fail closed',()=>{
 for(const p of ['/api/cron/booking-authorized-collection','/api/cron/financial'])assert.equal(decide('GET',p),'retry');
 assert.equal(decide('POST','/anything'),'retry');
 for(const p of ['/api/%2fcheckout','/api/../checkout','/api//checkout','/api/\\\\checkout'])assert.equal(decide('GET',p),'reject');
 assert.equal(decide('GET','/book/example',false),'pass');
});
test('local HTTP returns clear message and retryable response',async()=>{
 let paused=true;const server=localServer(()=>paused);
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const base='http://127.0.0.1:'+server.address().port;
  let r=await fetch(base+'/book/example');assert.equal(r.status,503);assert.match(await r.text(),/temporarily unavailable/);
  r=await fetch(base+'/scheduled-maintenance');assert.equal(r.status,200);
  r=await fetch(base+'/api/stripe/webhook',{method:'POST'});assert.equal(r.status,503);assert.equal(r.headers.get('retry-after'),'300');
  paused=false;r=await fetch(base+'/book/example');assert.equal((await r.json()).action,'pass');
 }finally{await new Promise(r=>server.close(r))}
});

test('only explicitly approved rental returns reach downstream authorization',()=>{
 const p='/api/v1/mobile/businesses/'+id+'/rental-operations/'+id+'/return';
 assert.equal(decide('POST',p,true),'retry');
 assert.equal(decide('POST',p,true,[p]),'pass-authenticated');
 assert.equal(decide('POST',p+'/extra',true,[p+'/extra']),'retry');
});
