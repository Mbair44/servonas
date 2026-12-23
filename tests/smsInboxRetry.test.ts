import assert from "node:assert/strict";
import test from "node:test";
import {replyToConversation} from "../lib/customerMessages/service.ts";
import {SmsPreflightError} from "../lib/twilio/smsSubmission.ts";

const request={key:"customer:customer",body:"Reply",requestId:"11111111-1111-4111-8111-111111111111"};
function fixture(){
 const requests:any[]=[];
 const messages:any[]=[{id:"in",business_id:"tenant",customer_id:"customer",counterparty_phone_e164:"+14802723645",direction:"inbound",body:"Hello",status:"received",created_at:"2026-12-01T00:00:00Z"}];
 return {messages,requests,from(table:string){
  let operation="read",payload:any;const filters:[string,unknown][]=[];
  const match=(row:any)=>filters.every(([key,value])=>row[key]===value);
  const result=()=>{
   const rows=table==="customer_message_send_requests"?requests:table==="customer_messages"?messages:table==="customers"?[{id:"customer",business_id:"tenant",first_name:"Test",last_name:"Customer"}]:[];
   if(operation==="insert"){
    if(rows.some(row=>row.business_id===payload.business_id&&row.request_id===payload.request_id))return {error:{code:"23505"}};
    rows.push({...payload,provider_message_id:null});return {data:payload,error:null};
   }
   if(operation==="delete"){for(let i=rows.length-1;i>=0;i--)if(match(rows[i]))rows.splice(i,1);return {error:null};}
   if(operation==="update"){for(const row of rows.filter(match))Object.assign(row,payload);return {error:null};}
   return {data:rows.filter(match),error:null};
  };
  const query:any={select(){return query;},eq(k:string,v:unknown){filters.push([k,v]);return query;},is(k:string,v:unknown){filters.push([k,v]);return query;},
   order(){return query;},in(k:string,values:unknown[]){filters.push([k,{values}]);return query;},
   range(){return Promise.resolve(result());},insert(v:any){operation="insert";payload=v;return query;},delete(){operation="delete";return query;},update(v:any){operation="update";payload=v;return query;},
   single(){const r:any=result();return Promise.resolve({...r,data:Array.isArray(r.data)?r.data[0]:r.data});},
   then(resolve:any,reject:any){return Promise.resolve(result()).then(resolve,reject);}
  };return query;
 }};
}
test("a proven preflight denial releases the claim for the same request",async()=>{
 const db=fixture();let attempts=0;
 const send=async()=>{attempts++;if(attempts===1)throw new SmsPreflightError("No consent","CONSENT_REQUIRED");return {sid:"SM123"};};
 await assert.rejects(replyToConversation(db as any,"tenant",request,send),/No consent/);
 assert.equal(db.requests.length,0);
 // A provider acceptance can still have a history persistence warning.
 await assert.rejects(replyToConversation(db as any,"tenant",request,send),/Twilio accepted/);
 assert.equal(db.requests[0].provider_message_id,"SM123");assert.equal(attempts,2);
});
test("an unknown outcome retains the claim and prevents a second send",async()=>{
 const db=fixture();let attempts=0;
 const send=async()=>{attempts++;throw new Error("network");};
 await assert.rejects(replyToConversation(db as any,"tenant",request,send),/network/);
 await assert.rejects(replyToConversation(db as any,"tenant",request,send),/uncertain/);
 assert.equal(attempts,1);assert.equal(db.requests.length,1);
});
