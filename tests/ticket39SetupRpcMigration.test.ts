import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("ticket39 setup RPC aggregates only per-product setup lines",()=>{
 const source=readFileSync(new URL("../supabase/migrations/20261209001005_ticket39_setup_aggregate_filter.sql",import.meta.url),"utf8");
 assert.match(source,/sum\(\(x\.line->>'amountCents'\)::bigint\) filter \(where starts_with\(x\.line->>'id','rental_setup_service:'\)\)/);
 assert.match(source,/sum\(\(x\.line->>'taxCents'\)::bigint\) filter \(where starts_with\(x\.line->>'id','rental_setup_service:'\)\)/);
 assert.match(source,/Unexpected setup aggregate definition/);
});

test("ticket39 taxable subtotal fallback derives taxable accepted lines",()=>{
 const source=readFileSync(new URL("../supabase/migrations/20261210000500_fix_mixed_invoice_taxable_subtotal_fallback.sql",import.meta.url),"utf8");
 assert.match(source,/jsonb_array_elements\(snapshot->'lines'\)/);
 assert.match(source,/coalesce\(\(line->>'discountCents'\)::bigint,0\)/);
 assert.match(source,/Ambiguous accepted taxable evidence/);
 assert.match(source,/snapshot:=payment\.accepted_quote->'snapshot'/);
 assert.match(source,/Ambiguous accepted taxable evidence/);
 assert.match(source,/jsonb_typeof\(snapshot->'lines'\) is distinct from 'array'/);
 assert.match(source,/jsonb_array_length\(snapshot->'lines'\)=0/);
 assert.match(source,/replace\(definition/);
 assert.doesNotMatch(source,/where coalesce\(\(line->>'taxable'\)::boolean,false\)/);
 assert.doesNotMatch(source,/coalesce\(\(payment\.accepted_quote->>''taxableSubtotalCents''\)::bigint,b\.subtotal_cents\)/);
 const taxableSubtotal=(lines:Array<{amountCents:number;taxable?:boolean}>,explicit?:number)=>{
  if(explicit!==undefined)return explicit;
  if(!Array.isArray(lines)||!lines.length)throw new Error("Ambiguous accepted taxable evidence");
  if(lines.some(line=>typeof line.amountCents!=="number"||typeof line.taxable!=="boolean"))throw new Error("Ambiguous accepted taxable evidence");
  return lines.reduce((sum,line)=>sum+(line.taxable?line.amountCents:0),0);
 };
 assert.equal(taxableSubtotal([{amountCents:1200,taxable:false}],0),0);
 assert.equal(taxableSubtotal([{amountCents:1200,taxable:false}]),0);
 assert.equal(taxableSubtotal([{amountCents:1200,taxable:true},{amountCents:800,taxable:false}]),1200);
 assert.throws(()=>taxableSubtotal([{amountCents:1200}]),/Ambiguous/);
 assert.throws(()=>taxableSubtotal([]),/Ambiguous/);
 assert.throws(()=>taxableSubtotal(undefined as never),/Ambiguous/);
});
