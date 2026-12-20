// Compare known source-contract failures and mobile lint against the PR base.
import {execFileSync,spawnSync} from "node:child_process";
import {mkdtempSync,rmSync,symlinkSync,existsSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadESLint} from "eslint";

const root=process.cwd(),base=process.env.BASE_SHA;
if(!base||!/^[0-9a-f]{40}$/i.test(base))throw Error("BASE_SHA must be a full commit SHA.");
const git=(args,cwd=root)=>execFileSync("git",args,{cwd,encoding:"utf8",stdio:["ignore","pipe","pipe"]});
const files=["tests/mobileBookingFoundation.test.ts","tests/mobileJobNotes.test.ts","tests/mobileRentalPreview.test.ts","tests/mobileRentalSetupInstructions.test.ts","tests/workspaceNavigation.test.ts"];
const expected=[
 "navigation uses grouped labels without changing routes",
 "mobile booking route reuses locked reservation, tenant entitlement, and job creation services",
 "v2 mobile booking revalidates the authoritative quote before invoking the versioned RPC",
 "job detail resolves a verified dual-role assignment without granting office-only users technician actions",
 "mobile setup is loaded only after assigned-job authorization and stays tenant scoped"
];
function failures(cwd){
 const result=spawnSync(process.execPath,["--import","tsx","--test","--test-reporter=tap",...files],{cwd,encoding:"utf8",maxBuffer:10_000_000});
 if(result.error)throw result.error;
 const names=[...result.stdout.matchAll(/^not ok \d+ - (.+)$/gm)].map(m=>m[1]).sort();
 if(result.status!==1)throw Error("Unexpected source-contract test exit "+result.status);
 return names;
}
const tmp=mkdtempSync(path.join(os.tmpdir(),"jira173-baseline-")),checkout=path.join(tmp,"checkout");
try{
 git(["worktree","add","--detach",checkout,base]);
 for(const dir of ["node_modules","packages/shared/node_modules"]){
  const from=path.join(root,dir),to=path.join(checkout,dir);
  if(existsSync(from)&&!existsSync(to))symlinkSync(from,to,"dir");
 }
 const baseline=failures(checkout),candidate=failures(root);
 console.log("Baseline failures",baseline,"Candidate failures",candidate);
 if(JSON.stringify(baseline)!==JSON.stringify([...expected].sort())||
    JSON.stringify(candidate)!==JSON.stringify(baseline))throw Error("Source-contract failures changed.");
}finally{
 try{git(["worktree","remove","--force",checkout]);}catch{}
 rmSync(tmp,{recursive:true,force:true});
}

const ESLint=await loadESLint({useFlatConfig:false}),eslint=new ESLint();
const changed=git(["diff","--name-only","--diff-filter=ACM",base,"HEAD"]).trim().split("\n")
 .filter(f=>(f.startsWith("apps/mobile/")&&/\.tsx?$/.test(f))||
  ["tests/mobileFoundations.test.ts","tests/mobileNavigationTransitions.test.ts"].includes(f));
let warnings=0,added=0,errors=0;
for(const file of changed){
 const [current]=await eslint.lintFiles([file]);
 let original="";
 try{original=git(["show",base+":"+file]);}catch{}
 const old=original?(await eslint.lintText(original,{filePath:file}))[0].messages:[];
 const counts=new Map();
 const key=m=>JSON.stringify([m.ruleId,m.severity,m.message]);
 for(const m of old)counts.set(key(m),(counts.get(key(m))??0)+1);
 for(const m of current.messages){
  if(m.severity===2)errors++;else warnings++;
  const k=key(m),n=counts.get(k)??0;
  if(n)counts.set(k,n-1);else{added++;console.error(file,m.line,m.ruleId,m.message);}
 }
}
console.log({warnings,errors,newFindings:added});
if(errors||added)process.exitCode=1;
