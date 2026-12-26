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
// Reviewed test renames retain their checks under more accurate names.
const aliases=new Map([["[\"tests/rentalBookingItemSwap.test.ts\",\"rental swap preserves payments and lets the existing financial sync recalculate balance\"]","[\"tests/rentalBookingItemSwap.test.ts\",\"legacy rental replacement requires a revision-bound amendment and preserves payments\"]"],["[\"tests/jira173FinancialAccess.test.ts\",\"only currently authorized owners and admins with the widget enabled fetch\"]", "[\"tests/jira173FinancialAccess.test.ts\",\"only currently authorized workspace capabilities with the widget enabled fetch\"]"], ["[\"tests/smartUpsellDashboard.test.ts\",\"activation requires independent server gates\"]", "[\"tests/smartUpsellDashboard.test.ts\",\"activation stays disabled until revision-bound checkout is available\"]"], ["[\"tests/smartUpsellFinancial.test.ts\",\"server route keeps gate before staging and uses existing amendment infrastructure\"]", "[\"tests/smartUpsellFinancial.test.ts\",\"server route uses the revision-bound checkout and verified financial commit\"]"], ["[\"tests/smartUpsellProductionSafety.test.ts\",\"automated SMS requires checkout readiness as well as the SMS gate\"]", "[\"tests/smartUpsellProductionSafety.test.ts\",\"automated SMS stays disabled until revision-bound checkout is available\"]"]]);
const lostCoverage=base.results.filter(r=>{
 const current=candidateResults.get(key(r))??candidateResults.get(aliases.get(key(r)));
 return r.status==="passed"&&current!=="passed"&&current!=="failed";
});
const existing=candidate.results.filter(r=>r.status==="failed"&&baseResults.get(key(r))==="failed");
console.log(JSON.stringify({baseTests:base.results.length,candidateTests:candidate.results.length,existingFailures:existing,regressions,lostCoverage},null,2));
if(regressions.length||lostCoverage.length)process.exit(1);
