import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {authorizedManageBooking,issueStaffManageLink,findActiveManageToken} from "../lib/bookingManage/staffLink.ts";
import {bookingPaymentNeedsReview} from "../lib/bookingManage/paymentSafety.ts";
import {bookingManageTokenHash} from "../lib/bookingManage/tokenHash.ts";

// In-memory PostgREST query double. No Stripe or network calls.
function fixture(){
 const rows:Record<string,any[]>={
  bookings:[{id:"legacy",business_id:"csb",job_id:"job",status:"confirmed"},{id:"modern",business_id:"other",job_id:"other-job",status:"paid"}],
  booking_manage_tokens:[],completed_job_payment_operations:[{id:"op",business_id:"csb",job_id:"job",status:"quarantined"}]
 };
 const db={from(table:string){
  const filters:Array<(r:any)=>boolean>=[]; let patch:any=null,insert:any=null;
  const q:any={
   select(){return q},eq(k:string,v:any){filters.push(r=>r[k]===v);return q},
   neq(k:string,v:any){filters.push(r=>r[k]!==v);return q},
   is(k:string,v:any){filters.push(r=>r[k]===v||r[k]===undefined&&v===null);return q},
   in(k:string,v:any[]){filters.push(r=>v.includes(r[k]));return q},
   or(expr:string){const now=expr.split("gt.")[1];filters.push(r=>!r.expires_at||r.expires_at>now);return q},
   limit(){return q},update(v:any){patch=v;return q},insert(v:any){insert=v;return q},
   then(resolve:any){let data=rows[table].filter(r=>filters.every(f=>f(r)));if(insert){rows[table].push(insert);data=[insert]}if(patch)data.forEach(r=>Object.assign(r,patch));return Promise.resolve({data,error:null}).then(resolve)},
   async maybeSingle(){const result=await q;return {data:result.data[0]??null,error:null}}
  };return q;
 }} as any;
 return {db,rows};
}

test("legacy and modern bookings get secure links without invalidating existing links",async()=>{
 const {db,rows}=fixture();
 const legacy=await authorizedManageBooking(db,"csb","job","owner");
 const first=await issueStaffManageLink(db,legacy.id,"csb");
 const second=await issueStaffManageLink(db,legacy.id,"csb");
 assert.notEqual(first,second);
 assert.equal(rows.booking_manage_tokens[0].token_hash,bookingManageTokenHash(first));
 assert.equal(JSON.stringify(rows).includes(first),false);
 assert.deepEqual(await findActiveManageToken(db,first),{booking_id:"legacy",business_id:"csb",token_hash:bookingManageTokenHash(first),source:"payment_request"});
 assert.ok(await findActiveManageToken(db,second));
 const modern=await authorizedManageBooking(db,"other","other-job","admin");
 const existing=await issueStaffManageLink(db,modern.id,"other");
 await issueStaffManageLink(db,modern.id,"other");
 assert.ok(await findActiveManageToken(db,existing));
});

test("tenant, role, expiration, revocation and rotation boundaries",async()=>{
 const {db,rows}=fixture();
 await assert.rejects(authorizedManageBooking(db,"other","job","owner"),/not found/);
 await assert.rejects(authorizedManageBooking(db,"csb","job","staff"),/authorized/);
 const old=await issueStaffManageLink(db,"legacy","csb");
 rows.booking_manage_tokens[0].expires_at="2000-01-01T00:00:00.000Z";
 assert.equal(await findActiveManageToken(db,old),null);
 const active=await issueStaffManageLink(db,"legacy","csb");
 const rotated=await issueStaffManageLink(db,"legacy","csb",true);
 assert.equal(await findActiveManageToken(db,active),null);
 assert.ok(await findActiveManageToken(db,rotated));
 assert.equal(await findActiveManageToken(db,"legacy"),null);
});

test("quarantined operations block collection within the correct tenant",async()=>{
 const {db}=fixture();
 assert.equal(await bookingPaymentNeedsReview(db,"csb","job"),true);
 assert.equal(await bookingPaymentNeedsReview(db,"other","job"),false);
 const unavailable={from(){return {select(){return this},eq(){return this},in(){return this},async limit(){return {data:null,error:{message:"unavailable"}}}}}} as any;
 assert.equal(await bookingPaymentNeedsReview(unavailable,"csb","job"),true);
});

test("card setup and confirmation do not create charges; payment endpoint checks reconciliation",async()=>{
 const read=(p:string)=>readFile(new URL(p,import.meta.url),"utf8");
 const [setup,confirm,pay,page]=await Promise.all([
  read("../app/api/manage-booking/[token]/setup-intent/route.ts"),
  read("../app/api/manage-booking/[token]/setup-intent/confirm/route.ts"),
  read("../app/api/manage-booking/[token]/pay/route.ts"),
  read("../app/manage-booking/[token]/page.tsx")
 ]);
 assert.match(setup,/setupIntents\.create/);
 assert.match(confirm,/metadata\.booking_id !== booking\.id/);
 assert.match(confirm,/stripe_payment_method_id: paymentMethodId/);
 assert.doesNotMatch(setup+confirm,/paymentIntents\.create|checkout\.sessions\.create|\.capture\(/);
 assert.match(pay,/bookingPaymentNeedsReview/);
 assert.ok(pay.indexOf("bookingPaymentNeedsReview(db")<pay.indexOf("ensureRentalDepositCheckout(db"));
 assert.match(page,/needsReview\?<p/);
});
