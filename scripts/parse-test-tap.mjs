export function parseTapStatuses(output){
 const rows=[...output.matchAll(/^( *)(ok|not ok) \d+ - (.+)$/gm)];
 return rows.map(([,indent,result,label])=>({
  indent,
  fullName:label.replace(/ # SKIP(?: .*)?$/,""),
  status:result==="not ok"?"failed":/# SKIP(?:\s|$)/.test(label)?"skipped":"passed",
 }));
}
