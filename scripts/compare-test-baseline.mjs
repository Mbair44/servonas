#!/usr/bin/env node
import {readFileSync} from "node:fs";

export function compareBaseline({baseline,results}){
 const errors=[];
 if(baseline.schemaVersion!==1||results.schemaVersion!==1)errors.push("unsupported result schema");
 if((baseline.tests?.length||baseline.criticalTests?.length)&&!(baseline.approvedBy?.length))errors.push("baseline additions require explicit approval");
 if(results.complete!==true)errors.push("test execution incomplete");
 if(results.infrastructure?.length)errors.push(`infrastructure failures: ${results.infrastructure.length}`);
 const actual=new Map((results.results??[]).map(test=>[`${test.file}::${test.fullName}`,test]));
 // expectedTests is the complete inventory. Exceptions are only the subset
 // of expected tests that are explicitly approved historical failures.
 // During migration, an omitted inventory falls back to the observed corpus;
 // passing identities are therefore never treated as failures.
 const inventory=baseline.expectedTests?.length?baseline.expectedTests:[...(results.results??[])].map(test=>({file:test.file,fullName:test.fullName}));
 const expected=new Map(inventory.map(test=>[`${test.file}::${test.fullName}`,test]));
 for(const test of baseline.criticalTests??[])expected.set(`${test.file}::${test.fullName}`,{...test,status:"passed",classification:"critical"});
 for(const test of inventory){const id=`${test.file}::${test.fullName}`;if(!actual.has(id))errors.push(`missing test: ${id}`);}
 for(const test of baseline.tests??[]){
  const id=`${test.file}::${test.fullName}`,row=actual.get(id);
  if(row?.status==="skipped")errors.push(`unexpected skip: ${id}`);
  if(test.classification!=="noncritical-reviewed")errors.push(`baseline test is not individually approved: ${id}`);
 }
 for(const row of results.results??[]){
  const id=`${row.file}::${row.fullName}`,reviewed=baseline.tests?.find(test=>`${test.file}::${test.fullName}`===id);
  if(row.status==="failed"&&(!reviewed||reviewed.status!=="failed"))errors.push(`new failure: ${id}`);
  if(row.status==="skipped")errors.push(`unexpected skip: ${id}`);
 }
 for(const critical of baseline.criticalTests??[]){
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
