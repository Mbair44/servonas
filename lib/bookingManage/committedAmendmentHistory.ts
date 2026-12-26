/** Customer-safe history contains committed events only, with no actor IDs,
 * internal reasons, provider references or unaccepted proposals. */
export function committedAmendmentHistory(events:unknown){
 if(!Array.isArray(events))return [];
 const seen=new Set<string>();
 return events.flatMap((event:unknown)=>{
  if(!event||typeof event!=="object")return [];
  const row=event as Record<string,unknown>;
  if(row.to_status!=="committed"||typeof row.revision_id!=="string"||
    typeof row.created_at!=="string"||!Number.isFinite(Date.parse(row.created_at))||seen.has(row.revision_id))return [];
  seen.add(row.revision_id);
  return [{revisionId:row.revision_id,committedAt:row.created_at}];
 }).sort((a,b)=>Date.parse(a.committedAt)-Date.parse(b.committedAt));
}
