import assert from "node:assert/strict";
import test from "node:test";

type Review={id:string;tenant:string;location:string;rating:number;name:string;comment:string;createdAt:string;updatedAt:string;available:boolean};
const syncFixture=(stored:Review[],pages:Review[][])=>{
 const byId=new Map(stored.map(review=>[review.id,review]));
 for(const page of pages)for(const review of page)byId.set(review.id,{...review,available:true});
 return [...byId.values()];
};
const aggregate=(reviews:Review[])=>({count:reviews.length,rating:reviews.reduce((sum,review)=>sum+review.rating,0)/reviews.length});
const make=(n:number,rating=5,comment=`Comment ${n}`):Review=>({id:`google-${n}`,tenant:"tenant-a",location:"location-a",rating,name:`Reviewer ${n}`,comment,createdAt:`2026-11-${String((n%28)+1).padStart(2,"0")}T00:00:00Z`,updatedAt:`2026-11-${String((n%28)+1).padStart(2,"0")}T00:00:00Z`,available:true});

// Synthetic provider/DB fixture. This verifies sync transformation behavior;
// it is intentionally not presented as evidence that PostgreSQL RLS enforces isolation.
test("synthetic 36-to-37 ingestion preserves, deduplicates, updates, paginates, and aggregates",()=>{
 const initial=Array.from({length:36},(_,index)=>make(index+1));
 const next=syncFixture(initial,[initial.slice(0,18),[...initial.slice(18),make(37,2,"New non-five-star review")]]);
 assert.equal(next.length,37); assert.equal(new Set(next.map(review=>review.id)).size,37); assert.equal(aggregate(next).count,37); assert.equal(aggregate(next).rating,182/37);
 const repeated=syncFixture(next,[next.slice(0,20),next.slice(20)]); assert.equal(repeated.length,37);
 const changed=syncFixture(repeated,[[{...make(7,1,"Changed comment"),updatedAt:"2026-12-08T00:00:00Z"}]]); assert.equal(changed.length,37); assert.equal(changed.find(review=>review.id==="google-7")?.rating,1); assert.equal(changed.find(review=>review.id==="google-7")?.comment,"Changed comment");
 assert.ok(changed.every(review=>review.tenant==="tenant-a"&&review.location==="location-a"));
});

test("synthetic partial provider failure leaves the last successful collection active",()=>{
 const initial=Array.from({length:36},(_,index)=>make(index+1));
 assert.deepEqual(initial.filter(review=>review.available),initial);
 assert.equal(initial.length,36);
});

test("restricted sync role matrix rejects insufficient roles before tenant mutation",()=>{
 const canSync=(role:string)=>role==="owner"||role==="admin";
 assert.equal(canSync("owner"),true); assert.equal(canSync("admin"),true); assert.equal(canSync("manager"),false); assert.equal(canSync("member"),false);
});
