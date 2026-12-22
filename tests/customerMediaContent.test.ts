import test from "node:test";
import assert from "node:assert/strict";
import {matchesCustomerMediaContent} from "../lib/customerMessages/media.ts";

test("outbound media signatures reject mismatched and truncated content",()=>{
 const jpeg=Buffer.from([255,216,255,224,0,2,0,0,255,217]);
 assert.equal(matchesCustomerMediaContent(jpeg,"image/jpeg"),true);
 assert.equal(matchesCustomerMediaContent(jpeg,"image/png"),false);
 assert.equal(matchesCustomerMediaContent(jpeg.subarray(0,5),"image/jpeg"),false);
 assert.equal(matchesCustomerMediaContent(Buffer.from("GIF89a"),"image/gif"),true);
 assert.equal(matchesCustomerMediaContent(Buffer.from([137,80,78,71,13,10,26,10]),"image/png"),true);
 const mp4=Buffer.from([0,0,0,16,...Buffer.from("ftypmp42"),0,0,0,0]);
 const gp=Buffer.from([0,0,0,16,...Buffer.from("ftyp3gp6"),0,0,0,0]);
 assert.equal(matchesCustomerMediaContent(mp4,"video/mp4"),true);
 assert.equal(matchesCustomerMediaContent(gp,"video/3gpp"),true);
 assert.equal(matchesCustomerMediaContent(gp,"video/mp4"),false);
 assert.equal(matchesCustomerMediaContent(Buffer.from("not a photo"),"image/jpeg"),false);
});
