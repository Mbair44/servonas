#!/usr/bin/env node
import {readFileSync} from "node:fs";

export function compareBaseline({baseline,results}){
 const errors=[];
 if(baseline.schemaVersion!==1||results.schemaVersion!==1)errors.push("unsupported result schema");
 if((baseline.tests?.length||baseline.criticalTests?.length)&&!(baseline.approvedBy?.length))errors.push("baseline additions require explicit approval");
 if(results.complete!==true)errors.push("test execution incomplete");
 if(results.infrastructure?.length)errors.push(`infrastructure failures: ${results.infrastructure.length}`);
 const actual=new Map((results.results??[]).map(test=>[`${test.file}::${test.fullName}`,test]));
 // expectedTests is the independently generated complete inventory. There is
 // deliberately no observed-results fallback: otherwise a crashed or truncated
 // run could redefine the expected corpus.
 let inventory=baseline.expectedTests;
 if((!Array.isArray(inventory)||inventory.length===0)&&baseline.expectedInventoryPath){
  try{const manifest=JSON.parse(readFileSync(baseline.expectedInventoryPath,"utf8"));inventory=manifest.tests;}catch{inventory=null;}
 }
 if(!Array.isArray(inventory)||inventory.length===0)errors.push("complete expected test inventory is required");
 inventory=Array.isArray(inventory)?inventory:[];
 let exceptions=baseline.tests;
 if((!Array.isArray(exceptions)||exceptions.length===0)&&baseline.approvedExceptionsPath){
  try{exceptions=JSON.parse(readFileSync(baseline.approvedExceptionsPath,"utf8")).tests;}catch{exceptions=null;}
 }
 exceptions=Array.isArray(exceptions)?exceptions:[];
 if(exceptions.length&&!baseline.tests?.length&&baseline.approvedExceptionsPath){
  try{const approval=JSON.parse(readFileSync(baseline.approvedExceptionsPath,"utf8")).approvedBy;if(!Array.isArray(approval)||!approval.length)errors.push("baseline additions require explicit approval");}catch{errors.push("approved exception manifest is invalid");}
 }
 const expected=new Map(inventory.map(test=>[`${test.file}::${test.fullName}`,test]));
 let criticalTests=baseline.criticalTests;
 if((!Array.isArray(criticalTests)||criticalTests.length===0)&&baseline.criticalInventoryPath){
  try{criticalTests=JSON.parse(readFileSync(baseline.criticalInventoryPath,"utf8")).tests;}catch{criticalTests=null;}
 }
 criticalTests=Array.isArray(criticalTests)?criticalTests:[];
 for(const test of criticalTests)expected.set(`${test.file}::${test.fullName}`,{...test,status:"passed",classification:"critical"});
 for(const test of inventory){const id=`${test.file}::${test.fullName}`;if(!actual.has(id))errors.push(`missing test: ${id}`);}
 for(const test of exceptions){
  const id=`${test.file}::${test.fullName}`,row=actual.get(id);
  if(row?.status==="skipped")errors.push(`unexpected skip: ${id}`);
  if(test.classification!=="noncritical-reviewed")errors.push(`baseline test is not individually approved: ${id}`);
 }
 for(const row of results.results??[]){
  const id=`${row.file}::${row.fullName}`,reviewed=exceptions.find(test=>`${test.file}::${test.fullName}`===id);
  if(row.status==="failed"&&(!reviewed||reviewed.status!=="failed"))errors.push(`new failure: ${id}`);
  if(row.status==="skipped")errors.push(`unexpected skip: ${id}`);
 }
 for(const critical of criticalTests){
  const row=actual.get(`${critical.file}::${critical.fullName}`);
  if(!row||row.status!=="passed")errors.push(`critical test not passing: ${critical.file}::${critical.fullName}`);
 }
 return {ok:errors.length===0,errors};
}

if(import.meta.url===`file://${process.argv[1]}`){
 const [baselinePath,resultsPath]=process.argv.slice(2);
 if(!baselinePath||!resultsPath){console.error("usage: compare-test-baseline.mjs BASELINE RESULTS");process.exit(2);}
 const result=compareBaseline({baseline:JSON.parse(readFileSync(baselinePath,"utf8")),results:JSON.parse(readFileSync(resultsPath,"utf8"))});
 if(!result.ok){for(const error of result.errors)console.error(`BASELINE: ${error}`);process.exit(1);}
 console.log("Baseline comparison passed.");
}
