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
 assert.match(source,/jsonb_array_elements\(snapshot->''lines''\)/);
 assert.match(source,/coalesce\(\(line->>''discountCents''\)::bigint,0\)/);
 assert.match(source,/coalesce\(\(line->>''taxable''\)::boolean,false\)/);
 assert.doesNotMatch(source,/coalesce\(\(payment\.accepted_quote->>''taxableSubtotalCents''\)::bigint,b\.subtotal_cents\)/);
 const taxableSubtotal=(lines:Array<{amountCents:number;taxable:boolean;discountCents?:number}>)=>lines.filter(line=>line.taxable).reduce((sum,line)=>sum+Math.max(0,line.amountCents-(line.discountCents??0)),0);
 assert.equal(taxableSubtotal([{amountCents:0,taxable:false},{amountCents:5400,taxable:true},{amountCents:3600,taxable:true}]),9000);
 assert.equal(taxableSubtotal([{amountCents:12500,taxable:false},{amountCents:5400,taxable:true},{amountCents:3600,taxable:true}]),9000);
 assert.equal(taxableSubtotal([{amountCents:0,taxable:false},{amountCents:5400,taxable:true},{amountCents:3600,taxable:true}]),9000);
});
