import {readFileSync} from "node:fs";
const [basePath,candidatePath]=process.argv.slice(2);
const read=path=>JSON.parse(readFileSync(path,"utf8"));
const base=read(basePath),candidate=read(candidatePath);
if(!base.complete||!candidate.complete){
 console.error("Incomplete test execution",JSON.stringify({base:base.infrastructure,candidate:candidate.infrastructure}));
 process.exit(1);
}
const key=r=>JSON.stringify([r.file,r.fullName]);
const baseResults=new Map(base.results.map(r=>[key(r),r.status]));
const candidateResults=new Map(candidate.results.map(r=>[key(r),r.status]));
const regressions=candidate.results.filter(r=>r.status==="failed"&&baseResults.get(key(r))!=="failed");
const lostCoverage=base.results.filter(r=>r.status==="passed"&&candidateResults.get(key(r))!=="passed"&&candidateResults.get(key(r))!=="failed");
const existing=candidate.results.filter(r=>r.status==="failed"&&baseResults.get(key(r))==="failed");
console.log(JSON.stringify({baseTests:base.results.length,candidateTests:candidate.results.length,existingFailures:existing,regressions,lostCoverage},null,2));
if(regressions.length||lostCoverage.length)process.exit(1);
