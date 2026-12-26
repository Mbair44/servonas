import {readFileSync} from "node:fs";
const results=JSON.parse(readFileSync(process.argv[2],"utf8"));
const critical=JSON.parse(readFileSync("ci/issue-101-critical-tests.json","utf8")).tests;
const rows=new Map(results.results.map(r=>[JSON.stringify([r.file,r.fullName]),r.status]));
const failures=critical.filter(r=>rows.get(JSON.stringify([r.file,r.fullName]))!=="passed");
if(!results.complete||results.infrastructure?.length||failures.length){
 console.error("Incomplete results or failing critical tests",JSON.stringify(failures,null,2));
 process.exit(1);
}
console.log(`All ${critical.length} critical tests passed.`);
