import {readFileSync} from "node:fs";
import {parseTapStatuses} from "./parse-test-tap.mjs";
const [base,candidate]=process.argv.slice(2).map(path=>readFileSync(path,"utf8"));
function results(tap){
 if(!/^# tests \d+/m.test(tap)||/^# (?:cancelled|todo) [1-9]/m.test(tap))throw Error("Incomplete browser test run");
 return parseTapStatuses(tap);
}
const a=results(base),b=results(candidate);
const baseline=new Map(a.map(r=>[r.fullName,r.status]));
const current=new Map(b.map(r=>[r.fullName,r.status]));
const regressions=b.filter(r=>r.status==="failed"&&baseline.get(r.fullName)!=="failed");
const lost=a.filter(r=>r.status==="passed"&&!["passed","failed"].includes(current.get(r.fullName)));
console.log(JSON.stringify({existingFailures:b.filter(r=>r.status==="failed"&&baseline.get(r.fullName)==="failed"),regressions,lost},null,2));
if(regressions.length||lost.length)process.exit(1);
