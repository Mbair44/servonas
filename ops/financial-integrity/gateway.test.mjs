import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createGateway} from './gateway.mjs';
const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r(s.address().port)));
const close=s=>new Promise(r=>s.close(r));
function request(port,path,method='GET',host='customer.example',extra={}){
 return new Promise((resolve,reject)=>{
  const q=http.request({host:'127.0.0.1',port,path,method,headers:{host,...extra}},r=>{
   let body='';r.on('data',c=>body+=c);r.on('end',()=>resolve({status:r.statusCode,body,headers:r.headers}));
  });q.on('error',reject);q.end();
 });
}
test('independent page, protected upstream, webhook retry and authenticated exception',async()=>{
 let paused=true, calls=[];
 const upstream=http.createServer((q,r)=>{calls.push(q.url);r.writeHead(q.headers.authorization?200:401);r.end('upstream')});
 const port=await listen(upstream);
 const gateway=createGateway({upstream:'http://127.0.0.1:'+port,localTest:true,allowedHosts:['customer.example'],customerHosts:['customer.example'],isPaused:()=>paused});
 const gp=await listen(gateway);
 try{
  assert.equal((await request(gp,'/')).status,503);
  assert.equal((await request(gp,'/booking')).status,503);
  assert.match((await request(gp,'/scheduled-maintenance')).body,/temporarily unavailable/);
  assert.equal((await request(gp,'/api/stripe/webhook','POST')).status,503);
  assert.equal(calls.length,0);
  const p='/api/v1/mobile/businesses/00000000-0000-0000-0000-000000000001/timekeeping/clock-out';
  assert.equal((await request(gp,p,'POST')).status,401);
  assert.equal((await request(gp,p,'POST','customer.example',{authorization:'Bearer synthetic'})).status,200);
  assert.equal((await request(gp,'/booking','GET','evil.example')).status,400);
  paused=false;
  assert.equal((await request(gp,'/booking','GET','customer.example',{authorization:'Bearer synthetic'})).status,200);
 }finally{await close(gateway);await close(upstream)}
});
test('non-HTTPS upstreams and empty host allowlists rejected',()=>{
 assert.throws(()=>createGateway({upstream:'http://example.com',allowedHosts:['example.com']}));
 assert.throws(()=>createGateway({upstream:'https://example.com',allowedHosts:[]}));
});
