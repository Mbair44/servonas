#!/usr/bin/env node
import {spawn} from "node:child_process";
import {readdirSync,writeFileSync} from "node:fs";
import {uniqueTestNames} from "./test-result-identities.mjs";

const files=readdirSync("tests").filter(file=>file.endsWith(".test.ts")&&file!=="compareTestBaseline.test.ts").map(file=>`tests/${file}`).sort();
const results=[];let infrastructure=[];let exitCode=0;
const runFile=file=>new Promise(resolve=>{
 const child=spawn(process.execPath,["--import","tsx","--test","--test-reporter=tap",file],{env:{...process.env,CI:"true"}});
 let stdout="",stderr="";
 child.stdout.on("data",chunk=>stdout+=chunk);child.stderr.on("data",chunk=>stderr+=chunk);
 child.on("error",error=>resolve({file,output:`${stdout}${stderr}`,status:null,error}));
 child.on("close",status=>resolve({file,output:`${stdout}${stderr}`,status,error:null}));
});
for(let offset=0;offset<files.length;offset+=8){
 const runs=await Promise.all(files.slice(offset,offset+8).map(runFile));
 for(const run of runs){
 const {file,output,status,error}=run;
 process.stdout.write(output);
 const summary=output.match(/^# tests (\d+)[\s\S]*?^# pass (\d+)[\s\S]*?^# fail (\d+)[\s\S]*?^# skipped (\d+)/m);
 // Suite output has an additional unindented suite result; file-level output
 // has only unindented test results. Select the set whose cardinality matches
 // the authoritative TAP test count.
 const allStatuses=[...output.matchAll(/^( *)(ok|not ok) \d+ - (.+)$/gm)];
 const indented=allStatuses.filter(match=>match[1].length>0);
 const selected=summary&&indented.length>=Number(summary[1])?indented:allStatuses;
 const rawStatuses=selected.map(match=>{
  const tapName=match[3].trim();
  const skipped=/\s+#\s+SKIP(?:\s|$)/.test(tapName);
  return {status:skipped?"skipped":match[2]==="ok"?"passed":"failed",name:tapName.replace(/\s+#\s+(?:SKIP|TODO)\b.*$/,"" ).trim()};
 });
 const names=uniqueTestNames(rawStatuses.map(row=>row.name));
 const statuses=rawStatuses.map((row,index)=>({...row,name:names[index]}));
 if(!summary||!statuses.length||Number(summary[1])!==statuses.length){infrastructure.push({file,reason:"incomplete-or-malformed-run",exitCode:status,output:output.slice(-4000)});exitCode=1;continue;}
 if(error){infrastructure.push({file,reason:"runner-error",error:String(error)});exitCode=1;continue;}
 if(status!==0&&Number(summary[3])===0){infrastructure.push({file,reason:"runner-crash",exitCode:status,output:output.slice(-4000)});exitCode=1;}
 if(status!==0)exitCode=1;
 for(const row of statuses)results.push({file,fullName:row.name,status:row.status});
 }
}
const outputPath=process.env.BASELINE_RESULTS_PATH||"test-results/baseline-aware-results.json";
writeFileSync(outputPath,JSON.stringify({schemaVersion:1,complete:infrastructure.length===0,exitCode,files,results,infrastructure},null,2)+"\n");
process.exitCode=exitCode;
