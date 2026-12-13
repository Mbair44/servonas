export type FulfillmentRevision={status:string;created_at?:string;fulfillment_snapshot:Record<string,unknown>};
export function effectiveFulfillmentRevision(revisions:FulfillmentRevision[]|null|undefined){
 return (revisions??[]).filter(revision=>revision.status==="applied").sort((a,b)=>String(b.created_at??"").localeCompare(String(a.created_at??"")))[0]??null;
}
