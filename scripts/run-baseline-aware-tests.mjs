#!/usr/bin/env node
import {spawn} from "node:child_process";
import {readdirSync,writeFileSync} from "node:fs";

const files=readdirSync("tests").filter(file=>file.endsWith(".test.ts")&&file!=="compareTestBaseline.test.ts").map(file=>`tests/${file}`).sort();
const results=[];let infrastructure=[];let exitCode=0;
const runFile=file=>new Promise(resolve=>{
 const child=spawn("pnpm",["exec","tsx","--test","--test-reporter=tap",file],{env:{...process.env,CI:"true"}});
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
 const names=[...output.matchAll(/^# Subtest: (.+)$/gm)].map(match=>match[1].trim());
 // Node's TAP reporter emits a top-level suite result as well as one
 // indented result per test. Stable identities must represent tests, not
 // suites, so consume the four-space test-level records only.
 const statuses=[...output.matchAll(/^    (ok|not ok) \d+ - (.+)$/gm)].map(match=>({status:match[1]==="ok"?"passed":"failed",name:match[2].trim()}));
 const summary=output.match(/^# tests (\d+)[\s\S]*?^# pass (\d+)[\s\S]*?^# fail (\d+)[\s\S]*?^# skipped (\d+)/m);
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
