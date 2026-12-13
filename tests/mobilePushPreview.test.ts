import assert from "node:assert/strict";
import test from "node:test";
import {buildIncomingMessagePreview} from "../lib/mobilePush/preview.ts";

const base={phone:"+16025550123",businessName:"Acme Rentals"};

test("preview uses known customer name, message text, and business identity",()=>{
 assert.deepEqual(buildIncomingMessagePreview({...base,customer:{first_name:"Jane",last_name:"Doe"},body:"  Need six chairs\nfor Saturday  ",attachments:[]}),{title:"Jane Doe · Acme Rentals",body:"Need six chairs for Saturday"});
});

test("preview falls back to phone and describes mixed MMS media",()=>{
 assert.deepEqual(buildIncomingMessagePreview({...base,customer:null,body:"",attachments:[{content_type:"image/jpeg"},{content_type:"image/png"},{content_type:"video/mp4"},{content_type:"application/pdf"}]}),{title:"(602) 555-0123 · Acme Rentals",body:"2 photos, 1 video, 1 attachment"});
});

test("preview truncates long text without breaking dispatch",()=>{
 const result=buildIncomingMessagePreview({...base,customer:{company_name:"Jane's Events"},body:"x".repeat(1600),attachments:[]});
 assert.equal(result.body.length,240);assert.equal(result.body.endsWith("…"),true);
});
