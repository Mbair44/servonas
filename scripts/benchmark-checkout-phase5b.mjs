import {PGlite} from "@electric-sql/pglite";
const {btree_gist}=await import(new URL("./contrib/btree_gist.js",import.meta.resolve("@electric-sql/pglite")).href);
import {readFile,writeFile} from "node:fs/promises";
import assert from "node:assert/strict";

// Local PostgreSQL benchmark of the catalog database round trips, not a
// measurement of HTTP, Vercel, or Stripe latency.
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
const init=performance.now();
const db=new PGlite({extensions:{btree_gist}});
await db.exec(await read("tests/fixtures/rentalDatePricing.sql"));
const shared=await read("supabase/migrations/20260911000200_shared_rental_inventory.sql");
await db.exec(shared.slice(shared.indexOf("create or replace function public.create_public_booking_quantities_timed("),shared.indexOf("create or replace function public.rental_inventory_performance(")));
await db.exec(await read("supabase/migrations/20260921000100_add_rental_items_to_existing_booking.sql"));
await db.exec(await read("supabase/migrations/20260928000200_rental_date_pricing.sql"));
await db.exec(await read("supabase/migrations/20261217020000_batch_public_rental_date_prices.sql"));
const business="00000000-0000-4000-8000-000000000001";
const ids=Array.from({length:24},(_,i)=>`10000000-0000-4000-8000-${String(i+1).padStart(12,"0")}`);
await db.query("insert into businesses values($1)",[business]);
await db.query("insert into booking_settings(business_id) values($1)",[business]);
for(const [i,id] of ids.entries())await db.query("insert into inventory_items(id,business_id,daily_price_cents) values($1,$2,$3)",[id,business,1000+i*100]);
const setupMs=performance.now()-init;
async function run(batch){
 let queries=0,bytes=0;
 const query=async(sql,args)=>{queries++;const r=await db.query(sql,args);bytes+=Buffer.byteLength(JSON.stringify(r.rows));return r.rows;};
 const start=performance.now();
 await query("select business_id from booking_settings where business_id=$1",[business]);
 let prices;
 if(batch){
  await query("select * from inventory_items where business_id=$1 and active and id=any($2::uuid[])",[business,ids]);
  prices=(await query("select resolve_rental_date_prices($1,$2::uuid[],'2026-10-31') as prices",[business,ids]))[0].prices.map(row=>row.price);
 }else{
  prices=await Promise.all(ids.map(async id=>{
   await query("select name from inventory_items where id=$1 and business_id=$2 and active",[id,business]);
   await Promise.all([query("select * from inventory_items where id=$1 and business_id=$2 and active",[id,business]),query("select * from booking_settings where business_id=$1",[business])]);
   return (await query("select resolve_rental_date_price($1,$2,'2026-10-31') as price",[business,id]))[0].price;
  }));
 }
 return {ms:performance.now()-start,queries,bytes,prices};
}
const samples={before:[],after:[]};
for(let i=0;i<12;i++){
 const before=await run(false),after=await run(true);
 assert.deepEqual(after.prices,before.prices);
 for(const [key,{ms,queries,bytes}] of Object.entries({before,after}))samples[key].push({ms,queries,bytes});
}
const summarize=rows=>{
 const sorted=rows.slice(1).map(r=>r.ms).sort((a,b)=>a-b);
 return {firstMs:Math.round(rows[0].ms),warmP50Ms:Math.round(sorted[5]),warmP95Ms:Math.round(sorted.at(-1)),queries:rows[0].queries,responseBytes:rows[0].bytes};
};
const report={environment:"Local PGlite; SQL only, 24 rentals, no network",setupMs:Math.round(setupMs),samples:12,before:summarize(samples.before),after:summarize(samples.after)};
console.log(JSON.stringify(report,null,2));
if(process.env.BENCHMARK_OUTPUT)await writeFile(process.env.BENCHMARK_OUTPUT,JSON.stringify(report,null,2)+"\n");
await db.close();
