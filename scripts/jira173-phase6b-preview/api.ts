export class MobileApiError extends Error {status=500}
export async function mobileCustomers(_id:string,q:string){return {items:[{id:"00000000-0000-0000-0000-000000000001",displayName:"Morgan Family",phone:"+16025550123"}].filter(x=>x.displayName.toLowerCase().includes(q.toLowerCase())),nextOffset:null};}
