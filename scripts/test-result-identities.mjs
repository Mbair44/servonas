export function uniqueTestNames(names){
 const occurrences=new Map();
 return names.map(name=>{
  const occurrence=(occurrences.get(name)||0)+1;
  occurrences.set(name,occurrence);
  return occurrence===1?name:`${name} [occurrence ${occurrence}]`;
 });
}
